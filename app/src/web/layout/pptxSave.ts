// 「PowerPoint で保存」（F75）を、始める（React の外：ボタンは 2 か所〔上のバー・狭い窓の「表示」のメニュー〕にあり、どちらも、ここを呼ぶ）。
// **いま見ているスライドのあるページ**（`useSlides`：枠が出ていて、スライドの一覧が届いている・その版のもの）の、いまの版のスライドを、1 枚ずつ撮らせて（`doc/export/exportPptx.ts`）、ダウンロードさせる。
// 同時に 1 つ（進み具合の置き場 `store/pptxSave.ts` に実行があれば、始めない）。失敗は、エラーのトースト（番号と題つき：成功に見せない）・中止は、普通のトースト・成功は、大きさと枚数をトーストで知らせる。
import { SLIDES_MAX } from '../../shared/slides';
import { ExportError, formatSize } from '../doc/export/exportPage';
import { ExportCancelled, exportPptx } from '../doc/export/exportPptx';
import { saveBlob } from '../lib/download';
import { PPTX_NOT_READY, PPTX_SAVE_FAILED } from '../lib/messages';
import type { View } from '../lib/view';
import { usePptxSave } from '../store/pptxSave';
import { useSlides } from '../store/slides';
import { toast } from '../store/ui';

/** この版は、いま、PowerPoint で保存できる状態か（枠が出ていて、スライドの一覧が届き、撮る口がある）。比べる画面は、呼ぶ側が除く */
export const canSavePptx = (view: Pick<View, 'key'>): boolean => {
  const s = useSlides.getState();
  return s.key === view.key && s.ready && s.capture !== null && s.items.length > 0;
};

/** 保存のしかた（押すと出る選択）：`text`＝文字を編集できる（ハイブリッド：試験的。図は画像・文字はテキストボックス）・画像のみ（見た目をそのまま：各スライドが 1 枚の画像）。上のバーのポップオーバーと、狭い窓の「表示」のメニューが、同じ表を使う */
export const PPTX_MODES = [
  {
    id: 'text',
    text: true,
    label: '文字を編集できる（試験的）',
    note: '図は画像、文字は編集できます。書体が入っていない環境では、位置や折り返しがずれることがあります',
  },
  {
    id: 'image',
    text: false,
    label: '画像のみ（見た目をそのまま）',
    note: '各スライドは画像です。文字は編集できません。見た目は、そのまま保たれます',
  },
] as const;

/** 保存を始める。`text`：文字を編集できる方式（既定：画像のみ）。始められなければ（すでに作っている・枠がない）、何もしないか、理由をトーストで言う */
export function startPptxSave(view: View, text = false): void {
  const store = usePptxSave.getState();
  if (store.run) return;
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
    { text, signal: ac.signal, onProgress: (current, total) => usePptxSave.getState().progress(current, total) },
  )
    .then(({ blob, name, slides, notes, lines }) => {
      saveBlob(name, blob);
      toast(
        `PowerPoint を保存しました（${slides} 枚・${formatSize(blob.size)}${text ? `・文字 ${lines} 行を編集できます` : ''}${notes ? `・発表者ノート ${notes} 枚` : ''}）`,
      );
    })
    .catch((e: unknown) => {
      if (e instanceof ExportCancelled) toast('PowerPoint の保存を、やめました');
      else toast(e instanceof ExportError ? e.message : PPTX_SAVE_FAILED, true);
    })
    .finally(() => usePptxSave.getState().end());
}
