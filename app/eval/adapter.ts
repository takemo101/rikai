// SKILL.md の eval：AI を呼ぶアダプタ。プロンプトを標準入力へ渡し、標準出力の文字を、応答として受け取る（コマンドを差し替えられる）。
// 既定は、Claude Code の `claude -p`（ツールなし・設定の巻き込みなし）。**呼ぶたびに、費用がかかる**：自動では流さない（手動だけ）。
import cp from 'node:child_process';
import type { EvalCase } from './types';

export interface AdapterContext {
  /** 使い捨ての作業ディレクトリ（/tmp。作り物のプロジェクト） */
  cwd: string;
  timeoutMs: number;
  case: EvalCase;
}

export interface Adapter {
  name: string;
  run(prompt: string, ctx: AdapterContext): Promise<string>;
}

/**
 * 既定のコマンド：`claude -p`。プロンプトは、標準入力で渡す。
 * `--tools ""`（組み込みのツールなし）・`--no-session-persistence`（セッションを残さない）・`--disable-slash-commands`（利用者のスキルを使わない）・
 * `--strict-mcp-config`（MCP を足さない）。`--model` は、指定したときだけ足す
 */
export const DEFAULT_COMMAND: readonly string[] = [
  'claude',
  '-p',
  '--tools',
  '',
  '--no-session-persistence',
  '--disable-slash-commands',
  '--strict-mcp-config',
  '--output-format',
  'text',
];

/** `--cmd`・`RIKAI_EVAL_CMD` の読み方：`[` で始まれば JSON の配列、そうでなければ空白で分ける（シェルを通さない。引用符は使えない） */
export function parseCommand(text: string): string[] {
  const t = text.trim();
  if (t.startsWith('[')) {
    const v: unknown = JSON.parse(t);
    if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string'))
      throw new Error('コマンドの JSON は、空でない文字列の配列にしてください');
    return v as string[];
  }
  const words = t.split(/\s+/).filter(Boolean);
  if (!words.length) throw new Error('コマンドが空です');
  return words;
}

const TAIL = 2000;

export function commandAdapter(command: readonly string[], extra: readonly string[] = []): Adapter {
  const [bin, ...args] = [...command, ...extra];
  return {
    name: [bin, ...args].join(' '),
    run: (prompt, ctx) =>
      new Promise((resolve, reject) => {
        const child = cp.spawn(bin as string, args, { cwd: ctx.cwd, stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
        }, ctx.timeoutMs);
        child.stdout.setEncoding('utf8').on('data', (d: string) => {
          stdout += d;
        });
        child.stderr.setEncoding('utf8').on('data', (d: string) => {
          stderr += d;
        });
        child.on('error', (e) => {
          clearTimeout(timer);
          reject(new Error(`コマンドを起動できません（${bin}）: ${e.message}`));
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          if (timedOut) return reject(new Error(`時間切れ（${ctx.timeoutMs / 1000} 秒）`));
          if (code !== 0) return reject(new Error(`終了コード ${code}: ${stderr.slice(-TAIL).trim()}`));
          resolve(stdout);
        });
        child.stdin.on('error', () => {}); // 先に終わったコマンドへの書き込みの失敗は、終了コードで分かる
        child.stdin.end(prompt);
      }),
  };
}

/** AI を呼ばないアダプタ：ケースの「よい出力」を返す（`eval:dry`。取り出し・本物の apply・採点・集計の経路の確認用） */
export const goldenAdapter: Adapter = {
  name: 'golden（AI を呼ばない）',
  run: async (_prompt, ctx) => `\`\`\`json\n${JSON.stringify(ctx.case.golden.good, null, 2)}\n\`\`\``,
};
