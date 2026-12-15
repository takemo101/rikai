// フローのキャンバス（F77）：窓（`.flowvp`：はみ出しは隠す・ポインター操作）→ 中身（`.flowworld`：`transform` だけで動く）→ 線（SVG）＋ カード（HTML）＋ 線の札（HTML）。
// 拡大縮小・移動：`focus/zoom.ts` の純粋な関数（拡大表示と同じ）を、そのまま使う。**姿勢（`Pose`）は ref に持ち、`transform` を直接書く**（拡大縮小のたびに、カード 200 枚を、描き直さない）。React の状態は、倍率の表示（％）だけ。
//   ホイール＝カーソルを中心に拡大縮小・ドラッグ＝移動（4px を超えたら：`isClickGesture`）・ダブルクリック（背景）＝全体表示 ↔ 等倍・下限は「全体に合わせる」。
// 選ぶ：カード・線・線の札を押す（背景を押すと、外す）。ドラッグのあとの `click` は、選びにしない。**カードを開く**（`page` があるもの）：ダブルクリック・詳細の「開く」（マウスだけ。新しいキーボードのショートカットは、足さない）。
// 密度（LOD：`lodOf`）：縮小が進むと、あらすじ・題を出さない（`data-lod`）。**子ページへ移っても、戻ったとき、選びと姿勢を戻す**（`store/flowSel.ts` の覚え）。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  clampPan,
  fitPose,
  isClickGesture,
  type Pose,
  toggleScale,
  wheelFactor,
  ZOOM_STEP,
  zoomAt,
} from '../focus/zoom';
import type { Size } from '../lib/geom';
import { navigate } from '../lib/route';
import type { View } from '../lib/view';
import { type FlowTarget, type PageMemory, recallFlow, rememberFlow, useFlowSel } from '../store/flowSel';
import { FlowBar } from './FlowBar';
import { FlowCardView } from './FlowCard';
import { FlowDetail } from './FlowDetail';
import { FlowEdges } from './FlowEdges';
import type { FlowLayout } from './laid';
import { carryPose, centerOn, fitOf, isFitted, isShown, lodOf, natOf, transformOf } from './viewport';

/** 倍率の表示（％） */
const pctOf = (scale: number): number => Math.round(scale * 100);

