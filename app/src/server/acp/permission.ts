// エージェントが道具を使う前の確認（session/request_permission）にどう答えるか：
//   rikai の道具・プロジェクトのファイルを読む → 許す／ファイルを書く・消す・移す・モードを変える・インストール済みのスキルを使う → 断る／
//   ほか（コマンド・Web・プロジェクトの外を読む・秘密らしいファイル・知らないもの）→ 人に聞く。
// エージェントの文字は信頼しない：人に見せる前に、見えない文字を見える形にする。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PAGE_ID } from '../../shared/types';

const callSchema = z.object({
  toolCallId: z.string(),
  kind: z.string().optional(),
  title: z.string().nullish(),
  name: z.string().nullish(),
  status: z.string().nullish(),
  rawInput: z.unknown().optional(),
  rawOutput: z.unknown().optional(),
  content: z.unknown().optional(),
  locations: z.array(z.object({ path: z.string() })).nullish(),
  _meta: z.unknown().optional(),
});

/** エージェントが使う道具 1 つ（境界で 1 度だけ形にする） */
export interface ToolCall {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly name: string;
  readonly status: string | null;
  readonly path: string | null;
  /** 触る場所すべて（path は、その 1 つ目） */
  readonly paths: readonly string[];
  readonly input: unknown;
  /** 結果の文字（まだ無ければ null） */
  readonly output: string | null;
  readonly meta: unknown;
}

const isEmpty = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'object' && Object.keys(v).length === 0);

const textBlocks = z.array(
  z.object({ type: z.string(), content: z.object({ type: z.string(), text: z.string().optional() }).optional() }),
);

/** 結果の文字：見せるための文（content の文字）があればそれ、無ければ生の結果 */
function outputOf(content: unknown, raw: unknown): string | null {
  const blocks = textBlocks.safeParse(content);
  const texts = blocks.success ? blocks.data.flatMap((b) => b.content?.text ?? []) : [];
  if (texts.length > 0) return texts.join('\n');
  if (typeof raw === 'string') return raw;
  return isEmpty(raw) ? null : JSON.stringify(raw, null, 2);
}

/**
 * 届いた形を読む。before は同じ番号の前の知らせ：題・入力はあとから届くことがあり（Claude・opencode）、
 * 確認には番号と種類しか入っていないことがある（Codex）ので、無い欄は前のものを使う
 */
export function readToolCall(raw: unknown, before: (id: string) => ToolCall | undefined): ToolCall | null {
  const parsed = callSchema.safeParse(raw);
  if (!parsed.success) return null;
  const c = parsed.data;
  const old = before(c.toolCallId);
  const paths = c.locations?.length ? c.locations.map((l) => l.path) : (old?.paths ?? []);
  return {
    id: c.toolCallId,
    kind: c.kind ?? old?.kind ?? 'other',
    title: c.title || old?.title || '',
    name: c.name || old?.name || '',
    status: c.status ?? old?.status ?? null,
    path: paths[0] ?? null,
    paths,
    input: isEmpty(c.rawInput) ? old?.input : c.rawInput,
    output: outputOf(c.content, c.rawOutput) ?? old?.output ?? null,
    meta: isEmpty(c._meta) ? old?.meta : c._meta,
  };
}

export type Verdict = 'allow' | 'ask' | 'reject';

const WRITES: ReadonlySet<string> = new Set(['edit', 'delete', 'move', 'switch_mode']);
/** フォルダの中を探すだけの道具（種類の search には、Web の検索も入る） */
const LOCAL_SEARCH: ReadonlySet<string> = new Set(['grep', 'glob', 'list', 'ls']);

/** 名前を見るだけで、中身は読まない道具（フォルダが対象のとき、中の秘密らしいファイルは問題にしない） */
const NAMES_ONLY: ReadonlySet<string> = new Set(['glob', 'list', 'ls', 'find']);

export interface PermissionRules {
  readonly isRikai: (call: ToolCall) => boolean;
  /** 聞かずに読んでよいか（`readRules`）。namesOnly は、名前を見るだけの道具 */
  readonly isReadable: (file: string, namesOnly: boolean) => boolean;
}

/**
 * 道具が、ここと違う場所に読み替えうる書き方：`~`（ホーム）・`@`（道具が外すことがある）で始まるもの、
 * `..`（リンクの先から戻ると、文字の上の親とは違う）を含むもの
 */
const isRewritten = (file: string): boolean => /^[~@]|(?:^|[\\/])\.\.(?:[\\/]|$)/u.test(file);

/** 入力の、場所の欄の名前（エージェントごとに違う） */
const PATH_KEYS = ['path', 'file_path', 'filePath'] as const;

const fieldsOf = (input: unknown): Record<string, unknown> =>
  typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};

/**
 * 読む場所が 1 つも無いとき（OpenCode の glob など）は、入力の path、フォルダの検索は root（`.`）にする。
 * 探す語が root の外を指す形（絶対パス・`..`・`~`）なら、場所が分からないので、聞く
 */
