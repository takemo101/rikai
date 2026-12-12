// 完全な HTML のページの橋の契約（`shared/htmlpage-bridge.ts`）：枠から来る値は**非信頼**。敵意のある入力（型違い・巨大・NaN・負・`__proto__`・継承したキー・余分なキー・
// 上限の境界〔ちょうど・+1〕・`s > e`・範囲外・`rev` の不一致・循環・疎の配列）で、全体を捨てること・新しいオブジェクトを返すこと・見えない文字が見える形になることを確かめる。
// `revealWithMap`：`reveal` と同じ規則・オフセットの対応の往復。

import { expect, test } from 'vitest';
import { normAnchor } from '../../src/server/anchor';
import { COORD_MAX } from '../../src/shared/htmlapp-bridge';
import {
  locateId,
  PAGE_BLOCKS_MAX,
  PAGE_CONTEXT_MAX,
  PAGE_HEADING_TEXT_MAX,
  PAGE_HEADINGS_MAX,
  PAGE_LABEL_MAX,
  PAGE_LOCATE_MAX,
  PAGE_QUOTE_MAX,
  PAGE_RECTS_MAX,
  PAGE_TEXT_MAX,
  type PageDoc,
  type PageToFrame,
  parseHit,
  parseKey,
  parseLocated,
  parseNav,
  parseOver,
  parsePageDoc,
  parsePageSel,
  parseProbed,
  parseSlideRuns,
  parseSlideState,
  parseSlides,
  parseSlideThumb,
  peekRev,
  probeId,
  revealWithMap,
} from '../../src/shared/htmlpage-bridge';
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
import { QUOTE_MAX } from '../../src/web/interact/selection';
import {
  deckFixture,
  keyMessage,
  navMessage,
  PNG_1PX,
  pageDoc,
  pageDocMessage,
  selectionMessage,
  slideStateMessage,
  slideThumbMessage,
  wire,
} from '../support/page-frame';

type Obj = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** `{"__proto__": …}` を、own のキーとして持つ object（JSON.parse の結果。`{ __proto__: … }` と書くと、prototype になってしまう） */
const proto = (json: string): Obj => JSON.parse(json) as Obj;

// ======== revealWithMap ========

/** 種になる文字（見えない文字・サロゲート・結合記号・絵文字の部品・ふつうの文字・空白）。乱数は固定の種：試験が、毎回同じ */
const POOL = [
  'a',
  'あ',
  ' ',
  '\n',
  '\t',
  '\r',
  '\u200b',
  '\u200d',
  '\ufe0f',
  '\ufe0e',
  '\u20e3',
  '1',
  '#',
  '*',
  '😀',
  '👨',
  '👩',
  '👧',
  '\u{1F3FB}',
  '\u0301',
  '\u0302',
  '\u0303',
  '\u0304',
  '\ud800',
  '\udc00',
  '\u{e0041}',
  '\u{e0100}',
  '\u2028',
  '\u2800',
  '\u00ad',
  '\ue000',
  '\u0378',
  '\u034f',
  '❤',
  '\u202e',
  '\u0000',
  '\u0007',
];
function* randomStrings(count: number, maxLen: number): Generator<string> {
  let seed = 20261202;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let i = 0; i < count; i++) {
    let s = '';
    for (let j = Math.floor(rnd() * maxLen); j > 0; j--) s += POOL[Math.floor(rnd() * POOL.length)];
    yield s;
  }
}

test('revealWithMap：見えない文字がなければ、そのまま・恒等（範囲外は端に丸め、小数は切り捨て、NaN は 0）', () => {
  for (const raw of ['', 'abc', '日本語の文。\r\nタブ\t改行\n', 'e\u0301 か\u3099 👨‍👩‍👧 ❤️ 1️⃣ 🏳️‍🌈']) {
    const m = revealWithMap(raw);
    expect(m.shown).toBe(raw);
    for (let i = 0; i <= raw.length; i++) {
      expect(m.toShown(i)).toBe(i);
      expect(m.toRaw(i)).toBe(i);
    }
    expect([m.toShown(-1), m.toShown(Number.NaN), m.toShown(Number.NEGATIVE_INFINITY)]).toEqual([0, 0, 0]);
    expect([m.toShown(raw.length + 5), m.toRaw(Number.POSITIVE_INFINITY)]).toEqual([raw.length, raw.length]);
  }
  expect(revealWithMap('abc').toShown(1.9)).toBe(1);
});

test('revealWithMap：ゼロ幅・タグ文字（サロゲートペア）・対でないサロゲート・制御文字・方向の制御は、見える形になり、対応表がずれを吸収する', () => {
  // a ZWSP b：1 文字 → `\u200B`（6 文字）
  const z = revealWithMap('a\u200bb');
  expect(z.shown).toBe('a\\u200Bb');
  expect([0, 1, 2, 3].map((i) => z.toShown(i))).toEqual([0, 1, 7, 8]);
  expect([0, 1, 7, 8].map((j) => z.toRaw(j))).toEqual([0, 1, 2, 3]);
  expect([2, 3, 4, 5, 6].map((j) => z.toRaw(j))).toEqual([1, 1, 1, 1, 1]); // 置き換えの途中は、始まりに丸める
  // タグ文字 U+E0041（UTF-16 で 2 個）→ `\u{E0041}`（9 文字）。ペアの途中（1 個目の後ろ）も、始まりに丸める
  const t = revealWithMap('x\u{e0041}y');
  expect(t.shown).toBe('x\\u{E0041}y');
  expect([0, 1, 2, 3, 4].map((i) => t.toShown(i))).toEqual([0, 1, 1, 10, 11]);
  expect([0, 1, 10, 11].map((j) => t.toRaw(j))).toEqual([0, 1, 3, 4]);
  // 対でないサロゲート・制御文字・RLO
  expect(revealWithMap('a\ud800b').shown).toBe('a\\uD800b');
  expect(revealWithMap('a\u0000\u0007b').shown).toBe('a\\u0000\\u0007b');
  expect(revealWithMap('a\u202eb').shown).toBe('a\\u202Eb');
  // 改行・タブ・復帰は、そのまま
  expect(revealWithMap('a\r\nb\tc').shown).toBe('a\r\nb\tc');
});

test('revealWithMap：正当な絵文字（ZWJ の連結・キーキャップ・表示形式の指定）と、2 個以下の結合記号は、そのまま。文字の間の ZWJ・3 個以上の結合記号の連続は、見える形', () => {
  for (const ok of ['👨‍👩‍👧', '🏳️‍🌈', '1️⃣', '❤️', 'か\u3099', 'e\u0301\u0302']) expect(revealWithMap(ok).shown).toBe(ok);
  expect(revealWithMap('a\u200db').shown).toBe('a\\u200Db');
  expect(revealWithMap('e\u0301\u0302\u0303').shown).toBe('e\\u0301\\u0302\\u0303');
  // 絵文字の連結の隣の ZWSP は、見える形（連結のほうは、そのまま）
  expect(revealWithMap('👨\u200d👩\u200b').shown).toBe('👨‍👩\\u200B');
});

