// 2 つの橋（基本の橋 `appframe-bridge.ts` の pick の `selector`・ページの橋 `appframe-page-bridge.ts` の probe の `base.sel`）は、同じ `selectorOf` を、
// それぞれの IIFE に手で複製している（退避の方針が違うので、統合しない）。`agent.ts` は、この 2 つの文字列を、`===` で比べる（`frameMeta.pick.selector === anchor.sel`）。
// 片方だけ変えると、位置の手がかり（`where`）が黙って外れるので、同じ文書・同じ要素で、同じ文字列を返すことを見る。
// 範囲外：長すぎる（200 字超）ときの扱い（基本は切る・ページは空）と、`CSS.escape` がない窓での、退避の書き方（どちらも、現行のブラウザに `CSS.escape` がある）。
import { JSDOM } from 'jsdom';
import { afterEach, expect, test, vi } from 'vitest';
import { BRIDGE_SOURCE } from '../../src/server/appframe-bridge';
import { PAGE_BRIDGE_SOURCE } from '../../src/server/appframe-page-bridge';

type Win = Window & typeof globalThis & { eval(code: string): unknown };
interface Sent {
  type?: string;
  selector?: string;
  id?: string;
  base?: { sel?: string } | null;
}

const doms: JSDOM[] = [];
afterEach(() => {
  for (const d of doms.splice(0)) d.window.close();
});

/** `data-box="x,y,w,h"` の要素に、その大きさを返させる（jsdom には、レイアウトがない） */
function installBoxes(win: Win): void {
  const box = (el: Element) => {
    const [x = 0, y = 0, w = 0, h = 0] = (el.getAttribute('data-box') ?? '').split(',').map(Number);
    return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h };
  };
  (win.Element.prototype as unknown as Record<string, unknown>).getBoundingClientRect = function (this: Element) {
    return box(this);
  };
  const range = win.Range.prototype as unknown as Record<string, unknown>;
  range.getClientRects = () => [];
  range.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
  (win.Document.prototype as unknown as Record<string, unknown>).elementsFromPoint = function (
    this: Document,
    x: number,
    y: number,
  ) {
    const hit = [...this.body.querySelectorAll('[data-box]')].filter((el) => {
      const b = box(el);
      return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    });
    return [...hit.reverse(), this.body, this.documentElement];
  };
}

async function frame(body: string, bridge: string) {
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  doms.push(dom);
  const win = dom.window as unknown as Win;
  await new Promise<void>((r) => win.addEventListener('load', () => r()));
  const posts: Sent[] = [];
  (win as unknown as Record<string, unknown>).__sink = (d: Sent) => void posts.push(d);
  const parent = win.eval('({postMessage:function(d){window.__sink(d);}})') as Window;
  Object.defineProperty(win, 'parent', { value: parent, configurable: true });
  // 現行のブラウザと同じく、`CSS.escape` がある（2 つの橋が、同じ道を通る）
  win.eval(
    "window.CSS={escape:function(s){return String(s).replace(/^[0-9]|[^a-zA-Z0-9_\\u0080-\\uFFFF-]/g,function(c){return '\\\\'+c;});}};",
  );
  installBoxes(win);
  win.eval(bridge);
  const send = (data: unknown): void => {
    const ev = new win.MessageEvent('message', { data });
    Object.defineProperty(ev, 'source', { value: parent });
    win.dispatchEvent(ev);
  };
  return { win, posts, send };
}

/** `data-box` を持つ要素の、番号（文書の順） */
const boxed = (win: Win): Element[] => [...win.document.querySelectorAll('[data-box]')];

/** 基本の橋：選択モードに入り、要素をクリックして、pick の `selector` を得る */
async function pickSelectors(body: string): Promise<string[]> {
  const f = await frame(body, BRIDGE_SOURCE);
  return boxed(f.win).map((el) => {
    f.send({ __rikai: 1, type: 'pick-start' });
    el.dispatchEvent(new f.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    const sent = f.posts.filter((p) => p.type === 'pick').at(-1);
    return sent?.selector ?? '(pick なし)';
  });
}

/** ページの橋：要素の左上を probe して、`base.sel` を得る */
async function probeSelectors(body: string): Promise<string[]> {
  const f = await frame(body, PAGE_BRIDGE_SOURCE);
  await vi.waitFor(() => expect(f.posts.some((p) => p.type === 'page-doc')).toBe(true)); // 橋が、文字の索引を作ったあと（probe は、索引を使う）
  return boxed(f.win).map((el, i) => {
    const [x = 0, y = 0] = (el.getAttribute('data-box') ?? '').split(',').map(Number);
    f.send({ __rikai: 1, type: 'probe', id: `p${i}`, x: x + 1, y: y + 1, w: 1, h: 1 });
    const sent = f.posts.filter((p) => p.type === 'probed' && p.id === `p${i}`).at(-1);
    return sent?.base?.sel ?? '(probe なし)';
  });
}

let row = 0;
/** 本文のある要素（ページの橋が、ブロックとして数える）。別々の行に置く：probe が、その要素に当たる */
const blk = (tag: string, attrs: string, text: string): string => {
  const y = row;
  row += 30;
  return `<${tag} ${attrs} data-box="0,${y},200,20">${text}</${tag}>`;
};

const DOCS: Record<string, () => string> = {
  '同じタグが並ぶ（:nth-of-type）': () =>
    `<section>${blk('p', '', '甲')}${blk('p', '', '乙')}${blk('p', '', '丙')}</section>`,
  'クラスは 2 つまで・id があれば id': () =>
    `<div id="main">${blk('p', 'class="lead big extra"', 'a')}${blk('p', 'id="x"', 'b')}${blk('p', 'class="lead"', 'c')}</div>`,
  '特殊な文字・日本語の id とクラス': () =>
    `<div>${blk('p', 'id="a:b.c"', 'a')}${blk('p', 'id="見出し"', 'b')}${blk('p', 'class="1abc 日本"', 'c')}</div>`,
  '1 つに決まるまで、親を足す（4 段まで）': () =>
    `<div class="g"><div class="g"><ul class="l">${blk('li', '', '一')}${blk('li', '', '二')}</ul></div></div>` +
    `<div class="g"><ul class="l">${blk('li', '', '三')}</ul></div>`,
  '深い入れ子（4 段で打ち切る）': () =>
    `<div><div><div><div><div>${blk('p', '', 'x')}</div></div></div></div></div>` +
    `<div><div><div><div><div>${blk('p', '', 'y')}</div></div></div></div></div>`,
};

for (const [name, make] of Object.entries(DOCS)) {
  test(`基本の橋の pick の selector と、ページの橋の probe の sel は、同じ文書・同じ要素で、同じ文字列（${name}）`, async () => {
    row = 0;
    const body = make();
    const [picked, probed] = [await pickSelectors(body), await probeSelectors(body)];
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.every((s) => !s.startsWith('('))).toBe(true);
    expect(probed).toEqual(picked);
  });
}
