// ボード（F78）の契約（`shared/board.ts`）：`normBoard`（敵意のある入力・上限・見える化・`asset` の読み捨て）・保存の形（`serializeBoard`・`readBoard`）・画像の名前・`boardRefOf`・
// `locateBoard`（same・older・moved・review・orphan）・`boardNo`（番号）・`diffBoards`。資料・題は、作り物。
import { expect, test } from 'vitest';
import {
  BOARD_FRAMES_MAX,
  BOARD_JSON_MAX,
  BOARD_LABELS,
  type Board,
  type BoardNoThread,
  boardImageName,
  boardLabelOfText,
  boardNo,
  boardRefOf,
  diffBoards,
  imageExtKind,
  imageNameError,
  isFrameWide,
  locateBoard,
  normBoard,
  readBoard,
  serializeBoard,
  threadSeq,
} from '../../src/shared/board';
import type { Anchor, BoardMark } from '../../src/shared/types';

const f = (id: string, image = `${id}.png`, title = id, extra: Record<string, unknown> = {}) => ({
  id,
  image,
  title,
  ...extra,
});
const GOOD = {
  aspect: '16:9',
  frames: [f('a', 'a.png', '始まり', { caption: '説明', note: 'メモ', change: '直した' }), f('b')],
};

/** 検査して、誤りの一覧（成功なら空）を返す */
function errorsOf(raw: unknown, lenient = false): string[] {
  const errs: string[] = [];
  const r = normBoard(raw, 'board', errs, { lenient });
  if (errs.length) expect(r).toBeNull();
  return errs;
}
const ok = (raw: unknown): Board => {
  const errs: string[] = [];
  const b = normBoard(raw, 'board', errs);
  expect(errs).toEqual([]);
  return b as Board;
};

const asset = (sha: string, rev = 1, hist: unknown[] = []) => ({ w: 40, h: 30, sha, rev, hist });
const SHA1 = '0123456789abcdef';
const SHA2 = 'fedcba9876543210';

// ---- normBoard ----

test('normBoard：正しい入力は、新しいオブジェクトに整える。キーの順は aspect・frames／id・image・title・caption・note・change。aspect の既定は 4:3', () => {
  const b = ok({ frames: [{ change: 'c', note: 'n', caption: 'x', title: 't', image: 'a.png', id: 'a' }] });
  expect(b).toEqual({
    aspect: '4:3',
    frames: [{ id: 'a', image: 'a.png', title: 't', caption: 'x', note: 'n', change: 'c' }],
  });
  expect(Object.keys(b.frames[0] as object)).toEqual(['id', 'image', 'title', 'caption', 'note', 'change']);
  const again = ok(GOOD);
  expect(again).not.toBe(GOOD);
  expect(again.frames[0]).not.toBe(GOOD.frames[0]);
});

test('normBoard：JSON のオブジェクトだけ（文字・配列・null は断る。JSON を文字にしたものは、その旨）', () => {
  expect(errorsOf(JSON.stringify(GOOD))).toEqual([
    'board は JSON のオブジェクトで指定してください（JSON を文字にしたものは不可）',
  ]);
  expect(errorsOf([])).toEqual(['board は JSON のオブジェクトで指定してください']);
  expect(errorsOf(null)).toEqual(['board は JSON のオブジェクトで指定してください']);
  expect(errorsOf(7)).toEqual(['board は JSON のオブジェクトで指定してください']);
});

test('normBoard：frames は 1〜100 個の配列。足りない・配列でない・多すぎるは断る（巨大な配列は、回さずに断る）', () => {
  expect(errorsOf({})).toEqual(['board.frames が必要です']);
  expect(errorsOf({ frames: {} })).toEqual(['board.frames は配列で指定してください']);
  expect(errorsOf({ frames: [] })).toEqual(['board.frames は 1 個以上']);
  const many = (n: number) => ({ frames: Array.from({ length: n }, (_, i) => f(`f${i}`)) });
  expect(errorsOf(many(BOARD_FRAMES_MAX))).toEqual([]);
  expect(errorsOf(many(BOARD_FRAMES_MAX + 1))).toEqual([`board.frames は ${BOARD_FRAMES_MAX} 個まで`]);
  expect(errorsOf({ frames: new Array(5_000_000) })).toEqual([`board.frames は ${BOARD_FRAMES_MAX} 個まで`]);
});