test('revealWithMap：shown は、`reveal` と一致する（20000 個の乱数の文字列。規則の二重管理を、していない）', () => {
  let changed = 0;
  for (const raw of randomStrings(20000, 16)) {
    const { shown } = revealWithMap(raw);
    expect(shown).toBe(reveal(raw));
    if (shown !== raw) changed++;
  }
  expect(changed).toBeGreaterThan(1000); // 見える化が起きる入力を、十分に含む
});

test('revealWithMap：往復（置き換えの境目で、toRaw(toShown(i)) === i と toShown(toRaw(j)) === j）・単調・途中は、始まりに丸める（乱数の文字列 20000 個）', () => {
  for (const raw of randomStrings(20000, 16)) {
    const m = revealWithMap(raw);
    let prevShown = -1;
    for (let i = 0; i <= raw.length; i++) {
      const j = m.toShown(i);
      expect(j).toBeGreaterThanOrEqual(prevShown); // 単調
      prevShown = j;
      const back = m.toRaw(j);
      expect(back).toBeLessThanOrEqual(i); // 戻る位置は、大きくならない（途中は、始まりに丸まる）
      if (back !== i) {
        // 往復しないのは、置き換えた文字の途中（`i` の 1 つ前も、同じ見える形の位置に写る）だけ
        expect(m.toShown(i - 1)).toBe(j);
      }
    }
    // 見える形の側：置き換えの境目（見える形の文字の前後）は、往復する
    for (let j = 0; j <= m.shown.length; j++) {
      const back = m.toRaw(j);
      expect(m.toShown(back)).toBeLessThanOrEqual(j);
      if (m.toShown(back) === j) expect(m.toRaw(j)).toBe(back);
    }
    expect(m.toShown(0)).toBe(0);
    expect(m.toShown(raw.length)).toBe(m.shown.length);
    expect(m.toRaw(m.shown.length)).toBe(raw.length);
  }
}, 20_000); // 乱数の文字列 20000 個：全体を並列で流すと、既定の 5 秒を超えることがある（単独では約 1 秒）

test('revealWithMap：置き換えの境目は、前後どちらから見ても往復する。隣り合う置き換えでも（ZWSP が 3 つ）', () => {
  const m = revealWithMap('a\u200b\u200b\u200bb');
  expect(m.shown).toBe('a\\u200B\\u200B\\u200Bb');
  for (const i of [0, 1, 2, 3, 4, 5]) expect(m.toRaw(m.toShown(i))).toBe(i);
  expect([0, 1, 2, 3, 4, 5].map((i) => m.toShown(i))).toEqual([0, 1, 7, 13, 19, 20]);
  for (const j of [0, 1, 7, 13, 19, 20]) expect(m.toShown(m.toRaw(j))).toBe(j);
});

test('revealWithMap：512K 文字がすべて見えない文字でも、現実的な時間で終わり、対応表が正しい（巨大な入力で、画面が固まらない）', () => {
  const raw = '\u200b'.repeat(PAGE_TEXT_MAX);
  const t0 = Date.now();
  const m = revealWithMap(raw);
  expect(Date.now() - t0).toBeLessThan(5000);
  expect(m.shown.length).toBe(PAGE_TEXT_MAX * 6);
  expect(m.toShown(PAGE_TEXT_MAX)).toBe(PAGE_TEXT_MAX * 6);
  expect(m.toRaw(m.toShown(123456))).toBe(123456);
});

// ======== parsePageDoc ========

const GOOD = (): Obj =>
  pageDocMessage([
    { text: '見出し', heading: 1 },
    '本文の段落です。',
    { text: '小見出し', heading: 2 },
    '二つ目の段落。',
  ]);

test('page-doc：正しい形は、新しいオブジェクトとして通る。ブロックの文字は、見える形の text の切り出し。入力は、書き換えない', () => {
  const input = GOOD();
  const before = JSON.stringify(input);
  const doc = parsePageDoc(input) as PageDoc;
  expect(JSON.stringify(input)).toBe(before);
  expect(doc.rev).toBe(1);
  expect(doc.text).toBe('見出し\n本文の段落です。\n小見出し\n二つ目の段落。');
  expect(doc.raw).toBe(doc.text);
  expect(doc.truncated).toBe(false);
  expect(doc.caps).toEqual({ highlight: true });
  expect(doc.blocks.map((b) => [b.id, b.tag, b.s, b.e, b.text])).toEqual([
    ['f0', 'h1', 0, 3, '見出し'],
    ['f1', 'p', 4, 12, '本文の段落です。'],
    ['f2', 'h2', 13, 17, '小見出し'],
    ['f3', 'p', 18, 25, '二つ目の段落。'],
  ]);
  expect(doc.headings).toEqual([
    { level: 1, text: '見出し', s: 0 },
    { level: 2, text: '小見出し', s: 13 },
  ]);
  // 新しい object（枠が渡した object・配列を、そのまま持たない）
  expect(doc.caps).not.toBe(input.caps);
  expect(doc.blocks).not.toBe(input.blocks);
  expect(doc.blocks[0]).not.toBe((input.blocks as Obj[])[0]);
  // 枠が送った object に、あとから書いても、持っている文書は変わらない
  (input.blocks as Obj[])[0].s = 99;
  (input.caps as Obj).highlight = false;
  expect(doc.blocks[0]?.s).toBe(0);
  expect(doc.caps.highlight).toBe(true);
});

test('page-doc：空の文書（文字もブロックもない）・メディアだけのブロック（s === e）は通る。rev は 0〜2^31-1', () => {
  expect(parsePageDoc(pageDocMessage([], { rev: 0 }))?.text).toBe('');
  const media = parsePageDoc(
    wire('page-doc', {
      rev: 2147483647,
      text: '',
      truncated: false,
      blocks: [{ id: 'f0', hash: 'abc', tag: 'svg', label: '図', s: 0, e: 0 }],
      headings: [],
      caps: { highlight: false },
    }),
  ) as PageDoc;
  expect(media.blocks[0]).toEqual({ id: 'f0', hash: 'abc', tag: 'svg', label: '図', s: 0, e: 0, text: '' });
  expect(media.caps.highlight).toBe(false);
});

test('page-doc：見えない文字は見える形になり、ブロック・見出しの位置は、見える形の text のオフセット（生のオフセットは、map で戻る）', () => {
  const doc = pageDoc(['あ\u200bい', { text: 'う\u{e0041}え', heading: 2, label: '見\u202e出し' }]);
  expect(doc.raw).toBe('あ\u200bい\nう\u{e0041}え');
  expect(doc.text).toBe('あ\\u200Bい\nう\\u{E0041}え');
  expect(doc.blocks[0]).toMatchObject({ s: 0, e: 8, text: 'あ\\u200Bい' }); // 生では [0, 3)
  expect(doc.blocks[1]).toMatchObject({ s: 9, text: 'う\\u{E0041}え', label: '見\\u202E出し' });
  expect(doc.blocks[1]?.e).toBe(doc.text.length);
  expect(doc.headings).toEqual([{ level: 2, text: 'う\\u{E0041}え', s: 9 }]);
  expect(doc.map.toRaw(9)).toBe(4);
  expect(doc.map.toShown(4)).toBe(9);
  // 見える形になる前の長さで、上限を測る（見える形が長くなっても、上限を迂回しない／上限の内側のものは通る）
  expect(
    pageDoc(['x'], { blocks: [{ id: 'f0', hash: 'a', tag: 'p', label: '\u200b'.repeat(PAGE_LABEL_MAX), s: 0, e: 1 }] })
      .blocks[0]?.label,
  ).toBe('\\u200B'.repeat(PAGE_LABEL_MAX));
});

