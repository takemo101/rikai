// 本文の印と、右のカードを、マウスを置いたとき、お互いに光らせる（どのコメントが、どの対象のものかが、すぐ分かるように）。
// 光らせるのは、`.linked` クラス。光っているスレッドは、`useUi` の `linkedTid`。
//   - 本文（`#article`）にマウスを置く → `setLinked`＋右のカードを見える所へ（入力欄を開いている間は、動かさない）
//   - 右のカード（`#threads`）にマウスを置く → `setLinked`
//   - 番号・範囲の枠（`#badges`）にマウスを置く → `overlay/` が `setLinked` する
//   - `linkedTid` が変わる・本文が描き直される・層（番号・カード）が置き直される → `.linked` を付け直す（置き直されても、光ったまま）
import { articleTid } from '../doc/hit';
import { locEls, locKind, type ThreadLoc, useDoc } from '../store/doc';
import { useUi } from '../store/ui';

/** 拡大表示の関連の線（`svg.fv-links`。`FocusLinks`）：クラスは、React が持つ（`linkedTid` から描く）。ここで外すと、React の持つ値と食い違って、あとの描き直しで、戻らない（SVG の要素は、付ける側〔`HTMLElement` だけ〕にも入らない） */
const ownedByReact = (e: Element): boolean => !!e.closest('svg.fv-links');

/** `.linked` を付ける要素：`data-tid` がスレッド ID のもの（本文の印・番号・枠・カード）と、位置の要素（1 つのブロックに複数のコメントがあるとき、`data-tid` は最後の 1 つだけなので） */
export function linkedTargets(root: ParentNode, tid: string, locs: ReadonlyMap<string, ThreadLoc> | null): Element[] {
  const out = new Set<Element>();
  for (const e of root.querySelectorAll('[data-tid]'))
    if (e instanceof HTMLElement && e.dataset.tid === tid) out.add(e);
  for (const e of locEls(locs?.get(tid))) out.add(e);
  return [...out];
}

/** `.linked` を、tid のものだけにする（null なら、すべて外す） */
export function applyLinked(root: ParentNode, tid: string | null, locs: ReadonlyMap<string, ThreadLoc> | null): void {
  const want = new Set(tid ? linkedTargets(root, tid, locs) : []);
  for (const e of root.querySelectorAll('.linked')) if (!want.has(e) && !ownedByReact(e)) e.classList.remove('linked');
  for (const e of want) if (!e.classList.contains('linked')) e.classList.add('linked');
}

/**
 * `tid` のコメントを光らせ（null なら戻す）。`reveal`：右のカードが見えない所にあるときだけ、見える所へ動かす（入力欄を開いている間は、動かさない：入力欄が、見えなくなるため）。すでに光っているものには、何もしない。
 * 枠の中（完全な HTML のページ）のポインターから呼ぶときは、`reveal` を偽にする：枠は別オリジンの `iframe`（別のプロセス）で、この画面は、枠の中のポインターの動きを見られず、最後に見た位置を覚えている。
 * パネルが動くと、ブラウザは、その位置に、作り物の mouseover を送る（実測）：別のカードに当たり、枠の中で触れたカードが、すぐに別のカードの光りで置き換わる
 */
export function linkThread(tid: string | null, reveal = true, doc: Document = document): void {
  if (tid === useUi.getState().linkedTid) return;
  useUi.getState().setLinked(tid);
  if (!tid || !reveal || useUi.getState().composer) return;
  for (const c of doc.querySelectorAll<HTMLElement>('.thread[data-tid]')) {
    if (c.dataset.tid === tid) c.scrollIntoView({ block: 'nearest' });
  }
}

const regionExists = (): boolean => {
  const locs = useDoc.getState().model?.locs;
  if (!locs) return false;
  for (const l of locs.values()) if (locKind(l) === 'region') return true;
  return false;
};

const inside = (e: Event, selector: string): Element | null =>
  e.target instanceof Element ? e.target.closest(selector) : null;

/** 本文・カード・層の、`.linked` を保つ。解除の関数を返す */
export function installHoverLink(doc: Document = document): () => void {
  const sync = (): void => applyLinked(doc, useUi.getState().linkedTid, useDoc.getState().model?.locs ?? null);

  const hoverArticle = (e: MouseEvent): void => linkThread(articleTid(e, useDoc.getState().model), true, doc);
  const onOver = (e: MouseEvent): void => {
    if (inside(e, '#article')) {
      hoverArticle(e);
      return;
    }
    if (!inside(e, '#threads')) return;
    const card = inside(e, '.thread[data-tid]');
    const tid = card instanceof HTMLElement ? (card.dataset.tid ?? null) : null;
    if (tid === useUi.getState().linkedTid && (!card || card.classList.contains('linked'))) return;
    useUi.getState().setLinked(tid);
  };
  // 同じ画像の中で、範囲から範囲へ動くとき
  const onMove = (e: MouseEvent): void => {
    if (inside(e, '#article') && regionExists()) hoverArticle(e);
  };
  // 本文・右のパネルから、外へ出たとき（中の要素から要素への移動は、出たことにしない）
  const onOut = (e: MouseEvent): void => {
    for (const sel of ['#article', '#threads']) {
      const from = inside(e, sel);
      if (from && !(e.relatedTarget instanceof Node && from.contains(e.relatedTarget)))
        useUi.getState().setLinked(null);
    }
  };
  doc.addEventListener('mouseover', onOver);
  doc.addEventListener('mousemove', onMove);
  doc.addEventListener('mouseout', onOut);

  const unsubUi = useUi.subscribe((s, prev) => {
    if (s.linkedTid !== prev.linkedTid) sync();
  });
  const unsubDoc = useDoc.subscribe((s, prev) => {
    if (s.model !== prev.model) sync();
  });
  // 層（番号・範囲の枠・カード）が、置き直されたとき
  let frame = 0;
  const observer = new MutationObserver(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      sync();
    });
  });
  for (const sel of ['#badges', '#threads']) {
    const el = doc.querySelector(sel);
    if (el) observer.observe(el, { childList: true, subtree: true });
  }
  sync();
  return () => {
    doc.removeEventListener('mouseover', onOver);
    doc.removeEventListener('mousemove', onMove);
    doc.removeEventListener('mouseout', onOut);
    unsubUi();
    unsubDoc();
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
  };
}