test('normBoard：未知のキーは断る（近い名前を案内）。座標・印のキーは「書けません」。誤りは、すべて集める', () => {
  const errs = errorsOf({ frames: [f('a', 'a.png', 't', { captoin: 'x', x: 1, marks: [] })], zoom: 2 });
  expect(errs).toContain('board.zoom は使えません（使えるキー：aspect・music・frames）');
  expect(errs).toContain('board.frames[0].captoin は使えません。`caption` では？');
  expect(errs).toContain('board.frames[0].x は使えません（座標・印は書けません。印は、人が画面で書きます）');
  expect(errs).toContain('board.frames[0].marks は使えません（座標・印は書けません。印は、人が画面で書きます）');
  expect(errs).toHaveLength(4);
});

test('normBoard：id は英数字で始まる 64 字までの識別子・ボードの中で一意。画像の名前・題は必須', () => {
  expect(errorsOf({ frames: [f('a'), f('a')] })).toEqual(['board.frames[1].id が重複しています']);
  for (const bad of ['', '-a', 'a b', 'a>b', 'a#2', 'x'.repeat(65), 'あ']) {
    expect(errorsOf({ frames: [f(bad, 'a.png', 't')] }), bad).toEqual([
      'board.frames[0].id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）',
    ]);
  }
  expect(errorsOf({ frames: [f('x'.repeat(64))] })).toEqual([]);
  expect(errorsOf({ frames: [{ title: 't', image: 'a.png' }] })).toEqual(['board.frames[0].id が必要です']);
  expect(errorsOf({ frames: [{ id: 'a', image: 'a.png' }] })).toEqual(['board.frames[0].title が必要です']);
  expect(errorsOf({ frames: [{ id: 'a', title: 't' }] })).toEqual([
    'board.frames[0].image が必要です（assets/ の中の画像の名前。動画は video か takes）',
  ]);
  expect(errorsOf({ frames: [{ id: 'a', image: 'a.png', title: '   ' }] })).toEqual(['board.frames[0].title が空']);
  expect(errorsOf({ frames: [{ id: 5, image: 'a.png', title: 't' }] })).toEqual([
    'board.frames[0].id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）',
  ]);
});

test('normBoard：継承したキー・__proto__ を、値として拾わない', () => {
  const inherited = Object.create({ frames: [f('a')], aspect: '1:1' });
  expect(errorsOf(inherited)).toEqual(['board.frames が必要です']);
  const proto = JSON.parse(
    '{"frames":[{"id":"a","image":"a.png","title":"t","__proto__":{"caption":"x"}}],"__proto__":{"aspect":"1:1"}}',
  );
  const errs = errorsOf(proto);
  expect(errs).toEqual([
    'board.__proto__ は使えません（使えるキー：aspect・music・frames）',
    'board.frames[0].__proto__ は使えません（使えるキー：id・image・video・takes・title・caption・note・change・sec・asset）',
  ]);
  const lenient = normBoard(proto, 'board', [], { lenient: true });
  expect(lenient).toEqual({ aspect: '4:3', frames: [{ id: 'a', image: 'a.png', title: 't' }] });
  expect(Object.hasOwn(lenient?.frames[0] as object, 'caption')).toBe(false);
});

test('normBoard：文字の上限はコードポイントで数える（題 80・説明 300・メモ 200・変更 300）。超えたものだけ、断る', () => {
  const at = (key: string, n: number, ch = 'あ') =>
    errorsOf({
      frames: [f('a', 'a.png', key === 'title' ? ch.repeat(n) : 't', key === 'title' ? {} : { [key]: ch.repeat(n) })],
    });
  for (const [key, max] of [
    ['title', 80],
    ['caption', 300],
    ['note', 200],
    ['change', 300],
  ] as const) {
    expect(at(key, max), key).toEqual([]);
    expect(at(key, max, '😀'), `${key} 絵文字（UTF-16 では 2 つ）`).toEqual([]);
    expect(at(key, max + 1), key).toEqual([`board.frames[0].${key} は ${max} 字まで`]);
    expect(at(key, max * 13), `${key} 巨大`).toEqual([`board.frames[0].${key} は ${max} 字まで`]);
  }
});

