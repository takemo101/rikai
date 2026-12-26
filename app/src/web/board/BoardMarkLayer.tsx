// 画像の上の、コメントの印の層（F78・F79：**読むだけ**）：そのフレーム・**その画像**のコメントの、書き込みの印（ペン・矢印・四角・丸・付箋ピン）と、番号の丸を描く。書き込む層（道具・描いている線）は、この層の次の `BoardDrawLayer`。
// **印の付け先は、画像の名前**：`image` と同じ名前のコメントの印だけを描く（新しい画像の上には、古い画像の印を描かない：決定 5。比較の前の画像の上には、描く）。位置は、画像の左上 (0,0)・右下 (1,1) の正規化の座標：窓・拡大・`aspect` に依らない。
// 形は `markGeom.markShape`（SVG の `d`：送る画像の合成〔`draw/composite`〕と共通）。色・太さは、固定の表から引く。**付箋ピンの文字・番号の丸は、React の文字・要素**（AI の文字を、属性・CSS にしない）。
// 丸の大きさは、画面の上で一定（`--fz`：`useStageViewport` が、倍率の逆数を入れる）。**丸は `button`**（押すと、右のパネルの、そのコメントが選ばれる）。印の層（SVG）は、`aria-hidden`：意味は、右のパネルの番号・種類の文字にある。
// コメントの印を隠している間（F56：`ui.marks`）は、置かない。選んでいるコメント（`ui.active`）は、印の外接に破線の枠。ホバー：右のカードと、お互いに光る（`data-tid`：`interact/hoverLink.ts` が `.linked` を付ける）。
import { MARK_KIND_NAME } from '../../shared/boardMarks';
import { useUi } from '../store/ui';
import type { MarkEntry } from './boardThreads';
import { kindsText, noLabel } from './commentText';
import { MarkPaths, SelBox } from './MarkPaths';
import { containBox, markAnchor, marksBox, pct } from './markGeom';

interface Props {
  /** このフレームの、コメントの印（全部の画像のもの：ここで、`image` で選ぶ） */
  entries: readonly MarkEntry[] | undefined;
  /** 描く画像の名前 */
  image: string;
  /** 動画の、表示中のコマ（止まっている間だけ）：そのコマの印だけを描く。画像は undefined */
  coma?: number | undefined;
  /** 画像の大きさ（世界の px）。`asset` がなければ（画像がまだない）、舞台の仮の大きさ */
  size: { w: number; h: number };
  /** 画像を置いた枠の大きさ（並べる比較：左右の画像の大きさが違うとき、印を、画像に合わせる）。なければ、枠 ＝ 画像 */
  frame?: { w: number; h: number };
  /** 番号の丸を押した：そのコメントを選ぶ（右のパネルのカード・最大表示の浮かぶカード） */
  onPick: (tid: string) => void;
}

export function BoardMarkLayer({ entries, image, coma, size, frame, onPick }: Props) {
  const shown = useUi((s) => s.ui.marks);
  const active = useUi((s) => s.active);
  const list = (entries ?? []).filter((e) => e.image === image && e.coma === coma && e.marks.length > 0);
  if (!shown || list.length === 0) return null;
  const at = containBox(frame?.w ?? size.w, frame?.h ?? size.h, size.w, size.h);
  const { w: W, h: H } = size;
  return (
    <div
      className="bd-marks"
      data-marks-image=""
      style={{ left: pct(at.left), top: pct(at.top), width: pct(at.width), height: pct(at.height) }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {list.map((e) => {
          const box = e.tid === active ? marksBox(e.marks) : null;
          return (
            <g key={e.tid} className="bd-mk" data-mark={e.tid}>
              <MarkPaths marks={e.marks} W={W} H={H} />
              {box ? <SelBox box={box} W={W} H={H} /> : null}
            </g>
          );
        })}
      </svg>
      {list.map((e) => {
        const p = markAnchor(e.marks);
        if (!p) return null;
        const pin = e.marks.find((m) => m.kind === 'pin' && m.text);
        const label = noLabel(
          e.no,
          kindsText(
            e.marks.map((m) => m.kind),
            MARK_KIND_NAME,
          ),
          e.tone,
        );
        return (
          <span className="bd-mpos" key={e.tid} style={{ left: pct(p[0]), top: pct(p[1]) }}>
            <button
              type="button"
              className={`bd-mno ${e.tone}${e.yours ? ' yours' : ''}${e.tid === active ? ' on' : ''}`}
              data-tid={e.tid}
              data-mno={e.no ?? 'ai'}
              aria-label={label}
              title={label}
              onPointerDown={(ev) => ev.stopPropagation()} // 窓の移動（ドラッグ）にしない
              onDoubleClick={(ev) => ev.stopPropagation()} // 全体 ↔ 等倍にしない
              onClick={(ev) => {
                ev.stopPropagation();
                onPick(e.tid);
              }}
            >
              {e.no ?? '?'}
            </button>
            {pin ? <span className="bd-pin">{pin.text}</span> : null}
          </span>
        );
      })}
    </div>
  );
}
