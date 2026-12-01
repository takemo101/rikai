// カードの、位置の知らせ（F70）：自動で付け替えたとき（moved）の「いまの文」・要確認（review）の近い文の候補（「ここに付ける」）・孤児（orphan）・手動の付け直しの記録（「元に戻す」）。
// **付け替え・要確認・孤児は、保存しない**（表示のたびに求め直す）。保存するのは、利用者が押した「付け直す」だけ（`reanchor`：スレッド・発言は残る）。色だけに頼らず、文字で言う。
// 付け直せるのは、最新版で、トピックが開いているとき（ドックの中のカードは、読むだけ）。ボタンの中にボタンは入れない。
import { Crosshair, Eye, Undo2 } from 'lucide-react';
import type { Thread } from '../../shared/types';
import { useMutations } from '../api/mutations';
import { pageHost } from '../htmlpage/pageAids';
import { anchorFromOffsets } from '../interact/selection';
import { $, trunc } from '../lib/dom';
import { REANCHOR_DONE, REANCHOR_UNDONE } from '../lib/messages';
import type { View } from '../lib/view';
import type { FollowCand, FollowView } from '../store/doc';
import { toast, useUi } from '../store/ui';
import { type FollowKind, percent, REVIEW_REASON } from './follow';
import { previewCandidate } from './followPreview';

interface Props {
  view: View;
  thread: Thread;
  kind: FollowKind | null;
  follow: FollowView | undefined;
  /** 拡大表示のドックの中（読むだけ） */
  dock: boolean;
}

export function FollowNote({ view, thread: t, kind, follow, dock }: Props) {
  const { reanchor, unreanchor } = useMutations();
  const picking = useUi((s) => s.reanchor === t.id);
  const can = view.isLatest && !view.readOnly && !dock;
  const re = t.reanchor;
  if (!kind && !re) return null;
  // 完全な HTML のページ：本文は枠の中（DOM を読めない）。候補を見せる・アンカーにするのは、枠の土台（`htmlpage/pageAids.ts`）に頼む
  const host = view.pages[view.page]?.kind === 'html' ? pageHost() : null;

  const attach = async (c: FollowCand): Promise<void> => {
    const art = $('#article');
    const anchor = host ? host.anchorAt(c.start, c.end) : art ? anchorFromOffsets(art, c.start, c.end) : null;
    if (!anchor) {
      toast('この文には、付け直せません。本文で、文を選んでください', true);
      return;
    }
    await reanchor(
      { topic: view.slug, thread: t.id, version: view.version, anchor },
      { onOk: () => toast(REANCHOR_DONE) },
    );
  };
  const undo = async (): Promise<void> => {
    await unreanchor({ topic: view.slug, thread: t.id }, { onOk: () => toast(REANCHOR_UNDONE) });
  };

  /** 「別の文に付け直す」：本文で、付け直す先を選ぶ状態に入る（選ぶと、入口のバーが「ここに付ける」になる）。選んでいる間は、その案内と「やめる」 */
  const choose = !can ? null : picking ? (
    <div className="fn-pick">
      <span className="fn-msg">付け直す先の文を、本文で選んでください。</span>
      <button type="button" className="ghost small" onClick={() => useUi.getState().cancelReanchor()}>
        やめる
      </button>
    </div>
  ) : (
    <button
      type="button"
      className="ghost small fn-reanchor"
      onClick={() => {
        if (useUi.getState().startReanchor(t.id)) useUi.getState().setActive(t.id);
      }}
    >
      <Crosshair aria-hidden="true" focusable="false" />
      別の文に付け直す
    </button>
  );

  return (
    <div className="follow-wrap" data-follow={kind ?? 'done'}>
      {kind === 'moved' && follow ? (
        <div className="follow-note moved">
          <span className="fn-label">本文では、この文に付いています</span>
          <span className="fn-text">{follow.now}</span>
        </div>
      ) : null}
      {kind === 'review' && follow ? (
        <div className="follow-note review">
          <p className="fn-msg">
            ここですか？ {REVIEW_REASON[follow.reason]}
            {can ? '合っていれば、「ここに付ける」を押してください。' : ''}
          </p>
          <ul className="fn-cands">
            {follow.candidates.map((c) => (
              <li key={`${c.start}-${c.end}`}>
                <span className="fn-text">{trunc(c.text, 120)}</span>
                <span className="fn-score">近さ {percent(c.score)}</span>
                <span className="fn-btns">
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => {
                      const art = $('#article');
                      if (host) host.preview(c.start, c.end);
                      else if (art) previewCandidate(art, c.start, c.end);
                    }}
                  >
                    <Eye aria-hidden="true" focusable="false" />
                    本文で見る
                  </button>
                  {can ? (
                    <button type="button" className="ghost small" onClick={() => void attach(c)}>
                      <Crosshair aria-hidden="true" focusable="false" />
                      ここに付ける
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {choose}
        </div>
      ) : null}
      {kind === 'orphan' ? (
        <div className="follow-note orphan">
          <p className="fn-msg">元の文は、この版では見つかりません。上の引用が、付けたときの文です。</p>
          {choose}
        </div>
      ) : null}
      {re ? (
        <div className="follow-note done">
          <span className="fn-msg">
            v{re.fromVersion} の「{trunc(re.from.quote || re.from.label, 40)}」から、付け直しました。
          </span>
          {can ? (
            <button type="button" className="ghost small" onClick={() => void undo()}>
              <Undo2 aria-hidden="true" focusable="false" />
              付け直しを元に戻す
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
