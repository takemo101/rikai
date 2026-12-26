// 右のカードを押した：時刻のあるコメントの素材（テイク・版）とコマへ移る（区間は先頭・印があれば印のコマ）。
// 別のテイクは `frameState`（保存する）で切り替え、版は画面の中だけ（`setVer`）。固定中・終了・過去の版の表示では、テイクを切り替えられない。
import { refMedia, shownSlot, slotsOf } from '../../../shared/boardMedia';
import type { Thread } from '../../../shared/types';
import type { Mutations } from '../../api/mutations';
import type { View } from '../../lib/view';
import { useBoardSel } from '../../store/boardSel';
import { useDoc } from '../../store/doc';
import { toast } from '../../store/ui';
import { useVideoSel, videoScope } from '../../store/videoSel';
import { picsOf } from '../compareMath';
import { TIME_TEXT } from './commentText';
import { detailNow } from './composerOps';
import { pageStates, stateOf } from './frameStates';

export function gotoComment(view: View, thread: Thread, setState: Mutations['frameState']): void {
  const ref = thread.anchor?.board;
  const at = ref?.at;
  const sel = useBoardSel.getState();
  if (!ref || !at || sel.key !== view.key || !sel.board) return;
  const id = useDoc.getState().model?.boardAt?.get(thread.id)?.frame ?? ref.frame.id;
  const frame = sel.board.frames.find((f) => f.id === id);
  if (!frame) return;
  const before = detailNow(view);
  sel.open(id, 'draw');
  const media = refMedia(ref.frame);
  const state = stateOf(pageStates(view.topic.frames, view.page), id);
  const hit = picsOf(frame, state).find((p) => p.image === media);
  if (hit) {
    // 固定中は、版を切り替えられない
    if (!hit.current && state?.status === 'adopted') {
      toast(TIME_TEXT.locked, true);
      return;
    }
    sel.setVer(id, hit.current ? null : hit.rev);
  } else {
    const slot = slotsOf(frame).find((s) => s.name === media || s.asset?.hist.some((h) => refMedia(h) === media));
    const no =
      !slot?.take || slot.take === shownSlot(frame, state).take
        ? TIME_TEXT.gone
        : state?.status === 'adopted'
          ? TIME_TEXT.locked
          : view.readOnly || !view.isLatest
            ? TIME_TEXT.noSwitch
            : null;
    if (no || !slot?.take) {
      toast(no ?? TIME_TEXT.gone, true);
      return;
    }
    void setState({
      topic: view.slug,
      page: view.page,
      version: view.version,
      frame: id,
      status: state?.status ?? 'review',
      take: slot.take,
    });
    sel.setVer(id, slot.name === media ? null : (slot.asset?.hist.find((h) => refMedia(h) === media)?.rev ?? null));
  }
  const to = at.mark ?? at.from;
  const video = useVideoSel.getState();
  if (before?.mode === 'draw' && before.frame.id === id && before.media === media) video.jump(id, to);
  else {
    // 素材が替わる：いまの再生は動かさず、次に作る再生が、このコマから始める
    video.pause();
    useVideoSel.setState({ scope: videoScope(`${view.slug}/${view.page}`, id), frame: to });
  }
}
