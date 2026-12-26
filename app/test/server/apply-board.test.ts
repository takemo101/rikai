// `apply` とボード（F78）：`pages[].board`・`revisions[].board`（JSON のオブジェクト）・**画像の検査**（存在・形式〔先頭のバイト：SVG を受けない〕・拡張子との一致・大きさ・画素数・シンボリックリンク・合計）・
// サーバーが付ける `asset`（`rev`・`hist`・上書きの拒否）・種類の取り違え・`threads[].anchor.board`・出力の `board[]`（要約）・**すべて検査してから書く**（誤りが 1 つでもあれば、何も書かない）。画像・資料は、作り物。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ApplyResult } from '../../src/server/apply';
import { BOARD_HIST_MAX, BOARD_IMAGE_MAX_BYTES, type Board, readBoard, serializeBoard } from '../../src/shared/board';
import {
  BOARD3,
  frame,
  gifOf,
  jpegOf,
  pngOf,
  putAsset,
  putBoard3Images,
  REAL_GIF,
  REAL_JPEG_EXIF,
  REAL_JPEG_ODD,
  REAL_PNG,
  REAL_WEBP_ALPHA,
  REAL_WEBP_LOSSLESS,
  REAL_WEBP_LOSSY,
  SVG,
} from '../support/board';
import { solidPng } from '../support/png';
import { makeTopic, type Project, removeProject, tempProject, treeText } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
  p.store.newTopic('demo', '題', '試験', JSON.stringify(BOARD3), 'board'); // 画像は、まだない
});
afterEach(() => removeProject(p));

const dir = () => path.join(p.dir, '.rikai', 'demo');
const boardFile = (v: number, page = 'root') => path.join(dir(), 'pages', page, `v${v}.board.json`);
const boardAt = (v: number, page = 'root'): Board => readBoard(fs.readFileSync(boardFile(v, page), 'utf8')) as Board;
/** トピックの全ファイル（相対パス → 中身の文字）。何も書かれなかったことの確認に使う */
const snapshot = (): Record<string, string> => treeText(dir(), 'latin1');
const errorsOf = (payload: unknown): string[] => {
  const before = snapshot();
  try {
    p.agent.cmdApply('demo', payload);
  } catch (e) {
    expect(snapshot(), '誤りがあれば、何も書かない').toEqual(before);
    return (e as Error).message.split('\n');
  }
  throw new Error('投げるはず');
};
const apply = (payload: unknown): ApplyResult => p.agent.cmdApply('demo', payload);
const revise = (board: unknown): ApplyResult => apply({ revisions: [{ page: 'root', board }] });
const png = (c: number) => solidPng(40, 30, [c, c, c]);

// ---- 作る・直す・asset ----

test('revisions[].board：画像を検査して、サーバーが asset（大きさ・sha・rev・hist）を付けた版を、保存する形で vN.board.json に書く', () => {
  putBoard3Images(p, 'demo');
  const r = revise(BOARD3);
  expect(r.revised).toEqual({ root: 2 });
  const b = boardAt(2);
  expect(b.frames.map((f) => [f.id, f.image, f.asset?.w, f.asset?.h, f.asset?.rev, f.asset?.hist])).toEqual([
    ['splash', 's1.png', 40, 30, 1, []],
    ['account', 'a1.png', 40, 30, 1, []],
    ['notify', 'n1.png', 40, 30, 1, []],
  ]);
  expect(new Set(b.frames.map((f) => f.asset?.sha)).size).toBe(3);
  expect(b.frames.every((f) => /^[0-9a-f]{16}$/.test(f.asset?.sha ?? ''))).toBe(true);
  expect(fs.readFileSync(boardFile(2), 'utf8')).toBe(serializeBoard(b));
  expect(p.store.loadMeta('demo').pages.root?.versions).toBe(2);
});

test('pages[].board：ボードの子ページを作る（kind は board・データの版は 4）。画像は、同じトピックの assets/ の中', () => {
  makeTopic(p, 'md');
  putBoard3Images(p, 'md');
  const r = p.agent.cmdApply('md', { pages: [{ id: 'board', title: 'ボード', board: BOARD3 }] });
  expect(r.newPages).toEqual(['board']);
  const meta = p.store.loadMeta('md');
  expect(meta.pages.board?.kind).toBe('board');
  expect(meta.schema).toBe(4);
  const saved = readBoard(fs.readFileSync(path.join(p.dir, '.rikai', 'md', 'pages', 'board', 'v1.board.json'), 'utf8'));
  expect(saved?.frames[0]?.asset?.rev).toBe(1);
});

