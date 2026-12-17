// 解説欄（F78）：舞台の下に、フレームの番号の丸・題・（画像の版）・説明・メモ（音・触覚など）・**AI の変更の説明**（`change`：この版で、この画像が変わった理由）。比較では、変更の説明を、前に出す。
// 題・説明・メモ・変更の説明は、**React の文字**として出す（AI の文字：`innerHTML` を使わない）。
import { Layers, Volume2 } from 'lucide-react';
import type { BoardFrame } from '../../shared/board';
import { BOARD_TEXT, revText, revTitle } from '../lib/boardText';

export function FrameCaption({
  frame,
  n,
  rev,
  compare = false,
}: {
  frame: BoardFrame;
  /** 位置（1 から） */
  n: number;
  /** 見せている画像の版（画像の版が 2 つ以上あるときだけ、札に出す）。なければ null */
  rev: number | null;
  /** 比較：説明・メモの代わりに、変更の説明を出す */
  compare?: boolean;
}) {
  const { title, caption, note, change } = frame;
  return (
    <section className="bd-cap" aria-label={title}>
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
        </h5>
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
  );
}