export function FlowCanvas({ layout, view, page }: { layout: FlowLayout; view: View; page: string }) {
  const vp = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const pose = useRef<Pose>(fitPose(1));
  const size = useRef<Size>({ w: 0, h: 0 });
  const laidRef = useRef<FlowLayout>(layout);
  const drag = useRef<{ x: number; y: number; pose: Pose; id: number } | null>(null);
  const dragged = useRef(false);
  const handledReveal = useRef(0);
  const [pct, setPct] = useState(100);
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
      if (vp.current) vp.current.dataset.lod = lodOf(next.scale);
      setPct((p) => (p === pctOf(next.scale) ? p : pctOf(next.scale)));
      rememberFlow(page, { view: { ...next, cx: g.b.x + g.b.w / 2, cy: g.b.y + g.b.h / 2 } });
    },
    [geometry, page],
  );

  // 窓の大きさ：変わったら、全体表示のままなら、全体表示に合わせ直す（そうでなければ、移動の範囲に収める）
  useLayoutEffect(() => {
    const el = vp.current;
    if (!el) return;
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      const prev = size.current;
      size.current = { w: r.width, h: r.height };
      const g = geometry();
      const wasFit = isFitted(pose.current, fitOf(g.nat, prev));
      commit(
        wasFit
          ? fitPose(g.fit)
          : clampPan({ ...pose.current, scale: Math.max(pose.current.scale, g.fit) }, g.nat, g.view),
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [geometry, commit]);

  // 配置が届いた・変わった：最初は、覚え（子ページから戻った）か全体表示・版が変わったときは、世界の同じ所を見せる
  const first = useRef(true);
  const mem0 = useRef<PageMemory | null>(null);
  if (!mem0.current) mem0.current = recallFlow(page); // 窓の大きさの測りが、姿勢を覚えに書く前に、読む（子ページから戻ったときの覚え）
  useLayoutEffect(() => {
    const prevLaid = laidRef.current;
    laidRef.current = layout;
    const g = geometry();
    if (first.current) {
      first.current = false;
      const mem = mem0.current ?? recallFlow(page);
      if (mem.view) {
        const shift = { x: g.b.x + g.b.w / 2 - mem.view.cx, y: g.b.y + g.b.h / 2 - mem.view.cy };
        let next = carryPose(mem.view, shift, g.nat, g.view, g.fit, false);
        const card = mem.sel?.kind === 'card' ? layout.cards.find((c) => c.card.id === mem.sel?.id) : undefined;
        if (card && !isShown(next, g.b, g.view, { x: card.x - g.b.x, y: card.y - g.b.y, w: card.w, h: card.h })) {
          next = centerOn(next, g.b, g.view, g.fit, { x: card.x - g.b.x + card.w / 2, y: card.y - g.b.y + card.h / 2 });
        }
        commit(next);
      } else commit(fitPose(g.fit));
    } else {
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
  }, [layout, geometry, commit, page]);

  // 左の一覧から選んだカード：中央へ寄せる
  useEffect(() => {
    if (!reveal || reveal.n === handledReveal.current) return;
    handledReveal.current = reveal.n;
    const card = layout.cards.find((c) => c.card.id === reveal.id);
    if (!card) return;
    const g = geometry();
    commit(
      centerOn(pose.current, g.b, g.view, g.fit, { x: card.x - g.b.x + card.w / 2, y: card.y - g.b.y + card.h / 2 }),
    );
  }, [reveal, layout, geometry, commit]);

  // ホイール：カーソルを中心に拡大縮小（ページのスクロールにしない：`passive: false`）
  useEffect(() => {
    const el = vp.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const g = geometry();
      const r = el.getBoundingClientRect();
      const cursor = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
      commit(
        zoomAt(pose.current, g.nat, g.view, g.fit, pose.current.scale * wheelFactor(e.deltaY, e.deltaMode), cursor),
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

  const pick = useCallback((target: FlowTarget): void => {
    if (dragged.current) return;
    useFlowSel.getState().select(target);
  }, []);
  const pickCard = useCallback((id: string) => pick({ kind: 'card', id }), [pick]);
  const pickEdge = useCallback((id: string) => pick({ kind: 'edge', id }), [pick]);
  const open = useCallback(
    (id: string): void => {
      const card = laidRef.current.cards.find((c) => c.card.id === id)?.card;
      if (card?.page && view.pages[card.page]) navigate(view.slug, card.page);
    },
    [view.pages, view.slug],
  );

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

  return (
    <div className="flowstage">
      <FlowBar
        layout={layout}
        pct={pct}
        onZoomIn={() => zoomBy(ZOOM_STEP)}
        onZoomOut={() => zoomBy(1 / ZOOM_STEP)}
        onFit={fitAll}
      />
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: 図の窓（ドラッグで移動・ホイールで拡大縮小・背景を押して選びを外す）。キーボードは、左のカード一覧（Tab の止まりを増やさない） */}
      <div
        ref={vp}
        className="flowvp"
        role="application"
        aria-label="フローの図"
        data-lod="full"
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
          <FlowEdges layout={layout} selected={sel} onPick={pickEdge} />
          {layout.cards.map((c) => (
            <FlowCardView
              key={c.card.id}
              laid={c}
              origin={origin}
              selected={selCard === c.card.id}
              hasPage={!!c.card.page && !!view.pages[c.card.page]}
              onPick={pickCard}
              onOpen={open}
            />
          ))}
        </div>
      </div>
      <FlowDetail layout={layout} view={view} onOpen={open} />
    </div>
  );
}