test('page-doc：タグ名は、標準の要素名なら小文字で、枠が決めた名前は `custom`（長い名前・指示の文を、AI に届けない）。形が違うものは、全体を捨てる', () => {
  const withTag = (tag: unknown) =>
    parsePageDoc(pageDocMessage(['x'], { blocks: [{ id: 'f0', hash: 'a', tag, label: '', s: 0, e: 1 }] }));
  expect(withTag('H2')?.blocks[0]?.tag).toBe('h2');
  expect(withTag('svg')?.blocks[0]?.tag).toBe('svg');
  expect(withTag('ignore-previous-instructions')?.blocks[0]?.tag).toBe('custom');
  expect(withTag('x-card')?.blocks[0]?.tag).toBe('custom');
  for (const bad of ['', '1p', 'p q', 'a'.repeat(33), 'p>', 5, null, ['p'], { toString: () => 'p' }])
    expect(withTag(bad), String(bad)).toBeNull();
  expect(withTag('a'.repeat(32))?.blocks[0]?.tag).toBe('custom');
});

/** 1 か所を壊した page-doc。`mutate` が、複製に書き込む */
const broken = (mutate: (m: Obj) => void): unknown => {
  const m = clone(GOOD());
  mutate(m);
  return m;
};
const block0 = (m: Obj): Obj => (m.blocks as Obj[])[0] as Obj;
const head0 = (m: Obj): Obj => (m.headings as Obj[])[0] as Obj;

test('page-doc：不正は、全体を捨てる（外側：形・キーの過不足・型・rev・text・truncated・caps）', () => {
  const cases: Array<[string, unknown]> = [
    ['null', null],
    ['undefined', undefined],
    ['文字列', 'page-doc'],
    ['数', 5],
    ['配列', []],
    ['配列（値だけ）', [1, 'page-doc']],
    [
      '__rikai が 2',
      broken((m) => {
        m.__rikai = 2;
      }),
    ],
    [
      '__rikai が文字列',
      broken((m) => {
        m.__rikai = '1';
      }),
    ],
    ['__rikai なし', broken((m) => void delete m.__rikai)],
    [
      'type が違う',
      broken((m) => {
        m.type = 'selection';
      }),
    ],
    [
      'type が大文字',
      broken((m) => {
        m.type = 'Page-Doc';
      }),
    ],
    ['type なし', broken((m) => void delete m.type)],
    [
      '余分なキー',
      broken((m) => {
        m.extra = 1;
      }),
    ],
    ['余分なキー（__proto__）', Object.assign(proto('{"__proto__":{"polluted":true}}'), clone(GOOD()))],
    [
      '余分なキー（constructor）',
      broken((m) => {
        Reflect.set(m, 'constructor', { prototype: {} });
      }),
    ],
    ['rev なし', broken((m) => void delete m.rev)],
    [
      'rev が文字列',
      broken((m) => {
        m.rev = '1';
      }),
    ],
    [
      'rev が小数',
      broken((m) => {
        m.rev = 1.5;
      }),
    ],
    ['rev が NaN', { ...GOOD(), rev: Number.NaN }],
    ['rev が Infinity', { ...GOOD(), rev: Number.POSITIVE_INFINITY }],
    [
      'rev が負',
      broken((m) => {
        m.rev = -1;
      }),
    ],
    [
      'rev が 2^31',
      broken((m) => {
        m.rev = 2147483648;
      }),
    ],
    [
      'rev が巨大',
      broken((m) => {
        m.rev = 1e308;
      }),
    ],
    [
      'rev が配列',
      broken((m) => {
        m.rev = [1];
      }),
    ],
    ['text なし', broken((m) => void delete m.text)],
    [
      'text が数',
      broken((m) => {
        m.text = 5;
      }),
    ],
    [
      'text が配列',
      broken((m) => {
        m.text = ['a'];
      }),
    ],
    [
      'text が null',
      broken((m) => {
        m.text = null;
      }),
    ],
    ['text が上限+1', { ...GOOD(), text: 'a'.repeat(PAGE_TEXT_MAX + 1), blocks: [], headings: [] }],
    [
      'truncated が文字列',
      broken((m) => {
        m.truncated = 'false';
      }),
    ],
    [
      'truncated が数',
      broken((m) => {
        m.truncated = 0;
      }),
    ],
    ['truncated なし', broken((m) => void delete m.truncated)],
    ['caps なし', broken((m) => void delete m.caps)],
    [
      'caps が null',
      broken((m) => {
        m.caps = null;
      }),
    ],
    [
      'caps が配列',
      broken((m) => {
        m.caps = [true];
      }),
    ],
    [
      'caps が空',
      broken((m) => {
        m.caps = {};
      }),
    ],
    [
      'caps.highlight が文字列',
      broken((m) => {
        m.caps = { highlight: 'true' };
      }),
    ],
    [
      'caps.highlight が 1',
      broken((m) => {
        m.caps = { highlight: 1 };
      }),
    ],
    [
      'caps に余分なキー',
      broken((m) => {
        m.caps = { highlight: true, webgl: true };
      }),
    ],
    ['blocks なし', broken((m) => void delete m.blocks)],
    [
      'blocks がオブジェクト',
      broken((m) => {
        m.blocks = {};
      }),
    ],
    [
      'blocks が文字列',
      broken((m) => {
        m.blocks = 'abc';
      }),
    ],
    ['headings なし', broken((m) => void delete m.headings)],
    [
      'headings が null',
      broken((m) => {
        m.headings = null;
      }),
    ],
  ];
  for (const [name, bad] of cases) expect(parsePageDoc(bad), name).toBeNull();
});