test('normBoard：見えない・紛らわしい文字は、見える形（\\uXXXX）にする。改行・連続した空白は、空白 1 つ。空の任意項目は書かない', () => {
  const b = ok({
    frames: [{ id: 'a', image: 'a.png', title: 'a\u202Eb', caption: '1行目\n\n  2行目\t3', note: '  ', change: '' }],
  });
  expect(b.frames[0]).toEqual({ id: 'a', image: 'a.png', title: 'a\\u202Eb', caption: '1行目 2行目 3' });
});

test('normBoard：aspect は列挙の語だけ', () => {
  for (const a of ['4:3', '16:9', '3:4', '9:16', '1:1']) expect(ok({ aspect: a, frames: [f('a')] }).aspect).toBe(a);
  expect(errorsOf({ aspect: '2:1', frames: [f('a')] })).toEqual([
    'board.aspect は 4:3 / 16:9 / 3:4 / 9:16 / 1:1 のどれか',
  ]);
  expect(errorsOf({ aspect: 43, frames: [f('a')] })).toHaveLength(1);
});

test('normBoard：保存する形（asset・hist を含む）で 512KB まで。見える化で膨らむ文字を、上限まで詰めると断る', () => {
  const heavy = (n: number) => ({
    frames: Array.from({ length: n }, (_, i) =>
      f(`f${i}`, 'a.png', '\u202e'.repeat(80), {
        caption: '\u202e'.repeat(300),
        note: '\u202e'.repeat(200),
        change: '\u202e'.repeat(300),
      }),
    ),
  });
  expect(errorsOf(heavy(10))).toEqual([]);
  const errs = errorsOf(heavy(100));
  expect(errs).toEqual([`board が大きすぎます（保存する形で ${BOARD_JSON_MAX / 1024}KB まで）`]);
});

test('normBoard：asset は、書くとき読み捨てる（sha を偽っても、効かない）。読むとき（lenient）は、形の合うものだけ読む', () => {
  const forged = {
    frames: [f('a', 'a.png', 't', { asset: asset(SHA1, 9, [{ image: 'x.png', w: 1, h: 1, sha: SHA2, rev: 1 }]) })],
  };
  expect(ok(forged).frames[0]).toEqual({ id: 'a', image: 'a.png', title: 't' });
  expect(errorsOf({ frames: [f('a', 'a.png', 't', { asset: 'garbage' })] })).toEqual([]);
  const read = normBoard(forged, 'board', [], { lenient: true });
  expect(read?.frames[0]?.asset).toEqual({
    w: 40,
    h: 30,
    sha: SHA1,
    rev: 9,
    hist: [{ image: 'x.png', w: 1, h: 1, sha: SHA2, rev: 1 }],
  });
  // 形の合わない asset は、読み捨てる（sha が 16 桁の 16 進でない・rev が 0・hist が 9 件・hist の画像名が不正）
  const bad = (a: unknown) =>
    normBoard({ frames: [f('a', 'a.png', 't', { asset: a })] }, 'board', [], { lenient: true })?.frames[0]?.asset;
  expect(bad({ ...asset('XYZ') })).toBeUndefined();
  expect(bad(asset(SHA1, 0))).toBeUndefined();
  expect(
    bad(
      asset(
        SHA1,
        1,
        Array.from({ length: 9 }, () => ({ image: 'x.png', w: 1, h: 1, sha: SHA2, rev: 1 })),
      ),
    ),
  ).toBeUndefined();
  expect(bad(asset(SHA1, 1, [{ image: '../x.png', w: 1, h: 1, sha: SHA2, rev: 1 }]))).toBeUndefined();
  expect(bad({ ...asset(SHA1), w: 1.5 })).toBeUndefined();
});

// ---- 画像の名前 ----

