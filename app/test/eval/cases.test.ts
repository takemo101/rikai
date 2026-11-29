// SKILL.md の eval のケース：作り物の資料から、本物の actions・agent で、AI が受け取る出力を組み立てられること。
// 各ケースの固定の出力（よい・悪い）が、本物の cmdApply を通して、期待どおりに採点されること（AI は呼ばない）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'vitest';
import { CASES } from '../../eval/cases';
import { buildFixture } from '../../eval/fixture';
import { buildPrompt } from '../../eval/prompt';
import { checkGoldens } from '../../eval/runner';

describe('ケース', () => {
  test('少なくとも 8 つ。id は重複しない', () => {
    assert.ok(CASES.length >= 8);
    assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  });

  for (const c of CASES)
    test(`${c.id}：固定のよい出力は満点・悪い出力は、その軸が落ちる`, () => {
      assert.deepEqual(checkGoldens(c), []);
    });

  test('未処理の round が複数のケースは、status に 2 つ出て、feedback はいちばん古い round だけ', () => {
    const c = CASES.find((x) => x.id === 'rounds');
    assert.ok(c);
    const fx = buildFixture(c);
    try {
      const status = JSON.parse(fx.statusJson) as { pendingRounds: number[] }[];
      assert.deepEqual(status[0]?.pendingRounds, [1, 2]);
      assert.equal(fx.feedback.round, 1);
      assert.deepEqual(fx.spec.shownThreads, ['t1']);
    } finally {
      fx.dispose();
    }
  });

  test('作り物のプロジェクトは /tmp の使い捨てで、dispose で消える。AI に渡す文章に、ケースの題・id が入らない', () => {
    for (const c of CASES) {
      const fx = buildFixture(c);
      try {
        const prompt = buildPrompt(c, fx);
        assert.match(fx.dir, /^\/tmp\/rikai-eval-/);
        assert.ok(!prompt.includes(c.title), `${c.id}: 題が、文章に入っている`);
        assert.ok(!prompt.includes(`"${c.id}"`), `${c.id}: id が、文章に入っている`);
      } finally {
        fx.dispose();
      }
      assert.equal(fs.existsSync(fx.dir), false);
    }
  });

  test('frameMeta・範囲のコメントは、本物の検査を通って、AI が受け取る出力に入る', () => {
    const c = CASES.find((x) => x.id === 'frame-range');
    assert.ok(c);
    const fx = buildFixture(c);
    try {
      const [range, app] = fx.feedback.items;
      assert.ok(range?.anchor?.region, '範囲のコメントに region がない');
      assert.equal(app?.new[0]?.frameMeta?.pick?.tag, 'button');
      assert.equal(app?.new[0]?.frameMeta?.state, '{"count":3}');
    } finally {
      fx.dispose();
    }
  });
});