test('実際の画像：PNG・JPEG（EXIF つき・.jpeg）・GIF・WebP（失われる・可逆・透過）の、大きさを読んで asset に入れる', () => {
  const imgs = {
    'p.png': REAL_PNG,
    'j.jpg': REAL_JPEG_EXIF,
    'o.jpeg': REAL_JPEG_ODD,
    'g.gif': REAL_GIF,
    'w1.webp': REAL_WEBP_LOSSY,
    'w2.webp': REAL_WEBP_LOSSLESS,
    'w3.webp': REAL_WEBP_ALPHA,
  };
  for (const [name, img] of Object.entries(imgs)) putAsset(p, 'demo', name, img.data);
  revise({ frames: Object.keys(imgs).map((name, i) => frame(`f${i}`, name)) });
  const sizes = boardAt(2).frames.map((f) => [f.image, f.asset?.w, f.asset?.h]);
  expect(sizes).toEqual(Object.entries(imgs).map(([name, img]) => [name, img.w, img.h]));
});

test('AI が、保存した版（asset つき）を、そのまま返しても通る（asset は読み捨てて、求め直す）。asset を偽っても、効かない。rev は上がらない', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  const saved = JSON.parse(fs.readFileSync(boardFile(2), 'utf8'));
  revise(saved);
  expect(boardAt(3)).toEqual(boardAt(2));
  const forged = structuredClone(saved);
  forged.frames[0].asset = { w: 9999, h: 9999, sha: 'ffffffffffffffff', rev: 7, hist: [] };
  revise(forged);
  expect(boardAt(4).frames[0]?.asset).toEqual(boardAt(2).frames[0]?.asset);
});

test('rev・hist：同じ名前・同じ中身は rev そのまま。新しい名前・違う中身は rev ＋1（前の画像が hist の先頭）。新しい名前でも中身が同じなら rev そのまま', () => {
  putAsset(p, 'demo', 'a.png', png(10));
  const one = (image: string) => ({ frames: [frame('a', image, 'A')] });
  revise(one('a.png'));
  expect(boardAt(2).frames[0]?.asset).toMatchObject({ rev: 1, hist: [] });
  revise(one('a.png'));
  expect(boardAt(3).frames[0]?.asset).toMatchObject({ rev: 1, hist: [] });
  putAsset(p, 'demo', 'a2.png', png(20));
  revise(one('a2.png'));
  const v4 = boardAt(4).frames[0]?.asset;
  expect(v4).toMatchObject({ rev: 2 });
  expect(v4?.hist).toEqual([{ image: 'a.png', w: 40, h: 30, sha: boardAt(3).frames[0]?.asset?.sha, rev: 1 }]);
  putAsset(p, 'demo', 'a2-copy.png', png(20)); // 中身は、a2.png と同じ
  revise(one('a2-copy.png'));
  expect(boardAt(5).frames[0]?.asset).toEqual(v4);
});

test(`hist は最大 ${BOARD_HIST_MAX} 件（古いものから落とす）`, () => {
  const one = (image: string) => ({ frames: [frame('a', image, 'A')] });
  for (let i = 1; i <= BOARD_HIST_MAX + 3; i++) {
    putAsset(p, 'demo', `v${i}.png`, png(i * 5));
    revise(one(`v${i}.png`));
  }
  const asset = boardAt(BOARD_HIST_MAX + 4).frames[0]?.asset;
  expect(asset?.rev).toBe(BOARD_HIST_MAX + 3);
  expect(asset?.hist).toHaveLength(BOARD_HIST_MAX);
  expect(asset?.hist.map((h) => h.image)).toEqual(
    Array.from({ length: BOARD_HIST_MAX }, (_, i) => `v${BOARD_HIST_MAX + 2 - i}.png`),
  );
  expect(asset?.hist.map((h) => h.rev)).toEqual(
    Array.from({ length: BOARD_HIST_MAX }, (_, i) => BOARD_HIST_MAX + 2 - i),
  );
});

test('rev は、フレームの id ごと：別のフレームが、前の画像と同じ中身でも、混ざらない。フレームを足す・順番を変えても、rev は保たれる', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  putAsset(p, 'demo', 's2.png', png(99));
  const next = {
    aspect: '16:9',
    frames: [
      BOARD3.frames[2],
      frame('splash', 's2.png', 'スプラッシュ'),
      BOARD3.frames[1],
      frame('extra', 'a1.png', '追加'),
    ],
  };
  const r = revise(next);
  expect(r.board?.[0]?.frames).toEqual({ kept: 3, added: 1, removed: 0, imageChanged: 1, reordered: true });
  const b = boardAt(3);
  expect(b.aspect).toBe('16:9');
  expect(b.frames.map((f) => [f.id, f.asset?.rev])).toEqual([
    ['notify', 1],
    ['splash', 2],
    ['account', 1],
    ['extra', 1], // 新しいフレームは 1（画像は、account と同じ中身）
  ]);
});

// ---- 上書きの拒否 ----

