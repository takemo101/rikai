// @vitest-environment jsdom
// 完全な HTML のページの、範囲のコメント（S4）：位置づけ（`pageModel.ts`：範囲＝基準のブロック＋比率）・基準の問い合わせ（`pageRegion.ts` の `createPageRegion`：`probe` → `probed`。非信頼な応答の検査）・
// 範囲を選び終えたあと（`finishPageRegion`：枠の座標・基準の箱に対する比率・アンカー・範囲の画像の作り方・失敗の知らせ）。枠・DOM の測りは、試験が決める（jsdom は、レイアウトを測れない）。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { probeId } from '../../../src/shared/htmlpage-bridge';
import type { Anchor, Rect } from '../../../src/shared/types';
import { makeFrameRef } from '../../../src/web/htmlpage/pageFrameRef';
import { layoutFrameThreads, locateTargetsOf, pendingSpot } from '../../../src/web/htmlpage/pageModel';
import {
  createPageRegion,
  finishPageRegion,
  PAGE_REGION_NO_IMAGE,
  PAGE_REGION_NOT_READY,
  type PageProbe,
  PROBE_TIMEOUT_MS,
} from '../../../src/web/htmlpage/pageRegion';
import type * as RegionModule from '../../../src/web/interact/region';
import { commentOnRegion } from '../../../src/web/interact/region';
import { REGION_NO_BASE } from '../../../src/web/lib/messages';
import type { PageFrameRef } from '../../../src/web/store/doc';
import { useUi } from '../../../src/web/store/ui';
import { pageDoc, wire } from '../../support/page-frame';
import { thread } from '../helpers';

vi.mock('../../../src/web/interact/region', async (orig) => ({
  ...(await orig<typeof RegionModule>()),
  commentOnRegion: vi.fn(),
}));
const probed = (r: PageProbe | 'none' | null): PageProbe | null => (r === 'none' ? null : r);
const snapshot = vi.fn<(iframe: HTMLIFrameElement, rect?: Rect) => Promise<string | null>>();
vi.mock('../../../src/web/htmlapp/frameRegistry', () => ({
  requestFrameSnapshot: (iframe: HTMLIFrameElement, rect?: Rect) => snapshot(iframe, rect),
  latestStateOf: () => '{"view":"band"}',
}));

const blank = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '', label: '' };
const ratio: Rect = { x: 0.1, y: 0.2, w: 0.5, h: 0.4 };

describe('位置づけ：範囲＝基準のブロック＋比率', () => {
  const doc = pageDoc([
    { text: '注文 API の認証', heading: 1 },
    { text: 'トークンを検証してから、ハンドラーに渡す。', hash: 'hbody' },
  ]);
  const region = (over: Partial<Anchor>): Anchor => ({ ...blank, rect: ratio, ...over });

  test('基準のブロックが見つかれば、範囲の位置（比率つき）。`sel` は、枠への手がかり。範囲でないものは、ブロックのまま', () => {
    const t1 = thread({
      id: 't1',
      anchor: region({ blockId: 'f9', blockHash: 'hbody', blockTag: 'p', sel: 'p#body' }),
    });
    const t2 = thread({ id: 't2', anchor: { ...blank, blockId: 'f9', blockHash: 'hbody', blockTag: 'p' } });
    const { spots } = layoutFrameThreads(doc, [t1, t2], 1);
    expect(spots.get('t1')).toEqual({ shape: 'region', id: 'f1', sel: 'p#body', s: doc.blocks[1]?.s, ratio });
    expect(spots.get('t2')).toMatchObject({ shape: 'block', id: 'f1' });
  });

  test('基準のブロックが見つからない：`id` を持つ `sel` なら、枠に探させる（probe つきの範囲）。持たなければ、位置なし', () => {
    const gone = { blockId: 'f7', blockHash: 'gone', blockTag: 'section', blockText: '全く違う' };
    const t1 = thread({ id: 't1', anchor: region({ ...gone, sel: 'section#flow' }) });
    const t2 = thread({ id: 't2', anchor: region({ ...gone, sel: 'div.card:nth-of-type(2)' }) });
    const { spots } = layoutFrameThreads(doc, [t1, t2], 1);
    expect(spots.get('t1')).toMatchObject({ shape: 'region', id: '', sel: 'section#flow', probe: true, ratio });
    expect(spots.get('t2')).toBeNull();
  });

  test('入力中の対象：範囲（rect つき）も見つかる（「見つからない」扱いにしない）。locate の目標は、ブロック（blk）', () => {
    const a = region({ blockId: 'f1', blockHash: 'hbody', blockTag: 'p', sel: 'p#body' });
    const spot = pendingSpot(doc, a);
    expect(spot).toMatchObject({ shape: 'region', id: 'f1', ratio });
    const layout = layoutFrameThreads(doc, [], 1);
    expect(locateTargetsOf(doc, layout, spot, 10)).toEqual([{ tid: 'pending', k: 'blk', id: 'f1', sel: 'p#body' }]);
    expect(pendingSpot(doc, region({ blockId: 'f1', blockHash: 'zzz', blockTag: 'ul' }))).toBeNull();
  });
});

