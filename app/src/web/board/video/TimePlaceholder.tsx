// 詳細の画面では、入力欄を常に出す（F83）：開いていなければ、いまのコマに追従する欄（`Composer` の `idle`。DOM は同じ欄なので、打ち始めても欄は作り直されない）。
// 過去の版の表示中は、書けないことを知らせる。詳細を離れた・別のフレームや素材へ移った、空の時刻の欄は閉じる。
import { useEffect } from 'react';
import { refMedia } from '../../../shared/boardMedia';
import type { View } from '../../lib/view';
import { type ComposerState, useUi } from '../../store/ui';
import { TIME_TEXT } from './commentText';
import { closeIfDrained, useVideoDetail } from './composerOps';
import { timeAnchor } from './timeAnchor';

export interface TimeSlot {
  /** 動画ボードの詳細か（入力欄は一覧の先頭） */
  inDetail: boolean;
  /** 開く前の欄（開いている・書けないときは null） */
  idle: ComposerState | null;
  /** 書けない（過去の版の表示） */
  closed: boolean;
}

export function useTimePlaceholder(view: View): TimeSlot {
  const d = useVideoDetail(view);
  const composer = useUi((s) => s.composer);
  const inDetail = d?.mode === 'draw';
  // biome-ignore lint/correctness/useExhaustiveDependencies: 詳細を離れた・フレーム・素材が替わったときだけ
  useEffect(() => {
    const ref = useUi.getState().composer?.anchor.board;
    if (!ref?.at) return;
    if (inDetail && d && ref.frame.id === d.frame.id && refMedia(ref.frame) === d.media) return;
    closeIfDrained();
  }, [inDetail, d?.frame.id, d?.media]);
  const open = inDetail && !composer && !view.readOnly && view.isLatest;
  return {
    inDetail,
    idle: open && d?.canComment ? { id: 0, anchor: timeAnchor(d.frame, d.n, d.state) } : null,
    closed: !!open && !d?.canComment,
  };
}

export function CommentClosed() {
  return (
    <div className="hint vd-closed" role="note">
      {TIME_TEXT.closed}
    </div>
  );
}