test('同じ名前・同じ大きさ・更新時刻を元に戻した上書きも、400（更新時刻ではなく、中身のハッシュで見る）', () => {
  putBoard3Images(p, 'demo');
  const file = path.join(p.dir, '.rikai', 'demo', 'assets', 's1.png');
  fs.utimesSync(file, 1_700_000_000, 1_700_000_000); // 秒の整数：あとで、同じ値に、正確に戻せる
  revise(BOARD3);
  const st = fs.statSync(file);
  const prev = fs.readFileSync(file);
  const next = Buffer.from(prev);
  next[next.length - 1] ^= 0xff; // 同じ大きさで、中身（ハッシュ）が違う（ヘッダーは、読める PNG のまま）
  fs.writeFileSync(file, next);
  fs.utimesSync(file, 1_700_000_000, 1_700_000_000); // 更新時刻を偽装して戻す
  expect(fs.statSync(file).mtimeMs, '試験の前提：更新時刻が同じ').toBe(st.mtimeMs);
  expect(errorsOf({ revisions: [{ page: 'root', board: BOARD3 }] })).toEqual([
    'revisions[0].board.frames[0].image: 前の版から、同じ名前で中身が変わっています。新しい名前で保存してください（s1.png）',
  ]);
});

test('同じ名前で、中身が変わった画像は 400（新しい名前で出す）。前の版と同じ id でも、別の id でも。何も書かない', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  putAsset(p, 'demo', 's1.png', png(222)); // AI が、同じ名前の画像を、上書きした
  expect(errorsOf({ revisions: [{ page: 'root', board: BOARD3 }] })).toEqual([
    'revisions[0].board.frames[0].image: 前の版から、同じ名前で中身が変わっています。新しい名前で保存してください（s1.png）',
  ]);
  const otherId = { frames: [frame('another', 's1.png', '別の id')] };
  expect(errorsOf({ revisions: [{ page: 'root', board: otherId }] })).toHaveLength(1);
});

test('hist にある古い名前を、別の中身で再利用するのも 400（名前は、画像の同一性の鍵）。同じ中身に戻すのは通る', () => {
  putAsset(p, 'demo', 'a.png', png(10));
  revise({ frames: [frame('a', 'a.png', 'A')] });
  putAsset(p, 'demo', 'a2.png', png(20));
  revise({ frames: [frame('a', 'a2.png', 'A')] }); // hist: a.png
  putAsset(p, 'demo', 'a.png', png(30)); // 古い名前を、別の中身で、上書き
  expect(errorsOf({ revisions: [{ page: 'root', board: { frames: [frame('a', 'a.png', 'A')] } }] })).toHaveLength(1);
  putAsset(p, 'demo', 'a.png', png(10)); // 元の中身に戻す
  revise({ frames: [frame('a', 'a.png', 'A')] });
  expect(boardAt(4).frames[0]?.asset?.rev).toBe(3);
});

test('同じ名前で中身が変わった画像は、いったん消して入れ直しても、別のボードのページが使う名前でも 400（名前は、トピックの中で 1 つの中身）', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  // v3：s1.png のフレームを消す。そのあと、s1.png を別の中身で上書きして、入れ直す
  revise({ frames: [BOARD3.frames[1], BOARD3.frames[2]] });
  putAsset(p, 'demo', 's1.png', png(222));
  expect(errorsOf({ revisions: [{ page: 'root', board: BOARD3 }] })).toEqual([
    'revisions[0].board.frames[0].image: 前の版から、同じ名前で中身が変わっています。新しい名前で保存してください（s1.png）',
  ]);
  // 別のボードのページ：同じ名前の、別の中身
  const sub = { frames: [frame('x', 's1.png', '別のページ')] };
  expect(errorsOf({ pages: [{ id: 'sub', title: '子', board: sub }] })).toEqual([
    'pages[0].board.frames[0].image: 前の版から、同じ名前で中身が変わっています。新しい名前で保存してください（s1.png）',
  ]);
});

// ---- 画像の検査 ----

test('存在しない画像：位置と名前を示して 400。assets/ がなくても同じ。何も書かない（ほかの誤りと、一緒に集める）', () => {
  const missing = { frames: [frame('a', 'none.png', 'A'), frame('b', 'x.png', 'B', { zoom: 1 })] };
  expect(errorsOf({ revisions: [{ page: 'root', board: missing }] })).toEqual([
    'revisions[0].board.frames[1].zoom は使えません（使えるキー：id・image・video・takes・title・caption・note・change・sec・asset）',
  ]); // 名前の規則・キーの誤りは、画像の検査より先（ファイルに触れない）
  expect(
    errorsOf({
      revisions: [{ page: 'root', board: { frames: [frame('a', 'none.png', 'A'), frame('b', 'also-none.png', 'B')] } }],
    }),
  ).toEqual([
    'revisions[0].board.frames[0].image: assets/none.png がありません',
    'revisions[0].board.frames[1].image: assets/also-none.png がありません',
  ]);
  fs.rmSync(path.join(dir(), 'assets'), { recursive: true, force: true });
  expect(errorsOf({ revisions: [{ page: 'root', board: BOARD3 }] })).toHaveLength(3);
});