// ---- 枠 1 つぶん ----

let iframe: HTMLIFrameElement;
let frame: PageFrameRef;
/** 枠：幅 1000・高さ 2000（CSS px）を、0.5 に縮小して、画面の (40, 60) に置いている */
beforeEach(() => {
  document.body.innerHTML = '<article id="article"><iframe></iframe></article>';
  iframe = document.querySelector('iframe') as HTMLIFrameElement;
  Object.defineProperty(iframe, 'offsetWidth', { value: 1000, configurable: true });
  Object.defineProperty(iframe, 'offsetHeight', { value: 2000, configurable: true });
  iframe.getBoundingClientRect = () => new DOMRect(40, 60, 500, 1000);
  frame = makeFrameRef(iframe);
  useUi.setState({ toast: null });
  vi.mocked(commentOnRegion).mockReset();
  snapshot.mockReset();
});
afterEach(() => vi.useRealTimers());

const toastMsg = (): string | undefined => useUi.getState().toast?.msg;
const doc = pageDoc([
  { text: '色の見本', heading: 1 },
  { text: '赤', tag: 'div', label: '赤' },
]);
const red = doc.blocks[1];
const base = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'f1',
  hash: red?.hash,
  tag: 'div',
  label: '赤',
  sel: 'div#red',
  rect: { x: 100, y: 150, w: 400, h: 300 },
  ...over,
});

function setup(getDoc = () => doc) {
  const posts: Record<string, unknown>[] = [];
  const region = createPageRegion(frame, getDoc, (m) => posts.push(m));
  const answer = (over: Record<string, unknown> = {}, id?: string): void =>
    region.onProbed(wire('probed', { id: id ?? (posts.at(-1)?.id as string), base: base(over) }));
  return { region, posts, answer };
}

