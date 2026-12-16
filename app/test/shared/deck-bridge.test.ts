// スライドのあるページ（F73：`?deck=1` の枠）の橋の契約（`shared/deck-bridge.ts`）：枠から来る値は**非信頼**。`slides`・`slide-state`・`slide-thumb`（文字の実行 `runs` を含む）・`nav`・`key` の検査を、
// 上限の境界〔ちょうど・+1〕・型違い・余分なキー・NaN・循環・疎の配列で確かめる。`deck` の `page-doc`（`slide` つきのブロック）の検査（`parsePageDoc`）も、この枠の契約として、ここに置く。

import { expect, test } from 'vitest';
import {
  parseKey,
  parseNav,
  parseSlideRuns,
  parseSlideState,
  parseSlides,
  parseSlideThumb,
  peekRev,
} from '../../src/shared/deck-bridge';
import { type PageDoc, parsePageDoc } from '../../src/shared/htmlpage-bridge';
import { reveal } from '../../src/shared/reveal';
import {
  SLIDE_FULL_CHARS,
  SLIDE_NOTE_MAX,
  SLIDE_RUN_CHARS,
  SLIDE_RUNS_CHARS,
  SLIDE_RUNS_MAX,
  SLIDE_THUMB_CHARS,
  SLIDE_TITLE_MAX,
  SLIDES_MAX,
  type SlidesInfo,
} from '../../src/shared/slides';
import {
  deckFixture,
  keyMessage,
  navMessage,
  PNG_1PX,
  pageDoc,
  pageDocMessage,
  slideStateMessage,
  slideThumbMessage,
} from '../support/page-frame';

type Obj = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** `{"__proto__": …}` を、own のキーとして持つ object（JSON.parse の結果。`{ __proto__: … }` と書くと、prototype になってしまう） */
const proto = (json: string): Obj => JSON.parse(json) as Obj;
// ======== スライドのあるページ（F73：`?deck=1` の枠） ========

const DECK = deckFixture([
  { blocks: [{ text: '表紙', heading: 1 }], title: '表紙' },
  { blocks: ['トークンは鍵', '段階 1', '段階 2'], title: 'トークン', id: 'token', note: '解説\n二行目' },
  { blocks: ['まとめ'], title: 'まとめ' },
]);
/** 上のスライド一覧（`rev` 1・3 枚）。`parseSlides` の入力の素 */
const slidesOf = (over: Obj = {}, items?: Obj[]): Obj =>
  clone({ ...DECK.slidesMsg, ...(items ? { items } : {}), ...over });
const itemsOf = (): Obj[] => clone((DECK.slidesMsg as { items: Obj[] }).items);
const slidesRej = (name: string, bad: unknown, doc: Pick<PageDoc, 'rev' | 'blocks'> = DECK.doc): void =>
  expect(parseSlides(bad, doc), name).toBeNull();

test('deck の page-doc：すべてのブロックが `slide`（整数 −1〜199）を持つ。出力のブロックも持つ（ハッシュ・id には入らない）', () => {
  const doc = parsePageDoc(DECK.docMessage, { deck: true });
  expect(doc).not.toBeNull();
  expect(doc?.blocks.map((b) => b.slide)).toEqual([0, 1, 1, 1, 2]);
  expect(doc?.blocks.map((b) => b.id)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
  // スライドの外のブロック（−1）と上限（199）
  const out = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }], { outside: ['外の見出し'] });
  expect(out.doc.blocks.map((b) => b.slide)).toEqual([-1, 0, 1]);
  const edge = pageDocMessage([
    { text: 'x', slide: 199 },
    { text: 'y', slide: -1 },
  ]);
  expect(parsePageDoc(edge, { deck: true })?.blocks.map((b) => b.slide)).toEqual([199, -1]);
  // ハッシュ・id は、slide があってもなくても同じ（並べ替えでコメントの手がかりが変わらない）
  const plain = parsePageDoc(pageDocMessage(['x', 'y']));
  const withSlide = parsePageDoc(
    pageDocMessage([
      { text: 'x', slide: 0 },
      { text: 'y', slide: 1 },
    ]),
    { deck: true },
  );
  expect(withSlide?.blocks.map((b) => [b.id, b.hash])).toEqual(plain?.blocks.map((b) => [b.id, b.hash]));
});

test('deck の page-doc：`slide` を持たないブロックが 1 つでもあれば、全体を捨てる', () => {
  const msg = clone(DECK.docMessage) as { blocks: Obj[] };
  for (let i = 0; i < msg.blocks.length; i++) {
    const m = clone(msg);
    delete m.blocks[i]?.slide;
    expect(parsePageDoc(m, { deck: true }), `blocks[${i}] の slide なし`).toBeNull();
  }
  expect(parsePageDoc(pageDocMessage(['a', 'b']), { deck: true }), 'deck なしの形を、deck の枠が送る').toBeNull();
});

