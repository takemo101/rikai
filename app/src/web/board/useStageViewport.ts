// ボードの舞台（ストリップ・フォーカス・比較）の、拡大縮小・移動の部品（F78）：窓（`.bd-vp`）と中身（`.bd-world`）を受け持つ。計算は、純粋関数（`viewport.ts`・`lib/zoom.ts`）。
// **姿勢（`Pose`）は ref に持ち、`transform` を直接書く**（拡大縮小のたびに、舞台を描き直さない）。React の状態は、倍率の表示（％）だけ。
//   ホイール：ふつうのホイール＝移動（拡大していなければ、何もしない：`preventDefault` しない）・Ctrl／⌘ ＋ ホイール（つまむ動きも）＝カーソルを中心に拡大縮小。ドラッグ（4px 超）＝移動。ダブルクリック＝全体 ↔ 等倍。下限は「全体に合わせる」。
//   中身（`nat`）か、見せるもの（`resetKey`：フレームの `id`・画像の名前）が変わったら、全体に合わせ直す（フレームを移ると、拡大は、全体に戻る）。窓の大きさが変わったら、全体表示のままなら合わせ直す。
//   書き込みの道具（ペン・矢印…）が選ばれているとき（`drag: false`）は、ドラッグでの移動・ダブルクリックでの全体 ↔ 等倍を受けない（描く：`board/draw/BoardDrawLayer.tsx`）。ホイール・ボタンでの拡大縮小・移動は、いつも使える。
//   ページごとの覚え（メモリ）：別のページから戻ったとき、同じフレームなら、姿勢を戻す（`store/boardSel.ts`）。
// `--fz`（番号の丸・札：画面の上で一定の大きさ）・`--fr`（縁・選びの枠：縮小しても、画面の上で 1px 前後）は、倍率の逆数（フローと同じ式）。画像の上に置く丸・印（`BoardMarkLayer`・`BoardDrawLayer`）は、これを使う。
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { frOf, fzOf, isFitted } from '../flow/viewport';
import type { Size } from '../lib/geom';
import { clampPan, clampScale, fitPose, isClickGesture, type Pose, toggleScale, ZOOM_STEP, zoomAt } from '../lib/zoom';
import { recallPose, rememberPose } from '../store/boardSel';
import { fitOf, pctOf, refitted, resizedPose, transformOf, wheelPose } from './viewport';

export interface StageViewport {
  vp: RefObject<HTMLDivElement | null>;
  world: RefObject<HTMLDivElement | null>;
  /** 倍率の表示（％） */
  pct: number;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  /** 窓（`.bd-vp`）に付ける、ポインターの操作（ドラッグで移動）・ダブルクリック */
  handlers: {
    onPointerDown: (e: ReactPointerEvent) => void;
    onPointerMove: (e: ReactPointerEvent) => void;
    onPointerUp: (e: ReactPointerEvent) => void;
    onPointerCancel: (e: ReactPointerEvent) => void;
    onDoubleClick: (e: React.MouseEvent) => void;
  };
}