test('SVG は受けない：拡張子が .png でも、中身が SVG（スクリプトつき）なら 400。.svg の名前も 400。HTML・テキストも、形式が読めない', () => {
  putAsset(p, 'demo', 'fake.png', SVG);
  putAsset(p, 'demo', 'page.png', Buffer.from('<!doctype html><script>alert(1)</script>'));
  putAsset(p, 'demo', 'real.svg', SVG);
  expect(
    errorsOf({ revisions: [{ page: 'root', board: { frames: [frame('a', 'fake.png'), frame('b', 'page.png')] } }] }),
  ).toEqual([
    'revisions[0].board.frames[0].image: 画像の形式が読めません（png・jpeg・gif・webp だけ。SVG は使えません）（fake.png）',
    'revisions[0].board.frames[1].image: 画像の形式が読めません（png・jpeg・gif・webp だけ。SVG は使えません）（page.png）',
  ]);
  expect(errorsOf({ revisions: [{ page: 'root', board: { frames: [frame('a', 'real.svg')] } }] })).toEqual([
    'revisions[0].board.frames[0].image: 名前が使えません（assets/ の直下の、png・jpg・gif・webp だけ）: real.svg',
  ]);
});

test('画像の名前に % は使えない（%2F・%25 は、画面・書き出し・合成の URL で別の名前に戻る）：別の名前を勧めて 400。何も書かれない。通常の名前は通る', () => {
  putAsset(p, 'demo', '100%25.png', REAL_PNG.data);
  putAsset(p, 'demo', '100%.png', REAL_PNG.data);
  putAsset(p, 'demo', 'a%2Fb.png', REAL_PNG.data);
  const before = fs.readdirSync(path.join(p.dir, '.rikai', 'demo', 'pages', 'root'));
  for (const name of ['100%25.png', '100%.png', 'a%2Fb.png', 'assets/100%25.png'])
    expect(errorsOf({ revisions: [{ page: 'root', board: { frames: [frame('a', name)] } }] }), name).toEqual([
      `revisions[0].board.frames[0].image: 名前に % は使えません。% を含まない別の名前で assets/ に置いてください（例 100pct.png）: ${name}`,
    ]);
  expect(fs.readdirSync(path.join(p.dir, '.rikai', 'demo', 'pages', 'root'))).toEqual(before);
  putAsset(p, 'demo', '100pct.png', REAL_PNG.data);
  expect(() => revise({ frames: [frame('a', '100pct.png')] })).not.toThrow();
});

test('拡張子と中身が違う（.png なのに JPEG・.jpg なのに PNG・.gif なのに WebP）は 400。.jpg と .jpeg は、同じ形式', () => {
  putAsset(p, 'demo', 'a.png', REAL_JPEG_EXIF.data);
  putAsset(p, 'demo', 'b.jpg', REAL_PNG.data);
  putAsset(p, 'demo', 'c.gif', REAL_WEBP_LOSSY.data);
  putAsset(p, 'demo', 'd.jpeg', REAL_JPEG_EXIF.data);
  putAsset(p, 'demo', 'e.jpg', REAL_JPEG_ODD.data);
  const errs = errorsOf({
    revisions: [{ page: 'root', board: { frames: ['a.png', 'b.jpg', 'c.gif'].map((n, i) => frame(`f${i}`, n)) } }],
  });
  expect(errs).toEqual([
    'revisions[0].board.frames[0].image: 画像の形式が、拡張子と合いません（a.png）',
    'revisions[0].board.frames[1].image: 画像の形式が、拡張子と合いません（b.jpg）',
    'revisions[0].board.frames[2].image: 画像の形式が、拡張子と合いません（c.gif）',
  ]);
  revise({ frames: [frame('d', 'd.jpeg'), frame('e', 'e.jpg')] });
});