function pathsOf(call: ToolCall, search: boolean): readonly string[] {
  if (call.paths.length) return call.paths;
  const input = fieldsOf(call.input);
  const pattern = typeof input.pattern === 'string' ? input.pattern : '';
  if (search && /^[/~]|(?:^|\/)\.\.(?:\/|$)/u.test(pattern)) return [];
  if (typeof input.path === 'string' && input.path !== '') return [input.path];
  return search ? ['.'] : [];
}

export function decide(call: ToolCall, rules: PermissionRules): Verdict {
  if (rules.isRikai(call)) return 'allow';
  const name = call.name.toLowerCase();
  // インストール済みの rikai スキルに従わせない（道具だけを使う）
  if (WRITES.has(call.kind) || name === 'skill') return 'reject';
  if (call.kind === 'think') return 'allow';
  const search = call.kind === 'search' && LOCAL_SEARCH.has(name);
  if (call.kind !== 'read' && !search) return 'ask';
  const namesOnly = NAMES_ONLY.has(name);
  const paths = pathsOf(call, search);
  // 知らせの場所（locations）がアダプターの読み替えでも、道具が受け取るのは入力の文字
  const input = fieldsOf(call.input);
  if (PATH_KEYS.some((k) => typeof input[k] === 'string' && isRewritten(input[k]))) return 'ask';
  return paths.length > 0 && paths.every((p) => rules.isReadable(p, namesOnly)) ? 'allow' : 'ask';
}

/** 秘密らしいファイルの名前（`*` は、名前の中の任意の文字。大文字小文字は区別しない）。OS の制限（sandbox.ts）・Claude の設定（profiles.ts）も同じもの */
export const SECRET_GLOBS: readonly string[] = [
  '.env*',
  '*.env',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
  '*.jks',
  '*.keystore',
  'id_rsa*',
  'id_dsa*',
  'id_ecdsa*',
  'id_ed25519*',
  'credentials*',
  '.credentials*',
  'secret.*',
  'secrets.*',
  '.npmrc',
  '.netrc',
  '.pypirc',
];
/** 中のファイルがすべて秘密らしいフォルダ */
export const SECRET_DIR_NAMES: readonly string[] = ['.ssh', '.aws', '.gnupg'];

const SECRET_NAME = new RegExp(
  `^(?:${SECRET_GLOBS.map((g) => g.replaceAll('.', String.raw`\.`).replaceAll('*', '.*')).join('|')})$`,
  'iu',
);
const SECRET_DIRS: ReadonlySet<string> = new Set(SECRET_DIR_NAMES);

/** 秘密らしいファイルか（名前と、途中のフォルダ名だけを見る） */
export function isSecretPath(file: string): boolean {
  const parts = file.split(/[\\/]/u);
  return SECRET_NAME.test(parts.at(-1) ?? '') || parts.some((p) => SECRET_DIRS.has(p.toLowerCase()));
}

/** フォルダの中を読む道具が、秘密らしいファイルに届きうるか。依存・git の置き場は見ない。多すぎて見切れなければ、届くとみなす */
const SKIP_DIRS: ReadonlySet<string> = new Set(['.git', '.rikai', 'node_modules']);
const SCAN_LIMIT = 20_000;
function holdsSecret(folder: string): boolean {
  const queue = [folder];
  let seen = 0;
  for (let dir = queue.pop(); dir !== undefined; dir = queue.pop()) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (++seen > SCAN_LIMIT) return true;
      if (entry.isDirectory()) {
        if (SECRET_DIRS.has(entry.name.toLowerCase())) return true;
        if (!SKIP_DIRS.has(entry.name)) queue.push(path.join(dir, entry.name));
      } else if (SECRET_NAME.test(entry.name)) return true;
    }
  }
  return false;
}

/** `.rikai/` の下で読ませるもの（round の出力が、この中の絶対パスを渡す）。合言葉・会話の番号・ログは読ませない */
function isRikaiData(parts: readonly string[], folder: boolean): boolean {
  const [slug = '', item = ''] = parts;
  if (!PAGE_ID.test(slug)) return false;
  if (item === 'pages' || item === 'assets' || item === 'rounds') return folder || parts.length > 2;
  return !folder && parts.length === 2 && (item === 'meta.json' || item === 'threads.json');
}

/**
 * プロジェクト（root）の中の、聞かずに読んでよいもの。実パスで見る（外を指すリンク・別の名前のリンクを通さない）。
 * フォルダは、OS の制限があるとき（`.rikai/.server.json` を読めない）だけ
 */
export function readRules(root: string, sandbox: boolean): PermissionRules['isReadable'] {
  const realRoot = fs.realpathSync.native(root);
  return (file, namesOnly) => {
    if (isRewritten(file)) return false;
    const asked = path.resolve(realRoot, file);
    let real: string;
    let folder: boolean;
    try {
      real = fs.realpathSync.native(asked);
      folder = fs.statSync(real).isDirectory();
    } catch {
      // 無い・たどれない：人に聞く
      return false;
    }
    const rel = path.relative(realRoot, real);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return false;
    if (isSecretPath(rel) || isSecretPath(path.basename(asked))) return false;
    const parts = rel.split(path.sep);
    if (parts[0] === '.rikai' && !isRikaiData(parts.slice(1), folder)) return false;
    if (!folder) return true;
    return sandbox && (namesOnly || !holdsSecret(real));
  };
}