test('deck の page-doc：`slide` の値の検査（範囲・整数・型）', () => {
  const at = (v: unknown) => {
    const m = clone(DECK.docMessage) as { blocks: Obj[] };
    (m.blocks[1] as Obj).slide = v;
    return parsePageDoc(m, { deck: true });
  };
  for (const bad of [-2, 200, 1000, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', null, true, [], {}, undefined])
    expect(at(bad), String(bad)).toBeNull();
  for (const ok of [-1, 0, 199]) expect(at(ok), String(ok)).not.toBeNull();
});

test('deck の page-doc：ブロックに余分なキーがあれば捨てる・ほかの検査は、deck でも同じ・継承した slide は不可', () => {
  const m = clone(DECK.docMessage) as { blocks: Obj[] };
  (m.blocks[0] as Obj).extra = 1;
  expect(parsePageDoc(m, { deck: true })).toBeNull();
  const dup = clone(DECK.docMessage) as { blocks: Obj[] };
  (dup.blocks[1] as Obj).id = 'f0';
  expect(parsePageDoc(dup, { deck: true })).toBeNull();
  const inherit = clone(DECK.docMessage) as { blocks: Obj[] };
  const b0 = inherit.blocks[0] as Obj;
  inherit.blocks[0] = Object.assign(Object.create({ slide: 0 }), { ...b0, slide: undefined });
  delete (inherit.blocks[0] as Obj).slide;
  expect(parsePageDoc(inherit, { deck: true })).toBeNull();
});

test('非 deck の枠：`slide` キーのあるブロックは、全体を捨てる（deck の形を、非 deck の枠が送れない）。出力に slide のキーは現れない', () => {
  expect(parsePageDoc(DECK.docMessage)).toBeNull();
  expect(parsePageDoc(DECK.docMessage, {})).toBeNull();
  expect(parsePageDoc(DECK.docMessage, { deck: false })).toBeNull();
  const m = pageDocMessage(['a', 'b']);
  for (const opts of [undefined, {}, { deck: false }]) {
    const doc = parsePageDoc(m, opts);
    expect(doc).not.toBeNull();
    expect(doc?.blocks.every((b) => !('slide' in b))).toBe(true);
  }
  // 1 つのブロックだけが slide を持つ形も、捨てる
  const one = clone(m) as { blocks: Obj[] };
  (one.blocks[1] as Obj).slide = 0;
  expect(parsePageDoc(one)).toBeNull();
});

test('parseSlides：正しい形は通る。新しいオブジェクトで返す・title は空白を整え、note は改行を残す', () => {
  const r = parseSlides(DECK.slidesMsg, DECK.doc);
  expect(r).toEqual({
    rev: 1,
    items: [
      { id: 's0', title: '表紙', note: '', hash: expect.stringMatching(/^[0-9a-z]+$/) },
      { id: 'token', title: 'トークン', note: '解説\n二行目', hash: expect.any(String) },
      { id: 's2', title: 'まとめ', note: '', hash: expect.any(String) },
    ],
  });
  expect(r?.items).not.toBe((DECK.slidesMsg as { items: unknown }).items);
  const it0 = (DECK.slidesMsg as { items: Obj[] }).items[0];
  expect(r?.items[0]).not.toBe(it0);
  const spaced = slidesOf({}, [{ ...itemsOf()[0], title: '  あ \n い\t' }]);
  expect(parseSlides(spaced, pageDoc(['x'], { rev: 1 }))?.items[0]?.title).toBe('あ い');
});

test('parseSlides：0 枚も通る・上限（200 枚）はちょうどが通り、+1 は捨てる', () => {
  const doc = pageDoc(['x'], { rev: 1 });
  expect(parseSlides(slidesOf({}, []), doc)).toEqual({ rev: 1, items: [] });
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ ...itemsOf()[0], id: `s${i}` }));
  expect(parseSlides(slidesOf({}, mk(SLIDES_MAX)), doc)?.items.length).toBe(SLIDES_MAX);
  slidesRej('201 枚', slidesOf({}, mk(SLIDES_MAX + 1)), doc);
});

test('parseSlides：巨大な `items` は、要素を読む前に断る（疎の配列・読むと例外になる要素）', () => {
  const doc = pageDoc(['x'], { rev: 1 });
  const sparse = new Array(1e9);
  slidesRej('疎の巨大な配列', { ...slidesOf(), items: sparse }, doc);
  const trap = new Array(SLIDES_MAX + 1);
  Object.defineProperty(trap, 0, {
    get() {
      throw new Error('要素を読んだ');
    },
  });
  expect(() => parseSlides({ ...slidesOf(), items: trap }, doc)).not.toThrow();
  slidesRej('上限+1 の配列', { ...slidesOf(), items: trap }, doc);
  // 疎の配列（上限の内側・穴あり）は、穴を読んで型違いになる
  const holes = new Array(3);
  slidesRej('穴のある配列', { ...slidesOf(), items: holes }, doc);
});

