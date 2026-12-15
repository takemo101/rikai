// フロー（F77）の契約（`shared/flow.ts`）：検査（`normFlow`：敵意のある入力）・保存の形・線の ID・位置の探し直し（`locateFlow`）・版の突き合わせ（`diffFlows`）・理解の状態。題・文は、すべて作り物。
import { expect, test } from 'vitest';
import { SLUG_RE } from '../../src/server/store';
import {
  diffFlows,
  edgeIdOf,
  edgeIdsOf,
  FLOW_CARDS_MAX,
  FLOW_EDGES_MAX,
  FLOW_JSON_MAX,
  FLOW_PAGE_ID,
  type Flow,
  flowHas,
  flowRefOf,
  flowStatus,
  isEdgeRefId,
  locateFlow,
  normFlow,
  readFlow,
  serializeFlow,
} from '../../src/shared/flow';

const SAMPLE = {
  direction: 'TB',
  cards: [
    { id: 'apply', kind: 'start', title: '申請する', summary: '金額と理由を入力する', tag: '申請者' },
    { id: 'check', kind: 'decision', title: '金額は 5 万円以上？', page: 'check-rules' },
    { id: 'boss', title: '上長が承認する', tag: '上長', tone: 'info', page: 'boss-approval' },
    { id: 'pay', kind: 'end', title: '支払う', tone: 'good' },
    { id: 'reject', kind: 'end', title: '差し戻す', tone: 'bad' },
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'boss', label: 'はい', condition: 'amount >= 50000' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'boss', to: 'pay', label: '承認' },
    { from: 'boss', to: 'reject', label: '却下' },
    { id: 'retry', from: 'reject', to: 'apply', label: '再申請' },
  ],
};

const norm = (raw: unknown, opts?: { lenient?: boolean }): { flow: Flow | null; errs: string[] } => {
  const errs: string[] = [];
  const flow = normFlow(raw, 'flow', errs, opts);
  return { flow, errs };
};
const ok = (raw: unknown): Flow => {
  const { flow, errs } = norm(raw);
  expect(errs).toEqual([]);
  return flow as Flow;
};
const card = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `カード ${id}`, ...over });
const mini = (over: Record<string, unknown> = {}) => ({ cards: [card('a'), card('b')], edges: [], ...over });

// ---- 検査：正しい入力 ----

test('設計書の例（経費の申請）は通る。キーの順・既定（kind は step・tone は neutral を書かない・direction は TB）が決まった形になる', () => {
  const f = ok(SAMPLE);
  expect(f.direction).toBe('TB');
  expect(f.cards.map((c) => Object.keys(c))).toEqual([
    ['id', 'kind', 'title', 'summary', 'tag'],
    ['id', 'kind', 'title', 'page'],
    ['id', 'kind', 'title', 'tag', 'tone', 'page'],
    ['id', 'kind', 'title', 'tone'],
    ['id', 'kind', 'title', 'tone'],
  ]);
  expect(f.cards[2]?.kind).toBe('step');
  expect(f.edges.map((e) => Object.keys(e))).toEqual([
    ['from', 'to'],
    ['from', 'to', 'label', 'condition'],
    ['from', 'to', 'label'],
    ['from', 'to', 'label'],
    ['from', 'to', 'label'],
    ['id', 'from', 'to', 'label'],
  ]);
  expect(ok(mini()).direction).toBe('TB'); // 省略した向きは、上から下（縦に長い）
  expect(ok(mini({ cards: [card('a', { tone: 'neutral' })] })).cards[0]).not.toHaveProperty('tone');
});

test('検査は、新しいオブジェクトを返す（入力を保たない）。かけ直しても同じ（冪等）。入力の順を変えない', () => {
  const raw = structuredClone(SAMPLE);
  const f = ok(raw);
  expect(raw).toEqual(SAMPLE);
  expect(f.cards[0]).not.toBe(raw.cards[0]);
  expect(ok(f)).toEqual(f);
  expect(serializeFlow(ok(f))).toBe(serializeFlow(f));
  expect(f.cards.map((c) => c.id)).toEqual(['apply', 'check', 'boss', 'pay', 'reject']);
});