test('画素数の爆弾（小さなファイルが、巨大な大きさを宣言する）：長い辺 6000px・2400 万画素まで。ちょうどは通る・1 つ超えると 400', () => {
  const sized = (name: string, data: Buffer) => putAsset(p, 'demo', name, data);
  sized('ok-side.png', pngOf(6000, 100));
  sized('ok-pixels.png', pngOf(6000, 4000)); // 24,000,000 画素
  sized('ok-pixels-3000.png', pngOf(4000, 6000));
  revise({ frames: [frame('a', 'ok-side.png'), frame('b', 'ok-pixels.png'), frame('c', 'ok-pixels-3000.png')] });
  expect(boardAt(2).frames.map((f) => [f.asset?.w, f.asset?.h])).toEqual([
    [6000, 100],
    [6000, 4000],
    [4000, 6000],
  ]);
  const bad: Record<string, Buffer> = {
    'side.png': pngOf(6001, 10),
    'bomb.png': pngOf(1_000_000, 1_000_000),
    'max.png': pngOf(4_294_967_295, 4_294_967_295),
    'pixels.png': pngOf(6000, 4001),
    'bomb.jpg': jpegOf(65535, 65535),
    'bomb.gif': gifOf(65535, 65535),
  };
  for (const [name, data] of Object.entries(bad)) sized(name, data);
  const errs = errorsOf({
    revisions: [{ page: 'root', board: { frames: Object.keys(bad).map((n, i) => frame(`f${i}`, n)) } }],
  });
  expect(errs).toHaveLength(Object.keys(bad).length);
  for (const [i, name] of Object.keys(bad).entries())
    expect(errs[i]).toBe(
      `revisions[0].board.frames[${i}].image: 画像が大きすぎます（長い辺 6000px・2400 万画素まで。${errs[i]?.match(/(\d+×\d+)/)?.[1]}）（${name}）`,
    );
});

test('大きさが読めない画像（先頭だけ PNG の署名・途中で切れた JPEG）は 400', () => {
  putAsset(p, 'demo', 'cut.png', pngOf(10, 10).subarray(0, 20));
  putAsset(p, 'demo', 'cut.jpg', jpegOf(10, 10).subarray(0, 8));
  expect(
    errorsOf({ revisions: [{ page: 'root', board: { frames: [frame('a', 'cut.png'), frame('b', 'cut.jpg')] } }] }),
  ).toEqual([
    'revisions[0].board.frames[0].image: 画像の大きさを読めません（cut.png）',
    'revisions[0].board.frames[1].image: 画像の大きさを読めません（cut.jpg）',
  ]);
});

/** 疎なファイル（先頭が PNG の 40×30 で、全体の大きさが `size` バイト） */
function sparse(name: string, size: number): void {
  const file = putAsset(p, 'demo', name, pngOf(40, 30));
  fs.truncateSync(file, size);
}

test(`1 枚 ${BOARD_IMAGE_MAX_BYTES / 1024 / 1024}MB まで（ちょうどは通る・1 バイト超えると 400）`, () => {
  sparse('exact.png', BOARD_IMAGE_MAX_BYTES);
  sparse('over.png', BOARD_IMAGE_MAX_BYTES + 1);
  expect(
    errorsOf({ revisions: [{ page: 'root', board: { frames: [frame('a', 'exact.png'), frame('b', 'over.png')] } }] }),
  ).toEqual(['revisions[0].board.frames[1].image: 10MB を超えています（over.png）']);
  revise({ frames: [frame('a', 'exact.png')] });
});

test('1 ボードの画像の合計は 400MB まで（疎なファイル：40 枚はちょうど通る・41 枚で 400）。同じ画像を、複数のフレームが使っても、1 回と数える', () => {
  for (let i = 0; i < 41; i++) sparse(`big${i}.png`, BOARD_IMAGE_MAX_BYTES);
  const frames = (n: number) => Array.from({ length: n }, (_, i) => frame(`f${i}`, `big${i}.png`));
  expect(errorsOf({ revisions: [{ page: 'root', board: { frames: frames(41) } }] })).toEqual([
    'revisions[0].board.frames: 画像の合計が大きすぎます（400MB まで）',
  ]);
  revise({ frames: frames(40) });
  expect(boardAt(2).frames).toHaveLength(40);
  const same = Array.from({ length: 60 }, (_, i) => frame(`g${i}`, 'big0.png'));
  revise({ frames: same }); // 400MB を超える分を、同じ画像で使い回す
  expect(boardAt(3).frames).toHaveLength(60);
});

