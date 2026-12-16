// @vitest-environment jsdom
// `pageSlides.ts` が、PowerPoint の書き出し（F75）のために、スライドの置き場へ入れるもの：各スライドの本文の文字（代替テキスト：`bodies`）と、フルサイズを撮る口（`capture`：枠へ `thumb-req`〔`size: 'full-text'`〕を送り、応答を `slide-thumb` で受ける）。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type PageDoc, parsePageDoc } from '../../../src/shared/htmlpage-bridge';
import { createPageSlides } from '../../../src/web/htmlpage/pageSlides';
import { createSlidesStore } from '../../../src/web/store/slides';
import { deckFixture, PNG_1PX, slideThumbMessage } from '../../support/page-frame';

const fx = deckFixture([
  { blocks: ['一枚目の見出し', '一枚目の本文'], note: '一枚目の解説' },
  { blocks: ['二枚目の見出し'] },
]);
let holder: HTMLElement;
beforeEach(() => {
  holder = document.createElement('div');
  document.body.append(holder);
});
afterEach(() => {
  holder.remove();
  vi.unstubAllGlobals();
});

function setup() {
  const iframe = document.createElement('iframe');
  holder.append(iframe);
  const posted: Array<Record<string, unknown>> = [];
  vi.spyOn(iframe.contentWindow as Window, 'postMessage').mockImplementation(((m: Record<string, unknown>) => {
    posted.push(m);
  }) as never);
  const store = createSlidesStore();
  const ps = createPageSlides(iframe, { key: 'k', store });
  ps.onDoc(parsePageDoc(fx.docMessage, { deck: true }) as PageDoc);
  ps.onMessage(fx.slidesMsg);
  return { ps, store, posted };
}

test('スライドの一覧が届くと、各スライドの本文の文字が、置き場に入る（`items` と同じ並び）', () => {
  const { store, ps } = setup();
  const s = store.getState();
  expect(s.items).toHaveLength(2);
  expect(s.bodies).toHaveLength(2);
  expect(s.bodies[0]).toContain('一枚目の見出し');
  expect(s.bodies[0]).toContain('一枚目の本文');
  expect(s.bodies[1]).toBe('二枚目の見出し');
  ps.dispose();
});

test('`capture`：枠へ `thumb-req`（`size: full`）を送り、`slide-thumb` の応答（検査済み）を返す。枠を閉じると、待っているものは `closed`', async () => {
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 1920;
      naturalHeight = 1080;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  const { store, ps, posted } = setup();
  const capture = store.getState().capture;
  expect(capture).not.toBeNull();
  const p = capture?.(1, fx.slides.items[1]?.id ?? '');
  const req = posted.find((m) => m.type === 'thumb-req');
  expect(req).toMatchObject({ type: 'thumb-req', slide: 1, size: 'full-text', id: expect.stringMatching(/^s\d+$/) });
  ps.onMessage(slideThumbMessage(req?.id as string, 1, PNG_1PX, { runs: [] }));
  expect(await p).toEqual({ ok: true, png: PNG_1PX, runs: [] });
  const waiting = capture?.(0, fx.slides.items[0]?.id ?? '');
  ps.dispose();
  expect(await waiting).toEqual({ ok: false, reason: 'closed' });
  expect(store.getState().capture).toBeNull(); // 枠を消すと、口も消える
});
