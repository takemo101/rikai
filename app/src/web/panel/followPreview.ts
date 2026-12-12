// 要確認の候補を、本文で見せる（F70）：その文へ動かして、数秒だけ、薄く塗る。**本文の DOM を変えない**（CSS の Custom Highlight API：`::highlight(rikai-cand)`。
// 印（mark）を足すと、番号・線・強調の位置づけ（`textIndex` の文字の並び）に触るので、使わない）。コメントの印を隠している間（`hide-marks`：F56）は、塗らない（動かすだけ）。
// 対応していない環境では、動かすだけ。
import { textIndex } from '../doc/render/textIndex';

const NAME = 'rikai-cand';
const SHOW_MS = 4000;
let timer = 0;

/** 本文の文字（`textIndex`）の [start, end) の範囲。作れなければ null */
function rangeOf(art: HTMLElement, start: number, end: number): Range | null {
  const idx = textIndex(art);
  const first = idx.nodes.find((n) => n.start + (n.node.nodeValue ?? '').length > start);
  const last = [...idx.nodes].reverse().find((n) => n.start < end);
  if (!first || !last) return null;
  const r = document.createRange();
  r.setStart(first.node, Math.max(0, start - first.start));
  r.setEnd(last.node, Math.min((last.node.nodeValue ?? '').length, end - last.start));
  return r;
}

/** 候補の範囲へ動かして、薄く塗る。塗る・消す印は、1 つだけ（続けて呼べば、前のものは消える） */
export function previewCandidate(art: HTMLElement, start: number, end: number): void {
  const r = rangeOf(art, start, end);
  if (!r) return;
  r.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  clearPreview();
  if (document.body.classList.contains('hide-marks') || typeof Highlight === 'undefined' || !('highlights' in CSS))
    return;
  CSS.highlights.set(NAME, new Highlight(r));
  timer = window.setTimeout(clearPreview, SHOW_MS);
}

export function clearPreview(): void {
  window.clearTimeout(timer);
  if (typeof CSS !== 'undefined' && 'highlights' in CSS) CSS.highlights.delete(NAME);
}
