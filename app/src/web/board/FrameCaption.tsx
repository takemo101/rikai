// 解説欄（F78）：舞台の下に、フレームの番号の丸・題・（画像の版）・説明・メモ（音・触覚など）・**AI の変更の説明**（`change`：この版で、この画像が変わった理由）。比較では、変更の説明を、前に出す。
// **高さは固定**（フレームを移っても、説明の長さで変わらない）で、上端の仕切り（`CapResizer.tsx`）で変えられる（スライドの解説欄と同じ操作：`useCapHeight.ts`）。変えていなければ、CSS の高さ（`board.css`）。あふれたら、欄の中だけがスクロールする。
// 題・説明・メモ・変更の説明は、**React の文字**として出す（AI の文字：`innerHTML` を使わない）。
import { Bot, Layers, Volume2 } from 'lucide-react';
import { type RefObject, useRef } from 'react';
import type { BoardFrame } from '../../shared/board';
import { BOARD_TEXT, revText, revTitle } from '../lib/boardText';
import type { FrameChange } from './boardChanges';
import { CapResizer } from './CapResizer';
import { FrameChangeNote } from './FrameChangeNote';
import { useCapHeight } from './useCapHeight';

export function FrameCaption({
  frame,
  n,
  rev,
  compare = false,
  vp,
  diff,
  onAsk,
}: {
  /** 変更を重ねているときの印 */
  diff?: FrameChange | undefined;
  onAsk?: (() => void) | undefined;
  /** 舞台の、画像の窓（`.bd-vp`）：高さの範囲を測るための要素 */
  vp: RefObject<HTMLElement | null>;
  frame: BoardFrame;
  /** 位置（1 から） */
  n: number;
  /** 見せている画像の版（画像の版が 2 つ以上あるときだけ、札に出す）。なければ null */
  rev: number | null;
  /** 比較：説明・メモの代わりに、変更の説明を出す */
  compare?: boolean;
}) {
  const { title, caption, note, change } = frame;
  const cap = useRef<HTMLElement>(null);
  const { height, resizer } = useCapHeight(vp, cap);
  return (
    <>
      {resizer ? <CapResizer {...resizer} /> : null}
      <section ref={cap} className="bd-cap" aria-label={title} style={height === null ? undefined : { height }}>
        <div className="bd-c1">
          <h5>
            <span className="bd-fno">{n}</span>
            <span className="bd-cap-title">{title}</span>
            {rev !== null ? (
              <span className="bd-chip acc" title={revTitle(rev)}>
                <Layers aria-hidden="true" focusable="false" />
                {revText(rev)}
              </span>
            ) : null}
            {onAsk ? (
              <button type="button" className="ghost small bd-ask" onClick={onAsk}>
                <Bot aria-hidden="true" focusable="false" />
                AI に聞く
              </button>
            ) : null}
          </h5>
          {diff ? <FrameChangeNote change={diff} /> : null}
          {compare ? (
            <p className="bd-change">
              {change ? (
                <>
                  <b>{BOARD_TEXT.change}</b>
                  {change}
                </>
              ) : (
                BOARD_TEXT.cmpNoChange
              )}
            </p>
          ) : (
            <>
              <p className="bd-caption">{caption ?? BOARD_TEXT.noCaption}</p>
              {change ? (
                <p className="bd-change">
                  <b>{BOARD_TEXT.change}</b>
                  {change}
                </p>
              ) : null}
            </>
          )}
        </div>
        {compare ? null : (
          <div className="bd-c2">
            <div className="bd-memo">
              <Volume2 aria-hidden="true" focusable="false" />
              <span>{note ?? BOARD_TEXT.noNote}</span>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
