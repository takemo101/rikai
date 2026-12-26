// エージェントにかける OS の制限（macOS の Seatbelt。sandbox-exec）：プロジェクトのファイルは読むだけで、書けるのは
// エージェント自身の置き場と一時フォルダだけ。プロジェクトは、一時フォルダの下でも書けない（`.rikai/` も：rikai の操作は、サーバーの MCP を通るものだけ）。
// 許可の確認（permission.ts）は、エージェントが聞いてきたときだけ働く。これは、申告に頼らないもう 1 つの壁。
// 画面の合言葉（.rikai/.server.json と、書く途中の一時ファイル）・会話の番号（.agent.json）・鍵の置き場は読めない：
// 合言葉があると、人だけの操作を画面のふりで送れてしまう。プロジェクトの中の秘密らしいファイル（permission.ts の `SECRET_GLOBS`）の
// 中身も読めない：シェルや検索は、確認を出さずに読むエージェントがある（人が許しても読めない）。
// 制限の外でプロセスを起こさせること（`open`・Apple Event・launchd のジョブ）も断る。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SECRET_DIR_NAMES, SECRET_GLOBS } from './permission';
import type { AgentProfile } from './profiles';

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

export const canSandbox = process.platform === 'darwin';
/** 画面のエージェントを出せる OS か（Windows は、子孫ごと止める `process.kill(-pid)` が使えない） */
export const agentSupported = process.platform !== 'win32';

/** 規則の文字に入れられる場所か。`#"…"` の中の引用符は逃がせない：`"` があると、その後ろが規則として読まれる */
export const sandboxable = (p: string): boolean => !/["\p{Cc}]/u.test(p);

const quoted = (p: string): string => `"${p.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
const startsWith = (p: string): string => {
  if (!sandboxable(p)) throw new Error(`OS の制限の規則に入れられない場所です: ${JSON.stringify(p)}`);
  return `(regex #"^${p.replace(/[\\.+*?()[\]{}|^$]/g, '\\$&')}")`;
};

/** Seatbelt はリンクをたどった先の場所で当てるので、規則も実パスで書く（まだ無ければ、そのまま） */
function realOf(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    return p;
  }
}

/** 名前の型を、大文字小文字を区別しない正規表現に（Seatbelt に、区別しない指定は無い） */
const anyCase = (glob: string): string =>
  glob.replace(/[a-z]|\.|\*/g, (c) => (c === '.' ? String.raw`\.` : c === '*' ? '[^/]*' : `[${c}${c.toUpperCase()}]`));
/** プロジェクトの中の秘密らしいファイルと、秘密のフォルダの中身 */
function secretsIn(root: string): string[] {
  return [`/(${SECRET_GLOBS.map(anyCase).join('|')})$`, `/(${SECRET_DIR_NAMES.map(anyCase).join('|')})/`].map(
    (re) => `(deny file-read-data (require-all (subpath ${quoted(root)}) (regex #"${re}")))`,
  );
}

export function sandboxRules(p: AgentProfile, root: string, home = os.homedir()): string {
  const inHome = (rel: string): string => path.join(home, rel);
  const data = realOf(path.join(root, '.rikai'));
  return [
    '(version 1)',
    '(allow default)',
    '(deny lsopen)',
    '(deny appleevent-send)',
    '(deny job-creation)',
    '(deny file-write*)',
    `(deny file-read* ${[
      ...['.ssh', '.aws', '.gnupg'].map((d) => `(subpath ${quoted(inHome(d))})`),
      // 頭で当てる：`writeJSON` の一時ファイル（`.server.json.<pid>.tmp`）にも、合言葉がある
      ...['.server.json', '.agent.json'].map((f) => startsWith(path.join(data, f))),
    ].join(' ')})`,
    ...secretsIn(root),
    `(allow file-write* ${[
      ...p.stateDirs.map((d) => `(subpath ${quoted(inHome(d))})`),
      ...(p.stateFiles ?? []).map((f) => startsWith(inHome(f))),
      ...(p.statePrefixes ?? []).map(startsWith),
      '(subpath "/private/var/folders")',
      ...['/dev/null', '/dev/tty', '/dev/dtracehelper', '/dev/ptmx'].map((f) => `(literal "${f}")`),
      '(regex #"^/dev/ttys[0-9]+$")',
    ].join(' ')})`,
    // 後ろの規則が勝つ
    `(deny file-write* (subpath ${quoted(root)}))`,
    '(allow pseudo-tty)',
  ].join('\n');
}

/** 制限つきの起こし方。root は実パス */
export const sandboxed = (argv: readonly string[], p: AgentProfile, root: string): string[] => [
  SANDBOX_EXEC,
  '-p',
  sandboxRules(p, root),
  ...argv,
];