test('boardImageName：assets/ の直下の名前・png・jpg・jpeg・gif・webp だけ。assets/ の接頭辞は 1 つだけ落とす。穴を断る', () => {
  expect(boardImageName('a.png')).toBe('a.png');
  expect(boardImageName('assets/a.png')).toBe('a.png');
  expect(boardImageName('A.JPEG')).toBe('A.JPEG');
  expect(boardImageName('画面 1（最初）.webp')).toBe('画面 1（最初）.webp');
  for (const bad of [
    'assets/assets/a.png',
    '../a.png',
    'a/b.png',
    'a\\b.png',
    '..',
    'a..png',
    '.hidden.png',
    ' a.png',
    'a.png ',
    'a.png.',
    'CON.png',
    'nul.PNG',
    'a.svg',
    'a.svgz',
    'a.png.svg',
    'a',
    'png',
    '',
    'a\u0000.png',
    'a\u202e.png',
    `${'x'.repeat(130)}.png`,
    // `%`：資料の画像の URL の組み立て（assetSrcOfRef）が、名前を「戻して、エンコードし直す」ので、検査した名前と別のファイルを指しうる
    'a%2Fb.png',
    '100%25.png',
    '100%.png',
    '%2e%2e.png',
    'assets/a%2Fb.png',
  ])
    expect(boardImageName(bad), JSON.stringify(bad)).toBeNull();
  for (const bad of [null, undefined, 5, {}, ['a.png']]) expect(boardImageName(bad)).toBeNull();
  expect(imageNameError('a%2Fb.png')).toMatch(/^名前に % は使えません/);
  expect(imageNameError('a.svg')).toBe('名前が使えません（assets/ の直下の、png・jpg・gif・webp だけ）');
  expect(imageExtKind('a.jpeg')).toBe('jpg');
  expect(imageExtKind('a.JPG')).toBe('jpg');
  expect(imageExtKind('a.webp')).toBe('webp');
});

// ---- 保存の形 ----

test('serializeBoard：決まった形（2 字下げ・キーの順・末尾の改行）で、何度作っても同じ。asset は frame の最後', () => {
  const b = ok(GOOD);
  expect(serializeBoard(b)).toBe(serializeBoard(ok(JSON.parse(serializeBoard(b)))));
  expect(
    serializeBoard(b).startsWith(
      '{\n  "aspect": "16:9",\n  "frames": [\n    {\n      "id": "a",\n      "image": "a.png",\n      "title": "始まり",\n      "caption"',
    ),
  ).toBe(true);
  expect(serializeBoard(b).endsWith('}\n')).toBe(true);
  expect(serializeBoard(b)).not.toContain('"note": ""');
  const withAsset: Board = {
    ...b,
    frames: [
      { ...(b.frames[0] as object), asset: asset(SHA1) } as Board['frames'][number],
      b.frames[1] as Board['frames'][number],
    ],
  };
  const text = serializeBoard(withAsset);
  expect(text).toContain(
    '      "change": "直した",\n      "asset": {\n        "w": 40,\n        "h": 30,\n        "sha": "0123456789abcdef",\n        "rev": 1,\n        "hist": []\n      }\n    },',
  );
  expect(readBoard(text)).toEqual(withAsset);
});

test('readBoard：寛容（未知のキーを捨てる）・壊れた JSON は null・検査に通らないものも null', () => {
  expect(readBoard('{')).toBeNull();
  expect(readBoard('[]')).toBeNull();
  expect(readBoard('{"frames":[]}')).toBeNull();
  expect(readBoard('{"zoom":1,"frames":[{"id":"a","image":"a.png","title":"t","x":3}]}')).toEqual({
    aspect: '4:3',
    frames: [{ id: 'a', image: 'a.png', title: 't' }],
  });
});

// ---- boardRefOf ----