test('parseSlides：キーの過不足・型違い（全体を捨てる）', () => {
  const doc = pageDoc(['x'], { rev: 1 });
  const bad: Array<[string, unknown]> = [
    ['null', null],
    ['配列', []],
    ['文字列', 'slides'],
    ['余分なキー', slidesOf({ extra: 1 })],
    ['items なし', slidesOf({ items: undefined })],
    ['rev なし', slidesOf({ rev: undefined })],
    ['__rikai が違う', slidesOf({ __rikai: 2 })],
    ['type が違う', slidesOf({ type: 'slide-state' })],
    ['items が配列でない', slidesOf({ items: { length: 1 } })],
    ['items が文字列', slidesOf({ items: 'abc' })],
    ['要素が null', slidesOf({}, [null as never])],
    ['要素が配列', slidesOf({}, [[] as never])],
    ['要素に余分なキー', slidesOf({}, [{ ...itemsOf()[0], extra: 1 }])],
    ['要素のキーが足りない（note）', slidesOf({}, [{ ...itemsOf()[0], note: undefined }])],
    ['要素のキーが足りない（hash）', slidesOf({}, [{ ...itemsOf()[0], hash: undefined }])],
    ['要素に古い steps', slidesOf({}, [{ ...itemsOf()[0], steps: 0 }])],
    ['要素のキーが足りない（title）', slidesOf({}, [{ ...itemsOf()[0], title: undefined }])],
    ['要素のキーが足りない（id）', slidesOf({}, [{ ...itemsOf()[0], id: undefined }])],
  ];
  for (const [name, m] of bad) slidesRej(name, m, doc);
  // 継承したキー
  const inh = Object.assign(Object.create({ items: [] }), { __rikai: 1, type: 'slides', rev: 1 });
  slidesRej('items が継承', inh, doc);
  slidesRej(
    '要素のキーが継承',
    slidesOf({}, [Object.assign(Object.create({ note: '' }), { id: 'a', title: 't', hash: 'h' })]),
    doc,
  );
  // __proto__ を own のキーに持つ
  slidesRej('__proto__ を持つ', proto('{"__rikai":1,"type":"slides","rev":1,"items":[],"__proto__":{"x":1}}'), doc);
  const withProto = proto(
    '{"__rikai":1,"type":"slides","rev":1,"items":[{"id":"a","title":"t","note":"","hash":"h","__proto__":1}]}',
  );
  slidesRej('要素が __proto__ を持つ', withProto, doc);
});

test('parseSlides：rev は、親の持つ文書の rev と同じものだけ（先・後・小数・NaN・負・巨大）', () => {
  const doc = pageDoc(['x'], { rev: 5 });
  const m = (rev: unknown) => slidesOf({ rev }, []);
  expect(parseSlides(m(5), doc)).not.toBeNull();
  for (const bad of [4, 6, 0, -5, 5.5, Number.NaN, '5', null, 2 ** 31, 5e300])
    slidesRej(`rev ${String(bad)}`, m(bad), doc);
});

test('parseSlides：id の形・重複', () => {
  const doc = pageDoc(['x'], { rev: 1 });
  const one = (id: unknown) => slidesOf({}, [{ ...itemsOf()[0], id }]);
  for (const ok of ['a', 'A9', 'a-b_c.d:e', `a${'b'.repeat(63)}`, '0'])
    expect(parseSlides(one(ok), doc), ok).not.toBeNull();
  for (const bad of [
    '',
    '-a',
    '_a',
    '.a',
    ':a',
    'a b',
    'a/b',
    'あ',
    `a${'b'.repeat(64)}`,
    'a\n',
    'a\u200b',
    '__proto__!',
    5,
    null,
    [],
    {},
  ])
    slidesRej(`id ${JSON.stringify(bad)}`, one(bad), doc);
  const dup = slidesOf({}, [itemsOf()[0] as Obj, itemsOf()[0] as Obj]);
  slidesRej('id が重複', dup, doc);
  const dup2 = slidesOf({}, [
    { ...itemsOf()[0], id: 'a' },
    { ...itemsOf()[0], id: 'b' },
    { ...itemsOf()[0], id: 'a' },
  ]);
  slidesRej('離れた id の重複', dup2, doc);
  expect(
    parseSlides(
      slidesOf({}, [
        { ...itemsOf()[0], id: 'a' },
        { ...itemsOf()[0], id: 'A' },
      ]),
      doc,
    ),
  ).not.toBeNull();
});

