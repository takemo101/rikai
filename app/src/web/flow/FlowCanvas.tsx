// フローのキャンバス（F77）：窓（`.flowvp`：はみ出しは隠す・ポインター操作）→ 中身（`.flowworld`：`transform` だけで動く）→ 線（SVG）＋ カード（HTML）＋ 線の札（HTML）。
// 拡大縮小・移動：`focus/zoom.ts` の純粋な関数（拡大表示と同じ）を、そのまま使う。**姿勢（`Pose`）は ref に持ち、`transform` を直接書く**（拡大縮小のたびに、カード 200 枚を、描き直さない）。React の状態は、倍率の表示（％）だけ。
//   ホイール・2 本指のスクロール＝移動（縦に長いフローを、下へ読み進める）・Ctrl／⌘ ＋ ホイール（つまむ動き）＝カーソルを中心に拡大縮小・ドラッグ＝移動（4px を超えたら：`isClickGesture`）・ダブルクリック（背景）＝全体表示 ↔ 等倍・下限は「全体に合わせる」。
// **開いたときの倍率**（`viewport.ts` の `openPose`）：全体が 0.75 以上で収まるなら全体に合わせ、未満なら 0.9 で、開始カードを左寄り（TB は上寄り）・中央に見せる。「全体に合わせる」は、純粋な全体。
// 選ぶ：カード・線・線の札を押す（背景を押すと、外す）。ドラッグのあとの `click` は、選びにしない。**図の上のクリックでは、図は動かない**（拡大も移動もしない：続けてダブルクリックしても、同じカードに当たる）。
//   中央へ寄せるのは、左の一覧・右のコメント・変更の項目から選んだとき（`flowSel` の `reveal`）だけ。図の下の操作帯（`FlowStrip`）は、図の窓の外に、いつも同じ高さで置く（選んでも、図の窓は縮まない）。選んでいるものを、もう一度押す・ダブルクリック・「詳細を見る」で、詳細（`FlowModal`：モーダル）。
//   **詳細**：選んでいるカード・線をもう一度押す・ダブルクリック・「詳細を見る」（新しいキーボードのショートカットは、足さない）。子ページへは、詳細の「ページとして開く」。
// 密度（LOD：`lodOf`）：縮小が進むと、あらすじ・題を出さない（`data-lod`）。**子ページへ移っても、戻ったとき、選びと姿勢を戻す**（`store/flowSel.ts` の覚え）。
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clampPan, fitPose, isClickGesture, type Pose, toggleScale, ZOOM_STEP, zoomAt } from '../focus/zoom';
import type { Size } from '../lib/geom';
import type { View } from '../lib/view';
import { type FlowTarget, type PageMemory, recallFlow, rememberFlow, useFlowSel } from '../store/flowSel';
import { useUi } from '../store/ui';
import type { FlowDiffMarks } from './diffMarks';
import { diffMarkOf } from './diffMarks';
import { FlowBar } from './FlowBar';
import { FlowCardView } from './FlowCard';
import { FlowEdges } from './FlowEdges';
import { FlowMarks } from './FlowMarks';
import { FlowModal } from './FlowModal';
import { FlowStrip } from './FlowStrip';
import type { FlowKey } from './flowThreads';
import type { FlowLayout } from './laid';
import { relatedCards } from './related';
import { newFlowEls, useFlowComments } from './useFlowComments';
import {
  carryPose,
  centerOn,
  fitOf,
  isFitted,
  isShown,
  isZoomWheel,
  lodOf,
  natOf,
  openPose,
  panByWheel,
  resizedPose,
  screenOf,
  startCard,
  transformOf,
  wheelPx,
  zoomWheelFactor,
} from './viewport';

/** 倍率の表示（％） */
const pctOf = (scale: number): number => Math.round(scale * 100);

