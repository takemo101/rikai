// 「PowerPoint で保存」（F75。上のバー `#top`。「HTML を保存」の左隣：スライドのあるページでは、「HTML のソースを保存」〔`SaveMarkdown`〕の場所。どちらを出すかは `TopBar.tsx` が決める）：スライドのあるページ（deck）の、いま見ている版を、PowerPoint のファイル（.pptx）にして保存する。
// 押すと、保存のしかたを選ぶ小さなポップオーバー：「文字を編集できる（試験的）」（ハイブリッド：図は 1920×1080 の画像・文字は、行ごとのテキストボックス）・「画像のみ（見た目をそのまま）」（各スライドが 1 枚の画像：文字は編集できない）。どちらも、解説は発表者ノートに入る・コメントは含まない。撮るのは枠（`doc/export/exportPptx.ts`）。**スライドのあるページを見ているときだけ**出す（`useSlides`：枠が出て、一覧が届いている）。
// 並べて比べる画面では出さない（`SaveHtml` と同じ）。押せない間（作っている最中）は `disabled`（理由は `title`）。**狭い窓（≤ 560px）では、上のバーに置かず、「表示」のメニューの中のボタンにする**（`ViewMenu`：「最大表示」と同じ流儀）。
// 進み具合（「3 / 18 枚を作成中…」・やめる）は、`PptxProgress`（画面の隅に浮かぶ：どちらのボタンから始めても、同じ表示）。始め方・成功・失敗は `layout/pptxSave.ts`。
import { Presentation, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { isImeKey } from '../lib/keys';
import type { View } from '../lib/view';
import { usePptxSave } from '../store/pptxSave';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { canSavePptx, PPTX_MODES, startPptxSave } from './pptxSave';

const READY_TITLE =
  'いま見ている版のスライドを、PowerPoint のファイルとして保存します（押すと、「文字を編集できる」か「画像のみ」かを選べます。解説は、発表者ノートに入ります。コメントは含みません）';

/** このページ・版で、ボタンを出すか（`show`）・作っている最中か（`running`）・押したときの動作（`start`）。上のバーのボタンと、狭い窓のメニューのボタンが、同じものを使う */
export function usePptxButton(view: View | null): {
  show: boolean;
  running: boolean;
  title: string;
  /** `text`：文字を編集できる方式（試験的）で保存する */
  start: (text: boolean) => void;
} {
  const comparing = useUi((s) => s.compare !== null);
  const key = view?.key ?? null;
  const show = useSlides((s) => key !== null && s.key === key && s.ready && s.capture !== null && s.items.length > 0);
  const running = usePptxSave((s) => s.run !== null);
  return {
    show: show && !comparing,
    running,
    title: running ? 'PowerPoint のファイルを作成しています' : READY_TITLE,
    start: (text) => {
      if (view && canSavePptx(view)) startPptxSave(view, text);
    },
  };
}

/**
 * 上のバーの「PowerPoint で保存」：押すと、小さなポップオーバー（`ViewMenu` と同じ流儀：非モーダル・窓に固定・Esc で閉じて焦点をボタンへ戻す・外を押す／Tab で外へ出ると閉じる）で、
 * 「文字を編集できる（試験的）」「画像のみ（見た目をそのまま）」を選ぶ。選んだら閉じて、保存を始める。選んだ方式は、覚えない（毎回選ぶ：試作）
 */
export function SavePptx({ view }: { view: View }) {
  const { show, running, title, start } = usePptxButton(view);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();

  // 開いたら、最初の選択肢へ焦点（Tab・矢印で、もう一方へ）
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [open]);
  // 作り始めたら閉じる・ボタンが消えたら閉じる
  useEffect(() => {
    if (running || !show) setOpen(false);
  }, [running, show]);
  // 外を押したら閉じる（焦点は、押した先のまま）
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent): void => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open]);

  if (!show) return null;
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>): void => {
    if (!open || e.key !== 'Escape' || isImeKey(e.nativeEvent)) return; // 変換中の Esc は、変換の取り消し
    e.stopPropagation(); // 画面の、ほかの Esc（選択・入力欄の取り消し）へ、渡さない
    setOpen(false);
    button.current?.focus();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc・Tab で外へ出たときに閉じる、ポップオーバー全体の受け皿（操作の部品は、中のボタン）
    <span
      id="pptx-menu"
      ref={wrap}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && e.relatedTarget instanceof Node && !wrap.current?.contains(e.relatedTarget)) setOpen(false); // Tab で外へ
      }}
    >
      <button
        type="button"
        id="btn-save-pptx"
        ref={button}
        className="iconbtn"
        title={title}
        aria-label="PowerPoint で保存"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-pop`}
        aria-busy={running || undefined}
        disabled={running}
        onClick={() => setOpen((o) => !o)}
      >
        <Presentation aria-hidden="true" focusable="false" />
      </button>
      {open ? (
        <div
          id={`${id}-pop`}
          ref={pop}
          className="viewpop pptxpop"
          role="dialog"
          aria-label="PowerPoint の保存のしかた"
          tabIndex={-1}
        >
          {PPTX_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              id={`pptx-mode-${m.id}`}
              className="pptxopt"
              onClick={() => {
                setOpen(false);
                start(m.text);
              }}
            >
              <strong>{m.label}</strong>
              <span>{m.note}</span>
            </button>
          ))}
        </div>
      ) : null}
    </span>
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