test('parseSlides：title（120 字・reveal・文字列）・note（2000 字・reveal・文字列）', () => {
  const doc = pageDoc(['x'], { rev: 1 });
  const one = (over: Obj) => slidesOf({}, [{ ...itemsOf()[0], ...over }]);
  expect(parseSlides(one({ title: 'あ'.repeat(SLIDE_TITLE_MAX) }), doc)).not.toBeNull();
  slidesRej('title が上限+1', one({ title: 'あ'.repeat(SLIDE_TITLE_MAX + 1) }), doc);
  expect(parseSlides(one({ note: 'あ'.repeat(SLIDE_NOTE_MAX) }), doc)).not.toBeNull();
  slidesRej('note が上限+1', one({ note: 'あ'.repeat(SLIDE_NOTE_MAX + 1) }), doc);
  for (const bad of [5, null, [], {}, true]) {
    slidesRej(`title ${JSON.stringify(bad)}`, one({ title: bad }), doc);
    slidesRej(`note ${JSON.stringify(bad)}`, one({ note: bad }), doc);
  }
  // 見えない文字は、\uXXXX の見える形にする（利用者に見えない指示を、AI に渡させない）
  const r = parseSlides(one({ title: 'a\u200bb', note: 'x\u202ey' }), doc);
  expect(r?.items[0]?.title).toBe(reveal('a\u200bb'));
  expect(r?.items[0]?.title).toBe('a\\u200Bb');
  expect(r?.items[0]?.note).toBe(reveal('x\u202ey'));
  expect(r?.items[0]?.note).not.toContain('\u202e');
  expect(parseSlides(one({ title: '', note: '' }), doc)?.items[0]).toMatchObject({ title: '', note: '' });
});

test('parseSlides：steps は余分なキー（あれば全体を捨てる）・hash（[0-9a-z]{1,16}）', () => {
  const doc = pageDoc(['x'], { rev: 1 });
  const one = (over: Obj) => slidesOf({}, [{ ...itemsOf()[0], ...over }]);
  for (const steps of [0, 1, 3, -1, 1.5, '3', null]) slidesRej(`steps ${String(steps)}`, one({ steps }), doc);
  for (const ok of ['a', '0', 'z9', 'a'.repeat(16)]) expect(parseSlides(one({ hash: ok }), doc), ok).not.toBeNull();
  for (const bad of ['', 'A', 'a-b', 'a b', 'a'.repeat(17), 'あ', 5, null, '__proto__'])
    slidesRej(`hash ${JSON.stringify(bad)}`, one({ hash: bad }), doc);
});

test('parseSlides：文書のブロックの slide が、枚数の外なら捨てる（一覧と索引が、整合しない）', () => {
  const doc = pageDoc(
    [
      { text: 'a', slide: 0 },
      { text: 'b', slide: 2 },
    ],
    { rev: 1 },
    { deck: true },
  );
  slidesRej('3 枚目のブロックがあるのに 2 枚', slidesOf({}, itemsOf().slice(0, 2)), doc);
  expect(parseSlides(slidesOf({}, itemsOf()), doc)).not.toBeNull();
  // deck でない文書（slide なし）は、見ない
  expect(parseSlides(slidesOf({}, itemsOf()), pageDoc(['a', 'b'], { rev: 1 }))).not.toBeNull();
});

test('peekRev：rev だけを読む（先に届いたものを覚えるため）', () => {
  expect(peekRev(slidesOf({ rev: 7 }))).toBe(7);
  expect(peekRev(slidesOf({ rev: 0 }))).toBe(0);
  for (const bad of [
    null,
    [],
    'x',
    5,
    {},
    { rev: -1 },
    { rev: 1.5 },
    { rev: Number.NaN },
    { rev: '1' },
    { rev: 2 ** 31 },
    Object.create({ rev: 1 }),
  ])
    expect(peekRev(bad), JSON.stringify(bad)).toBeNull();
});

const INFO: SlidesInfo = DECK.slides;

test('parseSlideState：正しい形・新しいオブジェクト・`{ rev, cur }` だけを返す', () => {
  const ok = slideStateMessage(1, 1);
  const r = parseSlideState(ok, INFO);
  expect(r).toEqual({ rev: 1, cur: 1 });
  expect(parseSlideState(ok, INFO)).not.toBe(ok);
  expect(parseSlideState(slideStateMessage(1, 0), INFO)).toEqual({ rev: 1, cur: 0 });
  expect(parseSlideState(slideStateMessage(1, 2), INFO)).toEqual({ rev: 1, cur: 2 });
});

