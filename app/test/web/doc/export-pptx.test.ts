// @vitest-environment jsdom
// 「PowerPoint で保存」の本体（`doc/export/exportPptx.ts`）：1 枚ずつ順に撮る（1 スライド 1 回）・進み具合・中止・**1 枚でも撮れなければ、ファイルを作らず、番号と題を言う**・上限・名前・題。
// 撮る側（`capture`）は、差し替える（枠・ストアを使わない）。撮った PNG の検査は `slideThumbs.test.ts`・実際の Chrome は `e2e/slide-pptx.spec.ts`。
import { describe, expect, test } from 'vitest';
import type { CaptureResult, SlideItem } from '../../../src/shared/slides';
import { ExportError, MAX_BYTES } from '../../../src/web/doc/export/exportPage';
import { deckTitle, ExportCancelled, exportPptx, type PptxSource } from '../../../src/web/doc/export/exportPptx';
import { PPTX_MIME, PPTX_SLIDES_MAX } from '../../../src/web/doc/export/pptx';
import type { View } from '../../../src/web/lib/view';
import { solidPng } from '../../support/png';

const png = solidPng(1920, 1080);
const dataUrl = (b: Uint8Array): string => `data:image/png;base64,${Buffer.from(b).toString('base64')}`;
const OK = dataUrl(png);

const items = (n: number): SlideItem[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    title: `題${i + 1}`,
    note: i === 1 ? '二枚目の解説' : '',
    hash: `h${i}`,
  }));
const view = (over: Partial<View> = {}): View =>
  ({
    slug: 'demo',
    page: 'root',
    version: 2,
    latest: 2,
    isLatest: true,
    readOnly: false,
    key: 'demo/root/2',
    topic: { meta: { title: 'デモの資料' } },
    pages: { root: { title: 'ルート', kind: 'html', versions: 2 } },
    ...over,
  }) as unknown as View;

/** `script[i]`（なければ、成功）を返す `capture`。呼ばれた番号を記録する */
function rig(n: number, script: Record<number, CaptureResult | (() => CaptureResult)> = {}) {
  const calls: number[] = [];
  const ids: string[] = [];
  const src: PptxSource = {
    items: items(n),
    bodies: items(n).map((_, i) => `本文${i + 1}`),
    capture: async (i, id) => {
      calls.push(i);
      ids.push(id);
      const s = script[i];
      return typeof s === 'function' ? s() : (s ?? { ok: true, png: OK });
    },
  };
  return { calls, ids, src };
}
const FIXED = () => new Date('2026-12-12T00:00:00Z');

describe('文字を編集できる方式（`text: true`）', () => {
  const run = {
    t: '行',
    x: 1,
    y: 2,
    w: 3,
    h: 4,
    fs: 40,
    fw: 400 as const,
    it: false,
    c: '#000000',
    ff: '',
    al: 'l' as const,
    ul: false,
    ls: 0,
  };

  test('`capture` に `text: true` を渡す（画像のみは、渡さない）。runs は、そのスライドの `p:sp` になる。行数・方式を返す', async () => {
    const texts: Array<boolean | undefined> = [];
    const mk = () => {
      texts.length = 0;
      const base = rig(3).src;
      return {
        ...base,
        capture: async (i: number, id: string, _s?: AbortSignal, text?: boolean): Promise<CaptureResult> => {
          texts.push(text);
          void i;
          void id;
          return text ? { ok: true, png: OK, runs: i === 1 ? [run, run, run] : [run] } : { ok: true, png: OK };
        },
      };
    };
    const t = await exportPptx(view(), mk(), { text: true, now: FIXED });
    expect(texts).toEqual([true, true, true]);
    expect([t.text, t.lines, t.slides]).toEqual([true, 5, 3]);
    const body = new TextDecoder('latin1').decode(new Uint8Array(await t.blob.arrayBuffer()));
    expect(body).toContain('ppt/slides/slide3.xml');
    const p = await exportPptx(view(), mk(), { now: FIXED });
    expect(texts.every((x) => !x)).toBe(true);
    expect([p.text, p.lines]).toEqual([false, 0]);
  });

  test('文字の実行が付いていない応答は、そのスライドの失敗（番号と題を言う・ファイルは作らない）', async () => {
    const src = {
      ...rig(3).src,
      capture: async (i: number): Promise<CaptureResult> =>
        i === 1 ? { ok: true, png: OK } : { ok: true, png: OK, runs: [] },
    };
    await expect(exportPptx(view(), src, { text: true, now: FIXED })).rejects.toThrow(/2「題2」/);
  });
});

