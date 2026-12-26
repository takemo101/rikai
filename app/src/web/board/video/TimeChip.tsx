// 入力欄の「時刻の札」（F83）：区間がなければ現在のコマ（`00:02:12・コマ 60`）・区間があれば `00:02:00 – 00:03:00（1.0 秒）` と ×。
// 開く前（`idle`）は、現在のコマに追従する。開いたあとは固定で、表示のコマが違えば「いまのコマに付け直す」。札は自動で決まり、人が選ぶ操作はない。
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { refMedia, timecode } from '../../../shared/boardMedia';
import type { View } from '../../lib/view';
import { useBoardSel } from '../../store/boardSel';
import type { ComposerState } from '../../store/ui';
import { useVideoSel, videoScope } from '../../store/videoSel';
import { shownFrameText, TIME_TEXT, takePrefix, timeText, wholeText } from './commentText';
import { clearRange, openTimeComposer, useVideoDetail, type VideoDetail } from './composerOps';
import { fpsOf } from './timeAnchor';

/** いまの表示のコマ（`frameId` の再生でなければ 0） */
const useShownFrame = (view: View, frameId: string): number =>
  useVideoSel((s) => (s.scope === videoScope(`${view.slug}/${view.page}`, frameId) ? s.frame : 0));

/** 開く前の札：現在のコマに追従する（動画）・静止画 */
function IdleText({ view, d }: { view: View; d: VideoDetail }) {
  const frame = useShownFrame(view, d.frame.id);
  if (!d.video) return TIME_TEXT.still;
  return d.fps ? `${timecode(frame, d.fps)}・コマ ${frame}` : TIME_TEXT.noMedia;
}

/** 開いたあとの、点の時刻の右：表示が違えば、付け直しの案内 */
function Rebind({ view, d, from, same }: { view: View; d: VideoDetail; from: number; same: boolean }) {
  const frame = useShownFrame(view, d.frame.id);
  if (same && frame === from) return null;
  return (
    <>
      <small>{same ? shownFrameText(frame) : TIME_TEXT.other}</small>
      <button type="button" className="link" data-act="rebind" onClick={() => openTimeComposer(view)}>
        {TIME_TEXT.rebind}
      </button>
    </>
  );
}

export function TimeChip({ view, composer, idle }: { view: View; composer: ComposerState; idle: boolean }) {
  const d = useVideoDetail(view);
  const ref = composer.anchor.board;
  const target = useBoardSel((s) => (s.key === view.key ? s.board?.frames.find((f) => f.id === ref?.frame.id) : null));
  if (!ref) return null;
  const media = refMedia(ref.frame);
  const at = ref.at;
  const same = !!d && d.frame.id === ref.frame.id && d.media === media;
  const marked = !!ref.marks?.length;
  // 対象が、表示中のフレーム・テイクと違えば、どこのものかを添える
  let where = '';
  if (d && d.frame.id !== ref.frame.id) where = `フレーム ${ref.frame.n ?? '?'}・`;
  else if (d && !same && ref.frame.take) where = `${takePrefix(ref.frame.take)}・`;
  let body: ReactNode;
  if (idle) body = d ? <IdleText view={view} d={d} /> : null;
  else if (at?.to !== undefined)
    body = (
      <>
        <span>{timeText(at, fpsOf(target ?? undefined, media))}</span>
        <button
          type="button"
          className="link vd-x"
          data-act="clear-range"
          aria-label={TIME_TEXT.clearRange}
          title={TIME_TEXT.clearRange}
          onClick={() => clearRange()}
        >
          <X aria-hidden="true" focusable="false" />
        </button>
      </>
    );
  else if (at)
    body = (
      <>
        <span>{timeText(at, fpsOf(target ?? undefined, media))}</span>
        {!marked && d?.canComment && d.video ? <Rebind view={view} d={d} from={at.from} same={same} /> : null}
      </>
    );
  else if (ref.frame.video !== undefined)
    body = (
      <>
        <span>{wholeText(ref.frame.n ?? d?.n ?? 0)}</span>
        <small>{TIME_TEXT.timeless}</small>
        {d?.canComment && d.video ? (
          <button type="button" className="link" data-act="unset-whole" onClick={() => openTimeComposer(view)}>
            {TIME_TEXT.unsetWhole}
          </button>
        ) : null}
      </>
    );
  else body = TIME_TEXT.still;
  return (
    <div className="vd-chip" data-time-chip="">
      {where}
      {body}
    </div>
  );
}