test('parseSlideState：敵意のある入力（キー・rev・cur）。古い形の `step` は、余分なキーとして捨てる', () => {
  const bad: Array<[string, unknown]> = [
    ['null', null],
    ['配列', []],
    ['余分なキー', slideStateMessage(1, 0, { extra: 1 })],
    ['step がある（古い形）', slideStateMessage(1, 0, { step: 0 })],
    ['cur なし', slideStateMessage(1, 0, { cur: undefined })],
    ['rev なし', slideStateMessage(1, 0, { rev: undefined })],
    ['type が違う', slideStateMessage(1, 0, { type: 'slides' })],
    ['__rikai が違う', slideStateMessage(1, 0, { __rikai: 0 })],
    ['rev が古い', slideStateMessage(0, 0)],
    ['rev が新しい', slideStateMessage(2, 0)],
    ['rev が小数', slideStateMessage(1.5, 0)],
    ['rev が文字列', slideStateMessage('1' as never, 0)],
    ['cur が負', slideStateMessage(1, -1)],
    ['cur が枚数', slideStateMessage(1, 3)],
    ['cur が小数', slideStateMessage(1, 0.5)],
    ['cur が NaN', slideStateMessage(1, Number.NaN)],
    ['cur が Infinity', slideStateMessage(1, Number.POSITIVE_INFINITY)],
    ['cur が文字列', slideStateMessage(1, '0' as never)],
    ['cur が null', slideStateMessage(1, null as never)],
    ['cur が巨大', slideStateMessage(1, 1e12)],
    ['__proto__', proto('{"__rikai":1,"type":"slide-state","rev":1,"cur":0,"__proto__":{}}')],
    ['継承したキー', Object.assign(Object.create({ cur: 0 }), { __rikai: 1, type: 'slide-state', rev: 1 })],
  ];
  for (const [name, m] of bad) expect(parseSlideState(m, INFO), name).toBeNull();
  // 0 枚の一覧には、どの位置もない
  expect(parseSlideState(slideStateMessage(1, 0), { rev: 1, items: [] })).toBeNull();
});

test('parseSlideThumb：正しい形・png は null か PNG の data URL（120,000 字まで）', () => {
  const r = parseSlideThumb(slideThumbMessage('s3', 1), 's3', INFO, 'thumb');
  expect(r).toEqual({ id: 's3', slide: 1, png: PNG_1PX });
  expect(parseSlideThumb(slideThumbMessage('s3', 1, null), 's3', INFO, 'thumb')).toEqual({
    id: 's3',
    slide: 1,
    png: null,
  });
  const head = 'data:image/png;base64,';
  const at = (n: number) => `${head}${'A'.repeat(n - head.length)}`;
  expect(parseSlideThumb(slideThumbMessage('s3', 1, at(SLIDE_THUMB_CHARS)), 's3', INFO, 'thumb')).not.toBeNull();
  expect(parseSlideThumb(slideThumbMessage('s3', 1, at(SLIDE_THUMB_CHARS + 1)), 's3', INFO, 'thumb')).toBeNull();
  expect(parseSlideThumb(slideThumbMessage('s3', 1, `${PNG_1PX.slice(0, -1)}=`), 's3', INFO, 'thumb')).not.toBeNull();
});

test('parseSlideThumb：敵意のある入力（id・slide・png・キー）', () => {
  const bad: Array<[string, unknown, string?]> = [
    ['null', null],
    ['余分なキー', slideThumbMessage('s3', 1, PNG_1PX, { extra: 1 })],
    ['png なし', slideThumbMessage('s3', 1, PNG_1PX, { png: undefined })],
    ['slide なし', slideThumbMessage('s3', 1, PNG_1PX, { slide: undefined })],
    ['id なし', slideThumbMessage('s3', 1, PNG_1PX, { id: undefined })],
    ['type が違う', slideThumbMessage('s3', 1, PNG_1PX, { type: 'snapshot' })],
    ['期待の id と違う（知らない id）', slideThumbMessage('s4', 1), 's3'],
    ['id の形が違う（l3）', slideThumbMessage('l3', 1), 'l3'],
    ['id が数', slideThumbMessage(3 as never, 1), '3'],
    ['id が長すぎる', slideThumbMessage('s1234567890', 1), 's1234567890'],
    ['id が空', slideThumbMessage('', 1), ''],
    ['slide が負', slideThumbMessage('s3', -1)],
    ['slide が枚数', slideThumbMessage('s3', 3)],
    ['slide が小数', slideThumbMessage('s3', 0.5)],
    ['slide が NaN', slideThumbMessage('s3', Number.NaN)],
    ['slide が文字列', slideThumbMessage('s3', '1' as never)],
    ['png が JPEG', slideThumbMessage('s3', 1, 'data:image/jpeg;base64,AAAA')],
    ['png が http', slideThumbMessage('s3', 1, 'http://example.com/a.png')],
    ['png が svg', slideThumbMessage('s3', 1, 'data:image/svg+xml;base64,AAAA')],
    ['png が javascript', slideThumbMessage('s3', 1, 'javascript:alert(1)')],
    ['png の先頭に余分', slideThumbMessage('s3', 1, ` ${PNG_1PX}`)],
    ['png に base64 でない文字', slideThumbMessage('s3', 1, `${PNG_1PX}"onload="x`)],
    ['png が空の本体', slideThumbMessage('s3', 1, 'data:image/png;base64,')],
    ['png が数', slideThumbMessage('s3', 1, 5 as never)],
    ['png が配列（文字列に変えると、PNG に見える）', slideThumbMessage('s3', 1, [PNG_1PX] as never)],
    ['png が toString を持つ object', slideThumbMessage('s3', 1, { toString: () => PNG_1PX, length: 1 } as never)],
    ['png が undefined でない false', slideThumbMessage('s3', 1, false as never)],
    ['__proto__', proto('{"__rikai":1,"type":"slide-thumb","id":"s3","slide":1,"png":null,"__proto__":{}}')],
  ];
  for (const [name, m, expectId] of bad) expect(parseSlideThumb(m, expectId ?? 's3', INFO, 'thumb'), name).toBeNull();
  expect(parseSlideThumb(slideThumbMessage('s3', 1), 's3', { rev: 1, items: [] }, 'thumb')).toBeNull();
});