export function FlowCanvas({
  layout,
  view,
  page,
  marks,
  changes,
}: {
  layout: FlowLayout;
  view: View;
  page: string;
  /** 版の違いの印（「変更を重ねる」：FL3 が、和のグラフと一緒に渡す）：カード・線の `id` → `add`（追加）・`del`（削除）・`chg`（変更）。なければ、印なし */
  marks?: FlowDiffMarks;
  /** 上のバーの右端に出す、変更の見出し（`FlowChanges`：押すと、一覧が、図に重なって開く）。なければ、出さない */
  changes?: ReactNode;
}) {
  const vp = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const pose = useRef<Pose>(fitPose(1));
  const size = useRef<Size>({ w: 0, h: 0 });
  const laidRef = useRef<FlowLayout>(layout);
  const drag = useRef<{ x: number; y: number; pose: Pose; id: number } | null>(null);
  const dragged = useRef(false);
  const handledReveal = useRef(0);
  const [pct, setPct] = useState(100);
  const els = useRef(newFlowEls()); // カード・線の要素（`id` → 要素）：コメントの位置を、`id` で引く
  const viewRef = useRef(view);
  viewRef.current = view;
  const marksRef = useRef(marks);
  marksRef.current = marks;
  const { marks: commentMarks, pending } = useFlowComments(layout, view, els.current);
  const showMarks = useUi((s) => s.ui.marks); // コメントの印を隠している間（F56）は、置かない
  const sel = useFlowSel((s) => s.sel);
  const reveal = useFlowSel((s) => s.reveal);
  const { bounds } = layout;

  const geometry = useCallback(() => {
    const b = laidRef.current.bounds;
    const nat = natOf(b);
    return { b, nat, view: size.current, fit: fitOf(nat, size.current) };
  }, []);

  /** 姿勢を決める：`transform`・密度・倍率の表示・覚え（メモリ）に反映 */
  const commit = useCallback(
    (next: Pose) => {
      pose.current = next;
      const g = geometry();
      if (world.current) world.current.style.transform = transformOf(next, g.b, g.view);
      if (vp.current) {
        const at = screenOf(next, g.b, g.view, { x: 0, y: 0 }); // 図の背景の点の格子：世界と一緒に動く
        vp.current.style.setProperty('--gs', String(next.scale));
        vp.current.style.setProperty('--gx', `${Math.round(at.x * 10) / 10}px`);
        vp.current.style.setProperty('--gy', `${Math.round(at.y * 10) / 10}px`);
        vp.current.dataset.lod = lodOf(next.scale);
        vp.current.style.setProperty('--fz', String(Math.min(4, Math.max(0.4, 1 / next.scale)))); // 番号の丸は、画面の上で、一定の大きさ
        vp.current.style.setProperty('--fr', String(Math.min(10, Math.max(0.6, 1 / next.scale)))); // 選びの枠・光は、縮小しても、画面の上で 3px 前後（縮小が深いほど、太く）
      }
      setPct((p) => (p === pctOf(next.scale) ? p : pctOf(next.scale)));
      rememberFlow(page, { view: { ...next, cx: g.b.x + g.b.w / 2, cy: g.b.y + g.b.h / 2 } });
    },
    [geometry, page],
  );

  // 開く姿勢：子ページから戻ったなら、覚えの姿勢。そうでなければ、開く倍率（全体が読めるなら全体・読めないなら、開始カードを読める倍率で）。**窓の大きさが分かってから**決める（隠れて 0 の窓に、決めない）
  const opened = useRef(false);
  const mem0 = useRef<PageMemory | null>(null);
  if (!mem0.current) mem0.current = recallFlow(page); // 窓の大きさの測りが、姿勢を覚えに書く前に、読む（子ページから戻ったときの覚え）
  const openNow = useCallback((): boolean => {
    const g = geometry();
    if (g.view.w <= 0 || g.view.h <= 0) return false;
    opened.current = true;
    const lay = laidRef.current;
    const mem = mem0.current ?? recallFlow(page);
    if (mem.view) {
      const shift = { x: g.b.x + g.b.w / 2 - mem.view.cx, y: g.b.y + g.b.h / 2 - mem.view.cy };
      let next = carryPose(mem.view, shift, g.nat, g.view, g.fit, false);
      const card = mem.sel?.kind === 'card' ? lay.cards.find((c) => c.card.id === mem.sel?.id) : undefined;
      if (card && !isShown(next, g.b, g.view, { x: card.x - g.b.x, y: card.y - g.b.y, w: card.w, h: card.h })) {
        next = centerOn(next, g.b, g.view, g.fit, { x: card.x - g.b.x + card.w / 2, y: card.y - g.b.y + card.h / 2 });
      }
      commit(next);
    } else {
      // 前の版にだけあるカード（削除の印）は、開始にしない
      const start = startCard(lay.cards, (id) => diffMarkOf(marksRef.current, id) === 'del');
      commit(openPose(g.b, g.view, lay.direction, start));
    }
    return true;
  }, [geometry, commit, page]);

  // 窓の大きさ：変わったら、全体表示のままなら、全体表示に合わせ直す（そうでなければ、移動の範囲に収める）。最初に大きさが分かったとき、開く姿勢を決める
  useLayoutEffect(() => {
    const el = vp.current;
    if (!el) return;
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      const prev = size.current;
      size.current = { w: r.width, h: r.height };
      if (!opened.current && openNow()) return;
      const g = geometry();
      commit(resizedPose(pose.current, g.nat, prev, g.view));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [geometry, commit, openNow]);

  // 配置が変わった（版が変わった）：世界の同じ所を、同じ画面の位置に見せる
  useLayoutEffect(() => {
    const prevLaid = laidRef.current;
    laidRef.current = layout;
    if (!opened.current) openNow();
    else if (prevLaid !== layout) {
      const g = geometry();
      const shift = {
        x: g.b.x + g.b.w / 2 - (prevLaid.bounds.x + prevLaid.bounds.w / 2),
        y: g.b.y + g.b.h / 2 - (prevLaid.bounds.y + prevLaid.bounds.h / 2),
      };
      commit(
        carryPose(
          pose.current,
          shift,
          g.nat,
          g.view,
          g.fit,
          isFitted(pose.current, fitOf(natOf(prevLaid.bounds), g.view)),
        ),
      );
    }
    // 版が変わって、選んでいたカード・線が、なくなった：選びを外す
    const cur = useFlowSel.getState().sel;
    if (
      cur &&
      !(cur.kind === 'card'
        ? layout.cards.some((c) => c.card.id === cur.id)
        : layout.edges.some((e) => e.id === cur.id))
    )
      useFlowSel.getState().select(null);
  }, [layout, geometry, commit, openNow]);

  // 左の一覧から選んだカード：中央へ寄せる
  useEffect(() => {
    if (!reveal || reveal.n === handledReveal.current) return;
    handledReveal.current = reveal.n;
    const g = geometry();
    // カード：その中心・線：札（なければ、点列の中ほど）
    let at: { x: number; y: number } | undefined;
    if (reveal.kind === 'card') {
      const card = layout.cards.find((c) => c.card.id === reveal.id);
      if (card) at = { x: card.x + card.w / 2, y: card.y + card.h / 2 };
    } else {
      const edge = layout.edges.find((e) => e.id === reveal.id);
      const mid = edge?.points[Math.floor(edge.points.length / 2)];
      if (edge?.label) at = { x: edge.label.x + edge.label.w / 2, y: edge.label.y + edge.label.h / 2 };
      else if (mid) at = mid;
    }
    if (at) commit(centerOn(pose.current, g.b, g.view, g.fit, { x: at.x - g.b.x, y: at.y - g.b.y }));
  }, [reveal, layout, geometry, commit]);

  // ホイール：ふつうのホイール・2 本指のスクロール＝移動（縦に長いフローを、下へ読み進める）・Ctrl／⌘ ＋ ホイール（つまむ動きも）＝カーソルを中心に拡大縮小。ページのスクロールにしない（`passive: false`）
  useEffect(() => {
    const el = vp.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const g = geometry();
      if (isZoomWheel(e)) {
        const r = el.getBoundingClientRect();
        const cursor = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
        commit(
          zoomAt(
            pose.current,
            g.nat,
            g.view,
            g.fit,
            pose.current.scale * zoomWheelFactor(e.deltaY, e.deltaMode),
            cursor,
          ),
        );
        return;
      }
      commit(
        panByWheel(
          pose.current,
          wheelPx(e.deltaX, e.deltaMode, g.view.w),
          wheelPx(e.deltaY, e.deltaMode, g.view.h),
          g.nat,
          g.view,
        ),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [geometry, commit]);

  const zoomBy = (factor: number): void => {
    const g = geometry();
    commit(zoomAt(pose.current, g.nat, g.view, g.fit, pose.current.scale * factor, { x: 0, y: 0 }));
  };
  const fitAll = (): void => commit(fitPose(geometry().fit));

  // 押す：選ぶ（1 回目）。**選んでいるものを、もう一度押す**と、詳細（モーダル）を開く
  const pick = useCallback((target: FlowTarget): void => {
    if (dragged.current) return;
    const st = useFlowSel.getState();
    if (st.sel?.kind === target.kind && st.sel.id === target.id) st.openDetail();
    else st.select(target);
  }, []);
  const pickCard = useCallback((id: string) => pick({ kind: 'card', id }), [pick]);
  const pickEdge = useCallback((id: string) => pick({ kind: 'edge', id }), [pick]);
  // 番号の丸を押した：そのカード・線を選び、最初のコメントを開く（最大表示では、その場の浮かぶカードで）
  const pickMark = useCallback((key: FlowKey, first: string): void => {
    if (dragged.current) return;
    useFlowSel.getState().select(key);
    const t = viewRef.current.topic.threads.find((x) => x.id === first);
    if (!t) return;
    const ui = useUi.getState();
    ui.focusThread(t);
    if (ui.max) ui.openPop(t.id);
  }, []);
  const regCard = useCallback((id: string, el: HTMLElement | null): void => {
    if (el) els.current.card.set(id, el);
    else els.current.card.delete(id);
  }, []);
  const regEdge = useCallback((part: 'g' | 'label', id: string, el: SVGGElement | HTMLButtonElement | null): void => {
    const map = part === 'g' ? els.current.edge : els.current.edgeLabel;
    if (el) map.set(id, el);
    else map.delete(id);
  }, []);
  // ダブルクリック：選んで、詳細を開く（1 回目の押しで選び、2 回目の押しで、もう開いている：どちらでも同じ）
  const openDetail = useCallback((id: string): void => {
    const st = useFlowSel.getState();
    if (st.sel?.kind !== 'card' || st.sel.id !== id) st.select({ kind: 'card', id });
    st.openDetail();
  }, []);
  const cardEl = useCallback((id: string) => els.current.card.get(id), []);

  const onPointerDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return;
    dragged.current = false;
    drag.current = { x: e.clientX, y: e.clientY, pose: pose.current, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent): void => {
    const d = drag.current;
    if (!d) return;
    if (!dragged.current) {
      if (isClickGesture(d, { x: e.clientX, y: e.clientY })) return;
      dragged.current = true;
      vp.current?.setPointerCapture(d.id);
    }
    const g = geometry();
    commit(clampPan({ ...d.pose, x: d.pose.x + e.clientX - d.x, y: d.pose.y + e.clientY - d.y }, g.nat, g.view));
  };
  const endDrag = (e: React.PointerEvent): void => {
    if (drag.current && vp.current?.hasPointerCapture(e.pointerId)) vp.current.releasePointerCapture(e.pointerId);
    drag.current = null;
  };

  const origin = useMemo(() => ({ x: bounds.x, y: bounds.y }), [bounds.x, bounds.y]);
  const selCard = sel?.kind === 'card' ? sel.id : null;
  // 選んでいるものとつながるカード（選んだカードの前後・選んだ線の両端）：選びと同じ印の弱い版を付け、ほかを薄める（図の読み取りを、選んだものに寄せる）
  const related = useMemo(() => relatedCards(layout, sel), [layout, sel]);

  return (
    <div className="flowstage">
      <FlowBar
        layout={layout}
        pct={pct}
        onZoomIn={() => zoomBy(ZOOM_STEP)}
        onZoomOut={() => zoomBy(1 / ZOOM_STEP)}
        onFit={fitAll}
        extra={changes}
      />
      <div className="flowbody">
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: 図の窓（ドラッグで移動・ホイールで拡大縮小・背景を押して選びを外す）。キーボードは、左のカード一覧（Tab の止まりを増やさない） */}
        <div
          ref={vp}
          className="flowvp"
          role="application"
          aria-label="フローの図"
          data-lod="full"
          data-sel={sel?.kind}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onClick={() => {
            if (dragged.current) return; // ドラッグのあとの click は、選びを外さない
            useFlowSel.getState().select(null);
          }}
          onDoubleClick={(e) => {
            if (e.target !== e.currentTarget && e.target !== world.current) return; // 背景だけ（カード・線の上は、除く）
            const g = geometry();
            const r = e.currentTarget.getBoundingClientRect();
            const cursor = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
            commit(zoomAt(pose.current, g.nat, g.view, g.fit, toggleScale(pose.current.scale, g.fit), cursor));
          }}
        >
          <div ref={world} className="flowworld" style={{ width: bounds.w, height: bounds.h }}>
            <FlowEdges
              layout={layout}
              selected={sel}
              pendingId={pending?.kind === 'edge' ? pending.id : null}
              marks={marks}
              reg={regEdge}
              onPick={pickEdge}
            />
            {layout.cards.map((c) => (
              <FlowCardView
                key={c.card.id}
                laid={c}
                origin={origin}
                selected={selCard === c.card.id}
                related={related.has(c.card.id)}
                hasPage={!!c.card.page && !!view.pages[c.card.page]}
                pending={pending?.kind === 'card' && pending.id === c.card.id}
                mark={diffMarkOf(marks, c.card.id)}
                reg={regCard}
                onPick={pickCard}
                onOpen={openDetail}
              />
            ))}
            {showMarks ? <FlowMarks layout={layout} marks={commentMarks} origin={origin} onPick={pickMark} /> : null}
          </div>
        </div>
        <FlowStrip layout={layout} view={view} />
      </div>
      <FlowModal layout={layout} view={view} cardEl={cardEl} />
    </div>
  );
}
