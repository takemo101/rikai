// 書き込みの層（F79）：画像の上（`.bd-world` の中。読むだけの印の層 `BoardMarkLayer` の次）で、ペン・矢印・四角・丸・付箋ピン・消しゴムを受ける。**Pointer Events**（マウス・タッチ・ペン：`setPointerCapture`）。
// **道具が「選択」のときは、ポインターを通す**（窓のドラッグ移動・番号の丸の操作は、そのまま）。選択以外のときだけ、この層が受け、`touch-action: none`（描いている間、スクロール・移動を止める）。
// 座標は、画像の表示の箱（`getBoundingClientRect`：拡大縮小・移動・窓の大きさを含む）に対する比率（`tools.toNorm`：0〜1・4 桁）。**1 本の線は、1 つのポインターだけ**：描いている最中に 2 つ目のポインターが来たら、いまの線を捨てる（パームの接触・誤爆）。
// 描いている間は、生の点を、そのまま見せる（1 フレームに 1 回だけ描き直す：`requestAnimationFrame`）。**間引き（ペン）は、離したとき 1 回**（`tools.markFromGesture`）。小さすぎる印・上限を超える印は、作らない（上限は、トースト）。
// 描いた印は、入力欄の組（`store/boardDraw.ts` の `addDraftMark`）：入力カード（`MarkComposer`）で、コメントになる。組の印・番号の丸（次の番号）・付箋の文は、ここで描く（コメントにする前の印：隠さない）。
// 消しゴム：なぞった所の、**未送信**の印（入力欄の組・未送信のコメントの印）。送信済み・AI の印は、消せない（通知）。離したとき、まとめて保存する（`eraser.applyErase`）。
import { useEffect, useMemo, useRef, useState } from 'react';
import { MARK_KIND_NAME } from '../../../shared/boardMarks';
import type { BoardMark } from '../../../shared/types';
import { useMutations } from '../../api/mutations';
import type { Box } from '../../lib/geom';
import { addDraftMark, type FrameCtx, otherDraftComa, setDragHook, useBoardDraw } from '../../store/boardDraw';
import { toast, useUi } from '../../store/ui';
import { useVideoSel } from '../../store/videoSel';
import type { MarkEntry } from '../boardThreads';
import { kindsText } from '../commentText';
import { MarkPaths, SelBox } from '../MarkPaths';
import { markAnchor, markShape, marksBox, pct } from '../markGeom';
import { DRAW_TEXT } from './drawText';
import { eraseMarks, hitsAt } from './eraser';
import {
  arbitrate,
  clamp01,
  groupOf,
  type MarkTool,
  markFromGesture,
  pressuresOf,
  previewPoints,
  sampleSegment,
  toNorm,
} from './tools';

interface Props {
  slug: string;
  ctx: FrameCtx;
  /** 画像の大きさ（世界の px） */
  nat: { w: number; h: number };
  /** このフレームの、コメントの印（全部の画像のもの：消しゴムは、いまの画像のものだけ） */
  entries: readonly MarkEntry[] | undefined;
}

/** 描いている最中の線 */
interface Drag {
  id: number;
  /** 描き始めたときの、描く対象（動画はコマ） */
  ctx: FrameCtx;
  tool: MarkTool | 'eraser';
  pts: [number, number][];
  /** ペンデバイス（`pointerType === 'pen'`）の線か */
  pen: boolean;
  /** ペンデバイスの、ペンの線：`pts` と同じ添字の筆圧（それ以外は空） */
  prs: number[];
  /** 画面の上で動いた範囲（px） */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** 最後に足した点の、画面の位置（ペン：近すぎる点を足さない） */
  lastX: number;
  lastY: number;
  /** 消しゴム：なぞって当たった印（`draft`＝入力欄の組・それ以外はコメントの ID → 添字） */
  hits: Map<string, Set<number>>;
  warned: boolean;
}

/** ペンの、点を足す最小の間隔（画面の px） */
const PEN_GAP = 2;
/** 消しゴムの、当たる範囲（画面の px） */
const ERASE_REACH = 10;
/** 生の点の上限（描き続けても、メモリを食わない：間引き前の上限） */
const RAW_MAX = 4096;

const NO_HITS: ReadonlyMap<string, ReadonlySet<number>> = new Map();