test('parseSlideThumb：size ごとの上限（thumb は 120,000 字・full-text は 6 MB）。要求した size で検査する（枠が、大きさを名乗れない）', () => {
  const head = 'data:image/png;base64,';
  const at = (n: number) => `${head}${'A'.repeat(n - head.length)}`;
  const withRuns = (png: string | null, over: Record<string, unknown> = {}) =>
    slideThumbMessage('s3', 1, png, { runs: png === null ? null : [], ...over });
  expect(SLIDE_FULL_CHARS).toBe(6 * 1024 * 1024);
  // full-text の上限ちょうどは通り、1 字超えは捨てる
  expect(parseSlideThumb(withRuns(at(SLIDE_FULL_CHARS)), 's3', INFO, 'full-text')).not.toBeNull();
  expect(parseSlideThumb(withRuns(at(SLIDE_FULL_CHARS + 1)), 's3', INFO, 'full-text')).toBeNull();
  // thumb を頼んだのに、フルサイズの長さの PNG が来た：捨てる（thumb の上限は、変わらない）
  expect(parseSlideThumb(slideThumbMessage('s3', 1, at(SLIDE_THUMB_CHARS + 1)), 's3', INFO, 'thumb')).toBeNull();
  expect(parseSlideThumb(withRuns(at(SLIDE_THUMB_CHARS + 1)), 's3', INFO, 'full-text')).not.toBeNull();
  // full-text でも、null（撮れなかった）・形の検査（JPEG・余分なキー・別の id・別の slide の範囲）は、同じ
  expect(parseSlideThumb(withRuns(null), 's3', INFO, 'full-text')).toEqual({
    id: 's3',
    slide: 1,
    png: null,
    runs: null,
  });
  for (const m of [
    withRuns('data:image/jpeg;base64,AAAA'),
    withRuns(PNG_1PX, { size: 'full-text' }), // 応答に size を足しても、受けない（キーは固定）
    slideThumbMessage('s4', 1, PNG_1PX, { runs: [] }),
    slideThumbMessage('s3', 3, PNG_1PX, { runs: [] }),
  ])
    expect(parseSlideThumb(m, 's3', INFO, 'full-text')).toBeNull();
});

// ---- 文字の実行（`full-text`：PowerPoint の書き出し。枠〔資料の JS〕が偽造しうる：厳密に検査する） ----

const RUN = {
  t: 'こんにちは',
  x: 120,
  y: 72.5,
  w: 400,
  h: 60,
  fs: 48,
  fw: 400,
  it: false,
  c: '#1a2b3c',
  ff: 'Hiragino Sans',
  al: 'l',
  ul: false,
  ls: 0,
};
const run = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ ...RUN, ...over });
const textThumb = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  slideThumbMessage('s3', 1, PNG_1PX, { runs: [RUN], ...over });

test('parseSlideRuns：正しい形は、新しいオブジェクトの配列（空の配列も可）。fw は 400｜700 に丸め、色は小文字にする', () => {
  const input = [run(), run({ t: '太字', fw: 700, c: '#ABCDEF', al: 'c', ul: true, it: true, ls: 1.5, ff: '' })];
  const r = parseSlideRuns(input);
  expect(r).toEqual([RUN, { ...RUN, t: '太字', fw: 700, c: '#abcdef', al: 'c', ul: true, it: true, ls: 1.5, ff: '' }]);
  expect(r?.[0]).not.toBe(input[0]);
  expect(parseSlideRuns([])).toEqual([]);
  expect(parseSlideRuns([run({ fw: 100 })])?.[0]?.fw).toBe(400);
  expect(parseSlideRuns([run({ fw: 500 })])?.[0]?.fw).toBe(400);
  expect(parseSlideRuns([run({ fw: 600 })])?.[0]?.fw).toBe(700);
  expect(parseSlideRuns([run({ fw: 900 })])?.[0]?.fw).toBe(700);
  // 空白・制御文字だけになる行は、捨てる（失敗にはしない）。制御文字・双方向の制御は、取り除く
  expect(parseSlideRuns([run({ t: ' \u0001\u0007 ' }), run({ t: 'a\u0000b\u202ec' })])?.map((x) => x.t)).toEqual([
    'abc',
  ]);
});

