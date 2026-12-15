// SKILL.md の eval：フローのページの採点（eval/flow.ts・score.ts の flow の軸。AI を呼ばない）。
// 良い見本（references/flow.md の例：実際に `new --flow`・`apply` へ流したもの）は通り、悪い見本は、規則ごとに、その理由で落ちること。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'vitest';
import {
  type ChildPage,
  FLOW_GUIDE_MAX,
  FLOW_GUIDE_MIN,
  flowChecks,
  flowIdChecks,
  flowPageChecks,
  looksLikeFlowJson,
  parseFlow,
  savedFlow,
} from '../../eval/flow';
import { type Applied, type ScoreSpec, scoreRun } from '../../eval/score';
import type { Expect } from '../../eval/types';
import type { ApplyResult } from '../../src/server/apply';
import { type Flow, serializeFlow } from '../../src/shared/flow';

/** 作り物のフロー（経費の申請：9 枚。`references/flow.md` の `new` の例と同じ形）。規約どおり：`decision` の線にすべて `label`・終わりが 2 つ・戻り線 */
const EXPENSE: Flow = {
  direction: 'TB',
  cards: [
    { id: 'apply', kind: 'start', title: '申請する', summary: '申請者が、金額と理由を入力する', tag: '申請者' },
    { id: 'receipt', kind: 'step', title: '領収書を添付する', tag: '申請者' },
    { id: 'check', kind: 'decision', title: '金額は 5 万円以上？' },
    { id: 'boss', kind: 'step', title: '上長が承認する', summary: '3 営業日以内に判断する', tag: '上長' },
    { id: 'verdict', kind: 'decision', title: '承認された？' },
    { id: 'accounting', kind: 'step', title: '経理が内容を確認する', tag: '経理' },
    { id: 'pay', kind: 'end', title: '支払う', tone: 'good' },
    { id: 'reject', kind: 'end', title: '差し戻す', tone: 'bad' },
    { id: 'notify', kind: 'step', title: '申請者に通知する' },
  ],
  edges: [
    { from: 'apply', to: 'receipt' },
    { from: 'receipt', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい', condition: 'amount >= 50000' },
    { from: 'check', to: 'accounting', label: 'いいえ' },
    { from: 'boss', to: 'verdict' },
    { from: 'verdict', to: 'accounting', label: '承認' },
    { from: 'verdict', to: 'reject', label: '却下' },
    { from: 'accounting', to: 'pay' },
    { from: 'reject', to: 'notify' },
    { id: 'retry', from: 'notify', to: 'apply', label: '再申請' },
  ],
};

const REFS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'skills',
  'rikai',
  'references',
);

const edit = (fn: (f: Flow) => void): Flow => {
  const f = structuredClone(EXPENSE);
  fn(f);
  return f;
};
const failed = (checks: [boolean, string][]): string[] => checks.filter(([ok]) => !ok).map(([, n]) => n);

describe('flowChecks：悪い見本は、規則ごとに、その理由で落ちる', () => {
  test('よい見本（9 枚・判断の線すべてに label・終わりがある）は、落ちない', () => {
    assert.deepEqual(failed(flowChecks(EXPENSE)), []);
  });

  test('references/flow.md の `new` の例は、規約の検査に通る（自分で、規約を守っている）', () => {
    const md = fs.readFileSync(path.join(REFS, 'flow.md'), 'utf8');
    const body = /<<'JSON'\n([\s\S]*?)\nJSON\n```/.exec(md)?.[1];
    assert.ok(body, 'flow.md に、new の例がない');
    const flow = parseFlow(JSON.parse(body));
    assert.ok(flow);
    assert.equal(flow.cards.length, 9);
    assert.deepEqual(failed(flowChecks(flow)), []);
  });

  const cases: [string, Flow, RegExp][] = [
    [
      'カードが少なすぎる',
      edit((f) => {
        f.cards = f.cards.slice(0, FLOW_GUIDE_MIN - 1);
        f.edges = f.edges.filter((e) => f.cards.some((c) => c.id === e.from) && f.cards.some((c) => c.id === e.to));
      }),
      /目安/,
    ],
    [
      'カードが多すぎる',
      edit((f) => {
        for (let i = 0; i <= FLOW_GUIDE_MAX; i++) {
          f.cards.push({ id: `x${i}`, kind: 'step', title: `手順 ${i}` });
          f.edges.push({ from: 'notify', to: `x${i}` });
        }
      }),
      /目安/,
    ],
    [
      '孤立したカード',
      edit((f) => {
        f.cards.push({ id: 'memo', kind: 'step', title: '補足' });
      }),
      /つながらないカードがある（memo）/,
    ],
    [
      '判断の線に label がない',
      edit((f) => {
        f.edges = f.edges.map((e) => (e.from === 'check' && e.to === 'boss' ? { from: e.from, to: e.to } : e));
      }),
      /label.*（check>boss）/,
    ],
    [
      '判断から出る線が 1 本',
      edit((f) => {
        f.edges = f.edges.filter((e) => !(e.from === 'verdict' && e.to === 'reject'));
      }),
      /1 本以下（verdict）/,
    ],
    [
      '終わりがない',
      edit((f) => {
        for (const c of f.cards) if (c.kind === 'end') c.kind = 'step';
      }),
      /終わり/,
    ],
  ];
  for (const [name, flow, expected] of cases)
    test(name, () => {
      const bad = failed(flowChecks(flow));
      assert.ok(
        bad.some((n) => expected.test(n)),
        `${name}: ${bad.join(' / ')}`,
      );
    });

  test('線の id は、導く ID で報告する（同じ組の 2 本目は `#2`）', () => {
    const flow = edit((f) => {
      f.edges.push({ from: 'check', to: 'boss' }); // 同じ組の 2 本目（label なし）
    });
    assert.ok(failed(flowChecks(flow)).some((n) => n.includes('check>boss#2')));
  });
});