test('boardRefOf：付け先の手がかり（位置・題・画像の版）を、いまのボードから付ける。題は 120 字まで。id がなければ null', () => {
  const b = ok({ frames: [f('a'), f('b', 'b.png', 'あ'.repeat(80))] });
  const withRev: Board = {
    ...b,
    frames: [
      b.frames[0] as Board['frames'][number],
      { ...(b.frames[1] as Board['frames'][number]), asset: { w: 1, h: 1, sha: SHA1, rev: 3, hist: [] } },
    ],
  };
  expect(boardRefOf(withRev, { frame: { id: 'a' } })).toEqual({ frame: { id: 'a', image: 'a.png', n: 1, title: 'a' } });
  expect(boardRefOf(withRev, { frame: { id: 'b' } })?.frame).toEqual({
    id: 'b',
    image: 'b.png',
    n: 2,
    title: 'あ'.repeat(80),
    rev: 3,
  });
  expect(boardRefOf(withRev, { frame: { id: 'b', image: 'old.png' } })?.frame.image).toBe('old.png');
  expect(boardRefOf(withRev, { frame: { id: 'zzz' } })).toBeNull();
  const mark: BoardMark = { kind: 'pin', color: 'red', width: 2, points: [[0.5, 0.5]], text: 'ここ' };
  expect(boardRefOf(withRev, { frame: { id: 'a' }, marks: [mark] })?.marks).toEqual([mark]);
  expect(boardRefOf(withRev, { frame: { id: 'a' }, marks: [] })).not.toHaveProperty('marks');
});

// ---- locateBoard ----

const withAssets = (b: Board, hist: Record<string, { image: string; rev: number }[]>): Board => ({
  ...b,
  frames: b.frames.map((fr) => ({
    ...fr,
    asset: {
      w: 1,
      h: 1,
      sha: SHA1,
      rev: (hist[fr.id]?.length ?? 0) + 1,
      hist: (hist[fr.id] ?? []).map((h) => ({ ...h, w: 1, h: 1, sha: SHA2 })),
    },
  })),
});

test('locateBoard：id が一致 → 画像が同じなら same・違えば older（hist にあれば、その画像の版。なければ null＝比較なし）', () => {
  const b = withAssets(ok({ frames: [f('a', 'a-v2.png', 'A'), f('b')] }), { a: [{ image: 'a-v1.png', rev: 1 }] });
  expect(locateBoard({ id: 'a', image: 'a-v2.png' }, b)).toEqual({
    state: 'same',
    index: 0,
    candidates: [],
    image: 'same',
  });
  expect(locateBoard({ id: 'a', image: 'a-v1.png' }, b)).toEqual({
    state: 'older',
    index: 0,
    candidates: [],
    image: 'older',
    rev: 1,
  });
  expect(locateBoard({ id: 'a', image: 'gone.png' }, b)).toEqual({
    state: 'older',
    index: 0,
    candidates: [],
    image: 'older',
    rev: null,
  });
  expect(locateBoard({ id: 'b', image: 'b.png' }, b).state).toBe('same');
});

test('locateBoard：id がなければ、題がちょうど 1 つ一致（大文字小文字・空白を無視）→ moved（画像の比べは同じ）。2 つ以上は moved にしない', () => {
  const b = ok({ frames: [f('x', 'x.png', 'Account  Create'), f('y', 'y.png', '別')] });
  expect(locateBoard({ id: 'old', image: 'x.png', title: 'account create' }, b)).toEqual({
    state: 'moved',
    index: 0,
    candidates: [],
    image: 'same',
  });
  expect(locateBoard({ id: 'old', image: 'old.png', title: 'ACCOUNT CREATE' }, b)).toMatchObject({
    state: 'moved',
    index: 0,
    image: 'older',
    rev: null,
  });
  const dup = ok({ frames: [f('x', 'x.png', '同じ題'), f('y', 'y.png', '同じ題')] });
  expect(locateBoard({ id: 'old', image: 'x.png', title: '同じ題' }, dup)).toMatchObject({
    state: 'review',
    candidates: [0, 1],
  });
});

