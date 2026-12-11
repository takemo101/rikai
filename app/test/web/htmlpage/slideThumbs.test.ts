// @vitest-environment jsdom
// サムネイル（`htmlpage/slideThumbs.ts`：親の側）：枠に撮らせる縮小図の、要求・検査・キャッシュ・遅延。枠の橋の動きは `test/server/appframe-deck-thumb.test.ts`・実際の Chrome の絵は `e2e/slide-thumb.spec.ts`。
// 枠が送れる値は非信頼：**親が出した id の・1 回だけ**の応答を受ける（偽の id・2 回目・別の `slide`・巨大・読めない PNG は、画像にしない）。撮れない・時間切れは「題と番号のカード」に戻す（失敗を成功に見せない）。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  SLIDE_THUMB_CACHE,
  SLIDE_THUMB_CHARS,
  SLIDE_THUMB_MS,
  type SlidesInfo,
  thumbKey,
} from '../../../src/shared/slides';
import { clearThumbCache, createSlideThumbs } from '../../../src/web/htmlpage/slideThumbs';
import { deckFixture, PNG_1PX, slideThumbMessage } from '../../support/page-frame';

const fx = deckFixture([{ blocks: ['a'] }, { blocks: ['b'] }, { blocks: ['c'] }, { blocks: ['d'] }]);
const info: SlidesInfo = fx.slides;

interface Rig {
  sent: Array<{ type: string; id: string; slide: number }>;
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
    expect(r.sent).toEqual([{ type: 'thumb-req', id: expect.stringMatching(/^s[0-9]{1,9}$/), slide: 1 }]);
    r.th.onMessage(slideThumbMessage((r.sent[0] as Rig['sent'][0]).id, 1));
    await flush();
    expect(r.stored.get(keyOf(1))).toBe(PNG_1PX);
    expect(r.decode).toHaveBeenCalledWith(PNG_1PX);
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
      steps: 0,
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