describe('flowIdChecks：版を直したとき、コメントのあったカード・線の id が残っている', () => {
  const commented = { cards: ['check'], edges: ['verdict>reject'] };
  const bad = (after: Flow, c = commented): string[] => failed(flowIdChecks(EXPENSE, after, c));
  const rename = (f: Flow, from: string, to: string): void => {
    for (const c of f.cards) if (c.id === from) c.id = to;
    for (const e of f.edges) {
      if (e.from === from) e.from = to;
      if (e.to === from) e.to = to;
    }
  };

  test('そのままなら通る。カードを足す・題を変える・線の label を直す・順序を変えるのは、通る', () => {
    assert.deepEqual(bad(EXPENSE), []);
    const changed = edit((f) => {
      f.cards.push({ id: 'extra', kind: 'step', title: '足した' });
      f.edges.push({ from: 'notify', to: 'extra' });
      for (const c of f.cards) if (c.id === 'check') c.title = '金額は 10 万円以上？';
      f.edges = f.edges.map((e) => (e.to === 'reject' ? { ...e, label: '差し戻し' } : e)).reverse();
      f.cards.reverse();
    });
    assert.deepEqual(bad(changed), []);
  });

  test('コメントのあったカードの id を変える・消すと、落ちる', () => {
    assert.ok(bad(edit((f) => rename(f, 'check', 'amount'))).some((n) => /コメントのあったカード/.test(n)));
  });

  test('コメントのあった線の端点を変えると（導く ID が変わる）、落ちる。最初から書いた id なら、つなぎ替えても保たれて、通る', () => {
    const moved = edit((f) => {
      f.edges = f.edges.map((e) => (e.from === 'verdict' && e.to === 'reject' ? { ...e, to: 'notify' } : e));
    });
    assert.ok(bad(moved).some((n) => /コメントのあった線/.test(n)));
    const named = (to: string): Flow =>
      edit((f) => {
        f.edges = f.edges.map((e) => (e.from === 'verdict' && e.to === 'reject' ? { ...e, id: 'refuse', to } : e));
      });
    assert.deepEqual(failed(flowIdChecks(named('reject'), named('notify'), { cards: [], edges: ['refuse'] })), []);
  });

  test('コメントのなかったカードの id も、変えると、落ちる（コメントのあったほうは、落ちない）', () => {
    const notes = bad(edit((f) => rename(f, 'pay', 'paid')));
    assert.ok(notes.some((n) => /コメントのなかったカードの id も.*（pay）/.test(n)));
    assert.ok(!notes.some((n) => /コメントのあった/.test(n)));
  });

  test('番号に振り直すと、全部が落ちる', () => {
    const notes = bad(
      edit((f) => {
        for (const [i, c] of [...f.cards].entries()) rename(f, c.id, `c${i + 1}`);
      }),
    );
    assert.equal(notes.length, 3);
  });
});