test('保存の形：2 字下げ・末尾の改行・読み直しても同じ。読むとき（readFlow）は、未知のキーを捨て、壊れていれば null', () => {
  const f = ok(SAMPLE);
  const text = serializeFlow(f);
  expect(text.endsWith('}\n')).toBe(true);
  expect(text.startsWith('{\n  "direction": "TB",\n  "cards": [\n    {\n      "id": "apply",\n')).toBe(true);
  expect(readFlow(text)).toEqual(f);
  const extra = JSON.stringify({ ...f, zzz: 1, cards: f.cards.map((c) => ({ ...c, x: 10, y: 20 })) });
  expect(readFlow(extra)).toEqual(f);
  expect(norm(JSON.parse(extra)).errs.length).toBeGreaterThan(0); // 書くときは断る
  expect(readFlow('{')).toBeNull();
  expect(readFlow('[]')).toBeNull();
  expect(readFlow(JSON.stringify({ cards: [] }))).toBeNull();
});

test('文字：空白（改行・タブ）は 1 つに整える。見えない・紛らわしい文字は、見える形にする。空の任意項目は、持たない', () => {
  const f = ok(
    mini({
      cards: [
        card('a', {
          title: '  申請\n\tする  ',
          summary: '   ',
          tag: null,
        }),
        card('b', { title: 'a\u200Bb\u202Ec', summary: '\u2800' }),
      ],
    }),
  );
  expect(f.cards[0]).toEqual({ id: 'a', kind: 'step', title: '申請 する' });
  expect(f.cards[1]?.title).toBe('a\\u200Bb\\u202Ec');
  expect(f.cards[1]?.summary).toBe('\\u2800'); // 空白に見える字は、空にならず、見える形で残る
  expect(serializeFlow(f)).not.toMatch(/[\u200B\u202E]/);
});

test('長さの上限は、コードポイントで数える（絵文字 1 字は 1 字・見える化した字も 1 字）。超えたら断る', () => {
  expect(norm(mini({ cards: [card('a', { title: '😀'.repeat(80) })] })).errs).toEqual([]);
  expect(norm(mini({ cards: [card('a', { title: '😀'.repeat(81) })] })).errs).toEqual([
    'flow.cards[0].title は 80 字まで',
  ]);
  expect(norm(mini({ cards: [card('a', { title: '\u200B'.repeat(80) })] })).errs).toEqual([]);
  const caps: Array<[string, string, number]> = [
    ['cards[0].summary', 'summary', 200],
    ['cards[0].tag', 'tag', 20],
  ];
  for (const [at, key, max] of caps) {
    expect(norm(mini({ cards: [card('a', { [key]: 'あ'.repeat(max) })] })).errs).toEqual([]);
    expect(norm(mini({ cards: [card('a', { [key]: 'あ'.repeat(max + 1) })] })).errs).toEqual([
      `flow.${at} は ${max} 字まで`,
    ]);
  }
  const edge = (e: Record<string, unknown>) => mini({ edges: [{ from: 'a', to: 'b', ...e }] });
  expect(norm(edge({ label: 'あ'.repeat(60), condition: 'あ'.repeat(120) })).errs).toEqual([]);
  expect(norm(edge({ label: 'あ'.repeat(61) })).errs).toEqual(['flow.edges[0].label は 60 字まで']);
  expect(norm(edge({ condition: 'あ'.repeat(121) })).errs).toEqual(['flow.edges[0].condition は 120 字まで']);
});

// ---- 検査：敵意のある入力 ----

test('flow がオブジェクトでない（文字列・配列・null・数）は断る。JSON を文字にしたものは、その旨を案内する', () => {
  expect(norm(JSON.stringify(SAMPLE)).errs).toEqual([
    'flow は JSON のオブジェクトで指定してください（JSON を文字にしたものは不可）',
  ]);
  for (const bad of [[], null, undefined, 1, true]) {
    expect(norm(bad)).toEqual({ flow: null, errs: ['flow は JSON のオブジェクトで指定してください'] });
  }
});

