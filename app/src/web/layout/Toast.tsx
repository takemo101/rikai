// 画面の下のトースト（`#toast`）。通常は 2.8 秒・エラーは 6 秒・「元に戻す」つきは 5 秒（`UNDO_WINDOW_MS`）で消える。出し直すと、消す時刻も、取り直す。
// 押せない（CSS：pointer-events: none）。ただし、「元に戻す」ボタンを持つときだけ押せる（`.undo`）。位置は 1 か所（下の中央。右下の「範囲を選ぶ」より上）。
// 読み上げ：トーストが出る前から、画面にある入れ物（`#toast-region`）が、読み上げの窓口：通常は `aria-live="polite"`（`status` の扱い）。エラーは、`#toast` 自身が `role="alert"`（すぐ読み上げる）：
// 入れ物は、そのとき `aria-live="off"`（同じ文を、2 度、読み上げない）。見えるトースト（`display: none` と、表示の切り替え）だけに `role` を付けても、出る前に窓口がなく、読み上げられないことがある。
// 「元に戻す」（F60）：削除で、削除ボタンが消えると、フォーカスが失われる。削除ボタンにフォーカスがあったときだけ（`undo.focus`）、「元に戻す」にフォーカスを移す
// （キーボードの利用者が、画面の端まで Tab で探さなくてよい。ほかの所にフォーカスがあれば、奪わない）。
import { CircleAlert, Info, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { UNDO_WINDOW_MS } from '../../shared/undo';
import { useMutations } from '../api/mutations';
import { UNDO_DONE, UNDO_LABEL } from '../lib/messages';
import { toast as showToast, type ToastUndo, useUi } from '../store/ui';

function UndoButton({ id, undo }: { id: number; undo: ToastUndo }) {
  const { restore } = useMutations();
  const ref = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);

  const focus = undo.focus;
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);

  const onClick = async (): Promise<void> => {
    setBusy(true);
    const r = await restore({ topic: undo.topic, undo: undo.undo });
    if (!r) return; // 失敗：理由のトースト（エラー）に、置き換わっている
    useUi.getState().clearToast(id);
    showToast(UNDO_DONE);
  };
  return (
    <button ref={ref} type="button" className="toast-act" disabled={busy} onClick={() => void onClick()}>
      <Undo2 aria-hidden="true" focusable="false" />
      {UNDO_LABEL}
    </button>
  );
}

export function Toast() {
  const toast = useUi((s) => s.toast);
  const id = toast?.id;
  const err = toast?.err;
  const hasUndo = !!toast?.undo;

  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => useUi.getState().clearToast(id), err ? 6000 : hasUndo ? UNDO_WINDOW_MS : 2800);
    return () => clearTimeout(timer);
  }, [id, err, hasUndo]);

  return (
    <div id="toast-region" aria-live={err ? 'off' : 'polite'} aria-atomic="true">
      <div
        id="toast"
        className={[err && 'err', hasUndo && 'undo'].filter(Boolean).join(' ')}
        role={err ? 'alert' : undefined}
        hidden={!toast}
      >
        {toast ? (
          err ? (
            <CircleAlert aria-hidden="true" focusable="false" />
          ) : (
            <Info aria-hidden="true" focusable="false" />
          )
        ) : null}
        {toast?.msg}
        {toast?.undo ? <UndoButton key={toast.id} id={toast.id} undo={toast.undo} /> : null}
      </div>
    </div>
  );
}
