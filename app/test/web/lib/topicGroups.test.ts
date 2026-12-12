import { expect, test } from 'vitest';
import {
  buildRows,
  buildSections,
  byTitle,
  foldQuery,
  GROUP_LIMIT,
  groupOf,
  matchesTitle,
  PAGES_LIMIT,
  pagesToShow,
  visibleOf,
} from '../../../src/web/layout/topicGroups';
import { parseHash } from '../../../src/web/lib/route';
import { DEFAULT_SIDE_FOLD } from '../../../src/web/lib/storage';
import { buildView } from '../../../src/web/lib/view';
import { meta, msg, summary, thread, topicState } from '../helpers';

test('グループ：終了→終了・あなたの番と未送信→あなたの番・そのほか（読めない形式も）→進行中。終了は、あなたの番より先', () => {
  expect(groupOf({ closed: true }, { kind: 'closed' })).toBe('closed');
  expect(groupOf({ closed: true }, { kind: 'your-turn' })).toBe('closed'); // 終了した印が先
  expect(groupOf({}, { kind: 'your-turn' })).toBe('yours');
  expect(groupOf({}, { kind: 'unsent' })).toBe('yours');
  for (const kind of ['waiting-ai', 'open', 'done', 'empty'] as const)
    expect(groupOf({}, { kind }), kind).toBe('active');
  expect(groupOf({ unsupported: true }, null)).toBe('active');
});

test('並び：題の順（数は数として）。同じ題は slug の順。サーバーの順には、頼らない', () => {
  const items = [
    { slug: 'c', title: '資料 10' },
    { slug: 'b', title: '資料 2' },
    { slug: 'a2', title: 'あ' },
    { slug: 'a1', title: 'あ' },
    { slug: 'z', title: 'API' },
  ];
  expect([...items].sort(byTitle).map((t) => t.slug)).toEqual(['z', 'a1', 'a2', 'b', 'c']);
  expect(
    [...items]
      .reverse()
      .sort(byTitle)
      .map((t) => t.slug),
  ).toEqual(['z', 'a1', 'a2', 'b', 'c']);
});

test('絞り込み：全角半角・大文字小文字・空白・記号を無視。空の入力は、すべて一致。題に無ければ、一致しない', () => {
  expect(foldQuery(' Ａｐｉ・設計 ')).toBe('api設計');
  expect(matchesTitle('API 設計の基本', foldQuery('api設計'))).toBe(true);
  expect(matchesTitle('API 設計の基本', foldQuery('ＡＰＩ 設計'))).toBe(true);
  expect(matchesTitle('決済の流れ', foldQuery('api'))).toBe(false);
  expect(matchesTitle('決済の流れ', foldQuery('  '))).toBe(true);
  expect(matchesTitle('決済の流れ', '')).toBe(true);
});

test('見せる行：先頭から上限まで＋いまのトピック（元の順）。隠れるのが 1 件だけなら、隠さない。開けば、すべて。畳み（上限 0）は、いまのトピックだけ', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ slug: `t${i}` }));
  const cur = (slug: string | null) => (t: { slug: string }) => t.slug === slug;
  let v = visibleOf(items, 6, false, cur(null));
  expect(v.shown.map((t) => t.slug)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
  expect(v.hidden).toBe(6);
  v = visibleOf(items, 6, false, cur('t9')); // いまのトピックは、上限の外でも、元の順のまま見える
  expect(v.shown.map((t) => t.slug)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5', 't9']);
  expect(v.hidden).toBe(5);
  expect(visibleOf(items, 6, true, cur(null))).toEqual({ shown: items, hidden: 0 });
  expect(visibleOf(items.slice(0, 7), 6, false, cur(null)).hidden).toBe(0); // 7 件：隠すのは 1 件だけ→隠さない
  expect(visibleOf(items.slice(0, 8), 6, false, cur(null)).hidden).toBe(2);
  expect(visibleOf(items, 0, false, cur('t3'))).toEqual({ shown: [{ slug: 't3' }], hidden: 11 });
  expect(visibleOf(items, 0, false, cur(null))).toEqual({ shown: [], hidden: 12 });
  expect(visibleOf(items.slice(0, 1), 0, false, cur(null)).hidden).toBe(1); // 畳みでは、1 件でも隠す（上限 0 は、畳みの印）
  expect(GROUP_LIMIT.yours).toBeGreaterThan(0);
});

test('ページの木：先頭の上限＋いまのページとその祖先（木を切らない）。開けば、すべて。隠れるのが 1 ページだけなら、すべて。循環しても止まる', () => {
  const parents: Record<string, string | null> = {
    a: null,
    a1: 'a',
    a1x: 'a1',
    a1y: 'a1',
    b: null,
    b1: 'b',
    b1x: 'b1',
    c: null,
    d: null,
    e: null,
  };
  const order = Object.keys(parents);
  const parentOf = (id: string) => parents[id] ?? null;
  const s = pagesToShow(order, parentOf, 'a', 4, false);
  expect([...s]).toEqual(['a', 'a1', 'a1x', 'a1y']);
  // 隠れた中にある、いまのページ：その祖先ごと、見える（親が隠れて、子だけが残らない）
  const deep = pagesToShow(order, parentOf, 'b1x', 4, false);
  expect([...deep].sort()).toEqual(['a', 'a1', 'a1x', 'a1y', 'b', 'b1', 'b1x']);
  expect(pagesToShow(order, parentOf, 'a', 4, true).size).toBe(order.length);
  expect(pagesToShow(order, parentOf, 'a', order.length - 1, false).size).toBe(order.length);
  const loop = pagesToShow(['x', 'y', 'z'], (id) => (id === 'x' ? 'y' : 'x'), 'x', 1, false);
  expect(loop.has('x')).toBe(true);
  expect(PAGES_LIMIT).toBe(8);
});