test('未知のキーは、書くときは断る（名前だけを出す）。近い名前を案内する。座標・大きさは、書けない', () => {
  const r = norm({
    foo: 1,
    cards: [card('a', { tittle: 'x', x: 1 }), card('b')],
    edges: [{ from: 'a', to: 'b', lable: 'x', Label: 'y', position: { x: 1 } }],
  });
  expect(r.flow).toBeNull();
  expect(r.errs).toEqual([
    'flow.foo は使えません（使えるキー：direction・cards・edges）',
    'flow.cards[0].tittle は使えません。`title` では？',
    'flow.cards[0].x は使えません（座標・大きさは書けません。rikai が自動で配置します）',
    'flow.edges[0].lable は使えません。`label` では？',
    'flow.edges[0].Label は使えません。`label` では？',
    'flow.edges[0].position は使えません（座標・大きさは書けません。rikai が自動で配置します）',
  ]);
});

test('__proto__・constructor・継承したキー：JSON の __proto__ は未知のキーとして断る。継承した値は読まない。カードの ID が constructor でも動く', () => {
  const evil = JSON.parse('{"__proto__": {"cards": []}, "cards": [{"id": "a", "title": "t"}]}');
  expect(norm(evil).errs).toEqual(['flow.__proto__ は使えません（使えるキー：direction・cards・edges）']);
  const inner = JSON.parse('{"cards": [{"id": "a", "title": "t", "__proto__": {"title": "x"}}]}');
  expect(norm(inner).errs).toEqual([
    'flow.cards[0].__proto__ は使えません（使えるキー：id・kind・title・summary・tag・tone・page）',
  ]);
  const inherited = Object.create({ cards: [card('a')], direction: 'TB' }) as object;
  expect(norm(inherited).errs).toEqual(['flow.cards が必要です']); // 継承した cards は、持っていない
  const f = ok({
    cards: [card('constructor'), card('toString'), card('hasOwnProperty')],
    edges: [
      { from: 'constructor', to: 'toString' },
      { from: 'toString', to: 'hasOwnProperty' },
    ],
  });
  expect(edgeIdsOf(f.edges)).toEqual(['constructor>toString', 'toString>hasOwnProperty']);
  expect(Object.getPrototypeOf(f)).toBe(Object.prototype);
  expect(({} as Record<string, unknown>).cards).toBeUndefined();
  expect(norm(mini({ edges: [{ from: 'a', to: 'constructor' }] })).errs).toEqual([
    'flow.edges[0].to が、存在しないカードを指しています',
  ]);
});

test('カード：id の形・重複・必須・種類・色調・page の形。誤りは、すべて集める', () => {
  const r = norm({
    cards: [
      { id: 'a', title: 't' },
      { id: 'a', title: 't' },
      { id: 'b>c', title: 't' },
      { id: '#x', title: 't' },
      { id: '_x', title: 't' },
      { id: 'a'.repeat(65), title: 't' },
      { title: 't' },
      { id: 'k', kind: 'branch', title: 't' },
      { id: 'o', tone: 'red', title: 't' },
      { id: 'p', title: 't', page: 'Bad Page' },
      { id: 'q' },
      { id: 'r', title: { a: 1 } },
      'card',
      null,
    ],
  });
  expect(r.flow).toBeNull();
  expect(r.errs).toEqual([
    'flow.cards[1].id が重複しています',
    'flow.cards[2].id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）',
    'flow.cards[3].id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）',
    'flow.cards[4].id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）',
    'flow.cards[5].id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）',
    'flow.cards[6].id が必要です',
    'flow.cards[7].kind は start / step / decision / end のどれか',
    'flow.cards[8].tone は neutral / info / good / warn / bad のどれか',
    'flow.cards[9].page は、ページの ID（英小文字・数字・ハイフンで 48 字まで）',
    'flow.cards[10].title が必要です',
    'flow.cards[11].title は文字列で指定してください',
    'flow.cards[12] はオブジェクトで指定してください',
    'flow.cards[13] はオブジェクトで指定してください',
  ]);
});

test('カードの数：1〜200。0 個・201 個・配列でない・ない、は断る。巨大な疎な配列は、回さずに断る', () => {
  expect(norm({ cards: [] }).errs).toEqual(['flow.cards は 1 個以上']);
  expect(norm({}).errs).toEqual(['flow.cards が必要です']);
  expect(norm({ cards: 'a' }).errs).toEqual(['flow.cards は配列で指定してください']);
  expect(norm({ cards: {} }).errs).toEqual(['flow.cards は配列で指定してください']);
  const many = (n: number) => Array.from({ length: n }, (_, i) => card(`c${i}`));
  expect(norm({ cards: many(FLOW_CARDS_MAX) }).errs).toEqual([]);
  expect(norm({ cards: many(FLOW_CARDS_MAX + 1) }).errs).toEqual([`flow.cards は ${FLOW_CARDS_MAX} 個まで`]);
  const t0 = performance.now();
  expect(norm({ cards: new Array(2 ** 31) }).errs).toEqual([`flow.cards は ${FLOW_CARDS_MAX} 個まで`]);
  expect(performance.now() - t0).toBeLessThan(200);
});

