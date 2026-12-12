// @vitest-environment jsdom
// 枠の画像が撮れないときの代用の見た目：本文側（`framePlaceholder`＝DOM の箱）と、個別表示側（`frameShotFile`＝canvas）で、色・線が同じ（ライト・ダークの両方）
import { afterEach, expect, test, vi } from 'vitest';
import { frameShotFile } from '../../../src/web/focus/focusRegion';
import { FRAME_PLACEHOLDER_TEXT, framePlaceholder } from '../../../src/web/interact/regionImage';

afterEach(() => vi.restoreAllMocks());

/** canvas に描かれた代用の見た目（地の塗り→枠線→文字の順に、代入された値と描画の呼び出しを記録する） */
async function drawn(paper: string) {
  const log: Record<string, unknown[]> = { fillStyle: [], strokeStyle: [], lineWidth: [], font: [], text: [] };
  const ctx = new Proxy(
    {},
    {
      set(_t, k: string, v) {
        log[k]?.push(v);
        return true;
      },
      get(_t, k: string) {
        if (k === 'fillText') return (t: string) => log.text?.push(t);
        return () => {};
      },
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ctx as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb: BlobCallback) => cb(new Blob(['x'])));
  await frameShotFile(
    null,
    { left: 0, top: 0, width: 100, height: 50 },
    { left: 0, top: 0, width: 100, height: 50 },
    paper,
  );
  return log;
}

function box(paper: string): HTMLElement {
  const art = document.createElement('div');
  const iframe = document.createElement('iframe');
  art.append(iframe);
  document.body.append(art);
  vi.spyOn(iframe, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 50));
  const ph = framePlaceholder(iframe, art, { left: 0, top: 0, width: 100, height: 50 }, paper);
  if (!ph) throw new Error('箱がない');
  return ph.box;
}

for (const [name, paper, bg, line, ink] of [
  ['ライト', 'rgb(255, 255, 255)', 'rgba(0,0,0,0.07)', '#71717a', '#3f3f46'],
  ['ダーク', 'rgb(0, 0, 0)', 'rgba(255,255,255,0.12)', '#a1a1aa', '#e4e4e7'],
] as const) {
  test(`枠の代用（${name}）：本文の箱と canvas で、地・線・文字の色が同じ。文字も同じ`, async () => {
    const log = await drawn(paper);
    // 地（paper）→代用の地→文字の色（canvas 側の記録）
    expect(log.fillStyle).toEqual([paper, bg, ink]);
    expect(log.strokeStyle).toEqual([line]);
    expect(log.text).toEqual([FRAME_PLACEHOLDER_TEXT]);
    const el = box(paper);
    const css = el.getAttribute('style') ?? '';
    expect(css).toContain(`border:2px dashed ${line}`);
    expect(css).toContain(`background:${bg}`);
    expect(css).toContain(`color:${ink}`);
    expect(el.textContent).toBe(FRAME_PLACEHOLDER_TEXT);
  });
}