// ---- 行と区画（`TopicList` から出した、純粋な組み立て） ----

const noneSeen: ReadonlySet<string> = new Set();

test('buildRows：開いているトピックは、画面が持つ最新のスレッド・終了から決める（一覧の要約より優先）。ほかは要約だけ。題の順', () => {
  // 一覧の要約は「進行中・終了していない」と言うが、画面は、AI の新着返信と、終了を知っている
  const aiReply = thread({ messages: [msg({ id: 'q', author: 'user' }), msg({ id: 'r', author: 'ai' })] });
  const view = buildView(
    parseHash('#/a/root'),
    topicState({ meta: meta({ slug: 'a', closed: false }), threads: [aiReply] }),
  );
  const rows = buildRows([summary('b', { title: 'ビー' }), summary('a', { title: 'エー' })], 'a', view, noneSeen);
  expect(rows.map((r) => [r.t.slug, r.group])).toEqual([
    ['a', 'yours'],
    ['b', 'active'],
  ]);
  expect(rows[0]?.progress?.threads.total).toBe(1); // 要約の進み具合は null：画面のスレッドから数える
  expect(rows[1]?.progress).toBeNull();

  // 見た（`seen`）AI の返信は、あなたの番にしない
  const seen = new Set(['r']);
  expect(buildRows([summary('a')], 'a', view, seen)[0]?.group).toBe('active');

  // 開いているトピックが、画面で終了していれば、要約が終了していなくても、終了
  const closed = buildView(parseHash('#/a/root'), topicState({ meta: meta({ slug: 'a', closed: true }) }));
  expect(buildRows([summary('a')], 'a', closed, noneSeen)[0]).toMatchObject({ closed: true, group: 'closed' });
  // 読めない形式は、進行中・進み具合なし
  expect(buildRows([summary('x', { unsupported: true })], null, null, noneSeen)[0]).toMatchObject({
    turn: null,
    progress: null,
    group: 'active',
  });
});

const topics = (n: number, over: (i: number) => Record<string, unknown> = () => ({})) =>
  Array.from({ length: n }, (_, i) =>
    summary(`t${String(i).padStart(2, '0')}`, { title: `資料 ${i + 1}`, ...over(i) }),
  );

test('buildSections：グループごとに、見せる数だけ（いまのトピックは、いつも見せる）。終了は、開くまで、いまのトピックだけ。見出しは、2 つ以上のグループがあるときだけ', () => {
  const rows = buildRows(
    topics(12, (i) => (i >= 9 ? { closed: true } : {})),
    't07',
    null,
    noneSeen,
  );
  const { sections, flat, labelled } = buildSections(rows, DEFAULT_SIDE_FOLD, 't07', '');
  expect(flat).toBeNull();
  expect(labelled).toBe(true); // 進行中・終了
  const active = sections.find((x) => x.key === 'active');
  expect(active).toMatchObject({ total: 9, hidden: 2, expanded: false, open: true });
  expect(active?.shown.map((r) => r.t.slug)).toEqual(['t00', 't01', 't02', 't03', 't04', 't05', 't07']); // 6 件＋いまのトピック（元の順）
  const closed = sections.find((x) => x.key === 'closed');
  expect(closed).toMatchObject({ total: 3, hidden: 3, open: false });
  expect(closed?.shown).toEqual([]); // 畳んだ終了：いまのトピックがここになければ、何も見せない

  // 「ほか n 件」を開く・終了を開く
  const open = buildSections(rows, { ...DEFAULT_SIDE_FOLD, activeMore: true, closedOpen: true }, 't07', '').sections;
  expect(open.find((x) => x.key === 'active')?.hidden).toBe(0);
  expect(open.find((x) => x.key === 'closed')).toMatchObject({ open: true, hidden: 0, total: 3 });

  // グループが 1 つだけなら、見出しなし
  expect(buildSections(buildRows(topics(3), null, null, noneSeen), DEFAULT_SIDE_FOLD, null, '').labelled).toBe(false);
});

test('buildSections：絞り込み中は、グループを分けず、一致したものをすべて（グループの順）。区画は空', () => {
  const rows = buildRows(
    [
      summary('c', { title: '終わった資料', closed: true }),
      summary('a', { title: '資料 A' }),
      summary('b', { title: '別の物' }),
    ],
    null,
    null,
    noneSeen,
  );
  const r = buildSections(rows, DEFAULT_SIDE_FOLD, null, foldQuery('資料'));
  expect(r.sections).toEqual([]);
  expect(r.flat?.map((x) => x.t.slug)).toEqual(['a', 'c']);
  expect(buildSections(rows, DEFAULT_SIDE_FOLD, null, foldQuery('ない')).flat).toEqual([]);
});