test('線：端点なし・存在しないカード・自己ループ・id の形と重複・数の上限。同じ組の複数の線・戻り線は許す', () => {
  const r = norm(
    mini({
      edges: [
        { from: 'a' },
        { to: 'a' },
        { from: 'a', to: 'zzz' },
        { from: 'a', to: 'a' },
        { id: 'e', from: 'a', to: 'b' },
        { id: 'e', from: 'b', to: 'a' },
        { id: 'x>y', from: 'a', to: 'b' },
        7,
        { from: 'a', to: 'b', label: ['x'] },
      ],
    }),
  );
  expect(r.errs).toEqual([
    'flow.edges[0].to が必要です',
    'flow.edges[1].from が必要です',
    'flow.edges[2].to が、存在しないカードを指しています',
    'flow.edges[3] は自己ループ（from と to が同じ）にできません',
    'flow.edges[6].id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）',
    'flow.edges[7] はオブジェクトで指定してください',
    'flow.edges[8].label は文字列で指定してください',
    'flow.edges[5].id が重複しています',
  ]);
  const edges = (n: number) => Array.from({ length: n }, () => ({ from: 'a', to: 'b' }));
  expect(norm(mini({ edges: edges(FLOW_EDGES_MAX) })).errs).toEqual([]);
  expect(norm(mini({ edges: edges(FLOW_EDGES_MAX + 1) })).errs).toEqual([`flow.edges は ${FLOW_EDGES_MAX} 個まで`]);
  expect(
    norm(
      mini({
        edges: [
          { from: 'zzz', to: 'a' },
          { from: 'a', to: 'zzz' },
        ],
      }),
    ).errs,
  ).toEqual([
    'flow.edges[0].from が、存在しないカードを指しています',
    'flow.edges[1].to が、存在しないカードを指しています',
  ]);
  expect(norm(mini({ edges: { from: 'a' } })).errs).toEqual(['flow.edges は配列で指定してください']);
  const f = ok(
    mini({
      edges: [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'b' },
        { from: 'b', to: 'a' },
      ],
    }),
  );
  expect(edgeIdsOf(f.edges)).toEqual(['a>b', 'a>b#2', 'b>a']);
  expect(ok({ cards: [card('a')] }).edges).toEqual([]);
});

test('direction：LR・TB だけ。ほかは断る', () => {
  expect(ok(mini({ direction: 'LR' })).direction).toBe('LR');
  expect(norm(mini({ direction: 'RL' })).errs).toEqual(['flow.direction は LR / TB のどれか']);
  expect(norm(mini({ direction: 1 })).errs).toEqual(['flow.direction は LR / TB のどれか']);
});

test('誤りの文言に、値（題・文）を入れない。未知のキーの名前は、見える形で、40 字までに切る', () => {
  const r = norm({
    cards: [
      {
        id: 'a',
        title: '秘密の題',
        summary: 'あ'.repeat(300),
        tone: '秘密の色',
        kind: '秘密の種類',
        page: '秘密のページ',
      },
    ],
    edges: [{ from: 'a', to: 'b', label: ['秘密'] }],
    ['鍵\u202E'.repeat(30)]: '秘密の値',
  });
  const all = r.errs.join('\n');
  expect(all).not.toContain('秘密');
  expect(r.errs.some((e) => e.includes('\\u202E'))).toBe(true);
  expect(r.errs.find((e) => e.startsWith('flow.鍵'))?.length).toBeLessThan(120);
});

