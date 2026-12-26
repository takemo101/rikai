// CLI の引数とプロジェクトのルート。
import cp from 'node:child_process';
import path from 'node:path';
import { HttpError } from '../server/util';

/** poll・watch の、待つ最長の秒数の既定（12 時間） */
export const WAIT_TIMEOUT_SEC = 43200;

/** 第 1 引数のトピック名が要るコマンド。`status` は、省くと全トピック・`open` は、省くと画面だけ・`watch` は、自分の形で断る（`cli/watch.ts`） */
export const TOPIC_COMMANDS: ReadonlySet<string> = new Set(['new', 'poll', 'pull', 'apply', 'progress']);

/** トピック名の省略を断る（`checkSlug` は、省略を想定しないので、「…: undefined」の文言になる）。形の検査は、そのあとの `checkSlug` */
export function requireTopic(cmd: string, slug: string | undefined): void {
  if (!slug) throw new HttpError(400, `トピック名を指定してください（例：rikai ${cmd} <topic>）`);
}

export interface Flags {
  [name: string]: string | boolean | undefined;
}

export interface ParsedArgs {
  pos: string[];
  flags: Flags;
}

/** 値を取らないオプション（`--名前` だけ）。それ以外の `--名前` は、次の引数を値として取る（次が `--名前` なら、値なし） */
const BOOLEAN_FLAGS = new Set(['no-open', 'view', 'html', 'flow', 'board', 'help', 'version']);
/** 短い形（値を取らない）：`-h` ＝ `--help`・`-v` ＝ `--version` */
const SHORT_FLAGS: Record<string, string> = { '-h': 'help', '-v': 'version' };

export function parseArgs(argv: string[]): ParsedArgs {
  const pos: string[] = [];
  const flags: Flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    const short = SHORT_FLAGS[a];
    if (short) flags[short] = true;
    else if (a.startsWith('--')) {
      const k = a.slice(2);
      if (BOOLEAN_FLAGS.has(k)) flags[k] = true;
      // 値を取る名前の直後が、別の `--名前` なら、そのオプションを値として飲み込まない（値なし：`undefined`。末尾の値なしと同じ）。`--title --html` の `--html` は、オプションのまま
      else flags[k] = argv[i + 1]?.startsWith('--') ? undefined : argv[++i];
    } else pos.push(a);
  }
  return { pos, flags };
}

/**
 * poll の `--timeout <秒>`：0 より大きい数。0・数でない値・値なしは、エラーにせず、既定（12 時間）に戻る。**負の値は、400**（既定に戻すと、12 時間待ってしまう）。
 * `watch` は、0・数でない値・値なしも拒む（`cli/watch.ts` の `timeoutSec`）。意図した差：poll は、昔からの寛容な入力
 */
export function pollTimeoutSec(flags: Flags): number {
  const n = Number(flags.timeout);
  if (n < 0) throw new HttpError(400, `--timeout に、負の値は指定できません（例: --timeout 600）: ${flags.timeout}`);
  return n || WAIT_TIMEOUT_SEC;
}

export function projectRoot(flags: Flags): string {
  if (typeof flags.root === 'string' && flags.root) return path.resolve(flags.root);
  try {
    return cp
      .execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: process.cwd(),
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      .toString()
      .trim();
  } catch {
    return process.cwd();
  }
}
