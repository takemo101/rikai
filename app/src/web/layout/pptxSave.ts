// 「PowerPoint で保存」（F75）を、始める（React の外：ボタンは 2 か所〔上のバー・狭い窓の「表示」のメニュー〕にあり、どちらも、ここを呼ぶ）。
// **いま見ているスライドのあるページ**（`useSlides`：枠が出ていて、スライドの一覧が届いている・その版のもの）の、いまの版のスライドを、1 枚ずつ撮らせて（`doc/export/exportPptx.ts`）、ダウンロードさせる。
// 同時に 1 つ（進み具合の置き場 `store/pptxSave.ts` に実行があれば、始めない）。失敗は、エラーのトースト（番号と題つき：成功に見せない）・中止は、普通のトースト・成功は、大きさと枚数をトーストで知らせる。
import { SLIDES_MAX } from '../../shared/slides';
import { exportFailureMessage, formatSize } from '../doc/export/exportCommon';
import { ExportCancelled, exportPptx } from '../doc/export/exportPptx';
import { saveBlob } from '../lib/download';
import { FLOW_NO_OTHER_EXPORT, PPTX_CANCELLED, PPTX_NOT_READY, PPTX_SAVE_FAILED, pptxSaved } from '../lib/messages';
import { isFlowPage, type View } from '../lib/view';
import { usePptxSave } from '../store/pptxSave';
import { useSlides } from '../store/slides';
import { toast } from '../store/ui';

/** この版は、いま、PowerPoint で保存できる状態か（枠が出ていて、スライドの一覧が届き、撮る口がある）。比べる画面は、呼ぶ側が除く */
export const canSavePptx = (view: Pick<View, 'key'>): boolean => {
  const s = useSlides.getState();
  return s.key === view.key && s.ready && s.capture !== null && s.items.length > 0;
};

/** 保存を始める（図は画像・文字はテキストボックス）。始められなければ（すでに作っている・枠がない）、何もしないか、理由をトーストで言う */
export function startPptxSave(view: View): void {
  const store = usePptxSave.getState();
  if (store.run) return;
  if (isFlowPage(view)) {
    toast(FLOW_NO_OTHER_EXPORT, true); // フロー（F77）は、スライドではない：ボタンは出さない。始められたときの案内
    return;
  }
  const s = useSlides.getState();
  if (!canSavePptx(view) || !s.capture) {
    toast(PPTX_NOT_READY, true);
    return;
  }
  // 撮り始めた時点の一覧を、使う（途中で資料が更新されたら、`slideThumbs` が `changed` で止める）
  const items = s.items.slice(0, SLIDES_MAX);
  const bodies = s.bodies;
  const capture = s.capture;
  const ac = new AbortController();
  store.begin(items.length, () => ac.abort());
  void exportPptx(
    view,
    { items, bodies, capture },
    { signal: ac.signal, onProgress: (current, total) => usePptxSave.getState().progress(current, total) },
  )
    .then(({ blob, name, slides, notes, lines }) => {
      saveBlob(name, blob);
      toast(pptxSaved(slides, formatSize(blob.size), lines, notes));
    })
    .catch((e: unknown) => {
      if (e instanceof ExportCancelled) toast(PPTX_CANCELLED);
      else toast(exportFailureMessage(e, PPTX_SAVE_FAILED), true);
    })
    .finally(() => usePptxSave.getState().end());
}