test('parseSlideRuns：範囲の端（x,y は −200〜2120・−200〜1280・w,h は 0〜2200・fs は 4〜400）', () => {
  const ok = [run({ x: -200, y: -200, w: 0, h: 0, fs: 4 }), run({ x: 2120, y: 1280, w: 2200, h: 2200, fs: 400 })];
  expect(parseSlideRuns(ok)).toHaveLength(2);
  for (const o of [
    { x: -200.5 },
    { x: 2120.5 },
    { y: -201 },
    { y: 1281 },
    { w: -1 },
    { w: 2200.5 },
    { h: -0.1 },
    { h: 2201 },
    { fs: 3.9 },
    { fs: 400.1 },
    { fw: 99 },
    { fw: 901 },
    { ls: 1000 },
    { ls: -1000 },
  ])
    expect(parseSlideRuns([run(o)]), JSON.stringify(o)).toBeNull();
});

test('parseSlideRuns：敵意のある入力（型違い・NaN・無限・余分なキー・偽の値・巨大・継承）は、全体を捨てる', () => {
  const bad: Array<[string, unknown]> = [
    ['null', null],
    ['undefined', undefined],
    ['object', {}],
    ['文字列', 'abc'],
    ['配列でない（length を持つ）', { length: 1, 0: RUN }],
    ['要素が null', [null]],
    ['要素が配列', [[]]],
    ['要素が文字列', ['t']],
    ['余分なキー', [run({ extra: 1 })]],
    ['欠けたキー（t）', [run({ t: undefined })]],
    ['欠けたキー（ls）', [run({ ls: undefined })]],
    ['t が数', [run({ t: 5 })]],
    ['t が配列', [run({ t: ['a'] })]],
    ['t が長すぎる', [run({ t: 'a'.repeat(SLIDE_RUN_CHARS + 1) })]],
    ['x が文字列', [run({ x: '1' })]],
    ['x が NaN', [run({ x: Number.NaN })]],
    ['y が Infinity', [run({ y: Number.POSITIVE_INFINITY })]],
    ['w が null', [run({ w: null })]],
    ['fs が NaN', [run({ fs: Number.NaN })]],
    ['fs が 0', [run({ fs: 0 })]],
    ['fw が文字列', [run({ fw: 'bold' })]],
    ['fw が NaN', [run({ fw: Number.NaN })]],
    ['it が数', [run({ it: 1 })]],
    ['it が文字列', [run({ it: 'true' })]],
    ['ul が数', [run({ ul: 0 })]],
    ['c が 3 桁', [run({ c: '#abc' })]],
    ['c が rgb()', [run({ c: 'rgb(1,2,3)' })]],
    ['c が名前', [run({ c: 'red' })]],
    ['c に注入', [run({ c: '#000000"/><a:x' })]],
    ['c が 8 桁（alpha）', [run({ c: '#11223344' })]],
    ['c が前後に余分', [run({ c: ' #112233' })]],
    ['c が改行つき', [run({ c: '#112233\n' })]],
    ['ff が長すぎる', [run({ ff: 'a'.repeat(65) })]],
    ['ff に制御文字', [run({ ff: 'Arial\u0000' })]],
    ['ff に改行', [run({ ff: 'Arial\nBold' })]],
    ['ff が数', [run({ ff: 5 })]],
    ['al が 3 値の外（left）', [run({ al: 'left' })]],
    ['al が大文字', [run({ al: 'L' })]],
    ['al が配列', [run({ al: ['l'] })]],
    ['ls が文字列', [run({ ls: '1' })]],
    ['継承したキー', [Object.assign(Object.create(RUN), {})]],
    [
      '__proto__ のキー',
      [
        proto(
          `{${Object.keys(RUN)
            .map((k) => `"${k}":${JSON.stringify((RUN as Obj)[k])}`)
            .join(',')},"__proto__":{}}`,
        ),
      ],
    ],
    ['行が多すぎる', Array.from({ length: SLIDE_RUNS_MAX + 1 }, () => RUN)],
    [
      '合計の文字が多すぎる',
      Array.from({ length: SLIDE_RUNS_CHARS / SLIDE_RUN_CHARS + 1 }, () => run({ t: 'a'.repeat(SLIDE_RUN_CHARS) })),
    ],
  ];
  for (const [name, v] of bad) expect(parseSlideRuns(v), name).toBeNull();
  // 上限ちょうどは通る（行 800・合計 60,000 字：200 行 × 300 字）
  expect(parseSlideRuns(Array.from({ length: SLIDE_RUNS_MAX }, () => RUN))).toHaveLength(SLIDE_RUNS_MAX);
  expect(
    parseSlideRuns(
      Array.from({ length: SLIDE_RUNS_CHARS / SLIDE_RUN_CHARS }, () => run({ t: 'a'.repeat(SLIDE_RUN_CHARS) })),
    ),
  ).toHaveLength(SLIDE_RUNS_CHARS / SLIDE_RUN_CHARS);
});

