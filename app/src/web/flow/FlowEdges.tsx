// フローの線（F77）：SVG（経路・矢じり・押せる太い透明の線）と、線の札（`label`・`condition`：押せる HTML の小さな札）。**SVG は、数値と列挙だけから作る**（`foreignObject`・`<image>`・`href` を作らない：設計書 §4.4）。
// 文字（`label`・`condition`）は、札の中に、React の文字として出す。線は、見える太さ 2px・押せる太さ 14px（画面の px：`vector-effect: non-scaling-stroke`）。札は、押せる高さ 24px 以上。
// 戻り線（ループ）・同じ組の複数の線も、そのまま描く（配置が返した点列）。**カードを避ける保証はない**（draw.io の図と同じ限界）。
import { memo, useMemo } from 'react';
import type { FlowTarget } from '../store/flowSel';
import { DIFF_MARK, diffMarkOf, type FlowDiffMark, type FlowDiffMarks } from './diffMarks';
import { edgePath, isBackEdge } from './edgePath';
import { ARROW, type FlowLayout, type LaidEdge, MARKER_SIZE, type Rect } from './laid';

export interface FlowEdgesProps {
  layout: FlowLayout;
  selected: FlowTarget | null;
  /** コメントを書いている線の `id`（点線の枠）。なければ null */
  pendingId: string | null;
  /** 版の違いの印（「変更を重ねる」）：線の `id` → 印。なければ、印なし */
  marks?: FlowDiffMarks;
  /** キャンバスの上の要素の表（`id` → 要素）へ、登録・外す：`g`＝線・`label`＝線の札（コメントの位置を、`id` で引く） */
  reg: (part: 'g' | 'label', id: string, el: SVGGElement | HTMLButtonElement | null) => void;
  onPick: (id: string) => void;
}

const MARKERS = { plain: 'fl-arrow', rel: 'fl-arrow-rel', sel: 'fl-arrow-sel' } as const;
/** 矢じりの絵（`marker` の中：`ARROW` の形） */
const ARROW_PATH = `M${ARROW.refX + ARROW.back} ${ARROW.refY - ARROW.half}L${ARROW.refX + ARROW.tip} ${ARROW.refY}L${ARROW.refX + ARROW.back} ${ARROW.refY + ARROW.half}z`;

/** その線が、選んだカードにつながっているか・選んだ線か */
function stateOf(e: LaidEdge, sel: FlowTarget | null): 'sel' | 'rel' | 'plain' {
  if (!sel) return 'plain';
  if (sel.kind === 'edge') return e.id === sel.id ? 'sel' : 'plain';
  return e.edge.from === sel.id || e.edge.to === sel.id ? 'rel' : 'plain';
}

export const FlowEdges = memo(function FlowEdges({ layout, selected, pendingId, marks, reg, onPick }: FlowEdgesProps) {
  const { bounds } = layout;
  const paths = useMemo(
    () => layout.edges.map((e) => edgePath(e.points, layout.direction)),
    [layout.edges, layout.direction],
  );
  return (
    <>
      <svg
        className="flowedges"
        width={bounds.w}
        height={bounds.h}
        viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          {(Object.keys(MARKERS) as Array<keyof typeof MARKERS>).map((k) => (
            <marker
              key={k}
              id={MARKERS[k]}
              className={`fl-mk fl-mk-${k}`}
              viewBox={`0 0 ${ARROW.box} ${ARROW.box}`}
              refX={ARROW.refX}
              refY={ARROW.refY}
              markerWidth={MARKER_SIZE[k]}
              markerHeight={MARKER_SIZE[k]}
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d={ARROW_PATH} />
            </marker>
          ))}
        </defs>
        {layout.edges.map((e, i) => {
          const st = stateOf(e, selected);
          const d = paths[i] ?? '';
          const mk = diffMarkOf(marks, e.id);
          const cls = [
            'fe',
            `fe-${st}`,
            isBackEdge(e.points, layout.direction) ? 'fe-back' : '',
            e.id === pendingId ? 'pending' : '',
            mk ? DIFF_MARK[mk].cls : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <g key={e.id} className={cls} data-edge={e.id} ref={(el) => reg('g', e.id, el)}>
              {st === 'sel' ? <path className="fe-halo" d={d} /> : null}
              <path className="fe-line" d={d} markerEnd={`url(#${MARKERS[st]})`} />
              {/* biome-ignore lint/a11y/noStaticElementInteractions: 押せる太い透明の線（マウスだけ）。線は、詳細の「つながる線」・線の札（ボタン）からも選べる */}
              <path
                className="fe-hit"
                d={d}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onPick(e.id);
                }}
              />
            </g>
          );
        })}
      </svg>
      {layout.edges.map((e) =>
        e.label ? (
          <EdgeLabel
            key={e.id}
            edge={e}
            box={e.label}
            origin={bounds}
            state={stateOf(e, selected)}
            pending={e.id === pendingId}
            mark={diffMarkOf(marks, e.id)}
            reg={reg}
            onPick={onPick}
          />
        ) : null,
      )}
      {layout.edges.map((e) => {
        // 版の違いの印は、札のない線にも出す（記号の札：文字は、列挙の表から）
        const mk = diffMarkOf(marks, e.id);
        const mid = e.points[Math.floor(e.points.length / 2)];
        if (!mk || !mid || e.label) return null; // 札のある線は、札の中に、記号を出す
        const { sign, label, cls } = DIFF_MARK[mk];
        return (
          <span
            key={`mk-${e.id}`}
            className={`fe-diff ${cls}`}
            role="img"
            aria-label={`${label}された線`}
            title={`${label}された線`}
            style={{ left: mid.x - bounds.x, top: mid.y - bounds.y }}
          >
            {sign}
          </span>
        );
      })}
    </>
  );
});

function EdgeLabel({
  edge,
  box,
  origin,
  state,
  pending,
  mark,
  reg,
  onPick,
}: {
  edge: LaidEdge;
  box: Rect;
  origin: { x: number; y: number };
  state: 'sel' | 'rel' | 'plain';
  pending: boolean;
  mark: FlowDiffMark | undefined;
  reg: FlowEdgesProps['reg'];
  onPick: (id: string) => void;
}) {
  const { label, condition } = edge.edge;
  const full = [label, condition].filter(Boolean).join('\n');
  return (
    <button
      type="button"
      className={[
        'fe-label',
        `fe-label-${state}`,
        label ? 'has-lt' : '',
        pending ? 'pending' : '',
        mark ? DIFF_MARK[mark].cls : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-edge-label={edge.id}
      ref={(el) => reg('label', edge.id, el)}
      tabIndex={-1}
      aria-pressed={state === 'sel'}
      aria-label={mark ? `${DIFF_MARK[mark].label}された線：${full.replace('\n', ' ')}` : undefined}
      title={full}
      style={{ left: box.x - origin.x, top: box.y - origin.y, width: box.w, height: box.h }}
      onClick={(ev) => {
        ev.stopPropagation();
        onPick(edge.id);
      }}
    >
      {mark ? (
        <span className="fe-dm" aria-hidden="true">
          {DIFF_MARK[mark].sign}
        </span>
      ) : null}
      {label ? <span className="fe-lt">{label}</span> : null}
      {condition ? <span className="fe-ct">{condition}</span> : null}
    </button>
  );
}
