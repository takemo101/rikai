// 印の SVG（画面の印）：白い縁取り → 色の 2 本の `path`。確定した印の層（`BoardMarkLayer`）と書き込みの層（`BoardDrawLayer`）が同じ形で描く（`markShape` の `d` から。送る画像の `composite` は `Path2D` で別に描く）。
import type { BoardMark } from '../../shared/types';
import { markShape } from './markGeom';

/** 印のパス（白い縁取り → 色）。`ghost`：薄く描く（`bd-ghost`） */
export function MarkPaths({
  marks,
  W,
  H,
  ghost,
}: {
  marks: readonly BoardMark[];
  W: number;
  H: number;
  ghost?: boolean;
}) {
  return (
    <>
      {marks.map((m, i) => {
        const s = markShape(m, W, H);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: 印は、順に並ぶだけ（並べ替え・途中の挿入はない）
          <g key={i} className={ghost ? 'bd-ghost' : undefined}>
            <path
              d={s.d}
              fill={s.haloFill ? '#fff' : 'none'}
              stroke="#fff"
              strokeWidth={s.halo}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={s.d}
              fill={s.fill ?? 'none'}
              stroke={s.stroke}
              strokeWidth={s.width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
    </>
  );
}

/** 印の外接（正規化の座標：`markGeom.marksBox`）の破線の枠 */
export function SelBox({ box, W, H }: { box: readonly [number, number, number, number]; W: number; H: number }) {
  return (
    <rect
      className="bd-selbox"
      x={box[0] * W}
      y={box[1] * H}
      width={(box[2] - box[0]) * W}
      height={(box[3] - box[1]) * H}
      fill="none"
      strokeDasharray="6 5"
      vectorEffect="non-scaling-stroke"
    />
  );
}