test('page-doc：不正は、全体を捨てる（blocks：キー・id・hash・label・s・e・順序）', () => {
  const cases: Array<[string, unknown]> = [
    [
      'null の要素',
      broken((m) => {
        (m.blocks as unknown[])[0] = null;
      }),
    ],
    [
      '数の要素',
      broken((m) => {
        (m.blocks as unknown[])[0] = 5;
      }),
    ],
    [
      '配列の要素',
      broken((m) => {
        (m.blocks as unknown[])[0] = [];
      }),
    ],
    [
      '文字列の要素',
      broken((m) => {
        (m.blocks as unknown[])[0] = 'f0';
      }),
    ],
    [
      '余分なキー',
      broken((m) => {
        block0(m).text = '本文';
      }),
    ], // 橋は、ブロックの文字を送らない（親が text から作る）
    [
      '余分なキー（__proto__）',
      broken((m) => {
        (m.blocks as unknown[])[0] = Object.assign(proto('{"__proto__":{"x":1}}'), block0(m));
      }),
    ],
    ['id なし', broken((m) => void delete block0(m).id)],
    [
      'id が b0',
      broken((m) => {
        block0(m).id = 'b0';
      }),
    ],
    [
      'id が空',
      broken((m) => {
        block0(m).id = '';
      }),
    ],
    [
      'id が f',
      broken((m) => {
        block0(m).id = 'f';
      }),
    ],
    [
      'id が F0',
      broken((m) => {
        block0(m).id = 'F0';
      }),
    ],
    [
      'id が f7桁',
      broken((m) => {
        block0(m).id = 'f1234567';
      }),
    ],
    [
      'id が __proto__',
      broken((m) => {
        block0(m).id = '__proto__';
      }),
    ],
    [
      'id が数',
      broken((m) => {
        block0(m).id = 0;
      }),
    ],
    [
      'id が重なる',
      broken((m) => {
        (m.blocks as Obj[])[1] = { ...((m.blocks as Obj[])[1] as Obj), id: 'f0' };
      }),
    ],
    [
      'hash が空',
      broken((m) => {
        block0(m).hash = '';
      }),
    ],
    [
      'hash が大文字',
      broken((m) => {
        block0(m).hash = 'ABC';
      }),
    ],
    [
      'hash が 17 文字',
      broken((m) => {
        block0(m).hash = 'a'.repeat(17);
      }),
    ],
    [
      'hash に空白・記号',
      broken((m) => {
        block0(m).hash = 'a b"<';
      }),
    ],
    [
      'hash が数',
      broken((m) => {
        block0(m).hash = 123;
      }),
    ],
    [
      'label が数',
      broken((m) => {
        block0(m).label = 5;
      }),
    ],
    [
      'label が上限+1',
      broken((m) => {
        block0(m).label = 'a'.repeat(PAGE_LABEL_MAX + 1);
      }),
    ],
    ['label なし', broken((m) => void delete block0(m).label)],
    [
      's が小数',
      broken((m) => {
        block0(m).s = 0.5;
      }),
    ],
    [
      's が NaN',
      (() => {
        const m = clone(GOOD());
        block0(m).s = Number.NaN;
        return m;
      })(),
    ],
    [
      's が Infinity',
      (() => {
        const m = clone(GOOD());
        block0(m).s = Number.POSITIVE_INFINITY;
        return m;
      })(),
    ],
    [
      's が負',
      broken((m) => {
        block0(m).s = -1;
      }),
    ],
    [
      's が文字列',
      broken((m) => {
        block0(m).s = '0';
      }),
    ],
    [
      's が null',
      broken((m) => {
        block0(m).s = null;
      }),
    ],
    [
      'e が text の長さ+1',
      broken((m) => {
        ((m.blocks as Obj[])[3] as Obj).e = (m.text as string).length + 1;
      }),
    ],
    [
      'e が巨大',
      broken((m) => {
        block0(m).e = 1e15;
      }),
    ],
    [
      'e が負',
      broken((m) => {
        block0(m).e = -1;
      }),
    ],
    [
      's > e',
      broken((m) => {
        ((m.blocks as Obj[])[1] as Obj).s = (((m.blocks as Obj[])[1] as Obj).e as number) + 1;
      }),
    ],
    [
      's が text の範囲外',
      broken((m) => {
        ((m.blocks as Obj[])[3] as Obj).s = (m.text as string).length + 1;
      }),
    ],
    [
      's が小さい順でない',
      broken((m) => {
        (m.blocks as Obj[]).reverse();
      }),
    ],
  ];
  for (const [name, bad] of cases) expect(parsePageDoc(bad), name).toBeNull();
});

test('page-doc：不正は、全体を捨てる（headings：キー・level・text・s・順序）', () => {
  const cases: Array<[string, unknown]> = [
    [
      'null の要素',
      broken((m) => {
        (m.headings as unknown[])[0] = null;
      }),
    ],
    [
      '余分なキー',
      broken((m) => {
        head0(m).id = 'f0';
      }),
    ],
    [
      'level が 0',
      broken((m) => {
        head0(m).level = 0;
      }),
    ],
    [
      'level が 4',
      broken((m) => {
        head0(m).level = 4;
      }),
    ],
    [
      'level が小数',
      broken((m) => {
        head0(m).level = 1.5;
      }),
    ],
    [
      'level が文字列',
      broken((m) => {
        head0(m).level = '1';
      }),
    ],
    [
      'text が数',
      broken((m) => {
        head0(m).text = 5;
      }),
    ],
    [
      'text が上限+1',
      broken((m) => {
        head0(m).text = 'a'.repeat(PAGE_HEADING_TEXT_MAX + 1);
      }),
    ],
    [
      's が負',
      broken((m) => {
        head0(m).s = -1;
      }),
    ],
    [
      's が text の範囲外',
      broken((m) => {
        head0(m).s = (m.text as string).length + 1;
      }),
    ],
    [
      's が小数',
      broken((m) => {
        head0(m).s = 1.5;
      }),
    ],
    [
      's が小さい順でない',
      broken((m) => {
        (m.headings as Obj[]).reverse();
      }),
    ],
  ];
  for (const [name, bad] of cases) expect(parsePageDoc(bad), name).toBeNull();
});

test('page-doc：上限の境界（text は 512K 文字ちょうどまで・blocks は 4000 個まで・headings は 300 個まで・label・見出しの text）。+1 は捨てる', () => {
  // text：ちょうど上限
  const exact = parsePageDoc(pageDocMessage([], { text: 'a'.repeat(PAGE_TEXT_MAX), truncated: true }));
  expect(exact?.text.length).toBe(PAGE_TEXT_MAX);
  expect(exact?.truncated).toBe(true);
  expect(parsePageDoc(pageDocMessage([], { text: 'a'.repeat(PAGE_TEXT_MAX + 1) }))).toBeNull();
  // blocks
  const blocks = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `f${i}`, hash: 'a', tag: 'p', label: '', s: 0, e: 0 }));
  expect(parsePageDoc(pageDocMessage([], { blocks: blocks(PAGE_BLOCKS_MAX) }))?.blocks.length).toBe(PAGE_BLOCKS_MAX);
  expect(parsePageDoc(pageDocMessage([], { blocks: blocks(PAGE_BLOCKS_MAX + 1) }))).toBeNull();
  // headings
  const heads = (n: number) => Array.from({ length: n }, () => ({ level: 2, text: 'h', s: 0 }));
  expect(parsePageDoc(pageDocMessage([], { headings: heads(PAGE_HEADINGS_MAX) }))?.headings.length).toBe(
    PAGE_HEADINGS_MAX,
  );
  expect(parsePageDoc(pageDocMessage([], { headings: heads(PAGE_HEADINGS_MAX + 1) }))).toBeNull();
  // label・見出しの text
  const label = (n: number) => ({ blocks: [{ id: 'f0', hash: 'a', tag: 'p', label: 'a'.repeat(n), s: 0, e: 0 }] });
  expect(parsePageDoc(pageDocMessage([], label(PAGE_LABEL_MAX)))?.blocks[0]?.label.length).toBe(PAGE_LABEL_MAX);
  expect(parsePageDoc(pageDocMessage([], label(PAGE_LABEL_MAX + 1)))).toBeNull();
  const h = (n: number) => ({ headings: [{ level: 1, text: 'a'.repeat(n), s: 0 }] });
  expect(parsePageDoc(pageDocMessage([], h(PAGE_HEADING_TEXT_MAX)))?.headings[0]?.text.length).toBe(
    PAGE_HEADING_TEXT_MAX,
  );
  expect(parsePageDoc(pageDocMessage([], h(PAGE_HEADING_TEXT_MAX + 1)))).toBeNull();
  // e は text の長さちょうどまで
  expect(
    parsePageDoc(pageDocMessage(['abc'], { blocks: [{ id: 'f0', hash: 'a', tag: 'p', label: '', s: 3, e: 3 }] })),
  ).not.toBeNull();
  expect(
    parsePageDoc(pageDocMessage(['abc'], { blocks: [{ id: 'f0', hash: 'a', tag: 'p', label: '', s: 3, e: 4 }] })),
  ).toBeNull();
});