test('locateBoard：題の近さ 0.6 以上は review（近い順に 3 つまで）・どれもなければ orphan。title がない手がかりは orphan', () => {
  const b = ok({
    frames: [
      f('a', 'a.png', 'アカウント作成'),
      f('b', 'b.png', 'アカウント作成の確認'),
      f('c', 'c.png', 'アカウント作成画面'),
      f('d', 'd.png', 'アカウント作成完了'),
      f('e', 'e.png', '設定'),
    ],
  });
  const r = locateBoard({ id: 'gone', image: 'x.png', title: 'アカウントの作成' }, b);
  expect(r.state).toBe('review');
  expect(r.candidates).toHaveLength(3);
  expect(r.candidates).not.toContain(4);
  expect(r.index).toBe(r.candidates[0]);
  expect(locateBoard({ id: 'gone', image: 'x.png', title: '全く別の題' }, b)).toEqual({
    state: 'orphan',
    index: -1,
    candidates: [],
  });
  expect(locateBoard({ id: 'gone', image: 'x.png' }, b)).toEqual({ state: 'orphan', index: -1, candidates: [] });
  expect(locateBoard({ id: 'gone', image: 'x.png', title: '' }, b).state).toBe('orphan');
});

// ---- boardNo ----

const th = (
  id: string,
  over: Partial<BoardNoThread> & { marks?: number; frame?: string; page?: string } = {},
): BoardNoThread => ({
  id,
  page: over.page ?? 'root',
  origin: over.origin ?? 'user',
  anchor:
    over.anchor !== undefined
      ? over.anchor
      : {
          board: {
            frame: { id: over.frame ?? 'a', image: 'a.png' },
            ...(over.marks === 0
              ? {}
              : {
                  marks: Array.from({ length: over.marks ?? 1 }, () => ({
                    kind: 'rect' as const,
                    color: 'red' as const,
                    width: 2 as const,
                    points: [
                      [0.1, 0.1],
                      [0.5, 0.5],
                    ] as [number, number][],
                  })),
                }),
          },
        },
});

test('boardNo：そのフレームの、人が作った・印のあるコメントを、スレッドの作った順（t の数）に数える。t9 の次は t10（文字の順ではない）', () => {
  const threads = [th('t10'), th('t2'), th('t9'), th('t1')];
  expect(['t1', 't2', 't9', 't10'].map((id) => boardNo(threads, 'root', 'a', id))).toEqual([1, 2, 3, 4]);
});

test('boardNo：印のないコメント（全体・ラベル）・AI 起点・別のフレーム・別のページは、数えない（null）。画像の版をまたいで数える', () => {
  const threads = [
    th('t1', { marks: 0 }),
    th('t2'),
    th('t3', { origin: 'ai' }),
    th('t4', { frame: 'b' }),
    th('t5', { page: 'other' }),
    th('t6', { anchor: null }),
    th('t7', {
      anchor: {
        board: {
          frame: { id: 'a', image: 'a-old.png' },
          marks: [{ kind: 'pin', color: 'red', width: 2, points: [[0.5, 0.5]], text: 'x' }],
        },
      },
    }),
  ];
  expect(boardNo(threads, 'root', 'a', 't1')).toBeNull();
  expect(boardNo(threads, 'root', 'a', 't2')).toBe(1);
  expect(boardNo(threads, 'root', 'a', 't3')).toBeNull();
  expect(boardNo(threads, 'root', 'a', 't4')).toBeNull();
  expect(boardNo(threads, 'root', 'b', 't4')).toBe(1);
  expect(boardNo(threads, 'root', 'a', 't5')).toBeNull();
  expect(boardNo(threads, 'other', 'a', 't5')).toBe(1);
  expect(boardNo(threads, 'root', 'a', 't7')).toBe(2);
  expect(boardNo(threads, 'root', 'a', 'nothing')).toBeNull();
});

test('boardNo：スレッドを削除すると、後ろの番号が、1 つずつ繰り上がる（戻すと、元の位置に戻る）', () => {
  const all = [th('t1'), th('t2'), th('t3')];
  expect(boardNo(all, 'root', 'a', 't3')).toBe(3);
  const without = all.filter((t) => t.id !== 't2');
  expect(boardNo(without, 'root', 'a', 't3')).toBe(2);
  expect(boardNo([...without, th('t2')], 'root', 'a', 't3')).toBe(3);
});

// ---- diffBoards ----

