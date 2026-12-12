// @vitest-environment jsdom
// サムネイル（`htmlpage/slideThumbs.ts`：親の側）：枠に撮らせる縮小図の、要求・検査・キャッシュ・遅延。枠の橋の動きは `test/server/appframe-deck-thumb.test.ts`・実際の Chrome の絵は `e2e/slide-thumb.spec.ts`。
// 枠が送れる値は非信頼：**親が出した id の・1 回だけ**の応答を受ける（偽の id・2 回目・別の `slide`・巨大・読めない PNG は、画像にしない）。撮れない・時間切れは「題と番号のカード」に戻す（失敗を成功に見せない）。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  SLIDE_FULL_CHARS,
  SLIDE_FULL_MS,
  SLIDE_THUMB_CACHE,
  SLIDE_THUMB_CHARS,
  SLIDE_THUMB_MS,
  type SlidesInfo,
  thumbKey,
} from '../../../src/shared/slides';
import { clearThumbCache, createSlideThumbs, decodesThumb } from '../../../src/web/htmlpage/slideThumbs';
import { deckFixture, PNG_1PX, slideThumbMessage } from '../../support/page-frame';

const baseThumbMessage = slideThumbMessage; // フルサイズの応答の組み立て（下の `capture`）が、同じ名前で、上書きする

const fx = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }, { blocks: ['c'] }, { blocks: ['d'] }]);
const info: SlidesInfo = fx.slides;

interface Rig {
  sent: Array<{ type: string; id: string; slide: number; size: string }>;
  stored: Map<string, string | null>;
  th: ReturnType<typeof createSlideThumbs>;
  decode: ReturnType<typeof vi.fn>;
  setInfo(i: SlidesInfo | null): void;
  setMode(m: string): void;
}