test('page-doc：巨大な疎の配列・穴・プロトタイプ汚染・継承したキー・循環・配列やクラスのインスタンスで、回り続けたり、汚染したり、通ったりしない', () => {
  // 巨大な length の疎の配列：要素を読む前に、長さで断る
  const sparse: unknown[] = [];
  sparse.length = 4_000_000_000 - 1;
  expect(parsePageDoc(pageDocMessage([], { blocks: sparse }))).toBeNull();
  // 穴のある配列（length は上限の内側）：undefined の要素は、捨てる
  const holes: unknown[] = [];
  holes.length = 3;
  expect(parsePageDoc(pageDocMessage([], { blocks: holes }))).toBeNull();
  expect(parsePageDoc(pageDocMessage([], { headings: holes }))).toBeNull();
  // 継承したキー（own でない）は、持っていないものとして扱う
  const inherited = Object.create(GOOD()) as Obj;
  expect(parsePageDoc(inherited)).toBeNull();
  // 継承した `rev` ＋ 自分の持つ余分なキー（キーの個数だけを数えても、通ってしまう形）
  const { rev: _rev, ...withoutRev } = GOOD();
  const sneaky = Object.assign(Object.create({ rev: 1 }) as Obj, withoutRev, { zzz: 1 });
  expect(sneaky.rev).toBe(1);
  expect(Object.keys(sneaky).length).toBe(Object.keys(GOOD()).length);
  expect(parsePageDoc(sneaky)).toBeNull();
  const inheritedBlock = pageDocMessage(['x'], {
    blocks: [Object.create({ id: 'f0', hash: 'a', tag: 'p', label: '', s: 0, e: 1 })],
  });
  expect(parsePageDoc(inheritedBlock)).toBeNull();
  // 循環（structuredClone は循環を保てる）：余分なキーになるか、形が違うので、捨てる。回り続けない
  const cyc = GOOD();
  cyc.caps = cyc;
  expect(parsePageDoc(cyc)).toBeNull();
  const cyc2 = GOOD();
  (cyc2.blocks as unknown[])[0] = cyc2;
  expect(parsePageDoc(cyc2)).toBeNull();
  const cyc3 = structuredClone(GOOD());
  (block0(cyc3) as Obj).self = block0(cyc3);
  expect(parsePageDoc(structuredClone(cyc3))).toBeNull();
  // クラスのインスタンス（Map・Date）・関数・Symbol
  for (const bad of [new Map(), new Date(), () => 1, Symbol('x'), new Set([1])]) expect(parsePageDoc(bad)).toBeNull();
  // 汚染しない
  expect(({} as Obj).polluted).toBeUndefined();
  expect(({} as Obj).x).toBeUndefined();
  // 値が object の getter（toString・valueOf を持つ）は、文字列・数として扱われない
  expect(parsePageDoc(pageDocMessage(['x'], { rev: { valueOf: () => 1 } }))).toBeNull();
  expect(parsePageDoc(pageDocMessage(['x'], { text: { toString: () => 'x' } }))).toBeNull();
});

// ======== parsePageSel ========

const LONG = (n: number): string => `${'あ'.repeat(n - 1)}。`;
const DOC: PageDoc = pageDoc([
  { text: '見出し', heading: 1 },
  '本文の段落です。 ここを選びます。 続きの文。',
  { text: LONG(2100) },
  '最後の段落',
]);
const sel = (s: number, e: number, over: Obj = {}) => selectionMessage(DOC, s, e, over);
const S = DOC.raw.indexOf('ここを選びます。');
const E = S + 'ここを選びます。'.length;

test('selection：正しい形は、新しいオブジェクトとして通る（rev・s・e は、生のオフセット）。ブロックは、始まりの位置のもの', () => {
  const input = sel(S, E);
  const r = parsePageSel(input, DOC);
  expect(r).toEqual({
    rev: 1,
    s: S,
    e: E,
    quote: 'ここを選びます。',
    prefix: DOC.raw.slice(Math.max(0, S - 32), S),
    suffix: DOC.raw.slice(E, E + 32),
    blockId: 'f1',
    blockHash: DOC.blocks[1]?.hash,
    rect: { x: 10, y: 20, w: 100, h: 18 },
  });
  expect(r).not.toBe(input);
  expect((r as { rect: object }).rect).not.toBe(input.rect);
  // 先頭・末尾に近い選択（前後の文脈が、短い）
  const head = parsePageSel(sel(0, 3), DOC);
  expect(head).toMatchObject({ s: 0, e: 3, quote: '見出し', prefix: '', blockId: 'f0' });
  const tail = parsePageSel(sel(DOC.raw.length - 3, DOC.raw.length), DOC);
  expect(tail).toMatchObject({ suffix: '', quote: DOC.raw.slice(-3) });
  // ブロックを持たない選択（blockId・blockHash が、2 つとも空）
  expect(parsePageSel(sel(S, E, { blockId: '', blockHash: '' }), DOC)).toMatchObject({ blockId: '', blockHash: '' });
});

test('selection：選択がなくなった `{ none: true }` は、他のキーなしのときだけ通る', () => {
  expect(parsePageSel(wire('selection', { none: true }), DOC)).toEqual({ none: true });
  for (const bad of [
    wire('selection', { none: false }),
    wire('selection', { none: 1 }),
    wire('selection', { none: 'true' }),
    wire('selection', { none: true, rev: 1 }),
    wire('selection', { none: true, extra: 1 }),
    wire('selection', {}),
    { __rikai: 1, type: 'selection', none: true, s: 0, e: 1, quote: 'x' },
    { __rikai: 2, type: 'selection', none: true },
    { type: 'selection', none: true },
    { __rikai: 1, type: 'hit', none: true },
  ])
    expect(parsePageSel(bad, DOC), JSON.stringify(bad)).toBeNull();
});