test('diffBoards：kept・added・removed・imageChanged・reordered。画像の名前か sha が違えば imageChanged。changed の項目を返す', () => {
  const a = withAssets(
    ok({ frames: [f('a', 'a.png', 'A'), f('b', 'b.png', 'B'), f('c', 'c.png', 'C'), f('d', 'd.png', 'D')] }),
    {},
  );
  const b0 = ok({
    aspect: '1:1',
    frames: [f('b', 'b.png', 'B 改'), f('a', 'a2.png', 'A'), f('e', 'e.png', 'E'), f('d', 'd.png', 'D')],
  });
  const b = {
    ...b0,
    frames: b0.frames.map((fr) => ({
      ...fr,
      asset: { w: 1, h: 1, sha: fr.id === 'd' ? SHA2 : SHA1, rev: 1, hist: [] },
    })),
  };
  const d = diffBoards(a, b);
  expect(d.counts).toEqual({ kept: 3, added: 1, removed: 1, imageChanged: 2 });
  expect(d.reordered).toBe(true);
  expect(d.aspectChanged).toBe(true);
  const row = (id: string) => d.frames.find((r) => r.id === id);
  expect(row('b')).toMatchObject({ kind: 'changed', fields: ['title'], imageChanged: false });
  expect(row('a')).toMatchObject({ kind: 'changed', fields: ['image'], imageChanged: true });
  expect(row('d')).toMatchObject({ kind: 'same', fields: [], imageChanged: true }); // 名前は同じで、中身が変わった（ふつうは、apply が断る：手で書き換えた版の検出）
  expect(row('e')).toMatchObject({ kind: 'added', prev: null });
  expect(row('c')).toMatchObject({ kind: 'removed', next: null });
});

test('diffBoards：同じボードは、すべて same・順番も同じなら reordered は false・消えたものがあっても、残りの順が同じなら false', () => {
  const a = ok({ frames: [f('a'), f('b'), f('c')] });
  expect(diffBoards(a, a).counts).toEqual({ kept: 3, added: 0, removed: 0, imageChanged: 0 });
  expect(diffBoards(a, a).reordered).toBe(false);
  expect(diffBoards(a, ok({ frames: [f('a'), f('c')] })).reordered).toBe(false);
  expect(diffBoards(a, ok({ frames: [f('c'), f('a'), f('b')] })).reordered).toBe(true);
});

// ---- ラベル ----

test('BOARD_LABELS：わからない・わかった。本文の文が、そのままラベル（ほかの文は null）', () => {
  expect(BOARD_LABELS.map((l) => [l.id, l.label])).toEqual([
    ['confused', 'わからない'],
    ['ok', 'わかった'],
  ]);
  expect(boardLabelOfText('このフレームが、わかりません')).toBe('confused');
  expect(boardLabelOfText('このフレームは、わかりました')).toBe('ok');
  expect(boardLabelOfText('このスライドが、わかりません')).toBeNull();
  expect(boardLabelOfText(undefined)).toBeNull();
});

test('isFrameWide：印・引用・要素・範囲を持たない、ボードの位置だけ', () => {
  const board = { frame: { id: 'a', image: 'a.png' } };
  const at = (extra: Record<string, unknown>): Anchor => ({ board, ...extra }) as unknown as Anchor;
  expect(isFrameWide(at({}))).toBe(true);
  expect(isFrameWide(at({ board: { ...board, marks: [] } }))).toBe(true);
  const mark: BoardMark = { kind: 'pin', color: 'red', width: 2, points: [[0.5, 0.5]], text: 'x' };
  expect(isFrameWide(at({ board: { ...board, marks: [mark] } }))).toBe(false);
  expect(isFrameWide(at({ quote: 'q' }))).toBe(false);
  expect(isFrameWide(at({ sel: 'p' }))).toBe(false);
  expect(isFrameWide(at({ rect: { x: 0, y: 0, w: 1, h: 1 } }))).toBe(false);
  expect(isFrameWide({} as Anchor)).toBe(false);
  expect(isFrameWide(null)).toBe(false);
  expect(isFrameWide(undefined)).toBe(false);
});

test('threadSeq：t<数> の数。この形でなければ null', () => {
  expect(threadSeq('t12')).toBe(12);
  expect(threadSeq('t0')).toBe(0);
  for (const bad of ['', 't', 'T1', 't1x', 'x1', 't-1', ' t1', 'tt1']) expect(threadSeq(bad)).toBeNull();
});