describe('成功', () => {
  test('スライドごとに 1 回ずつ、順に撮る。進み具合は 1..n。Blob は PowerPoint の MIME・名前は `<トピック>-v<版>.pptx`・スライド数・ノート数', async () => {
    const { calls, ids, src } = rig(3);
    const seen: Array<[number, number]> = [];
    const r = await exportPptx(view(), src, { onProgress: (c, t) => seen.push([c, t]), now: FIXED });
    expect(calls).toEqual([0, 1, 2]); // 1 スライド 1 回・順番どおり
    expect(ids).toEqual(['s0', 's1', 's2']); // どのスライドか（`id`）も、枠へ渡す：途中で並びが変われば、別のスライドを撮らない
    expect(seen).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(r.blob.type).toBe(PPTX_MIME);
    expect(r.name).toBe('demo-v2.pptx');
    expect([r.slides, r.notes]).toEqual([3, 1]);
    const bytes = new Uint8Array(await r.blob.arrayBuffer());
    expect(String.fromCharCode(...bytes.subarray(0, 2))).toBe('PK');
    const text = new TextDecoder('latin1').decode(bytes);
    for (const part of ['ppt/slides/slide3.xml', 'ppt/notesSlides/notesSlide2.xml', 'ppt/media/image3.png'])
      expect(text, part).toContain(part);
    expect(text).not.toContain('ppt/slides/slide4.xml');
  });

  test('ページ名がある HTML ページ：名前は `<トピック>-<ページ>-v<版>.pptx`。題は「トピック / ページ」', async () => {
    const v = view({ page: 'intro', pages: { root: { title: 'R' }, intro: { title: 'はじめに' } } as never });
    const r = await exportPptx(v, rig(2).src, { now: FIXED });
    expect(r.name).toBe('demo-intro-v2.pptx');
    expect(deckTitle(v)).toBe('デモの資料 / はじめに');
    expect(deckTitle(view())).toBe('デモの資料');
  });
});

describe('1 枚でも撮れなければ、ファイルを作らない', () => {
  test('1 枚だけ撮れない（枠が `unavailable`）：残りも撮って、番号と題を言う。Blob は出ない', async () => {
    const { calls, src } = rig(4, { 1: { ok: false, reason: 'unavailable' } });
    const err = await exportPptx(view(), src, { now: FIXED }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ExportError);
    expect(calls).toEqual([0, 1, 2, 3]);
    const msg = (err as ExportError).message;
    expect(msg).toContain('2「題2」');
    expect(msg).toContain('画像にできなかったスライド：2「題2」');
    expect(msg).toContain('1500'); // 要素の数の上限を案内する
    expect(msg).not.toContain('1「題1」');
  });

  test('複数：すべて言う（5 つまで・多いときは「ほか n 枚」）。同じ理由の案内は、1 回だけ', async () => {
    const fail: CaptureResult = { ok: false, reason: 'invalid' };
    const { src } = rig(9, { 0: fail, 1: fail, 2: fail, 3: fail, 4: fail, 5: fail, 6: fail });
    const msg = await exportPptx(view(), src).then(
      () => '',
      (e: Error) => e.message,
    );
    expect(msg).toContain('1「題1」、2「題2」、3「題3」、4「題4」、5「題5」、ほか 2 枚');
    expect(msg.match(/撮った画像を、受け取れませんでした/g)).toHaveLength(1);
    expect(msg).not.toContain('もう一度');
  });

  test('時間切れ・撮っている間の変更・枠が閉じた：そこで止める（残りを撮らない）。「もう一度、押してください」', async () => {
    for (const reason of ['timeout', 'changed', 'closed'] as const) {
      const { calls, src } = rig(5, { 2: { ok: false, reason } });
      const msg = await exportPptx(view(), src).then(
        () => '',
        (e: Error) => e.message,
      );
      expect(calls, reason).toEqual([0, 1, 2]);
      expect(msg, reason).toContain('3「題3」');
      expect(msg, reason).toContain('もう一度、押してください');
    }
  });

  test('題が空のスライドは「スライド n」', async () => {
    const { src } = rig(2, { 0: { ok: false, reason: 'invalid' } });
    const msg = await exportPptx(view(), { ...src, items: src.items.map((it) => ({ ...it, title: '' })) }).then(
      () => '',
      (e: Error) => e.message,
    );
    expect(msg).toContain('1「スライド 1」');
  });

  test('撮れた画像が、1920×1080 の PNG でない（寸法が違う）：ファイルを作らず、投げる（部分的なファイルにしない）', async () => {
    const small = dataUrl(solidPng(480, 270));
    const { src } = rig(2, { 1: { ok: true, png: small } });
    await expect(exportPptx(view(), src)).rejects.toThrow(/スライド 2 の画像/);
  });
});