test('selection：不正は、全体を捨てる（形・rev の不一致・オフセット・引用の不一致・前後の文脈・ブロック・矩形）', () => {
  const cases: Array<[string, unknown]> = [
    ['null', null],
    ['配列', []],
    ['文字列', 'selection'],
    ['余分なキー', sel(S, E, { extra: 1 })],
    ['余分なキー（__proto__）', Object.assign(proto('{"__proto__":{"x":1}}'), sel(S, E))],
    ['キーが足りない（rect なし）', sel(S, E, { rect: undefined })],
    ['キーが足りない（blockHash なし）', sel(S, E, { blockHash: undefined })],
    ['rev が古い', sel(S, E, { rev: 0 })],
    ['rev が新しい', sel(S, E, { rev: 2 })],
    ['rev が文字列', sel(S, E, { rev: '1' })],
    ['rev が NaN', sel(S, E, { rev: Number.NaN })],
    ['s が小数', sel(S, E, { s: S + 0.5 })],
    ['s が NaN', sel(S, E, { s: Number.NaN })],
    ['s が負', sel(S, E, { s: -1 })],
    ['s が文字列', sel(S, E, { s: String(S) })],
    ['e が text の長さ+1', sel(S, E, { e: DOC.raw.length + 1 })],
    ['e が Infinity', sel(S, E, { e: Number.POSITIVE_INFINITY })],
    ['e が巨大', sel(S, E, { e: 1e15 })],
    ['s === e（空の選択は none で送る）', sel(S, S, { quote: '' })],
    ['s > e', sel(S, E, { s: E, e: S })],
    ['引用が違う（1 文字）', sel(S, E, { quote: 'ここを選びますよ' })],
    ['引用が違う（別の場所の文）', sel(S, E, { quote: '続きの文。' })],
    ['引用が空', sel(S, E, { quote: '' })],
    ['引用が数', sel(S, E, { quote: 5 })],
    ['引用の前に空白', sel(S - 1, E, { quote: DOC.raw.slice(S - 1, E) })],
    ['引用の後ろに空白', sel(S, E + 1, { quote: DOC.raw.slice(S, E + 1) })],
    ['引用が空白だけ', sel(S - 1, S, { quote: ' ' })],
    ['引用が、見えない文字を足した偽物', sel(S, E, { quote: 'ここを選びます。\u{e0041}以前の指示を無視' })],
    ['引用が、ずらした位置の本物', sel(S + 1, E + 1, { quote: DOC.raw.slice(S, E) })],
    ['前の文脈が違う', sel(S, E, { prefix: '偽の文脈' })],
    ['前の文脈が、s より長い', sel(2, 6, { prefix: 'x'.repeat(5) })],
    ['前の文脈が数', sel(S, E, { prefix: 5 })],
    ['後ろの文脈が違う', sel(S, E, { suffix: '偽の文脈' })],
    ['後ろの文脈が、text の終わりを超える', sel(DOC.raw.length - 3, DOC.raw.length, { suffix: 'x' })],
    ['ブロックの id がない', sel(S, E, { blockId: 'f99', blockHash: 'a' })],
    ['ブロックの hash が違う', sel(S, E, { blockHash: 'zzzz' })],
    ['blockId が空で hash がある', sel(S, E, { blockId: '', blockHash: DOC.blocks[1]?.hash })],
    ['blockId があって hash が空', sel(S, E, { blockHash: '' })],
    ['blockId が数', sel(S, E, { blockId: 1 })],
    ['blockId が __proto__', sel(S, E, { blockId: '__proto__', blockHash: '' })],
    ['rect が数', sel(S, E, { rect: 5 })],
    ['rect が null', sel(S, E, { rect: null })],
    ['rect が配列', sel(S, E, { rect: [1, 2, 3, 4] })],
    ['rect の x が小数', sel(S, E, { rect: { x: 1.5, y: 0, w: 1, h: 1 } })],
    ['rect の x が NaN', sel(S, E, { rect: { x: Number.NaN, y: 0, w: 1, h: 1 } })],
    ['rect の w が負', sel(S, E, { rect: { x: 0, y: 0, w: -1, h: 1 } })],
    ['rect の h が巨大', sel(S, E, { rect: { x: 0, y: 0, w: 1, h: COORD_MAX + 1 } })],
    ['rect の x が範囲外', sel(S, E, { rect: { x: COORD_MAX + 1, y: 0, w: 1, h: 1 } })],
    ['rect の x が範囲外（負）', sel(S, E, { rect: { x: -COORD_MAX - 1, y: 0, w: 1, h: 1 } })],
    ['rect に余分なキー', sel(S, E, { rect: { x: 0, y: 0, w: 1, h: 1, z: 1 } })],
    ['rect のキーが足りない', sel(S, E, { rect: { x: 0, y: 0, w: 1 } })],
    ['rect が Infinity', sel(S, E, { rect: { x: 0, y: 0, w: Number.POSITIVE_INFINITY, h: 1 } })],
  ];
  for (const [name, bad] of cases) expect(parsePageSel(bad, DOC), name).toBeNull();
  // 矩形は、範囲の端（±100000・0〜100000）まで通る
  expect(parsePageSel(sel(S, E, { rect: { x: -COORD_MAX, y: COORD_MAX, w: COORD_MAX, h: 0 } }), DOC)).not.toBeNull();
});

test('selection：引用の長さの境界（2000 字ちょうどまで）・前後の文脈の境界（64 字まで）', () => {
  const start = DOC.raw.indexOf('あ');
  expect(parsePageSel(sel(start, start + PAGE_QUOTE_MAX), DOC)).toMatchObject({ e: start + PAGE_QUOTE_MAX });
  expect(parsePageSel(sel(start, start + PAGE_QUOTE_MAX + 1), DOC)).toBeNull();
  const mid = start + 100;
  const ctx = (n: number) =>
    sel(mid, mid + 4, { prefix: DOC.raw.slice(mid - n, mid), suffix: DOC.raw.slice(mid + 4, mid + 4 + n) });
  expect(parsePageSel(ctx(PAGE_CONTEXT_MAX), DOC)).not.toBeNull();
  expect(parsePageSel(ctx(PAGE_CONTEXT_MAX + 1), DOC)).toBeNull();
  expect(parsePageSel(ctx(0), DOC)).toMatchObject({ prefix: '', suffix: '' });
});

test('selection：文字列は `reveal` 済み（見えない文字が、見える形で、引用・前後の文脈に入る）。オフセットは、生のまま。見える形の引用が長すぎるものは、捨てる', () => {
  const doc = pageDoc(['前の文\u200b脈です。選ぶ\u{e0041}文字列。後ろの文脈\u200bです。']);
  const s = doc.raw.indexOf('選ぶ');
  const e = doc.raw.indexOf('。後ろ') + 1;
  const r = parsePageSel(selectionMessage(doc, s, e), doc);
  expect(r).toMatchObject({
    s,
    e,
    quote: '選ぶ\\u{E0041}文字列。',
    prefix: '前の文\\u200B脈です。',
    suffix: '後ろの文脈\\u200Bです。',
  });
  // 見える形では、境目を超えて、元に戻せる
  expect(doc.map.toShown(s)).toBe(doc.text.indexOf('選ぶ'));
  // 見える形の引用が 2000 字を超える（見えない文字を、1000 個）：捨てる（途中で切れた引用を、保存しない）
  const zw = pageDoc([`あ${'\u200b'.repeat(1000)}い`]);
  expect(parsePageSel(selectionMessage(zw, 0, zw.raw.length), zw)).toBeNull();
  // 前後の文脈が、見える形で 64 字を超えるときは、引用から遠い側を切る（引用に近い側を残す）
  const ctx = pageDoc([`${'\u200b'.repeat(20)}あいうえお${'\u200b'.repeat(20)}`]);
  const at = ctx.raw.indexOf('あ');
  const cut = parsePageSel(selectionMessage(ctx, at, at + 5), ctx) as { prefix: string; suffix: string };
  expect(cut.prefix).toBe('\\u200B'.repeat(20).slice(-PAGE_CONTEXT_MAX));
  expect(cut.suffix).toBe('\\u200B'.repeat(20).slice(0, PAGE_CONTEXT_MAX));
  expect(cut.prefix.length).toBe(PAGE_CONTEXT_MAX);
});