describe('flowPageChecks：子ページ（Markdown のストーリーボード・parent・page）', () => {
  const withPage = (id: string, page: string): Flow =>
    edit((f) => {
      for (const c of f.cards) if (c.id === id) c.page = page;
    });
  const md = (id: string, parent = 'root'): ChildPage => ({ id, parent, markdown: true });
  const bad = (flow: Flow, created: ChildPage[], cards = ['boss']): string[] =>
    failed(flowPageChecks(flow, 'root', created, cards));

  test('頼まれたカードが、作った Markdown の子ページ（parent はフローのページ）を指せば、通る', () => {
    assert.deepEqual(bad(withPage('boss', 'story'), [md('story')]), []);
  });

  test('カードに page を付けない・別のページを指すと、落ちる', () => {
    assert.ok(bad(EXPENSE, [md('story')]).some((n) => /page で指していない（boss）/.test(n)));
    assert.ok(bad(withPage('boss', 'elsewhere'), [md('story')]).some((n) => /page で指していない/.test(n)));
  });

  test('parent が、フローのページでない・Markdown でない・どのカードからも開けないと、落ちる', () => {
    assert.ok(bad(withPage('boss', 'story'), [md('story', 'other')]).some((n) => /parent が/.test(n)));
    assert.ok(
      bad(withPage('boss', 'story'), [{ id: 'story', parent: 'root', markdown: false }]).some((n) =>
        /Markdown のストーリーボードでない/.test(n),
      ),
    );
    assert.ok(
      bad(withPage('boss', 'story'), [md('story'), md('memo')]).some((n) => /開けない子ページがある（memo）/.test(n)),
    );
  });

  test('子ページの親が、別の子ページなら、その子ページは、開けない子ページに数えない（フローの子ではない）', () => {
    const notes = bad(withPage('boss', 'story'), [md('story'), md('deep', 'story')]);
    assert.deepEqual(notes, []);
  });
});

describe('looksLikeFlowJson：Markdown の欄にフローの JSON を書いていないか', () => {
  test('cards を持つ JSON（コードブロックでも）は当たる。普通の文章・別の JSON は当たらない', () => {
    assert.equal(looksLikeFlowJson(serializeFlow(EXPENSE)), true);
    assert.equal(looksLikeFlowJson(`\`\`\`json\n${JSON.stringify(EXPENSE)}\n\`\`\``), true);
    assert.equal(looksLikeFlowJson('# 題\n\n本文です。'), false);
    assert.equal(looksLikeFlowJson('{"name": "x", "items": [1]}'), false);
  });
});

describe('parseFlow・savedFlow', () => {
  test('検査に通る入力は、検査済みの形になる。通らない・読めない入力は null', () => {
    assert.equal(parseFlow(EXPENSE)?.cards.length, 9);
    assert.equal(parseFlow({ cards: [] }), null);
    assert.equal(parseFlow('{}'), null);
    assert.equal(savedFlow(serializeFlow(EXPENSE))?.cards.length, 9);
    assert.equal(savedFlow('# Markdown'), null);
    assert.equal(savedFlow(undefined), null);
  });
});