test('巨大な文字列（数十 MB）は、見える化・空白の整形をする前に断る（短い時間で）。長さの上限の 12 倍までは、整形して数える', () => {
  const t0 = performance.now();
  const huge = 'あ\u0301\u0302\u0303 '.repeat(5_000_000);
  expect(norm(mini({ cards: [card('a', { title: huge, summary: huge, tag: huge })] })).errs).toEqual([
    'flow.cards[0].title は 80 字まで',
    'flow.cards[0].summary は 200 字まで',
    'flow.cards[0].tag は 20 字まで',
  ]);
  expect(performance.now() - t0).toBeLessThan(500);
});

test('保存する形の大きさ：512KB（UTF-8）を超えたら断る（上限いっぱいの 4 バイト文字で、届く大きさ）', () => {
  const e = '😀';
  const cards = Array.from({ length: FLOW_CARDS_MAX }, (_, i) => ({
    id: `c${i}`,
    title: e.repeat(80),
    summary: e.repeat(200),
    tag: e.repeat(20),
  }));
  const edges = Array.from({ length: FLOW_EDGES_MAX }, (_, i) => ({
    from: `c${i % FLOW_CARDS_MAX}`,
    to: `c${(i + 1) % FLOW_CARDS_MAX}`,
    label: e.repeat(60),
    condition: e.repeat(120),
  }));
  const r = norm({ cards, edges });
  expect(r.errs).toEqual([`flow が大きすぎます（保存する形で ${FLOW_JSON_MAX / 1024}KB まで）`]);
  // 半分の線なら通り、保存した文字は上限以下
  const half = norm({ cards, edges: edges.slice(0, 100) });
  expect(half.errs).toEqual([]);
  expect(new TextEncoder().encode(serializeFlow(half.flow as Flow)).length).toBeLessThanOrEqual(FLOW_JSON_MAX);
});

test('FLOW_PAGE_ID は、ページ ID の形（SLUG_RE）と同じ', () => {
  expect(FLOW_PAGE_ID.source).toBe(SLUG_RE.source);
});

// ---- 線の ID ----

test('edgeIdOf・edgeIdsOf：導く ID（from>to・2 本目以降は #2…）。書いた id は、そのまま。同じ組の何本目かは、書いた id の線も数える', () => {
  expect(edgeIdOf({ from: 'a', to: 'b' }, 1)).toBe('a>b');
  expect(edgeIdOf({ from: 'a', to: 'b' }, 3)).toBe('a>b#3');
  expect(edgeIdOf({ id: 'e', from: 'a', to: 'b' }, 3)).toBe('e');
  const edges = [
    { from: 'a', to: 'b' },
    { id: 'mid', from: 'a', to: 'b' },
    { from: 'a', to: 'b' },
    { from: 'b', to: 'a' },
  ];
  expect(edgeIdsOf(edges)).toEqual(['a>b', 'mid', 'a>b#3', 'b>a']);
  expect(edgeIdsOf([])).toEqual([]);
  expect(isEdgeRefId('a>b')).toBe(true);
  expect(isEdgeRefId('a>b#2')).toBe(true);
  expect(isEdgeRefId('retry')).toBe(true);
  for (const bad of ['a>b#1', 'a>b#0', 'a>b#', '>b', 'a>', 'a>b>c', 'a#2', 'a b', ''])
    expect(isEdgeRefId(bad)).toBe(false);
});

test('flowHas・flowRefOf：付け先の有無と、手がかり（カードの題・線の端点と label）の付け直し', () => {
  const f = ok(SAMPLE);
  expect(flowHas(f, { kind: 'card', id: 'check' })).toBe(true);
  expect(flowHas(f, { kind: 'card', id: 'check>pay' })).toBe(false);
  expect(flowHas(f, { kind: 'edge', id: 'check>pay' })).toBe(true);
  expect(flowHas(f, { kind: 'edge', id: 'retry' })).toBe(true);
  expect(flowHas(f, { kind: 'edge', id: 'reject>apply' })).toBe(false); // id を書いた線は、導いた ID では引けない
  expect(flowHas(f, { kind: 'edge', id: 'check' })).toBe(false);
  expect(flowRefOf(f, { kind: 'card', id: 'check' })).toEqual({
    kind: 'card',
    id: 'check',
    title: '金額は 5 万円以上？',
  });
  expect(flowRefOf(f, { kind: 'edge', id: 'check>boss' })).toEqual({
    kind: 'edge',
    id: 'check>boss',
    from: 'check',
    to: 'boss',
    label: 'はい',
  });
  expect(flowRefOf(f, { kind: 'edge', id: 'apply>check' })).toEqual({
    kind: 'edge',
    id: 'apply>check',
    from: 'apply',
    to: 'check',
  });
  const gone = { kind: 'card', id: 'zzz' } as const;
  expect(flowRefOf(f, gone)).toBe(gone);
});