test('シンボリックリンク・フォルダ・assets/ の外を指すリンクは 400（ふつうのファイルだけ）', () => {
  const assets = path.join(dir(), 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const outside = path.join(p.dir, 'outside.png');
  fs.writeFileSync(outside, REAL_PNG.data);
  putAsset(p, 'demo', 'real.png', REAL_PNG.data);
  fs.mkdirSync(path.join(assets, 'folder.png'));
  try {
    fs.symlinkSync(outside, path.join(assets, 'link-out.png'));
    fs.symlinkSync(path.join(assets, 'real.png'), path.join(assets, 'link-in.png'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EPERM') return; // リンクを作れない環境
    throw e;
  }
  const errs = errorsOf({
    revisions: [
      {
        page: 'root',
        board: { frames: ['link-out.png', 'link-in.png', 'folder.png'].map((n, i) => frame(`f${i}`, n)) },
      },
    ],
  });
  expect(errs).toEqual([
    'revisions[0].board.frames[0].image: assets/link-out.png は、ふつうのファイルではありません（シンボリックリンク・フォルダは使えません）',
    'revisions[0].board.frames[1].image: assets/link-in.png は、ふつうのファイルではありません（シンボリックリンク・フォルダは使えません）',
    'revisions[0].board.frames[2].image: assets/folder.png は、ふつうのファイルではありません（シンボリックリンク・フォルダは使えません）',
  ]);
});

test('画像の名前の穴：../・区切り・予約名・先頭のドット・拡張子なしは、ファイルに触れる前に 400（assets/ の外の画像が、あっても）', () => {
  fs.writeFileSync(path.join(p.dir, 'secret.png'), REAL_PNG.data);
  putAsset(p, 'demo', '.hidden.png', REAL_PNG.data);
  for (const bad of [
    '../../../secret.png',
    '../secret.png',
    'sub/a.png',
    'sub\\a.png',
    'CON.png',
    '.hidden.png',
    'noext',
    '/etc/passwd',
    'a.png\u0000.svg',
    'http://x/a.png',
    'data:image/png;base64,AAAA',
  ]) {
    const errs = errorsOf({ revisions: [{ page: 'root', board: { frames: [frame('a', bad)] } }] });
    expect(errs, bad).toHaveLength(1);
    expect(errs[0], bad).toMatch(/^revisions\[0\]\.board\.frames\[0\]\.image: 名前が使えません/);
  }
});

// ---- 種類の取り違え・入力の形 ----

test('board は、JSON のオブジェクト（JSON を文字にしたものは 400）。空は 400', () => {
  expect(errorsOf({ revisions: [{ page: 'root', board: JSON.stringify(BOARD3) }] })).toEqual([
    'revisions[0].board は JSON のオブジェクトで指定してください（JSON を文字にしたものは不可）',
  ]);
  expect(errorsOf({ pages: [{ id: 'x', title: 'x', board: 5 }] })).toEqual([
    'pages[0].board は JSON のオブジェクトで指定してください',
  ]);
  expect(errorsOf({ pages: [{ id: 'x', title: 'x', board: [] }] })).toEqual([
    'pages[0].board は JSON のオブジェクトで指定してください',
  ]);
});

test('markdown・html・flow・board は、どれか 1 つだけ。取り違え（ボードのページに markdown・Markdown のページに board）は 400（ほかの誤りと一緒に集める）', () => {
  putBoard3Images(p, 'demo');
  makeTopic(p, 'md');
  expect(errorsOf({ pages: [{ id: 'x', title: 'x', markdown: '# x', board: BOARD3 }] })).toEqual([
    'pages[0] は、markdown・html・flow・board の、どれか 1 つだけ指定してください',
  ]);
  expect(
    errorsOf({ pages: [{ id: 'x', title: 'x', flow: { cards: [{ id: 'a', title: 'a' }] }, board: BOARD3 }] }),
  ).toEqual(['pages[0] は、markdown・html・flow・board の、どれか 1 つだけ指定してください']);
  expect(errorsOf({ revisions: [{ page: 'root', markdown: '# 直し' }] })).toEqual([
    'revisions[0].markdown は渡せません。このページは ボード のページです。board で渡してください',
  ]);
  expect(
    errorsOf({
      revisions: [
        { page: 'root', html: '<!doctype html><p>x' },
        { page: 'root', flow: {} },
      ],
    }),
  ).toContain('revisions[0].html は渡せません。このページは ボード のページです。board で渡してください');
  // 逆：Markdown のページに board
  const before = fs.readFileSync(path.join(p.dir, '.rikai', 'md', 'threads.json'), 'utf8');
  expect(() => p.agent.cmdApply('md', { revisions: [{ page: 'root', board: BOARD3 }] })).toThrow(
    'revisions[0].board は渡せません。このページは Markdown のページです。markdown で渡してください',
  );
  expect(fs.readFileSync(path.join(p.dir, '.rikai', 'md', 'threads.json'), 'utf8')).toBe(before);
  expect(p.store.loadMeta('md').pages.root?.versions).toBe(1);
});

test('座標・印のキー・未知のキーは 400（誤りは、すべて集めて、1 回で返す）', () => {
  expect(
    errorsOf({
      revisions: [{ page: 'root', board: { frames: [frame('a', 'a.png', 'A', { x: 1, marks: [], captoin: 'c' })] } }],
    }),
  ).toEqual([
    'revisions[0].board.frames[0].x は使えません（座標・印は書けません。印は、人が画面で書きます）',
    'revisions[0].board.frames[0].marks は使えません（座標・印は書けません。印は、人が画面で書きます）',
    'revisions[0].board.frames[0].captoin は使えません。`caption` では？',
  ]);
});

test('誤りが 1 つでもあれば、何も書かれない：返信・新しいページ・画像の誤りが混ざっても、版・meta・threads・rounds・assets が変わらない', () => {
  putBoard3Images(p, 'demo');
  const t = p.actions.comment({
    topic: 'demo',
    page: 'root',
    version: 1,
    anchor: boardAnchor('splash', 's1.png'),
    text: '質問',
  }).thread;
  p.actions.submit({ topic: 'demo' });
  const errs = errorsOf({
    replies: [{ thread: t, body: '返信です' }],
    pages: [{ id: 'ok', title: '子', markdown: '# 子' }],
    revisions: [{ page: 'root', board: { frames: [frame('a', 'missing.png')] } }],
  });
  expect(errs).toEqual(['revisions[0].board.frames[0].image: assets/missing.png がありません']);
});

// ---- threads[].anchor.board ----

const boardAnchor = (id: string, image: string, over: Record<string, unknown> = {}) =>
  ({
    blockId: '',
    blockHash: '',
    blockTag: '',
    blockText: '',
    quote: '',
    prefix: '',
    suffix: '',
    label: '',
    board: { frame: { id, image }, ...over },
  }) as never;

test('threads[].anchor.board：AI の質問をフレームに付ける。手がかり（image・n・題・rev）は、apply が最新のボードから付ける（AI が書いても上書き）', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  const r = apply({
    threads: [
      { page: 'root', body: 'どうしますか', anchor: { board: { frame: { id: 'account' } } } },
      {
        page: 'root',
        body: 'ここは？',
        anchor: {
          board: {
            frame: { id: 'notify', image: 'x.png', n: 9, title: '偽' },
            marks: [{ kind: 'pin', points: [[0.5, 0.5]], text: '要確認', color: 'blue' }],
          },
        },
      },
    ],
  });
  expect(r.newThreads).toHaveLength(2);
  const [a, b] = p.store.loadThreads('demo').threads.slice(-2);
  expect(a?.anchor?.board).toEqual({
    frame: { id: 'account', image: 'a1.png', n: 2, title: 'アカウント作成', rev: 1 },
  });
  expect(b?.anchor?.board).toEqual({
    frame: { id: 'notify', image: 'n1.png', n: 3, title: '通知の許可', rev: 1 },
    marks: [{ kind: 'pin', color: 'blue', width: 2, points: [[0.5, 0.5]], text: '要確認' }],
  });
  expect(a?.anchor).toMatchObject({ blockId: '', quote: '' });
  expect(a?.origin).toBe('ai');
});

test('threads[].anchor.board：同じ apply で作る・直すボードのフレームにも付けられる（この apply のあとの最新版を見る）。新しい画像と rev が付く', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  putAsset(p, 'demo', 'n2.png', png(123));
  const next = {
    frames: [BOARD3.frames[0], BOARD3.frames[1], frame('notify', 'n2.png', '通知の許可', { change: '理由を足した' })],
  };
  apply({
    revisions: [{ page: 'root', board: next }],
    threads: [{ page: 'root', body: '見てください', anchor: { board: { frame: { id: 'notify' } } } }],
  });
  expect(p.store.loadThreads('demo').threads.at(-1)?.anchor?.board?.frame).toEqual({
    id: 'notify',
    image: 'n2.png',
    n: 3,
    title: '通知の許可',
    rev: 2,
  });
});

test('threads[].anchor.board の誤り：存在しない id・ボードでないページ・印が 5 つ・ペン・未知のキー・frame がない・ほかの位置との同居は 400（何も書かない）', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  makeTopic(p, 'md');
  const one = (anchor: unknown, page = 'root') => errorsOf({ threads: [{ page, body: 'x', anchor }] });
  expect(one({ board: { frame: { id: 'nothing' } } })).toEqual([
    'threads[0].anchor.board.frame.id が存在しない: nothing（このページの最新版の frames[].id）',
  ]);
  expect(one({ board: { frame: { id: 'a b' } } })).toEqual([
    'threads[0].anchor.board.frame.id が不正です（ボードのフレームの id）',
  ]);
  expect(one({ board: {} })).toEqual(['threads[0].anchor.board.frame.id が不正です（ボードのフレームの id）']);
  expect(one({ board: 'splash' })).toEqual(['threads[0].anchor.board はオブジェクトで指定してください']);
  expect(one({ board: { frame: { id: 'splash' }, size: 1 } })).toEqual([
    'threads[0].anchor.board.size は使えません（使えるキー：frame・at・marks）',
  ]);
  const pin = { kind: 'pin', points: [[0.5, 0.5]], text: 'x' };
  expect(one({ board: { frame: { id: 'splash' }, marks: Array.from({ length: 5 }, () => pin) } })).toEqual([
    'threads[0].anchor.board.marks は 4 個まで（AI が付ける印）',
  ]);
  expect(
    one({
      board: {
        frame: { id: 'splash' },
        marks: [
          {
            kind: 'pen',
            points: [
              [0.1, 0.1],
              [0.5, 0.5],
            ],
          },
        ],
      },
    }),
  ).toEqual([
    'threads[0].anchor.board.marks[0].kind は、AI が付ける印には pen を使えません（pin・arrow・rect・ellipse）',
  ]);
  // quote は、断らない（画面の経路は `quote: ''` を送る）が、保存しない：ボードの位置は、文を持たない
  expect(() =>
    p.agent.cmdApply('demo', {
      threads: [{ page: 'root', body: 'x', anchor: { board: { frame: { id: 'splash' } }, quote: '文' } }],
    }),
  ).not.toThrow();
  expect(p.store.loadThreads('demo').threads.at(-1)?.anchor).toMatchObject({ quote: '', prefix: '', blockId: '' });
  for (const k of ['rect', 'sel', 'slide', 'flow'])
    expect(
      one({
        board: { frame: { id: 'splash' } },
        [k]: k === 'rect' ? { x: 0, y: 0, w: 1, h: 1 } : k === 'sel' ? 'p' : { id: 'a' },
      }),
      k,
    ).toContain(`threads[0].anchor.board と anchor.${k} は、同時に指定できません`);
});