describe('中止', () => {
  test('撮っている最中に中止：`ExportCancelled`（エラーではない）。残りを撮らない', async () => {
    const ac = new AbortController();
    const calls: number[] = [];
    const src: PptxSource = {
      items: items(5),
      bodies: [],
      capture: async (i, _id, signal) => {
        calls.push(i);
        if (i === 1) {
          ac.abort();
          return { ok: false, reason: 'aborted' } as CaptureResult; // `slideThumbs.capture` は、中止で `aborted` を返す
        }
        expect(signal).toBe(ac.signal);
        return { ok: true, png: OK };
      },
    };
    await expect(exportPptx(view(), src, { signal: ac.signal })).rejects.toBeInstanceOf(ExportCancelled);
    expect(calls).toEqual([0, 1]);
  });

  test('始まる前に中止済み・最後の 1 枚が撮れたあとに中止（ファイルを作らない）', async () => {
    const pre = new AbortController();
    pre.abort();
    const a = rig(2);
    await expect(exportPptx(view(), a.src, { signal: pre.signal })).rejects.toBeInstanceOf(ExportCancelled);
    expect(a.calls).toEqual([]);
    const ac = new AbortController();
    const src: PptxSource = {
      items: items(2),
      bodies: [],
      capture: async (i) => {
        if (i === 1) ac.abort(); // 撮れたが、そのあとで、中止された
        return { ok: true, png: OK };
      },
    };
    await expect(exportPptx(view(), src, { signal: ac.signal })).rejects.toBeInstanceOf(ExportCancelled);
  });
});

describe('上限', () => {
  test('0 枚・201 枚：`ExportError`（撮らない）', async () => {
    const a = rig(0);
    await expect(exportPptx(view(), a.src)).rejects.toBeInstanceOf(ExportError);
    const b = rig(PPTX_SLIDES_MAX + 1);
    await expect(exportPptx(view(), b.src)).rejects.toBeInstanceOf(ExportError);
    expect(b.calls).toEqual([]);
  });

  test(`画像の合計が ${MAX_BYTES / 1024 / 1024} MB を超える：撮るのをやめて、` +
    '`ExportError`（残りを撮らない）', async () => {
    const huge = `data:image/png;base64,${'A'.repeat(Math.ceil(((MAX_BYTES / 3) * 4) / 2) + 8)}`; // 約 26 MB × 2 枚
    const { calls, src } = rig(4, { 0: { ok: true, png: huge }, 1: { ok: true, png: huge } });
    await expect(exportPptx(view(), src)).rejects.toThrow(/大きすぎます/);
    expect(calls).toEqual([0, 1]);
  }, 60_000);
});