// ---- 位置の探し直し ----

const world = () =>
  ok({
    cards: [
      card('apply', { title: '申請する' }),
      card('check', { title: '金額は 5 万円以上？' }),
      card('boss', { title: '上長が承認する' }),
      card('boss2', { title: '上長が承認します' }),
      card('pay', { title: '支払う' }),
    ],
    edges: [
      { from: 'apply', to: 'check' },
      { from: 'check', to: 'boss', label: 'はい' },
      { from: 'check', to: 'pay', label: 'いいえ' },
      { from: 'check', to: 'pay', label: '少額' },
      { id: 'retry', from: 'pay', to: 'apply', label: '再申請する' },
    ],
  });

test('locateFlow（カード）：id が一致 → found。id がなく、題が 1 つだけ一致 → moved。近い題 → review（近い順に 3 つまで）。なければ orphan', () => {
  const f = world();
  expect(locateFlow({ kind: 'card', id: 'check' }, f)).toEqual({ state: 'found', index: 1, candidates: [] });
  expect(locateFlow({ kind: 'card', id: 'old', title: '  支払う ' }, f)).toEqual({
    state: 'moved',
    index: 4,
    candidates: [],
  });
  expect(locateFlow({ kind: 'card', id: 'old', title: '上長が承認' }, f)).toMatchObject({
    state: 'review',
    candidates: [2, 3],
  });
  expect(locateFlow({ kind: 'card', id: 'old', title: '全然ちがう' }, f)).toEqual({
    state: 'orphan',
    index: -1,
    candidates: [],
  });
  expect(locateFlow({ kind: 'card', id: 'old' }, f)).toEqual({ state: 'orphan', index: -1, candidates: [] });
  // id が一致すれば、題が違っても found（題は、手がかり）
  expect(locateFlow({ kind: 'card', id: 'pay', title: '別の題' }, f).state).toBe('found');
  // 題が重複して 1 つに決まらないときは、moved にしない
  const dup = ok({ cards: [card('x', { title: '同じ' }), card('y', { title: '同じ' })] });
  expect(locateFlow({ kind: 'card', id: 'old', title: '同じ' }, dup)).toEqual({
    state: 'review',
    index: 0,
    candidates: [0, 1],
  });
  // 線の ID でカードは引けない
  expect(locateFlow({ kind: 'card', id: 'check>boss' }, f).state).toBe('orphan');
});

test('locateFlow（線）：id（導いた ID・書いた id）が一致 → found。端点が 1 本だけ一致 → moved。同じ組が複数なら label。近い label → review。なければ orphan', () => {
  const f = world();
  expect(locateFlow({ kind: 'edge', id: 'apply>check' }, f)).toEqual({ state: 'found', index: 0, candidates: [] });
  expect(locateFlow({ kind: 'edge', id: 'check>pay#2' }, f)).toEqual({ state: 'found', index: 3, candidates: [] });
  expect(locateFlow({ kind: 'edge', id: 'retry' }, f)).toEqual({ state: 'found', index: 4, candidates: [] });
  // 書いた id が消えた（導いた ID に戻った）：端点で 1 本に決まる
  expect(locateFlow({ kind: 'edge', id: 'e9', from: 'pay', to: 'apply' }, f)).toEqual({
    state: 'moved',
    index: 4,
    candidates: [],
  });
  // 導いた ID だけ（端点の手がかりがない）：ID から端点を読む
  expect(locateFlow({ kind: 'edge', id: 'check>boss#2' }, f)).toEqual({ state: 'moved', index: 1, candidates: [] });
  // 同じ組が複数：label が一致する 1 本。決まらなければ review
  expect(locateFlow({ kind: 'edge', id: 'e9', from: 'check', to: 'pay', label: '少額' }, f)).toEqual({
    state: 'moved',
    index: 3,
    candidates: [],
  });
  expect(locateFlow({ kind: 'edge', id: 'e9', from: 'check', to: 'pay', label: 'どちらでもない' }, f)).toEqual({
    state: 'review',
    index: 2,
    candidates: [2, 3],
  });
  // 端点が変わった：端点を共有する線の、近い label
  expect(locateFlow({ kind: 'edge', id: 'e9', from: 'pay', to: 'boss', label: '再申請' }, f)).toEqual({
    state: 'review',
    index: 4,
    candidates: [4],
  });
  expect(locateFlow({ kind: 'edge', id: 'e9', from: 'zzz', to: 'yyy', label: '再申請' }, f)).toEqual({
    state: 'orphan',
    index: -1,
    candidates: [],
  });
  expect(locateFlow({ kind: 'edge', id: 'e9' }, f).state).toBe('orphan');
  expect(locateFlow({ kind: 'edge', id: 'e9', from: 'pay', to: 'boss' }, f).state).toBe('orphan');
});

