// グリッドのカード（F78）：左上に番号の丸（フレームの位置）・画像（枠の縦横比 `aspect`）・題・説明（3 行で打ち切る）・メモ（1 行）・札（画像の版 `v2`・動画ボードはシーンの状態）。**1 回押す＝そのフレームを選ぶ**（`cur`）。**ダブルクリック・Enter＝書き込みを開く**。
// マウスを置く（フォーカスが入る）と、画像の右下に「書き込み」のボタンが出る（タッチ端末では、いつも出ている）。
// **作り**：押せる本体（`.bd-card-main`）は、題・説明・メモ・札の部分。カード全体は、その `::after` が覆う（ボタンの中に、ボタンを入れない：画像の上の「フォーカスで開く」は、画像の箱の中の、別のボタン）。
// 題・説明・メモは、**React の文字**として出す（`innerHTML` を使わない：AI の文字）。クラス名は、列挙の表から引く（`lib/boardNames.ts`）。
// コメント：画像の右上に、コメントの数の札（`FrameBadge`：未送信＝琥珀・送信済み＝青・解決済み＝灰。押すと、そのフレームの最初のコメントを開く）・札の行（`.bd-chips`）に「3 件」「わかった」「AI の質問」・マウスを置くと、「コメント」（フレーム全体へ）。
// 入力欄を開いている対象のカードは、点線の枠（`pending`）。書き込み（`draw`）の view を開くボタンは、「書き込み」。

import { Bot, Layers, MessageSquare, Pencil, Play, SquarePlay, Volume2 } from 'lucide-react';
import { memo } from 'react';
import type { BoardAspect, BoardFrame } from '../../shared/board';
import { shownSlot } from '../../shared/boardMedia';
import type { FrameState } from '../../shared/types';
import { ASPECT_CLASS } from '../lib/boardNames';
import { BOARD_TEXT, frameName, revText, revTitle } from '../lib/boardText';
import { isImeKey } from '../lib/keys';
import type { BoardFrameMark } from '../store/doc';
import type { FrameChange } from './boardChanges';
import { frameStatus } from './boardStatus';
import { COMMENT_TEXT } from './commentText';
import { FrameBadge, FrameChips, StateChip } from './FrameBadge';
import { FrameChangeNote } from './FrameChangeNote';
import { durBadge, PLAYER_TEXT, takeText } from './video/playerText';
import { FRAME_STATUS_TEXT } from './video/statusText';
import { MediaThumb } from './video/VideoThumb';

interface FrameCardProps {
  slug: string;
  frame: BoardFrame;
  /** 動画ボードのカードか（尺の札・「詳細」） */
  video?: boolean;
  /** 人の状態（見せるテイク・版） */
  state?: FrameState | undefined;
  /** 位置（1 から） */
  n: number;
  aspect: BoardAspect;
  selected: boolean;
  onPick: (id: string) => void;
  onOpen: (id: string) => void;
  /** コメントの札（コメントのないフレームは、なし） */
  mark: BoardFrameMark | undefined;
  /** 入力欄を開いている対象か（点線の枠） */
  pending: boolean;
  /** コメントを書ける（最新版で、トピックが開いている）か：「コメント」を出す */
  canComment: boolean;
  /** 「コメント」：このフレーム全体への入力欄を開く */
  onComment: (id: string) => void;
  /** 「AI に聞く」：このコマを引用して聞く（聞けないときは、なし） */
  onAsk?: ((id: string) => void) | undefined;
  /** 変更を重ねているときの印 */
  change?: FrameChange | undefined;
  /** 札を押した：そのフレームを選んで、最初のコメントを開く */
  onBadge: (id: string, tid: string) => void;
  /** 要素の登録（`id` → 要素：見える所へ寄せる。`id` を、セレクターに埋めない） */
  reg: (id: string, el: HTMLElement | null) => void;
}

