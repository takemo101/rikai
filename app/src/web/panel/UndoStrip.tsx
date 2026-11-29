// 削除の「元に戻す」の帯（F60）：削除した発言（スレッドごと消えたときは、スレッド）が、あった場所に出る、細い帯「削除しました［元に戻す］」。
// 削除ボタンのすぐ近くに「元に戻す」があるので、マウスもキーボードも、動かなくてよい。帯の高さは、消したものの高さ（`strip.height`）：上下のカードは動かず、戻すと、同じ場所に戻る。
// 残り時間は、帯の下の細い線が縮んで見せる（`.us-timer`：`UNDO_WINDOW_MS`）。消す・時間切れ・送信後・終了は、App の `useUndoStripGuard`。
// フォーカス：削除ボタンにフォーカスがあったときだけ（`strip.focus`）、「元に戻す」へ移す（ほかの所にフォーカスがあれば、奪わない）。戻したあとは、戻したカードの「削除」へ移す。
// 読み上げ：帯は、あとから出る部品なので、窓口は、画面にいつもある `#toast-region`（削除のトースト。見えない）。
import { Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { UNDO_WINDOW_MS } from '../../shared/undo';
import { useMutations } from '../api/mutations';
import { UNDO_DONE, UNDO_LABEL, UNDO_REPLACED, UNDO_STRIP_TEXT } from '../lib/messages';
import { type UndoStrip as Strip, toast as showToast, useUi } from '../store/ui';

/**
 * この面（右のパネル・ドック）に出す帯。削除ボタンがドックにあったときは、ドックが開いている間だけドックに（`where`）。ドックが閉じたら、パネルに
 * （拡大表示が開いている間、後ろのパネルは `inert`：そこの帯は、操作できない）
 */
export function useStripFor(surface: 'panel' | 'dock'): Strip | null {
  return useUi((s) => {
    const u = s.undoStrip;
    if (!u) return null;
    const at = u.where === 'dock' && s.lightbox?.focus ? 'dock' : 'panel';
    return at === surface ? u : null;
  });
}

/** カード（またはカードを包む行）の、次にあるカードのスレッド ID。なければ null（末尾）。入力欄・案内は、飛ばす */
export function nextCardTid(card: HTMLElement): string | null {
  const host = card.parentElement?.classList.contains('rowopen') ? card.parentElement : card;
  for (let el = host.nextElementSibling; el; el = el.nextElementSibling) {
    const tid = (el as HTMLElement).dataset.tid ?? el.querySelector<HTMLElement>('.thread[data-tid]')?.dataset.tid;
    if (tid) return tid;
  }
  return null;
}

/** 戻したスレッドのカードの「削除」へ、フォーカスを移す（カードは、取り直しのあとに届くので、少し待つ。拡大表示のドックが開いていれば、そのカード）。同じカードに、未送信の発言が複数あるときは、いちばん下（足した返信） */
function focusRestored(thread: string): void {
  const scope = document.querySelector('#lightbox .fv-dock') ?? document.querySelector('#threads');
  const until = performance.now() + 1500;
  const tick = (): void => {
    const btns = scope?.querySelectorAll<HTMLElement>(
      `.thread[data-tid="${CSS.escape(thread)}"] button[aria-label="削除"]`,
    );
    const last = btns?.item(btns.length - 1);
    if (last) last.focus();
    else if (performance.now() < until) requestAnimationFrame(tick);
  };
  tick();
}

/** `inCard`：発言だけが消えた（カードの中の帯）。スレッドごと消えたときは、カードの一覧の中の帯 */
export function UndoStrip({ strip, inCard = false }: { strip: Strip; inCard?: boolean }) {
  const { restore } = useMutations();
  const ref = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  // 残り時間の線の続き（描き直されて、別の場所に出ても、削除してからの時間を、引き継ぐ）。React が、描き直すたびに値を替えると、動いている線が、ずれる：出たときに、1 度だけ決める
  const [elapsed] = useState(() => Math.min(UNDO_WINDOW_MS, Date.now() - strip.at));

  const { focus, id } = strip;
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);

  const onClick = async (): Promise<void> => {
    const hadFocus = document.activeElement === ref.current; // 押している間に、ボタンが無効になる：先に控える
    setBusy(true);
    const r = await restore({ topic: strip.topic, undo: strip.undo });
    useUi.getState().clearUndo(id); // 失敗（理由は、エラーのトーストが言う）でも、サーバーが断ったものを、帯に残さない
    if (!r) return;
    showToast(UNDO_DONE);
    if (hadFocus) focusRestored(r.thread);
  };

  return (
    <div
      className={`undo-strip${inCard ? ' in-card' : ''}`}
      data-undo-strip=""
      style={{ minHeight: strip.height > 0 ? `${strip.height}px` : undefined }}
    >
      <span className="us-text">{UNDO_STRIP_TEXT}</span>
      <button ref={ref} type="button" className="ghost small" disabled={busy} onClick={() => void onClick()}>
        <Undo2 aria-hidden="true" focusable="false" />
        {UNDO_LABEL}
      </button>
      {strip.replaced ? <span className="us-note">{UNDO_REPLACED}</span> : null}
      <span
        className="us-timer"
        aria-hidden="true"
        style={{ animationDuration: `${UNDO_WINDOW_MS}ms`, animationDelay: `-${elapsed}ms` }}
      />
    </div>
  );
}
