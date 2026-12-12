// 最大表示（F74）の、右上の小さな帯（`.max-bar`）：一覧・コメント（未解決の数つき）・（HTML ページ：要素を選ぶ）・（スライドのあるページ：解説）・印・全画面・通常へ。
// 「印」は `toggleMarks`（F56・保存する値：`ui.marks`）・「通常へ」は `exitMax`。全画面は、ボタンだけ（`document.documentElement.requestFullscreen()`：ユーザー操作の中で）：**失敗は、握りつぶさず、トースト**。
// 全画面の状態は、ストアに持たない（`document.fullscreenElement` が真実：`fullscreenchange` を購読する）。**ブラウザの Esc が全画面を抜けても、最大表示は残る**（このファイルは、`fullscreenchange` で、最大表示を解かない）。
// 最大表示が終わる（どの経路でも：通常へ・比べる画面を開く）と、全画面も終える（アンマウント時）。
// 「要素を選ぶ」：最大表示では、`.pagebar`（幅・外観・要素を選ぶ）を隠すので、HTML ページの要素のコメントの入口は、ここ。選択モードの案内（Esc で中止）も、ここに出す。
import { Crosshair, FileText, Maximize, MessageSquare, Minimize2, PanelLeft } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { type AppFrame, framesIn } from '../htmlapp/frameRegistry';
import { FULLSCREEN_EXIT_FAILED, FULLSCREEN_FAILED } from '../lib/messages';
import { isHtmlPage, type View } from '../lib/view';
import { MarksToggle } from '../panel/MarksToggle';
import { useSlides } from '../store/slides';
import { toast, useUi } from '../store/ui';
import { NO_NOTE_TEXT, NOTES_BODY_ID } from './SlideNotes';

const subscribeFullscreen = (onChange: () => void): (() => void) => {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
};
const isFullscreen = (): boolean => document.fullscreenElement !== null && document.fullscreenElement !== undefined;

async function toggleFullscreen(): Promise<void> {
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast(FULLSCREEN_FAILED, true);
  }
}

export function MaxBar({ view }: { view: View | null }) {
  const drawer = useUi((s) => s.drawer);
  const fullscreen = useSyncExternalStore(subscribeFullscreen, isFullscreen, () => false);
  const unresolved = view ? view.topic.threads.filter((t) => t.page === view.page && !t.resolved).length : 0;

  // 最大表示が終わったら、全画面も終える（通常へのボタン・比べる画面を開くなど、どの経路でも）
  useEffect(
    () => () => {
      if (isFullscreen()) document.exitFullscreen().catch(() => toast(FULLSCREEN_EXIT_FAILED, true));
    },
    [],
  );

  return (
    <div className={`max-bar${drawer === 'panel' ? ' shift' : ''}`} role="toolbar" aria-label="最大表示の操作">
      <button
        type="button"
        className="max-btn"
        aria-expanded={drawer === 'side'}
        aria-controls="side"
        title="左の一覧（トピック・ページ・見出し）を、本文の上に重ねて開きます"
        onClick={() => useUi.getState().toggleDrawer('side')}
      >
        <PanelLeft aria-hidden="true" focusable="false" />
        <span className="max-btn-t">一覧</span>
      </button>
      <button
        type="button"
        className="max-btn"
        aria-expanded={drawer === 'panel'}
        aria-controls="threads"
        aria-label={`コメント欄（未解決 ${unresolved} 件）`}
        title="右のコメント欄を、本文の上に重ねて開きます"
        onClick={() => useUi.getState().toggleDrawer('panel')}
      >
        <MessageSquare aria-hidden="true" focusable="false" />
        <span className="max-btn-t">コメント</span>
        {unresolved > 0 ? <span className="max-n">{unresolved}</span> : null}
      </button>
      {view && isHtmlPage(view) && !view.readOnly ? <PickButton key={view.key} /> : null}
      <NotesButton />
      <MarksToggle className="max-marks" />
      <button
        type="button"
        className="max-btn"
        aria-pressed={fullscreen}
        title="ブラウザの全画面にします（Esc で、全画面だけを抜けます。最大表示は残ります）"
        onClick={() => void toggleFullscreen()}
      >
        <Maximize aria-hidden="true" focusable="false" />
        <span className="max-btn-t">全画面</span>
      </button>
      <span className="turn-sr" role="status" aria-live="polite">
        {fullscreen ? '全画面にしました' : ''}
      </span>
      <button
        type="button"
        className="max-btn"
        title="最大表示をやめて、通常の表示へ戻ります"
        onClick={() => useUi.getState().exitMax()}
      >
        <Minimize2 aria-hidden="true" focusable="false" />
        <span className="max-btn-t">通常へ</span>
      </button>
    </div>
  );
}

/** HTML ページの「要素を選ぶ」（枠の選択モード）。枠は、ボタンを押すとき探す（最大表示に入る前から、本文にある） */
function PickButton() {
  const [frame, setFrame] = useState<AppFrame | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!frame) return;
    setPicking(frame.get().picking);
    return frame.subscribe(() => setPicking(frame.get().picking));
  }, [frame]);

  const onClick = (): void => {
    const f = framesIn(document.getElementById('article') ?? document)[0];
    if (!f) return;
    setFrame(f);
    if (f.get().picking) {
      f.cancelPick();
      return;
    }
    // 本文の「範囲を選ぶ」と「要素を選ぶ」は、同時に ON にしない（`htmlapp/AppToolbar.tsx` と同じ）
    if (useUi.getState().regMode === 'selecting') useUi.getState().setRegMode('idle');
    f.startPick();
  };

  return (
    <>
      <button
        type="button"
        className="max-btn"
        data-pick
        aria-pressed={picking}
        title="枠の中の要素を選んで、コメントします"
        onClick={onClick}
      >
        <Crosshair aria-hidden="true" focusable="false" />
        <span className="max-btn-t">要素を選ぶ</span>
      </button>
      <span className="max-pick-note" role="status" aria-live="polite">
        {picking ? '枠の中で、要素を押してください（Esc で中止）' : ''}
      </span>
    </>
  );
}

/** スライド表示の「解説」：下のシート（`layout/SlideNotes.tsx`）を開く・閉じる（`stage.notes`：Esc でも閉じる）。スライドのあるページ（どこかに解説がある）だけ。シートは、解説のないスライドでも、同じ高さで開いたまま（「解説がありません」を出す）：ボタンは、いつも押せる */
function NotesButton() {
  const deck = useSlides((s) => s.active && s.ready && s.items.some((i) => i.note !== ''));
  const has = useSlides((s) => (s.items[s.cur]?.note ?? '') !== '');
  const notes = useUi((s) => s.notes);
  if (!deck) return null;
  return (
    <button
      type="button"
      className="max-btn"
      aria-expanded={notes}
      aria-controls={notes ? NOTES_BODY_ID : undefined}
      title={
        has
          ? 'このスライドの解説（AI の補足）を、舞台の下に開きます'
          : `${NO_NOTE_TEXT}（解説のあるスライドで読めます）`
      }
      onClick={() => useUi.getState().setNotes(!notes)}
    >
      <FileText aria-hidden="true" focusable="false" />
      <span className="max-btn-t">解説</span>
    </button>
  );
}