// ---- 版の突き合わせ ----

test('diffFlows：id で、追加・削除・変更・同じ。削除は、前の版で直前にあった行のあと。変えた項目の一覧。tone の省略は neutral と同じ', () => {
  const prev = ok({
    direction: 'LR',
    cards: [card('a'), card('b', { tone: 'good' }), card('c'), card('d')],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'd', label: 'x' },
      { from: 'c', to: 'd' },
    ],
  });
  const next = ok({
    direction: 'TB',
    cards: [
      card('n'),
      card('a', { title: '新しい題', summary: '要約' }),
      card('b', { tone: 'good' }),
      card('d', { tone: 'neutral' }),
    ],
    edges: [
      { from: 'n', to: 'a' },
      { from: 'a', to: 'b' },
      { from: 'b', to: 'd', label: 'y' },
    ],
  });
  const d = diffFlows(prev, next);
  expect(d.directionChanged).toBe(true);
  expect(d.cards.map((r) => [r.id, r.kind, r.fields])).toEqual([
    ['n', 'added', []],
    ['a', 'changed', ['title', 'summary']],
    ['b', 'same', []],
    ['c', 'removed', []],
    ['d', 'same', []],
  ]);
  expect(d.cards.map((r) => [r.prev, r.next])).toEqual([
    [null, 0],
    [0, 1],
    [1, 2],
    [2, null],
    [3, 3],
  ]);
  expect(d.counts.cards).toEqual({ same: 2, changed: 1, added: 1, removed: 1 });
  expect(d.edges.map((r) => [r.id, r.kind, r.fields])).toEqual([
    ['n>a', 'added', []],
    ['a>b', 'same', []],
    ['b>d', 'changed', ['label']],
    ['c>d', 'removed', []],
  ]);
  expect(diffFlows(next, next).counts).toEqual({
    cards: { same: 4, changed: 0, added: 0, removed: 0 },
    edges: { same: 3, changed: 0, added: 0, removed: 0 },
  });
  expect(diffFlows(next, next).directionChanged).toBe(false);
});

test('diffFlows：先頭にあったカードの削除は先頭へ。端点を変えた、id のない線は「削除＋追加」・id を書けば、同じ線の変更', () => {
  const prev = ok({
    cards: [card('x'), card('a'), card('b'), card('c')],
    edges: [
      { from: 'a', to: 'b' },
      { id: 'keep', from: 'a', to: 'b' },
    ],
  });
  const next = ok({
    cards: [card('a'), card('b'), card('c')],
    edges: [
      { from: 'a', to: 'c' },
      { id: 'keep', from: 'a', to: 'c' },
    ],
  });
  const d = diffFlows(prev, next);
  expect(d.cards.map((r) => [r.id, r.kind])).toEqual([
    ['x', 'removed'],
    ['a', 'same'],
    ['b', 'same'],
    ['c', 'same'],
  ]);
  expect(d.edges.map((r) => [r.id, r.kind, r.fields])).toEqual([
    ['a>b', 'removed', []],
    ['a>c', 'added', []],
    ['keep', 'changed', ['to']],
  ]);
});

// ---- 理解の状態 ----

test('flowStatus：コメントなし none・未解決があれば open・すべて解決なら done', () => {
  expect(flowStatus([])).toBe('none');
  expect(flowStatus([{ resolved: true }])).toBe('done');
  expect(flowStatus([{ resolved: true }, { resolved: false }])).toBe('open');
});