test('parseSlideRuns：getter は、1 回だけ読む（読むたびに値を変える細工が効かない）', () => {
  let n = 0;
  const flip = run();
  Object.defineProperty(flip, 'fs', { enumerable: true, get: () => (n++ === 0 ? 48 : 1e9) });
  const r = parseSlideRuns([flip]);
  expect(r === null || r[0]?.fs === 48).toBe(true);
  expect(n).toBeLessThanOrEqual(1);
});

test('parseSlideThumb（full-text）：runs が必須（png があるとき）・png が null なら runs も null・runs の検査に落ちたら全体を捨てる。thumb は、runs を受けない', () => {
  const r = parseSlideThumb(textThumb(), 's3', INFO, 'full-text');
  expect(r).toEqual({ id: 's3', slide: 1, png: PNG_1PX, runs: [RUN] });
  expect(parseSlideThumb(textThumb({ runs: [] }), 's3', INFO, 'full-text')).toEqual({
    id: 's3',
    slide: 1,
    png: PNG_1PX,
    runs: [],
  });
  expect(parseSlideThumb(slideThumbMessage('s3', 1, null, { runs: null }), 's3', INFO, 'full-text')).toEqual({
    id: 's3',
    slide: 1,
    png: null,
    runs: null,
  });
  for (const [name, m] of [
    ['runs なし', slideThumbMessage('s3', 1, PNG_1PX)],
    ['png あり・runs が null', textThumb({ runs: null })],
    ['png が null・runs が配列', slideThumbMessage('s3', 1, null, { runs: [RUN] })],
    ['runs の検査に落ちる（x が範囲外）', textThumb({ runs: [run({ x: 99999 })] })],
    ['runs が配列でない', textThumb({ runs: {} })],
    ['余分なキー', textThumb({ extra: 1 })],
    ['runs が多すぎる', textThumb({ runs: Array.from({ length: SLIDE_RUNS_MAX + 1 }, () => RUN) })],
  ] as const)
    expect(parseSlideThumb(m, 's3', INFO, 'full-text'), name).toBeNull();
  // thumb は、runs のキーを持つ応答を受けない（キーは固定）
  expect(parseSlideThumb(textThumb(), 's3', INFO, 'thumb')).toBeNull();
  // png の上限・形の検査
  const head = 'data:image/png;base64,';
  const at = (n: number) => `${head}${'A'.repeat(n - head.length)}`;
  expect(parseSlideThumb(textThumb({ png: at(SLIDE_FULL_CHARS) }), 's3', INFO, 'full-text')).not.toBeNull();
  expect(parseSlideThumb(textThumb({ png: at(SLIDE_FULL_CHARS + 1) }), 's3', INFO, 'full-text')).toBeNull();
  expect(parseSlideThumb(textThumb({ png: 'data:image/jpeg;base64,AAAA' }), 's3', INFO, 'full-text')).toBeNull();
});

test('parseNav：next か prev だけ・余分なキー・型違いは捨てる', () => {
  expect(parseNav(navMessage('next'))).toBe('next');
  expect(parseNav(navMessage('prev'))).toBe('prev');
  const bad: unknown[] = [
    null,
    [],
    navMessage('jump' as never),
    navMessage('NEXT' as never),
    navMessage('' as never),
    navMessage(5 as never),
    navMessage('next', { extra: 1 }),
    navMessage('next', { dir: undefined }),
    navMessage('next', { type: 'esc' }),
    navMessage('next', { __rikai: 2 }),
    { __rikai: 1, type: 'nav' },
    Object.assign(Object.create({ dir: 'next' }), { __rikai: 1, type: 'nav' }),
    proto('{"__rikai":1,"type":"nav","dir":"next","__proto__":{}}'),
  ];
  for (const [i, m] of bad.entries()) expect(parseNav(m), `#${i}`).toBeNull();
});

test('parseKey：next か prev だけ・余分なキー・型違い・継承・__proto__ は捨てる', () => {
  expect(parseKey(keyMessage('next'))).toBe('next');
  expect(parseKey(keyMessage('prev'))).toBe('prev');
  const bad: unknown[] = [
    null,
    undefined,
    'key',
    5,
    [],
    keyMessage('jump' as never),
    keyMessage('NEXT' as never),
    keyMessage('ArrowRight' as never),
    keyMessage('' as never),
    keyMessage(5 as never),
    keyMessage(null as never),
    keyMessage({ toString: () => 'next' } as never),
    keyMessage(['next'] as never),
    keyMessage('next', { extra: 1 }),
    keyMessage('next', { dir: 'next' }),
    keyMessage('next', { key: undefined }),
    keyMessage('next', { type: 'nav' }),
    keyMessage('next', { __rikai: 2 }),
    keyMessage('next', { __rikai: true }),
    { __rikai: 1, type: 'key' },
    { __rikai: 1, key: 'next' },
    Object.assign(Object.create({ key: 'next' }), { __rikai: 1, type: 'key' }),
    proto('{"__rikai":1,"type":"key","key":"next","__proto__":{}}'),
  ];
  for (const [i, m] of bad.entries()) expect(parseKey(m), `#${i}`).toBeNull();
});