export const FrameCard = memo(function FrameCard({
  slug,
  frame,
  video = false,
  state,
  n,
  aspect,
  selected,
  onPick,
  onOpen,
  mark,
  pending,
  canComment,
  onComment,
  onAsk,
  change,
  onBadge,
  reg,
}: FrameCardProps) {
  const { id, title, caption, note } = frame;
  const slot = shownSlot(frame, state);
  const rev = slot.asset?.rev ?? 1;
  return (
    <li
      className={`bd-card${selected ? ' cur' : ''}${pending ? ' pending' : ''}`}
      data-frame={id}
      data-status={frameStatus(mark)}
      data-change={change?.kind}
      ref={(el) => reg(id, el)}
    >
      <button
        type="button"
        className="bd-card-main"
        aria-current={selected ? 'true' : undefined}
        aria-label={
          video ? `${frameName(n, title)}（${FRAME_STATUS_TEXT[state?.status ?? 'review']}）` : frameName(n, title)
        }
        onClick={() => onPick(id)}
        onDoubleClick={() => onOpen(id)}
        onKeyDown={(e) => {
          // Enter＝書き込みを開く（Space は、ボタンの標準：選ぶ）。変換中の Enter は、確定：開かない
          if (e.key !== 'Enter' || e.repeat || isImeKey(e.nativeEvent)) return;
          e.preventDefault();
          onOpen(id);
        }}
      >
        <span className="bd-bd">
          <span className="bd-tt">{title}</span>
          <span className="bd-cp">{caption ?? ''}</span>
          <span className={note ? 'bd-nt' : 'bd-nt none'}>
            <Volume2 aria-hidden="true" focusable="false" />
            <span>{note ?? BOARD_TEXT.noNote}</span>
          </span>
          <span className="bd-chips">
            {video ? <StateChip status={state?.status ?? 'review'} /> : null}
            {slot.take !== undefined ? (
              <span className="bd-chip" data-chip="take">
                {takeText(slot.take)}
              </span>
            ) : null}
            <FrameChips mark={mark} />
            {rev > 1 ? (
              <span className="bd-chip acc" title={revTitle(rev)}>
                <Layers aria-hidden="true" focusable="false" />
                {revText(rev)}
              </span>
            ) : null}
          </span>
          {change ? <FrameChangeNote change={change} /> : null}
        </span>
      </button>
      {/* 画像の箱：見た目は、本体の上（CSS の `order`）。Tab の順は、本体 → 「書き込み」 */}
      <div className={`bd-im ${ASPECT_CLASS[aspect]}`}>
        <MediaThumb slug={slug} slot={slot} alt={title} sized />
        {video ? (
          <span className="vd-dur">
            {slot.kind === 'video' ? <Play aria-hidden="true" focusable="false" /> : null}
            {durBadge(frame, state)}
          </span>
        ) : null}
        <span className="bd-no" aria-hidden="true">
          {n}
        </span>
        <FrameBadge mark={mark} onOpen={(tid) => onBadge(id, tid)} />
        {/* 右下の 2 つのボタン：「書き込み」（`.bd-quick`）が先（Tab の順）・「コメント」は、その左に見せる（`row-reverse`） */}
        <span className="bd-qrow">
          <span className="bd-quick">
            <button
              type="button"
              title={video ? PLAYER_TEXT.detail.title : BOARD_TEXT.drawOpenTitle}
              onClick={() => onOpen(id)}
            >
              {video ? (
                <SquarePlay aria-hidden="true" focusable="false" />
              ) : (
                <Pencil aria-hidden="true" focusable="false" />
              )}
              <span>{video ? PLAYER_TEXT.detail.label : BOARD_TEXT.drawOpen}</span>
            </button>
          </span>
          {canComment ? (
            <span className="bd-qcomment">
              <button
                type="button"
                data-act="comment"
                title={COMMENT_TEXT.commentBtnTitle}
                onClick={() => onComment(id)}
              >
                <MessageSquare aria-hidden="true" focusable="false" />
                <span>{COMMENT_TEXT.commentBtn}</span>
              </button>
            </span>
          ) : null}
          {onAsk ? (
            <span className="bd-qcomment">
              <button type="button" data-act="ask" title="このコマを引用して、AI に聞きます" onClick={() => onAsk(id)}>
                <Bot aria-hidden="true" focusable="false" />
                <span>AI に聞く</span>
              </button>
            </span>
          ) : null}
        </span>
      </div>
    </li>
  );
});