describe('createPageRegion：基準の問い合わせ（非信頼な応答の検査）', () => {
  test('probe を枠へ送る（id・座標）→ 正しい probed で、基準と、親の文字の索引の同じ id のブロックが返る', async () => {
    const { region, posts, answer } = setup();
    const p = region.handle.probe({ x: 200, y: 200, w: 200, h: 100 });
    expect(posts).toEqual([{ type: 'probe', id: probeId(1), x: 200, y: 200, w: 200, h: 100 }]);
    answer();
    const r = probed(await p);
    expect(r?.base).toMatchObject({ id: 'f1', tag: 'div', sel: 'div#red', rect: { x: 100, y: 150, w: 400, h: 300 } });
    expect(r?.block.text).toBe('赤');
    region.dispose();
  });

  test('偽の応答は捨てて、待ち続ける：別の id・文字の索引にないブロック・目印が合わない・余分なキー・巨大な矩形・型違い。本物の応答が来れば、それで決まる', async () => {
    const { region, posts, answer } = setup();
    const p = region.handle.probe({ x: 0, y: 0, w: 10, h: 10 });
    answer({}, 'p999'); // 出していない id
    answer({ id: 'f99' }); // 文字の索引にないブロック
    answer({ hash: 'zzzz' }); // 目印が合わない
    answer({ extra: 1 }); // 余分なキー
    answer({ rect: { x: 0, y: 0, w: 99_999_999, h: 1 } }); // 巨大
    answer({ rect: { x: 0.5, y: 0, w: 1, h: 1 } }); // 整数でない
    answer({ label: 'x'.repeat(500) });
    region.onProbed({ __rikai: 1, type: 'probed', id: posts.at(-1)?.id, base: 'x' });
    answer({ id: 'f0', hash: doc.blocks[0]?.hash, tag: 'h1', label: '本物' }); // 本物（別のブロックでも、検査に通る）
    expect(probed(await p)?.base.id).toBe('f0');
    region.dispose();
  });

  test('待っていないときの probed は、捨てる（偽の洪水）。時間切れ（2 秒）は null。基準なし（base: null）は none（読み込みの途中とは、区別する）', async () => {
    vi.useFakeTimers();
    const { region, posts } = setup();
    region.onProbed(wire('probed', { id: 'p1', base: base() })); // 要求を出す前
    const p = region.handle.probe({ x: 0, y: 0, w: 10, h: 10 });
    vi.advanceTimersByTime(PROBE_TIMEOUT_MS + 1);
    expect(await p).toBeNull();
    region.onProbed(wire('probed', { id: posts.at(-1)?.id, base: base() })); // 時間切れのあとの応答
    const p2 = region.handle.probe({ x: 0, y: 0, w: 10, h: 10 });
    region.onProbed(wire('probed', { id: posts.at(-1)?.id, base: null }));
    expect(await p2).toBe('none');
    region.dispose();
  });

  test('問い合わせてから、文字の索引が進んだ（古い rev）：応答は使わない。新しい問い合わせは、古いものを null で終わらせる。索引がまだなければ、枠へ送らない', async () => {
    let cur = doc;
    const { region, posts, answer } = setup(() => cur);
    const p = region.handle.probe({ x: 0, y: 0, w: 10, h: 10 });
    cur = pageDoc(['色の見本', { text: '赤', tag: 'div', label: '赤' }], { rev: 2 });
    answer();
    expect(await p).toBeNull();
    const first = region.handle.probe({ x: 0, y: 0, w: 10, h: 10 });
    const second = region.handle.probe({ x: 0, y: 0, w: 10, h: 10 });
    expect(await first).toBeNull();
    answer();
    expect(probed(await second)?.base.id).toBe('f1');
    const n = posts.length;
    const none = setup(() => null as never);
    expect(await none.region.handle.probe({ x: 0, y: 0, w: 1, h: 1 })).toBeNull();
    expect(none.posts).toHaveLength(0);
    expect(posts).toHaveLength(n);
    region.dispose();
    none.region.dispose();
  });
});