function rig(over: { decodeOk?: boolean } = {}): Rig {
  const sent: Rig['sent'] = [];
  const stored = new Map<string, string | null>();
  let cur: SlidesInfo | null = info;
  let mode = 'light';
  const decode = vi.fn(async () => over.decodeOk ?? true);
  const th = createSlideThumbs({
    viewKey: 'v1',
    getInfo: () => cur,
    getMode: () => mode,
    setThumb: (k, p) => void stored.set(k, p),
    post: (m) => void sent.push(m),
    decode,
  });
  return { sent, stored, th, decode, setInfo: (i) => (cur = i), setMode: (m) => (mode = m) };
}
const keyOf = (i: number, mode = 'light', inf: SlidesInfo = info): string =>
  thumbKey('v1', mode, inf.items[i] as SlidesInfo['items'][number]);
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers();
  clearThumbCache();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('要求と、受け取り', () => {
  test('want で `thumb-req` を 1 つ出し、正しい応答の PNG を、鍵（版・外観・id・hash）で入れる', async () => {
    const r = rig();
    r.th.want(1);
    expect(r.sent).toEqual([
      { type: 'thumb-req', id: expect.stringMatching(/^s[0-9]{1,9}$/), slide: 1, size: 'thumb' },
    ]);
    r.th.onMessage(slideThumbMessage((r.sent[0] as Rig['sent'][0]).id, 1));
    await flush();
    expect(r.stored.get(keyOf(1))).toBe(PNG_1PX);
    expect(r.decode).toHaveBeenCalledWith(PNG_1PX, 'thumb');
  });

  test('同時に 1 つだけ：応答が来てから、次を出す（順に）', async () => {
    const r = rig();
    r.th.want(0);
    r.th.want(1);
    r.th.want(2);
    expect(r.sent.map((m) => m.slide)).toEqual([0]);
    r.th.onMessage(slideThumbMessage((r.sent[0] as Rig['sent'][0]).id, 0));
    await flush();
    expect(r.sent.map((m) => m.slide)).toEqual([0, 1]);
    r.th.onMessage(slideThumbMessage((r.sent[1] as Rig['sent'][0]).id, 1));
    await flush();
    expect(r.sent.map((m) => m.slide)).toEqual([0, 1, 2]);
  });

  test('見えなくなった行（unwant）は、まだ出していなければ、出さない', async () => {
    const r = rig();
    r.th.want(0);
    r.th.want(1);
    r.th.want(2);
    r.th.unwant(1);
    r.th.onMessage(slideThumbMessage((r.sent[0] as Rig['sent'][0]).id, 0));
    await flush();
    expect(r.sent.map((m) => m.slide)).toEqual([0, 2]);
  });

  test('キャッシュ：同じ鍵は、もう頼まない（すぐ入る）。hash が変わった（内容が変わった）スライドは、撮り直す。外観が変われば、撮り直す', async () => {
    const r = rig();
    r.th.want(0);
    r.th.onMessage(slideThumbMessage((r.sent[0] as Rig['sent'][0]).id, 0));
    await flush();
    r.stored.clear();
    r.th.want(0);
    expect(r.sent).toHaveLength(1);
    expect(r.stored.get(keyOf(0))).toBe(PNG_1PX);
    // 内容が変わった（hash が違う）
    const changed = deckFixture([
      { blocks: ['A 変更'] },
      { blocks: ['b'] },
      { blocks: ['c'] },
      { blocks: ['d'] },
    ]).slides;
    r.setInfo(changed);
    r.th.want(0);
    expect(r.sent).toHaveLength(2);
    // 外観が変わった
    r.th.onMessage(slideThumbMessage((r.sent[1] as Rig['sent'][0]).id, 0));
    await flush();
    r.setMode('dark');
    r.th.want(0);
    expect(r.sent).toHaveLength(3);
  });

  test('枠が `png: null` で答えた・時間切れ（2 秒）：「カード」に戻す（null を入れる）。続きの要求は出す。同じ鍵は、撮り直さない', async () => {
    const r = rig();
    r.th.want(0);
    r.th.want(1);
    r.th.onMessage(slideThumbMessage((r.sent[0] as Rig['sent'][0]).id, 0, null));
    await flush();
    expect(r.stored.get(keyOf(0))).toBeNull();
    expect(r.sent.map((m) => m.slide)).toEqual([0, 1]);
    vi.advanceTimersByTime(SLIDE_THUMB_MS);
    expect(r.stored.get(keyOf(1))).toBeNull();
    r.th.want(1);
    expect(r.sent).toHaveLength(2); // 失敗を、撮り直し続けない
    // 時間切れのあとに届いた応答は、捨てる（成功に見せない）
    r.th.onMessage(slideThumbMessage((r.sent[1] as Rig['sent'][0]).id, 1));
    await flush();
    expect(r.stored.get(keyOf(1))).toBeNull();
  });
});