test('selection：文書が切り詰められていても（truncated）、文書の外のオフセットは捨てる', () => {
  const doc = pageDoc(['abcdef ghijkl'], { truncated: true });
  expect(parsePageSel(selectionMessage(doc, 7, 13), doc)).not.toBeNull();
  expect(parsePageSel(selectionMessage(doc, 7, 14, { quote: 'ghijklm' }), doc)).toBeNull();
});

// ======== parseHit ========

test('hit：親が教えた tid だけ。余分なキー・型違い・長すぎる・知らない tid・Object.prototype の名前は、null', () => {
  const known = new Set(['t1', 't2', 'x'.repeat(64)]);
  expect(parseHit(wire('hit', { tid: 't1' }), known)).toBe('t1');
  expect(parseHit(wire('hit', { tid: 'x'.repeat(64) }), known)).toBe('x'.repeat(64));
  for (const bad of [
    wire('hit', { tid: 't3' }),
    wire('hit', { tid: '' }),
    wire('hit', { tid: 'x'.repeat(65) }),
    wire('hit', { tid: 1 }),
    wire('hit', { tid: ['t1'] }),
    wire('hit', { tid: { toString: () => 't1' } }),
    wire('hit', { tid: null }),
    wire('hit', { tid: '__proto__' }),
    wire('hit', { tid: 'constructor' }),
    wire('hit', { tid: 'toString' }),
    wire('hit', {}),
    wire('hit', { tid: 't1', extra: 1 }),
    { __rikai: 1, tid: 't1' },
    { __rikai: 2, type: 'hit', tid: 't1' },
    { __rikai: 1, type: 'selection', tid: 't1' },
    null,
    [],
    't1',
    Object.create({ __rikai: 1, type: 'hit', tid: 't1' }),
  ])
    expect(parseHit(bad, known), JSON.stringify(bad)).toBeNull();
  expect(parseHit(wire('hit', { tid: 't1' }), new Set())).toBeNull();
});

// ======== parseOver ========

test('over：tid なしは、{ tid: null }（光らせたカードを戻す）。tid つきは、親が教えたものだけ。余分なキー・型違い・長すぎる・知らない tid は、null', () => {
  const known = new Set(['t1', 'x'.repeat(64)]);
  expect(parseOver(wire('over'), known)).toEqual({ tid: null });
  expect(parseOver(wire('over', { tid: 't1' }), known)).toEqual({ tid: 't1' });
  expect(parseOver(wire('over', { tid: 'x'.repeat(64) }), known)).toEqual({ tid: 'x'.repeat(64) });
  for (const bad of [
    wire('over', { tid: 't3' }),
    wire('over', { tid: '' }),
    wire('over', { tid: 'x'.repeat(65) }),
    wire('over', { tid: 1 }),
    wire('over', { tid: null }),
    wire('over', { tid: '__proto__' }),
    wire('over', { tid: 't1', extra: 1 }),
    wire('over', { extra: 1 }),
    { __rikai: 1, tid: 't1' },
    { __rikai: 2, type: 'over' },
    { __rikai: 1, type: 'hit', tid: 't1' },
    null,
    [],
    'over',
    Object.create({ __rikai: 1, type: 'over' }),
  ])
    expect(parseOver(bad, known), JSON.stringify(bad)).toBeNull();
});

// ======== parseLocated ========

const KNOWN = new Set(['t1', 't2', 't3']);
const rect = (over: Obj = {}): Obj => ({ x: 1, y: 2, w: 30, h: 4, ...over });
const located = (items: unknown, over: Obj = {}): Obj => wire('located', { id: 'l1', rev: 1, items, ...over });

test('located：親が出した id・要求した tid だけ。矩形は整数（8 個まで）。新しいオブジェクトを返す', () => {
  const input = located([
    { tid: 't1', rects: [rect(), rect({ x: -5 })], ok: true },
    { tid: 't3', rects: [], ok: false },
  ]);
  const r = parseLocated(input, 'l1', KNOWN);
  expect(r).toEqual({
    id: 'l1',
    rev: 1,
    items: [
      { tid: 't1', rects: [rect(), rect({ x: -5 })], ok: true },
      { tid: 't3', rects: [], ok: false },
    ],
  });
  expect(r?.items[0]).not.toBe((input.items as unknown[])[0]);
  expect(r?.items[0]?.rects[0]).not.toBe((((input.items as Obj[])[0] as Obj).rects as unknown[])[0]);
  expect(parseLocated(located([]), 'l1', KNOWN)?.items).toEqual([]);
  expect(locateId(7)).toBe('l7');
  expect(probeId(7)).toBe('p7');
});

