// SKILL.md の eval の入口。`pnpm run eval:dry`（AI を呼ばない）・`pnpm run eval`（AI を呼ぶ。**費用がかかる。手動だけ**）。使い方は README.md。
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { type Adapter, commandAdapter, DEFAULT_COMMAND, goldenAdapter, parseCommand } from './adapter';
import { CASES } from './cases';
import { buildFixture } from './fixture';
import { buildPrompt } from './prompt';
import { checkGoldens, type RunRecord, runCase } from './runner';
import { summarize } from './score';
import { AXES, type EvalCase } from './types';

const HERE = path.dirname(new URL(import.meta.url).pathname);

// pnpm は、スクリプト名のあとの `--` を、そのまま渡すことがある
const args = process.argv.slice(2).filter((a, i) => !(a === '--' && i === 0));
const { values: opt } = parseArgs({
  args,
  options: {
    dry: { type: 'boolean', default: false },
    runs: { type: 'string', default: '3' },
    case: { type: 'string', multiple: true },
    cmd: { type: 'string' },
    model: { type: 'string' },
    timeout: { type: 'string', default: '300' },
    out: { type: 'string' },
    'print-prompt': { type: 'string' },
    help: { type: 'boolean', default: false },
  },
  strict: true,
});

const USAGE = `使い方:
  pnpm run eval:dry                      AI を呼ばない。ケースの形・採点の関数の検査（CI に載せてよい）
  pnpm run eval [options]             AI を呼ぶ（費用がかかる。手動だけ）
    --runs <N>        同じケースを回す回数（既定 3）
    --case <id>       このケースだけ（複数指定できる）
    --cmd <command>   AI を呼ぶコマンド（既定: claude -p …）。環境変数 RIKAI_EVAL_CMD でも指定できる
    --model <name>    既定のコマンドの --model
    --timeout <sec>   1 回の上限（既定 300）
    --out <file>      結果の JSON の場所（既定: app/eval/out/）
  pnpm run eval --print-prompt <id>   そのケースで AI に渡す文章を出す（AI は呼ばない）`;

function positive(name: string, v: string | undefined): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} は、1 以上の整数にしてください: ${v}`);
  return n;
}

function pick(): EvalCase[] {
  const ids = opt.case;
  if (!ids) return [...CASES];
  const unknown = ids.filter((id) => !CASES.some((c) => c.id === id));
  if (unknown.length)
    throw new Error(`ケースがありません: ${unknown.join('・')}（${CASES.map((c) => c.id).join('・')}）`);
  return CASES.filter((c) => ids.includes(c.id));
}

const pct = (x: number | null): string => (x === null ? '  -' : `${Math.round(x * 100)}`.padStart(3));

function table(
  rows: { id: string; fullPass: number; axes: (number | null)[]; runs: number; errors: number }[],
): string {
  const head = `${'case'.padEnd(16)} ${'満点'.padStart(4)} ${AXES.map((a) => a.padStart(9)).join('')}  runs`;
  const lines = rows.map(
    (r) =>
      `${r.id.padEnd(16)} ${pct(r.fullPass).padStart(4)} ${r.axes.map((x) => pct(x).padStart(9)).join('')}  ${r.runs}${r.errors ? `（失敗 ${r.errors}）` : ''}`,
  );
  return [head, ...lines].join('\n');
}

async function main(): Promise<number> {
  if (opt.help) {
    console.log(USAGE);
    return 0;
  }
  if (opt['print-prompt']) {
    const c = CASES.find((x) => x.id === opt['print-prompt']);
    if (!c) throw new Error(`ケースがありません: ${opt['print-prompt']}`);
    const fx = buildFixture(c);
    try {
      console.log(buildPrompt(c, fx));
    } finally {
      fx.dispose();
    }
    return 0;
  }
  const cases = pick();

  if (opt.dry) {
    const ids = new Set(CASES.map((c) => c.id));
    const problems: string[] = ids.size === CASES.length ? [] : ['ケースの id が重複している'];
    for (const c of cases) problems.push(...checkGoldens(c));
    // 取り出し・本物の apply・採点・集計の経路を、AI の代わりに「よい出力」を返すアダプタで、1 周する
    const rows = [];
    for (const c of cases) {
      const rec = await runCase(c, goldenAdapter, 10_000);
      const s = rec.score ? summarize([rec.score]) : null;
      if (s?.fullPass !== 1)
        problems.push(
          `${c.id}: golden アダプタの 1 周が満点にならない（${rec.error ?? rec.score?.notes.join(' / ')}）`,
        );
      rows.push({
        id: c.id,
        fullPass: s?.fullPass ?? 0,
        axes: AXES.map((a) => s?.axisRates[a] ?? null),
        runs: 1,
        errors: rec.error ? 1 : 0,
      });
    }
    console.log(table(rows));
    console.log(
      problems.length
        ? `\n失敗:\n${problems.map((p) => `- ${p}`).join('\n')}`
        : `\nOK（${cases.length} ケース。AI は呼んでいない）`,
    );
    return problems.length ? 1 : 0;
  }

  const runs = positive('runs', opt.runs);
  const timeoutMs = positive('timeout', opt.timeout) * 1000;
  const custom = opt.cmd ?? process.env.RIKAI_EVAL_CMD;
  const adapter: Adapter = custom
    ? commandAdapter(parseCommand(custom))
    : commandAdapter(DEFAULT_COMMAND, opt.model ? ['--model', opt.model] : []);
  console.log(
    `アダプタ: ${adapter.name}\n${cases.length} ケース × ${runs} 回 = ${cases.length * runs} 回、AI を呼びます（費用がかかります）\n`,
  );

  const result = [];
  let errors = 0;
  for (const c of cases) {
    const records: RunRecord[] = [];
    for (let i = 0; i < runs; i++) {
      const rec = await runCase(c, adapter, timeoutMs);
      records.push(rec);
      if (rec.error) errors += 1;
      process.stdout.write(rec.error ? 'x' : '.');
    }
    process.stdout.write(`  ${c.id}\n`);
    result.push({ c, records, summary: summarize(records.flatMap((r) => (r.score ? [r.score] : []))) });
  }

  console.log(
    `\n${table(result.map(({ c, records, summary }) => ({ id: c.id, fullPass: summary.fullPass, axes: AXES.map((a) => summary.axisRates[a]), runs: summary.runs, errors: records.filter((r) => r.error).length })))}`,
  );
  const failures = result.flatMap(({ c, records }) =>
    records.flatMap((r, i) => (r.error ? [`${c.id} #${i + 1}: ${r.error}`] : [])),
  );
  if (failures.length) console.log(`\nAI を呼べなかった回:\n${failures.map((f) => `- ${f}`).join('\n')}`);

  const file = opt.out ?? path.join(HERE, 'out', `eval-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `${JSON.stringify(
      {
        startedAt: new Date().toISOString(),
        adapter: adapter.name,
        runsPerCase: runs,
        overall: summarize(result.flatMap(({ records }) => records.flatMap((r) => (r.score ? [r.score] : [])))),
        cases: result.map(({ c, records, summary }) => ({ id: c.id, title: c.title, summary, runs: records })),
      },
      null,
      2,
    )}\n`,
  );
  console.log(`\n結果: ${file}`);
  return errors ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