test('threads[].anchor.board を、ボードでないページ（Markdown）に付けると 400。anchor.flow を、ボードのページに付けても 400', () => {
  putBoard3Images(p, 'demo');
  makeTopic(p, 'md');
  expect(() =>
    p.agent.cmdApply('md', { threads: [{ page: 'root', body: 'x', anchor: { board: { frame: { id: 'a' } } } }] }),
  ).toThrow('threads[0].anchor.board は、ボードのページにだけ付けられます（root は Markdown のページです）');
  expect(errorsOf({ threads: [{ page: 'root', body: 'x', anchor: { flow: { kind: 'card', id: 'a' } } }] })).toEqual([
    'threads[0].anchor.flow は、フローのページにだけ付けられます（root は ボードのページです）',
  ]);
  // slide は、ボードのページにも付けられない：誤りの文には、ボードのページと出る（Markdown と言わない）
  expect(errorsOf({ threads: [{ page: 'root', body: 'x', anchor: { slide: { id: 's1' } } }] })).toEqual([
    'threads[0].anchor.slide は、HTML のページにだけ付けられます（root は ボードのページです）',
  ]);
});

// ---- 出力の board[] ----

test('出力の board[]：前の版との要約（kept・added・removed・imageChanged・reordered）と、未解決のコメントの付け先のフレームの状態（kept・imageChanged・removed）', () => {
  putBoard3Images(p, 'demo');
  revise(BOARD3);
  const mk = (id: string, image: string, text = `${id} について`) =>
    p.actions.comment({ topic: 'demo', page: 'root', version: 2, anchor: boardAnchor(id, image), text }).thread;
  const t1 = mk('splash', 's1.png');
  const t2 = mk('account', 'a1.png');
  const t3 = mk('notify', 'n1.png');
  const done = mk('splash', 's1.png', '解決済みの質問');
  p.actions.resolve({ topic: 'demo', thread: done, resolved: true });
  putAsset(p, 'demo', 'a2.png', png(77));
  const r = revise({
    frames: [BOARD3.frames[0], frame('account', 'a2.png', 'アカウント作成'), frame('added', 's1.png', '足した')],
  });
  expect(r.board).toEqual([
    {
      page: 'root',
      version: 3,
      frames: { kept: 2, added: 1, removed: 1, imageChanged: 1, reordered: false },
      commented: [
        { thread: t1, frame: 'splash', state: 'kept' },
        { thread: t2, frame: 'account', state: 'imageChanged' },
        { thread: t3, frame: 'notify', state: 'removed' },
      ],
    },
  ]);
  expect(Object.keys(r)).toContain('board');
  // ボードを直さない apply には、board[] が付かない
  expect(apply({ replies: [{ thread: t1, body: '見ました' }] })).not.toHaveProperty('board');
});

test('前の版が読めないとき（ファイルがない）は、board[] を出さない。ボードでないページの apply にも、出ない', () => {
  putBoard3Images(p, 'demo');
  fs.rmSync(boardFile(1));
  expect(revise(BOARD3)).not.toHaveProperty('board');
  makeTopic(p, 'md');
  expect(p.agent.cmdApply('md', { revisions: [{ page: 'root', markdown: '# 直し' }] })).not.toHaveProperty('board');
});