describe('finishPageRegion：範囲を選び終えた', () => {
  const deps = { attach: vi.fn() };
  const calls = () => vi.mocked(commentOnRegion).mock.calls;
  /** 範囲（画面の座標）を選び、枠の橋が `answer` で答える。完了まで待つ */
  async function pick(
    vr: { left: number; top: number; width: number; height: number },
    over: Record<string, unknown> | null = {},
  ) {
    const s = setup();
    const done = finishPageRegion(vr, deps);
    if (over && s.posts.length) s.answer(over);
    await done;
    return s;
  }

  test('縮小した枠（k = 0.5）：画面の範囲 → 枠の座標。比率は、基準のブロックの箱に対する割合。アンカーは、基準の目印・種類・文字・名前・sel。状態は frameMeta に持つ', async () => {
    const s = await pick({ left: 140, top: 160, width: 100, height: 50 });
    expect(s.posts).toEqual([{ type: 'probe', id: probeId(1), x: 200, y: 200, w: 200, h: 100 }]);
    expect(calls()).toHaveLength(1);
    const [anchor, , , meta] = calls()[0] as [Anchor, unknown, unknown, { state?: string }];
    expect(anchor).toMatchObject({
      blockId: 'f1',
      blockHash: red?.hash,
      blockTag: 'div',
      blockText: '赤',
      quote: '',
      label: '範囲：赤',
      sel: 'div#red',
    });
    // 基準の箱 (100, 150, 400, 300) に対する (200, 200, 200, 100)
    expect(anchor.rect).toEqual({ x: 0.25, y: 0.1667, w: 0.5, h: 0.3333 });
    expect(meta.state).toBe('{"view":"band"}');
    s.region.dispose();
  });

  test('範囲の画像は、枠に頼む：範囲だけ（枠の座標・整数に丸めて外へ）。PNG のファイルになり、枠の画像が入ったことを知らせる。撮れなければ（null）、利用者に見せる失敗（位置だけで、コメントできる）', async () => {
    const s = await pick({ left: 140.4, top: 160.4, width: 100, height: 50 });
    const make = calls()[0]?.[1] as (h: { onFrameImages?: () => void }) => Promise<File | null>;
    const noted = vi.fn();
    snapshot.mockResolvedValueOnce(`data:image/png;base64,${btoa('PNGDATA')}`);
    const file = await make({ onFrameImages: noted });
    expect(snapshot).toHaveBeenLastCalledWith(iframe, { x: 200, y: 200, w: 201, h: 101 });
    expect(file?.type).toBe('image/png');
    expect(file?.size).toBe('PNGDATA'.length);
    expect(noted).toHaveBeenCalledTimes(1);
    snapshot.mockResolvedValueOnce(null);
    await expect(make({ onFrameImages: noted })).rejects.toThrow(PAGE_REGION_NO_IMAGE);
    expect(noted).toHaveBeenCalledTimes(1);
    s.region.dispose();
  });

  test('枠の外へ出た範囲は、枠に収める（左上が枠の外なら、枠の左上へ）。枠に重ならない範囲は、断る（probe を送らない）', async () => {
    const s = await pick({ left: 0, top: 30, width: 100, height: 100 }, {});
    // 画面 (0..100, 30..130) のうち、枠は (40.., 60..)：枠の座標で (0..120, 0..140)
    expect(s.posts[0]).toMatchObject({ x: 0, y: 0, w: 120, h: 140 });
    s.region.dispose();
    const t = setup();
    await finishPageRegion({ left: 0, top: 0, width: 30, height: 30 }, deps);
    expect(t.posts).toHaveLength(0);
    expect(toastMsg()).toBe(REGION_NO_BASE);
    t.region.dispose();
  });

  test('基準が得られない（時間切れ）・小さすぎる比率（基準の箱が巨大）：トーストで断り、入力欄は開かない', async () => {
    vi.useFakeTimers();
    const s = setup();
    const done = finishPageRegion({ left: 140, top: 160, width: 100, height: 50 }, deps);
    vi.advanceTimersByTime(PROBE_TIMEOUT_MS + 1);
    await done;
    expect(toastMsg()).toBe(PAGE_REGION_NOT_READY);
    expect(calls()).toHaveLength(0);
    useUi.setState({ toast: null });
    const done2 = finishPageRegion({ left: 140, top: 160, width: 8, height: 8 }, deps);
    s.answer({ rect: { x: 0, y: 0, w: 100_000, h: 100_000 } });
    await done2;
    expect(toastMsg()).toContain('小さすぎ');
    expect(calls()).toHaveLength(0);
    s.region.dispose();
  });

  test('枠が「基準がない」と答えた（base: null）：「読み込みが終わっていません」ではなく、「そこには本文がありません」と断る', async () => {
    const s = setup();
    const done = finishPageRegion({ left: 140, top: 160, width: 100, height: 50 }, deps);
    s.region.onProbed(wire('probed', { id: s.posts.at(-1)?.id, base: null }));
    await done;
    expect(toastMsg()).toBe(REGION_NO_BASE);
    expect(calls()).toHaveLength(0);
    s.region.dispose();
  });

  test('枠がない（外した）：トーストで断る', async () => {
    const s = setup();
    s.region.dispose();
    await finishPageRegion({ left: 140, top: 160, width: 100, height: 50 }, deps);
    expect(toastMsg()).toBe(PAGE_REGION_NOT_READY);
    expect(calls()).toHaveLength(0);
  });
});