describe('敵意のある `slide-thumb`（枠の JS が送れる）', () => {
  const id0 = (r: Rig): string => (r.sent[0] as Rig['sent'][0]).id;

  test('要求していない id・形の違う id は、無視する（待ちは続く：本物の応答は、通る）', async () => {
    const r = rig();
    r.th.want(0);
    r.th.onMessage(slideThumbMessage('s999999', 0));
    r.th.onMessage(slideThumbMessage('x1', 0));
    await flush();
    expect(r.stored.size).toBe(0);
    r.th.onMessage(slideThumbMessage(id0(r), 0));
    await flush();
    expect(r.stored.get(keyOf(0))).toBe(PNG_1PX);
  });

  test('2 回目の応答は、捨てる（1 回だけ）', async () => {
    const r = rig();
    r.th.want(0);
    r.th.onMessage(slideThumbMessage(id0(r), 0));
    await flush();
    r.stored.clear();
    r.th.onMessage(slideThumbMessage(id0(r), 0, `data:image/png;base64,${'A'.repeat(40)}`));
    await flush();
    expect(r.stored.size).toBe(0);
  });

  test('同じ id の 2 回目が、画像として読めるか確かめている間に届いた：受けない（成功を、あとから `null` に書き換えさせない）', async () => {
    const r = rig();
    r.th.want(0);
    r.th.onMessage(slideThumbMessage(id0(r), 0));
    r.th.onMessage(slideThumbMessage(id0(r), 0, null)); // 読み込みが終わる前（flush の前）
    await flush();
    expect(r.stored.get(keyOf(0))).toBe(PNG_1PX);
  });

  test('要求した slide と違う slide を返した：画像にしない（カードに戻す）。取り違えた別のスライドの鍵にも入れない', async () => {
    const r = rig();
    r.th.want(0);
    r.th.onMessage(slideThumbMessage(id0(r), 2));
    await flush();
    expect(r.stored.get(keyOf(0))).toBeNull();
    expect(r.stored.has(keyOf(2))).toBe(false);
  });

  test('巨大な png・PNG でない data URL・余分なキー：検査で落ちる（id が合うので、待ちは終わる：カードに戻す）', async () => {
    for (const msg of [
      slideThumbMessage('SID', 0, `data:image/png;base64,${'A'.repeat(SLIDE_THUMB_CHARS)}`),
      slideThumbMessage('SID', 0, 'data:image/svg+xml;base64,AAAA'),
      slideThumbMessage('SID', 0, PNG_1PX, { extra: 1 }),
    ]) {
      clearThumbCache();
      const r = rig();
      r.th.want(0);
      r.th.onMessage({ ...msg, id: id0(r) });
      await flush();
      expect(r.stored.get(keyOf(0))).toBeNull();
    }
  });

  test('画像として読めない PNG（`decode` が偽）：カードに戻す。読めたことにしない', async () => {
    const r = rig({ decodeOk: false });
    r.th.want(0);
    r.th.onMessage(slideThumbMessage(id0(r), 0));
    await flush();
    expect(r.stored.get(keyOf(0))).toBeNull();
  });

  test('読み込み中に、スライドの内容が変わった（hash が変わった）：古い絵を、新しい内容の鍵に入れない', async () => {
    const r = rig();
    r.th.want(0);
    const changed = deckFixture([
      { blocks: ['A 変更'] },
      { blocks: ['b'] },
      { blocks: ['c'] },
      { blocks: ['d'] },
    ]).slides;
    r.th.onMessage(slideThumbMessage(id0(r), 0));
    r.setInfo(changed);
    await flush();
    expect(r.stored.has(keyOf(0, 'light', changed))).toBe(false);
    expect(r.stored.has(keyOf(0))).toBe(false); // 古い鍵にも入れない（内容が戻ったとき、新しい絵が、古い内容の絵になる）
    expect(r.stored.size).toBe(0);
  });

  test('枠の再読み込み（reset）・破棄（dispose）のあとの応答は、捨てる。待ちの時計も残さない', async () => {
    const r = rig();
    r.th.want(0);
    r.th.reset();
    r.th.onMessage(slideThumbMessage(id0(r), 0));
    await flush();
    expect(r.stored.size).toBe(0);
    r.th.want(1);
    r.th.dispose();
    expect(vi.getTimerCount()).toBe(0);
    r.th.want(2);
    expect(r.sent).toHaveLength(2);
  });

  test('スライドの一覧が、まだない（info が null）・範囲外の index：何も頼まない', () => {
    const r = rig();
    r.th.want(99);
    r.th.want(-1);
    r.setInfo(null);
    r.th.want(0);
    expect(r.sent).toHaveLength(0);
  });
});

