// フローの線（F77）：SVG（経路・矢じり・押せる太い透明の線）と、線の札（`label`・`condition`：押せる HTML の小さな札）。**SVG は、数値と列挙だけから作る**（`foreignObject`・`<image>`・`href` を作らない：設計書 §4.4）。
// 文字（`label`・`condition`）は、札の中に、React の文字として出す。線は、見える太さ 2px・押せる太さ 14px（画面の px：`vector-effect: non-scaling-stroke`）。札は、押せる高さ 24px 以上。
// 戻り線（ループ）・同じ組の複数の線も、そのまま描く（配置が返した点列）。**カードを避ける保証はない**（draw.io の図と同じ限界）。
import { memo, useMemo } from 'react';
import type { FlowTarget } from '../store/flowSel';
import { edgePath } from './edgePath';
import type { FlowLayout, LaidEdge, Rect } from './laid';

export interface FlowEdgesProps {
  layout: FlowLayout;
  selected: FlowTarget | null;
  onPick: (id: string) => void;
}

const MARKERS = { plain: 'fl-arrow', rel: 'fl-arrow-rel', sel: 'fl-arrow-sel' } as const;

/** その線が、選んだカードにつながっているか・選んだ線か */
function stateOf(e: LaidEdge, sel: FlowTarget | null): 'sel' | 'rel' | 'plain' {
  if (!sel) return 'plain';
  if (sel.kind === 'edge') return e.id === sel.id ? 'sel' : 'plain';
  return e.edge.from === sel.id || e.edge.to === sel.id ? 'rel' : 'plain';
}

export const FlowEdges = memo(function FlowEdges({ layout, selected, onPick }: FlowEdgesProps) {
  const { bounds } = layout;
  const paths = useMemo(() => layout.edges.map((e) => edgePath(e.points)), [layout.edges]);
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
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="10"
              markerHeight="10"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d="M0 1L10 5L0 9z" />
            </marker>
          ))}
        </defs>
        {layout.edges.map((e, i) => {
          const st = stateOf(e, selected);
          const d = paths[i] ?? '';
          return (
            <g key={e.id} className={`fe fe-${st}`} data-edge={e.id}>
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
          <EdgeLabel key={e.id} edge={e} box={e.label} origin={bounds} state={stateOf(e, selected)} onPick={onPick} />
        ) : null,
      )}
    </>
  );
});

function EdgeLabel({
  edge,
  box,
  origin,
  state,
  onPick,
}: {
  edge: LaidEdge;
  box: Rect;
  origin: { x: number; y: number };
  state: 'sel' | 'rel' | 'plain';
  onPick: (id: string) => void;
}) {
  const { label, condition } = edge.edge;
  const full = [label, condition].filter(Boolean).join('\n');
  return (
    <button
      type="button"
      className={`fe-label fe-label-${state}`}
      data-edge-label={edge.id}
      tabIndex={-1}
      aria-pressed={state === 'sel'}
      title={full}
      style={{ left: box.x - origin.x, top: box.y - origin.y, width: box.w, height: box.h }}
      onClick={(ev) => {
        ev.stopPropagation();
        onPick(edge.id);
      }}
    >
      {label ? <span className="fe-lt">{label}</span> : null}
      {condition ? <span className="fe-ct">{condition}</span> : null}
    </button>
  );
}
