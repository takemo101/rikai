// SKILL.md の eval：1 つのケースを、アダプタで 1 回流して採点する（runCase）。固定の出力でケース・採点を確かめる（checkGoldens）。
import type { Adapter } from './adapter';
import { buildFixture } from './fixture';
import { buildPrompt } from './prompt';
import { extractPayload, scoreRun } from './score';
import type { EvalCase, Score } from './types';

/** 1 回の結果。AI を呼べなかった（起動の失敗・時間切れ・終了コード）ときは、score がなく、error がある */
export interface RunRecord {
  score: Score | null;
  /** AI の出力（作り物の入力への応答。結果のファイルに残す） */
  raw: string;
  error?: string;
}

export async function runCase(c: EvalCase, adapter: Adapter, timeoutMs: number): Promise<RunRecord> {
  const fx = buildFixture(c);
  try {
    let raw: string;
    try {
      raw = await adapter.run(buildPrompt(c, fx), { cwd: fx.dir, timeoutMs, case: c });
    } catch (e) {
      return { score: null, raw: '', error: (e as Error).message };
    }
    const ex = extractPayload(raw);
    return { score: scoreRun(fx.spec, ex, ex.ok ? fx.apply(ex.payload) : null), raw };
  } finally {
    fx.dispose();
  }
}

/** AI が書くはずの形（json のコードブロック）にして、取り出しから採点まで、本物の経路で採点する */
function scoreGolden(c: EvalCase, payload: unknown): Score {
  const fx = buildFixture(c);
  try {
    const ex = extractPayload(`\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``);
    return scoreRun(fx.spec, ex, ex.ok ? fx.apply(ex.payload) : null);
  } finally {
    fx.dispose();
  }
}

/** ケースの固定の出力が、採点の期待どおりか確かめる。外れたものの説明を返す（空なら、壊れていない） */
export function checkGoldens(c: EvalCase): string[] {
  const problems: string[] = [];
  const good = scoreGolden(c, c.golden.good);
  const notFull = Object.entries(good.axes).filter(([, s]) => s !== null && s !== 1);
  if (notFull.length)
    problems.push(
      `${c.id}: よい出力が満点にならない: ${notFull.map(([a]) => a).join('・')}（${good.notes.join(' / ')}）`,
    );
  for (const b of c.golden.bad) {
    const s = scoreGolden(c, b.payload);
    const hit = s.axes[b.breaks];
    if (hit === null || hit >= 1)
      problems.push(`${c.id}: 悪い出力「${b.name}」で、${b.breaks} の軸が落ちない（${hit}）`);
    if (s.total >= 1) problems.push(`${c.id}: 悪い出力「${b.name}」が、満点になる`);
  }
  return problems;
}