export function useStageViewport({
  nat,
  resetKey,
  page,
  drag: dragOn = true,
}: {
  /** 中身の大きさ（世界の px） */
  nat: Size;
  /** 見せているもの（変わったら、全体に合わせ直す） */
  resetKey: string;
  /** ページ（`slug/page`：姿勢の覚え） */
  page: string;
  /** ドラッグでの移動・ダブルクリックでの全体 ↔ 等倍を、受けるか。書き込みの道具（ペン・矢印…）が選ばれているときは、偽（描く：`board/draw/BoardDrawLayer`）。ホイール・ボタンでの拡大縮小・移動は、いつも使える */
  drag?: boolean;
}): StageViewport {
  const vp = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const pose = useRef<Pose>(fitPose(1));
  const size = useRef<Size>({ w: 0, h: 0 });
  const natRef = useRef(nat);
  natRef.current = nat;
  const keyRef = useRef(resetKey);
  keyRef.current = resetKey;
  const dragOnRef = useRef(dragOn);
  dragOnRef.current = dragOn;
  const opened = useRef(false);
  const shown = useRef({ key: resetKey, w: nat.w, h: nat.h }); // 姿勢を合わせた、見せるもの・大きさ
  const drag = useRef<{ x: number; y: number; pose: Pose; id: number } | null>(null);
  const dragged = useRef(false);
  const [pct, setPct] = useState(100);

  /** 姿勢を決める：`transform`・`--fz`・`--fr`・倍率の表示・覚え（メモリ） */
  const commit = useCallback(
    (next: Pose) => {
      pose.current = next;
      const n = natRef.current;
      const view = size.current;
      if (world.current) world.current.style.transform = transformOf(next, n, view);
      const el = vp.current;
      if (el) {
        el.style.setProperty('--fz', String(fzOf(next.scale)));
        el.style.setProperty('--fr', String(frOf(next.scale)));
        el.dataset.zoomed = String(!isFitted(next, fitOf(n, view)));
      }
      setPct((p) => (p === pctOf(next.scale) ? p : pctOf(next.scale)));
      rememberPose(page, { for: keyRef.current, scale: next.scale, x: next.x, y: next.y });
    },
    [page],
  );

  /** 窓の大きさが分かったとき、最初の姿勢を決める：覚えが、同じものを指していれば、それ。なければ、全体に合わせる。隠れて 0 の窓には、決めない */
  const open = useCallback((): boolean => {
    const view = size.current;
    if (view.w <= 0 || view.h <= 0) return false;
    opened.current = true;
    const n = natRef.current;
    const mem = recallPose(page);
    if (mem && mem.for === keyRef.current) {
      const fit = fitOf(n, view);
      commit(clampPan({ scale: clampScale(mem.scale, fit), x: mem.x, y: mem.y }, n, view));
    } else commit(refitted(n, view));
    return true;
  }, [commit, page]);

  // 窓の大きさ：最初に分かったとき、姿勢を決める。変わったら、全体表示のままなら、全体表示に合わせ直す
  useLayoutEffect(() => {
    const el = vp.current;
    if (!el) return;
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      const prev = size.current;
      size.current = { w: r.width, h: r.height };
      if (!opened.current) {
        open();
        return;
      }
      commit(resizedPose(pose.current, natRef.current, prev, size.current));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, commit]);

  // 見せるもの・中身の大きさが変わった：全体に合わせ直す（窓の大きさが、まだ分からないときは、上の測りが決める）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 見せるもの・大きさが変わったときだけ
  useLayoutEffect(() => {
    const s = shown.current;
    if (s.key === resetKey && s.w === nat.w && s.h === nat.h) return; // 開いたとき（覚えの姿勢を戻したところ）は、合わせ直さない
    shown.current = { key: resetKey, w: nat.w, h: nat.h };
    if (opened.current) commit(refitted(natRef.current, size.current));
  }, [resetKey, nat.w, nat.h]);

  // ホイール：ふつうのホイール＝移動（拡大していなければ、何もしない）・Ctrl／⌘ ＋ ホイール＝拡大縮小。ブラウザのページ拡大・ページのスクロールにしない（`passive: false`）
  useEffect(() => {
    const el = vp.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      const n = natRef.current;
      const view = size.current;
      const next = wheelPose(pose.current, e, el.getBoundingClientRect(), n, view, fitOf(n, view));
      if (!next) return;
      e.preventDefault();
      commit(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [commit]);

  const zoomBy = (factor: number): void => {
    const n = natRef.current;
    const view = size.current;
    commit(zoomAt(pose.current, n, view, fitOf(n, view), pose.current.scale * factor, { x: 0, y: 0 }));
  };

  const handlers: StageViewport['handlers'] = {
    onPointerDown: (e) => {
      if (e.button !== 0 || !dragOnRef.current) return;
      dragged.current = false;
      drag.current = { x: e.clientX, y: e.clientY, pose: pose.current, id: e.pointerId };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d) return;
      if (!dragged.current) {
        if (isClickGesture(d, { x: e.clientX, y: e.clientY })) return;
        dragged.current = true;
        vp.current?.setPointerCapture(d.id);
      }
      commit(
        clampPan(
          { ...d.pose, x: d.pose.x + e.clientX - d.x, y: d.pose.y + e.clientY - d.y },
          natRef.current,
          size.current,
        ),
      );
    },
    onPointerUp: (e) => {
      if (drag.current && vp.current?.hasPointerCapture(e.pointerId)) vp.current.releasePointerCapture(e.pointerId);
      drag.current = null;
    },
    onPointerCancel: (e) => {
      if (drag.current && vp.current?.hasPointerCapture(e.pointerId)) vp.current.releasePointerCapture(e.pointerId);
      drag.current = null;
    },
    onDoubleClick: (e) => {
      const el = vp.current;
      if (!el || !dragOnRef.current) return;
      const n = natRef.current;
      const view = size.current;
      const fit = fitOf(n, view);
      const r = el.getBoundingClientRect();
      const cursor = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
      commit(zoomAt(pose.current, n, view, fit, toggleScale(pose.current.scale, fit), cursor));
    },
  };

  return {
    vp,
    world,
    pct,
    zoomIn: () => zoomBy(ZOOM_STEP),
    zoomOut: () => zoomBy(1 / ZOOM_STEP),
    fit: () => commit(refitted(natRef.current, size.current)),
    handlers,
  };
}