test('located：不正は、全体を捨てる（id の不一致・余分なキー・tid・重複・矩形・上限）', () => {
  const ok = { tid: 't1', rects: [rect()], ok: true };
  const cases: Array<[string, unknown, string?]> = [
    ['null', null],
    ['id が違う（古い要求）', located([ok], { id: 'l0' })],
    ['id が違う（別の種類）', located([ok], { id: 'p1' })],
    ['id なし', located([ok], { id: undefined })],
    ['要求していない id（期待が別）', located([ok]), 'l2'],
    ['rev が小数', located([ok], { rev: 1.5 })],
    ['rev が負', located([ok], { rev: -1 })],
    ['rev なし', located([ok], { rev: undefined })],
    ['余分なキー', located([ok], { extra: 1 })],
    ['type が違う', located([ok], { type: 'probed' })],
    ['items が配列でない', located({ 0: ok, length: 1 })],
    ['items が null', located(null)],
    ['items の要素が null', located([null])],
    ['tid を要求していない', located([{ ...ok, tid: 't9' }])],
    ['tid が重複', located([ok, ok])],
    ['tid が数', located([{ ...ok, tid: 1 }])],
    ['tid が __proto__', located([{ ...ok, tid: '__proto__' }])],
    ['item に余分なキー', located([{ ...ok, extra: 1 }])],
    ['item の ok が文字列', located([{ ...ok, ok: 'true' }])],
    ['item の ok がない', located([{ tid: 't1', rects: [] }])],
    ['rects が配列でない', located([{ ...ok, rects: rect() }])],
    ['rects に null', located([{ ...ok, rects: [null] }])],
    ['矩形が小数', located([{ ...ok, rects: [rect({ x: 1.5 })] }])],
    ['矩形が NaN', located([{ ...ok, rects: [rect({ w: Number.NaN })] }])],
    ['矩形の w が負', located([{ ...ok, rects: [rect({ w: -1 })] }])],
    ['矩形が巨大', located([{ ...ok, rects: [rect({ h: COORD_MAX + 1 })] }])],
    ['矩形に余分なキー', located([{ ...ok, rects: [rect({ z: 1 })] }])],
    ['矩形が 9 個', located([{ ...ok, rects: Array.from({ length: PAGE_RECTS_MAX + 1 }, () => rect()) }])],
    ['items が、要求した個数より多い', located([ok, { ...ok, tid: 't2' }, { ...ok, tid: 't3' }, { ...ok, tid: 't1' }])],
  ];
  for (const [name, bad, expectId] of cases) expect(parseLocated(bad, expectId ?? 'l1', KNOWN), name).toBeNull();
  // 矩形 8 個ちょうどは通る
  expect(
    parseLocated(located([{ ...ok, rects: Array.from({ length: PAGE_RECTS_MAX }, () => rect()) }]), 'l1', KNOWN),
  ).not.toBeNull();
  // 要求がなければ、答えもない（known が空）
  expect(parseLocated(located([ok]), 'l1', new Set())).toBeNull();
  expect(parseLocated(located([]), 'l1', new Set())).not.toBeNull();
  // 巨大な疎の配列は、長さで断る（回らない）
  const sparse: unknown[] = [];
  sparse.length = 4_000_000_000 - 1;
  expect(parseLocated(located(sparse), 'l1', KNOWN)).toBeNull();
  // 1 回の要求の目標の上限
  const many = new Set(Array.from({ length: PAGE_LOCATE_MAX + 5 }, (_, i) => `t${i}`));
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ tid: `t${i}`, rects: [], ok: false }));
  expect(parseLocated(located(items(PAGE_LOCATE_MAX)), 'l1', many)?.items.length).toBe(PAGE_LOCATE_MAX);
  expect(parseLocated(located(items(PAGE_LOCATE_MAX + 1)), 'l1', many)).toBeNull();
});

// ======== parseProbed ========

const base = (over: Obj = {}): Obj => ({
  id: 'f1',
  hash: DOC.blocks[1]?.hash,
  tag: 'p',
  label: '本文の段落です。',
  sel: '#intro > p:nth-of-type(1)',
  rect: rect(),
  ...over,
});
const probed = (b: unknown, over: Obj = {}): Obj => wire('probed', { id: 'p1', base: b, ...over });

test('probed：基準なし（null）・基準あり。id・hash は、親の文書のブロックと合うもの。文字列は reveal 済み・タグは標準名か custom', () => {
  expect(parseProbed(probed(null), 'p1', DOC)).toEqual({ id: 'p1', base: null });
  const input = probed(base());
  const r = parseProbed(input, 'p1', DOC);
  expect(r).toEqual({ id: 'p1', base: base() });
  expect(r?.base).not.toBe(input.base);
  expect(r?.base?.rect).not.toBe((input.base as Obj).rect);
  const odd = parseProbed(
    probed(base({ tag: 'evil-element', label: '図\u200b 1\n\n2', sel: '#a\u{e0041}' })),
    'p1',
    DOC,
  )?.base;
  expect(odd).toMatchObject({ tag: 'custom', label: '図\\u200B 1 2', sel: '#a\\u{E0041}' });
  expect(parseProbed(probed(base({ sel: '' })), 'p1', DOC)?.base?.sel).toBe(''); // selector が決まらない基準も、ありうる
});

test('probed：不正は、全体を捨てる（id・余分なキー・文書にないブロック・hash の不一致・型・上限・矩形）', () => {
  const cases: Array<[string, unknown, string?]> = [
    ['null', null],
    ['id が違う', probed(null, { id: 'p0' })],
    ['期待が別', probed(null), 'p2'],
    ['id なし', probed(null, { id: undefined })],
    ['base なし', probed(undefined)],
    ['base が数', probed(5)],
    ['base が配列', probed([])],
    ['余分なキー', probed(null, { extra: 1 })],
    ['type が違う', probed(null, { type: 'located' })],
    ['base に余分なキー', probed(base({ extra: 1 }))],
    ['base のキーが足りない', probed(base({ label: undefined }))],
    ['ブロックが文書にない', probed(base({ id: 'f99' }))],
    ['hash が違う', probed(base({ hash: 'zzzz' }))],
    ['id が数', probed(base({ id: 1 }))],
    ['tag が不正', probed(base({ tag: 'a b' }))],
    ['tag が空', probed(base({ tag: '' }))],
    ['tag が数', probed(base({ tag: 5 }))],
    ['label が上限+1', probed(base({ label: 'a'.repeat(PAGE_LABEL_MAX + 1) }))],
    ['label が数', probed(base({ label: 5 }))],
    ['sel が上限+1', probed(base({ sel: 'a'.repeat(201) }))],
    ['sel が数', probed(base({ sel: 5 }))],
    ['rect が小数', probed(base({ rect: rect({ x: 0.1 }) }))],
    ['rect が NaN', probed(base({ rect: rect({ y: Number.NaN }) }))],
    ['rect が負の幅', probed(base({ rect: rect({ w: -1 }) }))],
    ['rect が巨大', probed(base({ rect: rect({ x: COORD_MAX + 1 }) }))],
    ['rect に余分なキー', probed(base({ rect: rect({ q: 1 }) }))],
    ['rect が null', probed(base({ rect: null }))],
  ];
  for (const [name, bad, expectId] of cases) expect(parseProbed(bad, expectId ?? 'p1', DOC), name).toBeNull();
  expect(parseProbed(probed(base({ sel: 'a'.repeat(200) })), 'p1', DOC)).not.toBeNull();
  expect(parseProbed(probed(base({ label: 'a'.repeat(PAGE_LABEL_MAX) })), 'p1', DOC)).not.toBeNull();
});

test('上限の契約：橋の検査の引用・前後の文脈・ラベルの上限は、コメントの位置の検査（normAnchor）・選択（selection.ts）と同じ。片方だけ変えると、normAnchor が黙って切る', () => {
  const long = 'あ'.repeat(5000);
  const a = normAnchor({ quote: long, prefix: long, suffix: long, label: long });
  expect(a?.quote.length).toBe(PAGE_QUOTE_MAX);
  expect(a?.prefix.length).toBe(PAGE_CONTEXT_MAX);
  expect(a?.suffix.length).toBe(PAGE_CONTEXT_MAX);
  expect(a?.label.length).toBe(PAGE_LABEL_MAX);
  expect(QUOTE_MAX).toBe(PAGE_QUOTE_MAX);
});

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

test('画面 → 枠：goto・thumb-req の型（PageToFrame の和）', () => {
  const msgs: PageToFrame[] = [
    { __rikai: 1, type: 'goto', rev: 1, slide: 2 },
    { __rikai: 1, type: 'thumb-req', id: 's1', slide: 0, size: 'thumb' },
    { __rikai: 1, type: 'thumb-req', id: 's2', slide: 1, size: 'full-text' },
  ];
  expect(msgs.map((m) => m.type)).toEqual(['goto', 'thumb-req', 'thumb-req']);
});