/** 制御文字・見えない文字・向きを変える文字を、見える形（⟨U+202E⟩）に。改行・タブは残す */
export const visible = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (ch) =>
    ch === '\n' || ch === '\t' ? ch : `⟨U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}⟩`,
  );

/** コマンドの文字（エージェントごとに欄の名前が違う） */
export function commandOf(input: unknown): string | null {
  if (typeof input !== 'object' || input === null) return null;
  for (const key of ['command', 'cmd', 'CommandLine', 'commandLine', 'code']) {
    const v = (input as Record<string, unknown>)[key];
    if (typeof v === 'string' && v !== '') return v;
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.join(' ');
  }
  return null;
}

/** 許可を聞く文：何をするかと、中身（コマンドの全文・場所・入力。省かない） */
export function requestText(call: ToolCall): { readonly text: string; readonly detail: string | null } {
  const command = commandOf(call.input);
  // コマンドのほかの欄（実行する場所・制限を外す指定など）も見せる
  if (command !== null)
    return { text: 'コマンドを実行します', detail: visible(`${command}\n\n${JSON.stringify(call.input, null, 1)}`) };
  const what = call.paths.some(isSecretPath)
    ? '秘密らしいファイルを読みます'
    : call.kind === 'fetch' || (call.kind === 'search' && !LOCAL_SEARCH.has(call.name.toLowerCase()))
      ? '外のページを見る・検索します'
      : call.kind === 'read' || call.kind === 'search'
        ? 'プロジェクトの外など、確認の要る場所を読みます'
        : '道具を使います';
  const detail = [
    call.title || call.name,
    ...call.paths,
    ...(isEmpty(call.input) ? [] : [JSON.stringify(call.input, null, 1)]),
  ].join('\n');
  return { text: what, detail: detail === '' ? null : visible(detail) };
}

/** rikai の道具の言い方（画面の「していること」） */
const RIKAI_STEPS: Readonly<Record<string, string>> = {
  guide: '手順を読む',
  status: 'トピックの状態を見る',
  page: '資料を読む',
  feedback: 'コメントを読む',
  new: '資料を作る',
  apply: '返信・資料の直しを書く',
  add_asset: '画像を取り込む',
};

const RIKAI_TOOL = new RegExp(`rikai_(${Object.keys(RIKAI_STEPS).join('|')})\\b`, 'u');

/** 題・名前の全体が rikai の道具の名前（mcp__rikai__rikai_show・mcp.rikai.rikai_show・rikai_rikai_apply など） */
const RIKAI_NAME = new RegExp(`^(?:mcp[._]+)?(?:rikai[._]+)*${RIKAI_TOOL.source}$`, 'u');

/**
 * rikai のどの道具か（rikai_apply など。rikai の道具でなければ null）。見せ方のためだけで、許可には使わない。
 * 許可の見分け方（isRikai）が認めたものは入力の中の名前も見る。ほかは、題・名前の全体が道具の名前のときだけ
 * （コマンド・探す言葉・道具の説明のファイルの中に、名前があるだけのものを混ぜない）
 */
export function rikaiToolOf(call: ToolCall, isRikai: boolean): string | null {
  const names = [call.name, call.title];
  const hit = isRikai
    ? RIKAI_TOOL.exec([...names, isEmpty(call.input) ? '' : JSON.stringify(call.input)].join(' '))
    : names.map((n) => RIKAI_NAME.exec(n)).find((m) => m !== null);
  return hit?.[1] === undefined ? null : `rikai_${hit[1]}`;
}

/** rikai の道具の、中身の分かる前の言い方 */
export const rikaiStep = (tool: string): string => RIKAI_STEPS[tool.slice('rikai_'.length)] ?? tool;

/** ほかの道具の 1 行（エージェントの題） */
export function stepText(call: ToolCall): string {
  // 題が道具の名前だけなら、動かすコマンドを。コード（OpenCode の execute）は長いので、開いて見る
  const named = !/\s/u.test(call.title.trim());
  const code = typeof call.input === 'object' && call.input !== null && 'code' in call.input;
  const said = !named ? call.title : code ? 'コードを実行' : (commandOf(call.input) ?? (call.title || call.name));
  const text = visible(said || '道具を使う').replace(/\s+/gu, ' ');
  return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

const optionsSchema = z.array(z.object({ optionId: z.string(), kind: z.string() }));

/** 確認への答え（ACP の形）。「いつも許可」は選ばない。合う選択肢が無ければ取りやめ */
export function outcomeOf(allow: boolean, options: unknown): unknown {
  const parsed = optionsSchema.safeParse(options);
  const kind = allow ? 'allow_once' : 'reject_once';
  const option = parsed.success ? parsed.data.find((o) => o.kind === kind) : undefined;
  return option
    ? { outcome: { outcome: 'selected', optionId: option.optionId } }
    : { outcome: { outcome: 'cancelled' } };
}
