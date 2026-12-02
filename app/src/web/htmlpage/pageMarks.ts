// 枠の上に重ねる、コメントの印の層（`<div class="pgmarks">`）：矩形を、半透明で、枠の上に置く（`pointer-events: none`。見た目は `htmlpage.css`）。
// 使うのは、次の 2 つだけ：
//   ・**CSS Custom Highlight API がない枠**（`caps.highlight === false`）：文の強調の代わり（設計書 §2.3）
//   ・ブロック（要素）に付けたコメントの外枠（枠の中の要素は、DOM に印を付けられない）
// 矩形は、枠の座標で持ち、置くときに、画面の座標へ（`PageFrameRef.toScreen`）→ 本文（`#article`）の左上からの位置にする。DOM を書き換えるのは、この層だけ（枠の中は、触れない）。
import type { Rect } from '../../shared/types';
import { h } from '../lib/dom';
import type { PageFrameRef } from '../store/doc';

export interface MarkItem {
  /** 枠の座標の矩形 */
  rects: readonly Rect[];
  /** 見た目のクラス：`live`・`resolved`・`active`・`pending`・`pgblk`（ブロックの外枠） */
  cls: string;
}

const LAYER = 'pgmarks';

/** 層（なければ作る） */
function layerOf(art: HTMLElement): HTMLElement {
  const found = art.querySelector<HTMLElement>(`:scope > .${LAYER}`);
  if (found) return found;
  const layer = h('div', { class: LAYER, 'aria-hidden': 'true' });
  art.append(layer);
  return layer;
}

/** 層に、矩形を置く。見える枠の外へ出たもの・大きさのないものは置かない。同じ内容なら、DOM を取り替えない */
export function paintPageMarks(art: HTMLElement, frame: PageFrameRef, items: readonly MarkItem[]): void {
  if (!items.some((i) => i.rects.length)) {
    art.querySelector(`:scope > .${LAYER}`)?.remove();
    return;
  }
  const layer = layerOf(art);
  const a = art.getBoundingClientRect();
  const ib = frame.iframe.getBoundingClientRect();
  const boxes: { cls: string; left: number; top: number; width: number; height: number }[] = [];
  for (const it of items) {
    for (const r of it.rects) {
      const b = frame.toScreen(r);
      if (
        (!b.width && !b.height) ||
        b.right <= ib.left ||
        b.left >= ib.right ||
        b.bottom <= ib.top ||
        b.top >= ib.bottom
      )
        continue;
      boxes.push({ cls: it.cls, left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height });
    }
  }
  const sig = boxes.map((b) => `${b.cls}:${b.left},${b.top},${b.width},${b.height}`).join(';');
  if (layer.dataset.sig === sig) return;
  layer.dataset.sig = sig;
  layer.replaceChildren(
    ...boxes.map((b) => {
      const el = h('div', { class: `pgmk ${b.cls}` });
      Object.assign(el.style, {
        left: `${b.left}px`,
        top: `${b.top}px`,
        width: `${b.width}px`,
        height: `${b.height}px`,
      });
      return el;
    }),
  );
}

/** 層を外す */
export function clearPageMarks(art: HTMLElement): void {
  art.querySelector(`:scope > .${LAYER}`)?.remove();
}
