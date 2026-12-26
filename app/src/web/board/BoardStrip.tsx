// ストリップの下の、フィルムの帯（F78）：フレームの縮小図が横に並ぶ（選んでいる縮小図を強調・押すと移る・横にスクロール）。縮小図は、遅延読み込み（100 フレームでも、見える範囲＋余白だけ）。
// 帯の上下の「穴」は、飾り（CSS の背景。意味を持たない）。縮小図・題は、React の文字・画像。いまのフレームを、見える所の中央へ（動きなし）。

import { useEffect, useRef } from 'react';
import type { Board } from '../../shared/board';
import { shownSlot } from '../../shared/boardMedia';
import { assetSrcOfRef } from '../lib/assetUrl';
import { ASPECT_CLASS } from '../lib/boardNames';
import { BOARD_TEXT, frameName } from '../lib/boardText';
import { useBoardSel } from '../store/boardSel';
import type { BoardFrameMark } from '../store/doc';
import { FrameBadge } from './FrameBadge';
import { FrameImage } from './FrameImage';

export function BoardStrip({
  slug,
  board,
  marks,
}: {
  slug: string;
  board: Board;
  /** フレームごとのコメントの札（縮小図の角の札） */
  marks: ReadonlyMap<string, BoardFrameMark>;
}) {
  const cur = useBoardSel((s) => s.cur);
  const els = useRef(new Map<string, HTMLElement>());

  // いまのフレームを、帯の見える所へ（足りない分だけ：横の中央寄せ）
  useEffect(() => {
    if (cur) els.current.get(cur)?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [cur]);

  return (
    <nav className="bd-film" aria-label={BOARD_TEXT.stripLabel}>
      {board.frames.map((f, i) => (
        <button
          type="button"
          key={f.id}
          className={f.id === cur ? 'bd-si cur' : 'bd-si'}
          data-frame={f.id}
          aria-current={f.id === cur ? 'true' : undefined}
          aria-label={frameName(i + 1, f.title)}
          ref={(el) => {
            if (el) els.current.set(f.id, el);
            else els.current.delete(f.id);
          }}
          onClick={() => useBoardSel.getState().select(f.id)}
        >
          <span className={`bd-thumb ${ASPECT_CLASS[board.aspect]}`}>
            <FrameImage
              src={assetSrcOfRef(slug, shownSlot(f).name)}
              name={shownSlot(f).name}
              alt=""
              size={null}
              lazy
              quiet
            />
            <span className="bd-no s" aria-hidden="true">
              {i + 1}
            </span>
            <FrameBadge mark={marks.get(f.id)} small />
          </span>
          <span className="bd-lb">{f.title}</span>
        </button>
      ))}
    </nav>
  );
}