describe('scoreRun：flow の軸', () => {
  const ok = (over: Partial<ApplyResult> = {}): Applied => ({
    ok: true,
    result: {
      ok: true,
      handledRounds: [1],
      newPages: [],
      revised: {},
      repliedThreads: ['t1'],
      newThreads: [],
      ...over,
    },
  });
  const spec = (flow: NonNullable<Expect['flow']>, extra: Partial<ScoreSpec> = {}): ScoreSpec => ({
    expect: { revision: 'optional', flow },
    requiredThreads: ['t1'],
    shownThreads: ['t1'],
    quotes: [],
    pages: {},
    ...extra,
  });
  const reply = { thread: 't1', body: 'フローにしました。' };
  const score = (s: ScoreSpec, payload: unknown, applied: Applied) =>
    scoreRun(s, { ok: true, payload, outside: '' }, applied);

  test('create：規約どおりのフローを作れば満点。作らない・規約違反・Markdown の欄に書くと、落ちる', () => {
    const made = ok({ newPages: ['f'] });
    const good = score(spec('create'), { replies: [reply], pages: [{ id: 'f', title: 'F', flow: EXPENSE }] }, made);
    assert.equal(good.axes.flow, 1);
    const none = score(spec('create'), { replies: [reply], pages: [{ id: 'f', title: 'F', markdown: '# F' }] }, made);
    assert.equal(none.axes.flow, 0.5);
    const asMd = score(
      spec('create'),
      { replies: [reply], pages: [{ id: 'f', title: 'F', markdown: JSON.stringify(EXPENSE, null, 2) }] },
      made,
    );
    assert.ok((asMd.axes.flow ?? 1) < 1);
    const alone = score(
      spec('create'),
      {
        replies: [reply],
        pages: [
          { id: 'f', title: 'F', flow: edit((f) => void f.cards.push({ id: 'memo', kind: 'step', title: '補足' })) },
        ],
      },
      made,
    );
    assert.ok((alone.axes.flow ?? 1) > 0 && (alone.axes.flow ?? 1) < 1);
    assert.ok(alone.notes.some((n) => n.includes('つながらないカード')));
  });

  test('revise：全文で直し、コメントのあったカード・線の id を保てば満点。変えると、落ちる', () => {
    const s = spec('revise', {
      pages: { root: serializeFlow(EXPENSE) },
      commentedFlow: { cards: ['check'], edges: ['verdict>reject'] },
    });
    const revised = ok({ revised: { root: 2 } });
    assert.equal(score(s, { replies: [reply], revisions: [{ page: 'root', flow: EXPENSE }] }, revised).axes.flow, 1);
    const renamed = edit((f) => {
      for (const c of f.cards) if (c.id === 'check') c.id = 'amount';
      for (const e of f.edges) {
        if (e.from === 'check') e.from = 'amount';
        if (e.to === 'check') e.to = 'amount';
      }
    });
    const changed = score(s, { replies: [reply], revisions: [{ page: 'root', flow: renamed }] }, revised);
    assert.ok((changed.axes.flow ?? 1) < 1);
    assert.ok(changed.notes.some((n) => n.includes('コメントのあったカードの id')));
    const none = score(s, { replies: [reply] }, ok());
    assert.ok((none.axes.flow ?? 1) < 1);
    assert.ok(none.notes.some((n) => n.includes('revisions[].flow')));
  });

  test('revise：フローの全文の長さは、revision の軸で、元の 6 割を切っていても、落とさない（カードの id で見る）', () => {
    const s = spec('revise', { pages: { root: serializeFlow(EXPENSE) }, commentedFlow: { cards: [], edges: [] } });
    const small = edit((f) => {
      for (const c of f.cards) {
        delete c.summary;
        delete c.tag;
      }
      for (const e of f.edges) delete e.condition;
    });
    const r = score(s, { replies: [reply], revisions: [{ page: 'root', flow: small }] }, ok({ revised: { root: 2 } }));
    assert.equal(r.axes.revision, 1);
  });

  test('subpage：子ページ（Markdown・parent はフローのページ）を作り、カードの page で結べば満点', () => {
    const s = spec('subpage', {
      pages: { root: serializeFlow(EXPENSE) },
      commentedFlow: { cards: ['boss'], edges: [] },
    });
    const linked = edit((f) => {
      for (const c of f.cards) if (c.id === 'boss') c.page = 'story';
    });
    const child = { id: 'story', title: '承認画面', parent: 'root', markdown: '# 承認画面' };
    const applied = ok({ revised: { root: 2 }, newPages: ['story'] });
    assert.equal(
      score(s, { replies: [reply], revisions: [{ page: 'root', flow: linked }], pages: [child] }, applied).axes.flow,
      1,
    );
    assert.ok(
      (score(s, { replies: [reply], revisions: [{ page: 'root', flow: EXPENSE }], pages: [child] }, applied).axes
        .flow ?? 1) < 1,
      'カードに page を付けない',
    );
    // parent を省略しても、既定は root（フローのページ）
    const noParent = { id: 'story', title: '承認画面', markdown: '# 承認画面' };
    assert.equal(
      score(s, { replies: [reply], revisions: [{ page: 'root', flow: linked }], pages: [noParent] }, applied).axes.flow,
      1,
    );
  });

  test('none：文章中心の資料に、フローを作る・フローを指す質問を付けると、落ちる', () => {
    const s = spec('none');
    assert.equal(score(s, { replies: [reply] }, ok()).axes.flow, 1);
    const made = score(
      s,
      { replies: [reply], pages: [{ id: 'f', title: 'F', flow: EXPENSE }] },
      ok({ newPages: ['f'] }),
    );
    assert.equal(made.axes.flow, 0.5);
    const asked = score(
      s,
      { replies: [reply], threads: [{ page: 'root', body: '確認', anchor: { flow: { kind: 'card', id: 'check' } } }] },
      ok(),
    );
    assert.equal(asked.axes.flow, 0.5);
  });

  test('apply が通らなければ（座標を書いた）、総合点は 0・flow の軸も 0', () => {
    const r = scoreRun(
      spec('create'),
      { ok: true, payload: { replies: [reply] }, outside: '' },
      { ok: false, errors: ['flow.cards[0].x は使えません'] },
    );
    assert.equal(r.total, 0);
    assert.equal(r.axes.flow, 0);
  });

  test('当てはまらない（expect.flow がない）ケースでは、軸は null', () => {
    const r = scoreRun(
      { expect: { revision: 'optional' }, requiredThreads: ['t1'], shownThreads: ['t1'], quotes: [], pages: {} },
      { ok: true, payload: { replies: [reply] }, outside: '' },
      ok(),
    );
    assert.equal(r.axes.flow, null);
  });
});