test('キャッシュの上限：超えたら、古いものから捨てる（メモリを使い切らない）', async () => {
  const many: SlidesInfo = {
    rev: 1,
    items: Array.from({ length: SLIDE_THUMB_CACHE + 5 }, (_, i) => ({
      id: `s${i}`,
      title: `t${i}`,
      note: '',
      hash: `h${i}`,
    })),
  };
  const r = rig();
  r.setInfo(many);
  for (let i = 0; i < SLIDE_THUMB_CACHE + 5; i++) {
    r.th.want(i);
    r.th.onMessage(slideThumbMessage((r.sent.at(-1) as Rig['sent'][0]).id, i));
    await flush();
  }
  const before = r.sent.length;
  r.th.want(0); // 最初のものは、捨てられている：撮り直す
  expect(r.sent.length).toBe(before + 1);
  r.th.onMessage(slideThumbMessage((r.sent.at(-1) as Rig['sent'][0]).id, 0));
  await flush();
  const mid = r.sent.length;
  r.th.want(SLIDE_THUMB_CACHE + 4); // 新しいものは、残っている
  expect(r.sent.length).toBe(mid);
});

describe('capture（フルサイズ：PowerPoint の書き出し）', () => {
  /** フルサイズ（`full-text`）の応答：撮れた PNG には、文字の実行（`runs`：既定は空）が付く。撮れなかった（`png: null`）は `runs: null` */
  const slideThumbMessage = (
    id: string,
    slide: number,
    png: string | null = PNG_1PX,
    over: Record<string, unknown> = {},
  ): Record<string, unknown> => baseThumbMessage(id, slide, png, { runs: png === null ? null : [], ...over });
  const id = (i: number): string => info.items[i]?.id ?? 'none';
  const full = (r: Rig, at = 0): Rig['sent'][0] => r.sent[at] as Rig['sent'][0];

  test('`size: full-text` の `thumb-req` を出し、応答の PNG（と、文字の実行）を返す。結果は、縮小図のキャッシュにも、`setThumb` にも入れない（1 度だけ撮る）', async () => {
    const r = rig();
    const p = r.th.capture(2, id(2));
    expect(r.sent).toEqual([
      { type: 'thumb-req', id: expect.stringMatching(/^s[0-9]{1,9}$/), slide: 2, size: 'full-text' },
    ]);
    r.th.onMessage(slideThumbMessage(full(r).id, 2));
    await flush();
    expect(await p).toEqual({ ok: true, png: PNG_1PX, runs: [] });
    expect(r.decode).toHaveBeenCalledWith(PNG_1PX, 'full-text');
    expect(r.stored.size).toBe(0);
  });

  test('応答の `runs`（検査済み）を、そのまま返す。画像の寸法の検査は、1920×1080', async () => {
    const run = {
      t: '行',
      x: 10,
      y: 20,
      w: 30,
      h: 40,
      fs: 40,
      fw: 400,
      it: false,
      c: '#112233',
      ff: '',
      al: 'l',
      ul: false,
      ls: 0,
    };
    const r = rig();
    const p = r.th.capture(1, id(1));
    expect(r.sent).toEqual([
      { type: 'thumb-req', id: expect.stringMatching(/^s[0-9]{1,9}$/), slide: 1, size: 'full-text' },
    ]);
    r.th.onMessage(slideThumbMessage(full(r).id, 1, PNG_1PX, { runs: [run] }));
    await flush();
    expect(await p).toEqual({ ok: true, png: PNG_1PX, runs: [run] });
    expect(r.decode).toHaveBeenCalledWith(PNG_1PX, 'full-text');
  });

  test('`runs` がない・検査に落ちる（範囲外・余分なキー）・`png` が null で `runs` が配列、は、`invalid`（撮れなかった）。`png: null`・`runs: null` は `unavailable`。縮小図の応答に `runs` が付いても、受けない（縮小図の検査は、キーが固定）', async () => {
    const run = {
      t: '行',
      x: 10,
      y: 20,
      w: 30,
      h: 40,
      fs: 40,
      fw: 400,
      it: false,
      c: '#112233',
      ff: '',
      al: 'l',
      ul: false,
      ls: 0,
    };
    const cases: Array<[string, Record<string, unknown>, string | null, string]> = [
      ['runs なし', { runs: undefined }, PNG_1PX, 'invalid'],
      ['範囲外', { runs: [{ ...run, x: 5000 }] }, PNG_1PX, 'invalid'],
      ['余分なキー', { runs: [{ ...run, extra: 1 }] }, PNG_1PX, 'invalid'],
      ['色が #rgb', { runs: [{ ...run, c: 'red' }] }, PNG_1PX, 'invalid'],
      ['png が null で runs が配列', { runs: [run] }, null, 'invalid'],
      ['撮れなかった（どちらも null）', { runs: null }, null, 'unavailable'],
    ];
    for (const [name, over, png, reason] of cases) {
      const r = rig();
      const p = r.th.capture(0, id(0));
      r.th.onMessage(slideThumbMessage(full(r).id, 0, png, over));
      await flush();
      expect(await p, name).toEqual({ ok: false, reason });
    }
    // 縮小図の応答に `runs` が付いた：受けない（カードに戻す）
    const r = rig();
    r.th.want(0);
    r.th.onMessage(baseThumbMessage(full(r).id, 0, PNG_1PX, { runs: [run] }));
    await flush();
    expect(r.stored.get(keyOf(0))).toBeNull();
  });

  test('フルサイズの上限は、縮小図の上限（120,000 字）より大きい：それを超える PNG も、フルサイズなら受ける（逆に、縮小図は受けない）', async () => {
    const big = `data:image/png;base64,${'A'.repeat(SLIDE_THUMB_CHARS + 1000)}`;
    const r = rig();
    const p = r.th.capture(0, id(0));
    r.th.onMessage(slideThumbMessage(full(r).id, 0, big));
    expect(await p).toEqual({ ok: true, png: big, runs: [] });
    const r2 = rig();
    r2.th.want(0);
    r2.th.onMessage(baseThumbMessage(full(r2).id, 0, big));
    await flush();
    expect(r2.stored.get(keyOf(0))).toBeNull(); // 縮小図の上限（120,000 字）を超える：カードに戻す
  });

  test('同時に 1 つ：撮っている最中の縮小図・フルサイズは、待つ。フルサイズが、縮小図の順番待ちより先', async () => {
    const r = rig();
    r.th.want(0); // 縮小図が、先に出ている
    r.th.want(1);
    const a = r.th.capture(2, id(2));
    const b = r.th.capture(3, id(3));
    expect(r.sent.map((m) => `${m.size}${m.slide}`)).toEqual(['thumb0']);
    r.th.onMessage(slideThumbMessage(full(r, 0).id, 0));
    await flush();
    expect(r.sent.map((m) => `${m.size}${m.slide}`)).toEqual(['thumb0', 'full-text2']); // thumb1 より、full2
    r.th.onMessage(slideThumbMessage(full(r, 1).id, 2));
    await flush();
    expect((await a).ok).toBe(true);
    expect(r.sent.map((m) => `${m.size}${m.slide}`)).toEqual(['thumb0', 'full-text2', 'full-text3']);
    r.th.onMessage(slideThumbMessage(full(r, 2).id, 3));
    await flush();
    expect((await b).ok).toBe(true);
    expect(r.sent.map((m) => `${m.size}${m.slide}`)).toEqual(['thumb0', 'full-text2', 'full-text3', 'thumb1']);
  });

  test('枠が `png: null`：`unavailable`。時間切れ（10 秒。縮小図の 2 秒では、切れない）：`timeout`。そのあとに届いた応答は、捨てる', async () => {
    const r = rig();
    const a = r.th.capture(0, id(0));
    r.th.onMessage(slideThumbMessage(full(r).id, 0, null));
    expect(await a).toEqual({ ok: false, reason: 'unavailable' });
    const b = r.th.capture(1, id(1));
    vi.advanceTimersByTime(SLIDE_THUMB_MS + 100);
    r.th.onMessage(slideThumbMessage(full(r, 1).id, 1, null)); // 2 秒（縮小図の時間）を過ぎても、まだ待っている：応答が届けば、受ける
    expect(await b).toEqual({ ok: false, reason: 'unavailable' });
    const c = r.th.capture(2, id(2));
    vi.advanceTimersByTime(SLIDE_FULL_MS);
    expect(await c).toEqual({ ok: false, reason: 'timeout' });
    r.th.onMessage(slideThumbMessage(full(r, 2).id, 2)); // 遅れた応答
    await flush();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('敵意：別の slide・上限超え（6 MB）・縮小図の長さの上限を超えるだけは通る・JPEG・余分なキー・知らない id・2 回目・読めない・寸法が違う：`invalid`（id が合えば、待ちは終わる）', async () => {
    const head = 'data:image/png;base64,';
    const big = `${head}${'A'.repeat(SLIDE_FULL_CHARS)}`; // 上限を 1 文字、超える
    const cases: Array<[string, (id: string) => unknown, boolean?]> = [
      ['別の slide', (id) => slideThumbMessage(id, 1)],
      ['6 MB 超', (id) => slideThumbMessage(id, 0, big)],
      ['JPEG', (id) => slideThumbMessage(id, 0, 'data:image/jpeg;base64,AAAA')],
      ['余分なキー', (id) => slideThumbMessage(id, 0, PNG_1PX, { size: 'full' })],
      ['読めない・寸法が違う', (id) => slideThumbMessage(id, 0), false],
    ];
    for (const [name, make, decodeOk] of cases) {
      clearThumbCache();
      const r = rig({ decodeOk: decodeOk ?? true });
      const p = r.th.capture(0, id(0));
      r.th.onMessage(make(full(r).id));
      expect(await p, name).toEqual({ ok: false, reason: 'invalid' });
    }
    // 知らない id は、無視（待ちは続く）・2 回目は捨てる
    const r = rig();
    const p = r.th.capture(0, id(0));
    r.th.onMessage(slideThumbMessage('s999999', 0));
    r.th.onMessage(slideThumbMessage(full(r).id, 0));
    r.th.onMessage(slideThumbMessage(full(r).id, 0, null));
    await flush();
    expect(await p).toEqual({ ok: true, png: PNG_1PX, runs: [] });
  });

  test('撮っている間に、そのスライドの `id` が変わった（並びが変わった）：`changed`。順番待ちの間に変わったものも `changed`（別のスライドの絵を返さない）。呼ぶ側が渡した `id` が、いまの一覧と違えば、すぐ `changed`', async () => {
    const moved = deckFixture([
      { id: 'z0', blocks: ['A'] },
      { blocks: ['b'] },
      { blocks: ['c'] },
      { blocks: ['d'] },
    ]).slides; // 0 番が、別のスライドになった（1 番以降は、同じ）
    const r = rig();
    const a = r.th.capture(0, id(0));
    r.th.onMessage(slideThumbMessage(full(r).id, 0));
    r.setInfo(moved); // 画像を読み込む間に変わった
    await flush();
    expect(await a).toEqual({ ok: false, reason: 'changed' });
    const r2 = rig();
    const x = r2.th.capture(0, id(0));
    const y = r2.th.capture(1, id(1));
    r2.setInfo(moved);
    r2.th.onMessage(slideThumbMessage(full(r2).id, 0));
    await flush();
    expect(await x).toEqual({ ok: false, reason: 'changed' });
    r2.th.onMessage(slideThumbMessage(full(r2, 1).id, 1)); // 1 は変わっていない：撮る
    await flush();
    expect(await y).toEqual({ ok: true, png: PNG_1PX, runs: [] });
    expect(r2.sent).toHaveLength(2); // 変わってしまった 0 は、枠へ送っていない
    expect(await rig().th.capture(0, 'z0')).toEqual({ ok: false, reason: 'changed' }); // 渡した id が、いまの 0 番と違う
    expect(r2.sent.filter((m) => m.slide === 0)).toHaveLength(1);
  });

  test('`hash` だけが変わった（読み込みの直後に、最初の 1 枚が現在のスライドになると、文字の「見える」状態が変わって、1 度変わる）：失敗にしない。外観が変わったときは、`changed`', async () => {
    const rehashed = deckFixture([
      { blocks: ['A 変更'] },
      { blocks: ['b'] },
      { blocks: ['c'] },
      { blocks: ['d'] },
    ]).slides; // `id` は同じ（s0…）・内容の目印（`hash`）だけ違う
    expect(rehashed.items[0]?.id).toBe(info.items[0]?.id);
    expect(rehashed.items[0]?.hash).not.toBe(info.items[0]?.hash);
    const r = rig();
    const a = r.th.capture(0, id(0));
    r.th.onMessage(slideThumbMessage(full(r).id, 0));
    r.setInfo(rehashed);
    await flush();
    expect(await a).toEqual({ ok: true, png: PNG_1PX, runs: [] });
    const b = r.th.capture(1, id(1));
    r.setMode('dark'); // 外観が変わった：枠は作り直される（それまで、撮った絵は、古い外観）
    r.th.onMessage(slideThumbMessage(full(r, 1).id, 1));
    await flush();
    expect(await b).toEqual({ ok: false, reason: 'changed' });
  });

  test('応答は来たが、画像として読めるか確かめる処理が終わらない：時間切れ（`timeout`）で解いて、次へ進む（`decode` が、永遠に待たない）。遅れて終わった確かめは、次の要求を壊さない', async () => {
    const r = rig();
    let release: (ok: boolean) => void = () => {};
    r.decode.mockImplementationOnce(() => new Promise<boolean>((res) => (release = res)));
    const a = r.th.capture(0, id(0));
    const b = r.th.capture(1, id(1));
    r.th.onMessage(slideThumbMessage(full(r).id, 0));
    await flush();
    expect(r.sent).toHaveLength(1); // 確かめている間は、次を出さない
    vi.advanceTimersByTime(SLIDE_FULL_MS);
    expect(await a).toEqual({ ok: false, reason: 'timeout' });
    expect(r.sent.map((m) => m.slide)).toEqual([0, 1]); // 次へ進んだ
    release(true); // 遅れて終わる
    await flush();
    expect(r.sent).toHaveLength(2);
    r.th.onMessage(slideThumbMessage(full(r, 1).id, 1)); // 次の要求は、ふつうに、最後まで通る
    await flush();
    expect(await b).toEqual({ ok: true, png: PNG_1PX, runs: [] });
  });

  test('枠の再読み込み（reset）・破棄（dispose）：撮っている最中・順番待ちを、すべて `closed` で解く。破棄したあとの capture も `closed`。時計は残らない', async () => {
    const r = rig();
    const a = r.th.capture(0, id(0));
    const b = r.th.capture(1, id(1));
    r.th.reset();
    expect(await a).toEqual({ ok: false, reason: 'closed' });
    expect(await b).toEqual({ ok: false, reason: 'closed' });
    r.th.onMessage(slideThumbMessage(full(r).id, 0)); // 遅れた応答
    await flush();
    const c = r.th.capture(2, id(2));
    r.th.dispose();
    expect(await c).toEqual({ ok: false, reason: 'closed' });
    expect(await r.th.capture(0, id(0))).toEqual({ ok: false, reason: 'closed' });
    expect(vi.getTimerCount()).toBe(0);
    expect(await rig().th.capture(99, id(99))).toEqual({ ok: false, reason: 'closed' }); // 範囲外
  });

  test('dispose は、メソッドを取り出して呼んでも動く（`this` に頼らない）', async () => {
    const r = rig();
    const a = r.th.capture(0, id(0));
    const { dispose } = r.th;
    dispose();
    expect(await a).toEqual({ ok: false, reason: 'closed' });
    expect(vi.getTimerCount()).toBe(0);
  });

  test('中止（AbortSignal）：順番待ちは、すぐ `aborted`（送らない）。撮っている最中は、すぐ解くが、枠は、応答か時間切れまで使用中（次の要求を出さない：枠が `png: null` で断るため）。中止済みの signal は、送らない', async () => {
    const r = rig();
    const ac = new AbortController();
    const a = r.th.capture(0, id(0), ac.signal);
    const b = r.th.capture(1, id(1), ac.signal);
    ac.abort();
    expect(await a).toEqual({ ok: false, reason: 'aborted' });
    expect(await b).toEqual({ ok: false, reason: 'aborted' });
    expect(r.sent).toHaveLength(1); // 0 は、すでに出ていた。1 は、出さない
    // 撮っている最中に中止：次の縮小図は、応答が来るまで出ない
    r.th.want(3);
    expect(r.sent).toHaveLength(1);
    r.th.onMessage(slideThumbMessage(full(r).id, 0)); // 捨てる
    await flush();
    expect(r.sent.map((m) => `${m.size}${m.slide}`)).toEqual(['full-text0', 'thumb3']);
    // 中止済み
    const done = new AbortController();
    done.abort();
    expect(await r.th.capture(2, id(2), done.signal)).toEqual({ ok: false, reason: 'aborted' });
    expect(r.sent).toHaveLength(2);
    // 撮っている最中に中止して、時間切れまで応答がない：時間切れで、枠を解放して、次へ
    const r2 = rig();
    const ac2 = new AbortController();
    const p = r2.th.capture(0, id(0), ac2.signal);
    r2.th.want(1);
    ac2.abort();
    expect(await p).toEqual({ ok: false, reason: 'aborted' });
    expect(r2.sent).toHaveLength(1);
    vi.advanceTimersByTime(SLIDE_FULL_MS);
    expect(r2.sent.map((m) => `${m.size}${m.slide}`)).toEqual(['full-text0', 'thumb1']);
  });
});

describe('decodesThumb（画像として読めるか・寸法）', () => {
  /** jsdom は、画像を読み込まない：`Image` を、決めた寸法で `onload`（寸法 0 は `onerror`）する作り物にする */
  function fakeImage(w: number, h: number): void {
    class Fake {
      naturalWidth = w;
      naturalHeight = h;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => (w < 0 ? this.onerror?.() : this.onload?.()));
      }
    }
    vi.stubGlobal('Image', Fake);
  }
  afterEach(() => vi.unstubAllGlobals());

  test('thumb：480×270 以下（半分の大きさもある）は通る。それより大きい・0・読めないは、通らない', async () => {
    for (const [w, h, want] of [
      [480, 270, true],
      [240, 135, true],
      [481, 270, false],
      [480, 271, false],
      [1920, 1080, false],
      [0, 0, false],
      [-1, -1, false],
    ] as const) {
      fakeImage(w, h);
      expect(await decodesThumb('data:image/png;base64,AAAA', 'thumb'), `${w}×${h}`).toBe(want);
    }
    fakeImage(480, 270);
    expect(await decodesThumb('data:image/png;base64,AAAA')).toBe(true); // 既定は thumb
  });

  test('full：ちょうど 1920×1080 だけ（小さくても・大きくても・半分でも、通さない：PowerPoint の画像の大きさが、そろう）', async () => {
    for (const [w, h, want] of [
      [1920, 1080, true],
      [960, 540, false],
      [480, 270, false],
      [1919, 1080, false],
      [1920, 1081, false],
      [3840, 2160, false],
      [10000, 10000, false],
      [0, 0, false],
      [-1, -1, false],
    ] as const) {
      fakeImage(w, h);
      expect(await decodesThumb('data:image/png;base64,AAAA', 'full-text'), `${w}×${h}`).toBe(want);
    }
  });
});
