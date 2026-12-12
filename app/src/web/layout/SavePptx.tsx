// 「PowerPoint で保存」（F75。上のバー `#top`。「HTML を保存」の左隣：スライドのあるページでは、「HTML のソースを保存」〔`SaveMarkdown`〕の場所。どちらを出すかは `TopBar.tsx` が決める）：スライドのあるページ（deck）の、いま見ている版を、PowerPoint のファイル（.pptx）にして保存する。
// **図・枠・色・画像は 1920×1080 の画像（文字は透明にして撮る）・文字は、行ごとのテキストボックス**（編集できる）。解説は発表者ノートに入る・コメントは含まない。撮るのは枠（`doc/export/exportPptx.ts`）。**スライドのあるページを見ているときだけ**出す（`useSlides`：枠が出て、一覧が届いている）。
// 並べて比べる画面では出さない（`SaveHtml` と同じ）。押せない間（作っている最中）は `disabled`（理由は `title`）。**狭い窓（≤ 560px）では、上のバーに置かず、「表示」のメニューの中のボタンにする**（`ViewMenu`：「最大表示」と同じ流儀）。
// 進み具合（「3 / 18 枚を作成中…」・やめる）は、`PptxProgress`（画面の隅に浮かぶ：どちらのボタンから始めても、同じ表示）。始め方・成功・失敗は `layout/pptxSave.ts`。
import { Presentation, X } from 'lucide-react';
import type { View } from '../lib/view';
import { usePptxSave } from '../store/pptxSave';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { canSavePptx, startPptxSave } from './pptxSave';

const READY_TITLE =
  'いま見ている版のスライドを、PowerPoint のファイルとして保存します（文字は編集できます（図は画像です）。書体が入っていない環境では、位置や折り返しがずれることがあります。解説は、発表者ノートに入ります。コメントは含みません）';

/** このページ・版で、ボタンを出すか（`show`）・作っている最中か（`running`）・押したときの動作（`start`）。上のバーのボタンと、狭い窓のメニューのボタンが、同じものを使う */
export function usePptxButton(view: View | null): {
  show: boolean;
  running: boolean;
  title: string;
  start: () => void;
} {
  const comparing = useUi((s) => s.compare !== null);
  const key = view?.key ?? null;
  const show = useSlides((s) => key !== null && s.key === key && s.ready && s.capture !== null && s.items.length > 0);
  const running = usePptxSave((s) => s.run !== null);
  return {
    show: show && !comparing,
    running,
    title: running ? 'PowerPoint のファイルを作成しています' : READY_TITLE,
    start: () => {
      if (view && canSavePptx(view)) startPptxSave(view);
    },
  };
}

export function SavePptx({ view }: { view: View }) {
  const { show, running, title, start } = usePptxButton(view);
  if (!show) return null;
  return (
    <button
      type="button"
      id="btn-save-pptx"
      className="iconbtn"
      title={title}
      aria-label="PowerPoint で保存"
      aria-busy={running || undefined}
      disabled={running}
      onClick={start}
    >
      <Presentation aria-hidden="true" focusable="false" />
    </button>
  );
}

/**
 * 作っている最中の進み具合：画面の隅（上のバーのすぐ下・右）。`role="status"`：出たときに、読み上げる（固定の文）。**数の変化は、読み上げない**（`aria-hidden`：変わる件数を、ライブ領域に入れない）。
 * 「やめる」：撮っている最中の 1 枚も、すぐ解いて、止める（ファイルは作らない）。最大表示でも見える（上のバーは畳まれても、実行は続く）
 */
export function PptxProgress() {
  const run = usePptxSave((s) => s.run);
  if (!run) return null;
  return (
    <div id="pptx-progress" role="status">
      <span className="turn-sr">PowerPoint のファイルを作成しています</span>
      <span className="pp-count" aria-hidden="true">
        {run.current} / {run.total} 枚を作成中…
      </span>
      <button
        type="button"
        className="ghost small pp-cancel"
        aria-label="PowerPoint の作成をやめる"
        title="作成をやめます（ファイルは作りません）"
        onClick={run.cancel}
      >
        <X aria-hidden="true" focusable="false" />
        やめる
      </button>
    </div>
  );
}