export function BoardDrawLayer({ slug, ctx, nat, entries }: Props) {
  const tool = useBoardDraw((s) => s.tool);
  const color = useBoardDraw((s) => s.color);
  const width = useBoardDraw((s) => s.width);
  const group = useUi((s) => groupOf(s.composer?.anchor, ctx.frame.id, ctx.image, ctx.coma));
  const { marks: saveMarks, delete: remove } = useMutations();
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const raf = useRef(0);
  const [preview, setPreview] = useState<BoardMark | null>(null);
  const [hitView, setHitView] = useState<ReadonlyMap<string, ReadonlySet<number>>>(NO_HITS);
  const { w: W, h: H } = nat;
  const aspect = H / W;

  const latest = useRef({ ctx, entries, tool, color, width, aspect });
  latest.current = { ctx, entries, tool, color, width, aspect };

  const schedule = (): void => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const d = drag.current;
      if (!d) return;
      if (d.tool === 'eraser') {
        setHitView(new Map([...d.hits].map(([k, v]) => [k, new Set(v)])));
        return;
      }
      const { color: c, width: w } = latest.current;
      const first = d.pts[0];
      if (!first || (d.tool !== 'pen' && d.pts.length < 2)) {
        setPreview(null);
        return;
      }
      const prs = d.tool === 'pen' ? pressuresOf(d.pen, d.prs) : undefined;
      if (prs) {
        const v = previewPoints(d.pts, prs);
        setPreview({ kind: 'pen', color: c, width: w, points: v.points, pressures: v.pressures });
      } else setPreview({ kind: d.tool, color: c, width: w, points: d.pts.map(([x, y]) => [x, y]) });
    });
  };

  const stop = (): void => {
    drag.current = null;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = 0;
    setPreview(null);
    setHitView(NO_HITS);
    setDragHook(null);
  };

  // 道具・フレーム・画像が替わった・外れた：描きかけの線を捨てる
  // biome-ignore lint/correctness/useExhaustiveDependencies: 道具・フレーム・画像が替わったときだけ
  useEffect(() => stop, [tool, ctx.frame.id, ctx.image]);

  const box = (): Box | null => layer.current?.getBoundingClientRect() ?? null;

  /** 消しゴム：点 `p`（正規化）に当たる、未送信の印を、`d.hits` に足す。当たったのが、消せない印なら、1 回だけ通知する */
  const eraseAt = (d: Drag, p: readonly [number, number], b: Box): void => {
    const { entries: es, aspect: a } = latest.current;
    const c = d.ctx;
    const { hits, sentTouched } = hitsAt({
      group: groupOf(useUi.getState().composer?.anchor, c.frame.id, c.image, c.coma),
      entries: es?.filter((e) => e.coma === c.coma),
      image: c.image,
      threads: c.threads,
      p,
      tol: ERASE_REACH / b.width,
      aspect: a,
    });
    for (const [key, idx] of hits) {
      const set = d.hits.get(key) ?? new Set<number>();
      for (const i of idx) set.add(i);
      d.hits.set(key, set);
    }
    if (sentTouched && !d.warned) {
      d.warned = true;
      toast(DRAW_TEXT.eraseSent);
    }
  };

  const feed = (d: Drag, e: PointerEvent, b: Box): void => {
    const p = toNorm(e.clientX, e.clientY, b);
    if (!p) return;
    d.minX = Math.min(d.minX, e.clientX);
    d.minY = Math.min(d.minY, e.clientY);
    d.maxX = Math.max(d.maxX, e.clientX);
    d.maxY = Math.max(d.maxY, e.clientY);
    if (d.tool === 'eraser') {
      const prev = d.pts[d.pts.length - 1] ?? p;
      for (const q of sampleSegment(prev, p, ERASE_REACH / b.width / 2, latest.current.aspect)) eraseAt(d, q, b);
      d.pts = [p];
    } else if (d.tool === 'pen') {
      if (Math.hypot(e.clientX - d.lastX, e.clientY - d.lastY) < PEN_GAP || d.pts.length >= RAW_MAX) return;
      d.pts.push(p);
      // pointerup の pressure は 0（離した瞬間）：使わず、直前の値を写す
      if (d.pen) d.prs.push(e.type === 'pointerup' ? (d.prs[d.prs.length - 1] ?? 0) : clamp01(e.pressure));
      d.lastX = e.clientX;
      d.lastY = e.clientY;
    } else d.pts = [d.pts[0] ?? p, p];
  };

  const place = (mark: BoardMark, c: FrameCtx): void => {
    const r = addDraftMark(c, mark);
    if (r && r !== 'blocked') toast(DRAW_TEXT.limit(r), true);
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (tool === 'select' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.stopPropagation(); // 窓の移動（ドラッグ）にしない
    const what = arbitrate(drag.current ? { pen: drag.current.pen } : null, e.pointerType);
    if (what === 'ignore') return; // ペンの線の間の指（パーム）
    if (what === 'discard') {
      stop(); // 2 つ目のポインター：いまの線を捨てる
      return;
    }
    if (what === 'replace') stop(); // ペンが、指・マウスの線を奪う
    const isPen = e.pointerType === 'pen';
    const t = isPen && (e.buttons & 32) !== 0 ? 'eraser' : tool; // ペンの消しゴム端
    const b = box();
    const p = b ? toNorm(e.clientX, e.clientY, b) : null;
    if (!b || !p) return;
    e.preventDefault();
    let c = latest.current.ctx;
    if (c.video) {
      // 描き始めたら一時停止し、止まったコマに描く
      useVideoSel.getState().pause();
      c = { ...c, coma: useVideoSel.getState().frame };
      const other = otherDraftComa(c);
      if (t !== 'eraser' && other !== undefined) {
        toast(DRAW_TEXT.otherComa(other), true);
        return;
      }
    }
    if (t === 'pin') {
      const m = markFromGesture({ tool: 'pin', pts: [p], color, width, aspect, travel: 0 });
      if (m) place(m, c);
      return;
    }
    layer.current?.setPointerCapture(e.pointerId);
    const d: Drag = {
      id: e.pointerId,
      ctx: c,
      tool: t,
      pts: [p],
      pen: isPen,
      prs: isPen ? [clamp01(e.pressure)] : [],
      minX: e.clientX,
      minY: e.clientY,
      maxX: e.clientX,
      maxY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      hits: new Map(),
      warned: false,
    };
    drag.current = d;
    setDragHook(stop);
    if (t === 'eraser') eraseAt(d, p, b);
    schedule();
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    const b = box();
    if (!d || !b || e.pointerId !== d.id) return;
    const evs = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of evs.length ? evs : [e.nativeEvent]) feed(d, ev, b);
    schedule();
  };

  const onUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const b = box();
    if (b) feed(d, e.nativeEvent, b);
    if (layer.current?.hasPointerCapture(e.pointerId)) layer.current.releasePointerCapture(e.pointerId);
    const { color: col, width: w, aspect: a } = latest.current;
    const c = d.ctx;
    const done = d;
    stop();
    if (done.tool === 'eraser') {
      const draft = done.hits.get('draft');
      done.hits.delete('draft');
      const n = (draft?.size ?? 0) + [...done.hits.values()].reduce((x, s) => x + s.size, 0);
      if (!n) return;
      void eraseMarks({
        ctx: c,
        draft,
        hits: done.hits,
        threads: c.threads,
        slug,
        page: c.page,
        actions: { marks: saveMarks, delete: remove },
      });
      return;
    }
    const m = markFromGesture({
      tool: done.tool,
      pts: done.pts,
      color: col,
      width: w,
      aspect: a,
      pressures: done.tool === 'pen' ? pressuresOf(done.pen, done.prs) : undefined,
      travel: Math.max(done.maxX - done.minX, done.maxY - done.minY),
    });
    if (m) place(m, c);
  };

  // 次の番号：このフレームの、番号のあるコメントの、次（新しいコメントは、いちばん後ろ）
  const nextNo = useMemo(() => (entries ?? []).filter((e) => e.no !== null).length + 1, [entries]);
  const shown = group ?? [];
  const anchor = markAnchor(shown);
  const selBox = useMemo(() => marksBox(shown), [shown]);
  const erasing = useMemo(() => {
    const out: { key: string; mark: BoardMark }[] = [];
    for (const [k, idx] of hitView) {
      const list = k === 'draft' ? shown : ((entries ?? []).find((e) => e.tid === k)?.marks ?? []);
      for (const i of idx) {
        const mark = list[i];
        if (mark) out.push({ key: `${k}.${i}`, mark });
      }
    }
    return out;
  }, [hitView, shown, entries]);

  const kinds = kindsText(
    shown.map((m) => m.kind),
    MARK_KIND_NAME,
  );

  return (
    <div
      ref={layer}
      className="bd-draw"
      data-tool={tool}
      data-drawing={preview || hitView.size ? '' : undefined}
      aria-hidden="true"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={(e) => {
        if (drag.current && e.pointerId === drag.current.id) stop();
      }}
      onDoubleClick={(e) => {
        if (tool !== 'select') e.stopPropagation();
      }}
      onContextMenu={(e) => {
        if (tool !== 'select') e.preventDefault();
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <MarkPaths marks={shown} W={W} H={H} />
        {selBox ? <SelBox box={selBox} W={W} H={H} /> : null}
        {preview ? <MarkPaths marks={[preview]} W={W} H={H} /> : null}
        {erasing.map(({ key, mark }) => {
          const s = markShape(mark, W, H);
          return (
            <path
              key={key}
              className="bd-erase"
              d={s.d}
              fill="none"
              data-fill={s.haloFill ? '' : undefined}
              strokeWidth={s.halo * 1.6}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
      {anchor ? (
        <span className="bd-mpos" style={{ left: pct(anchor[0]), top: pct(anchor[1]) }} data-draft-no={nextNo}>
          <span className="bd-mno unsent draft" title={kinds}>
            {nextNo}
          </span>
        </span>
      ) : null}
      {shown.map((m, i) => {
        const p = m.points[0];
        return m.kind === 'pin' && m.text && p ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: 組の印は、順に並ぶだけ
          <span className="bd-mpos" key={i} style={{ left: pct(p[0]), top: pct(p[1]) }}>
            <span className="bd-pin">{m.text}</span>
          </span>
        ) : null;
      })}
    </div>
  );
}
