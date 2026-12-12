// スライド表示（F73）の解説欄（舞台の下）：現在のスライドの `aside.notes` の文字（AI の補足：理解のため。発表の原稿ではない）。**文字だけ**：React の子として出す（`textContent` と同じ：HTML・Markdown を解釈しない：N3）。
// 枠が送る `note` は、検査済み・見える形（`parseSlides`）で、2000 字まで。**橋が、空白を 1 つの空白に詰めた 1 行**で送るので、段落・箇条書きは、元から届かない：読みやすさのために、`。` の後ろで、1 文ずつの段落に分ける（`splitSentences`：文字は、増やさない・削らない）。
// スライドの中には出さない（`aside.notes` は、スライド表示で `display: none`）。
// **高さは固定**（スライドを移っても変わらない：舞台が揺れない）：本文の領域に対する割合（`ui.notesH`）× 領域の高さ（`lib/notesHeight.ts`・`htmlpage/deckLayout.ts` が測る）。長くて収まらない解説は、本文（`.sn-body`）の中でスクロール（スライドを移ると、先頭に戻る：`key`）。
//   **解説のないスライド**：欄は、同じ高さのまま、「このスライドには、解説がありません」を出す。**デッキのどのスライドにも解説がない**ときだけ、欄ごと出さない（`slides[].note` から判定）。
//   欄の上端に、高さを変える仕切り（`NotesResizer.tsx`）。
// 領域：見出し行（「解説（AI の補足）」と「n 枚目」：ボタン。`aria-expanded`）と、本文。
// 畳む／広げる：**通常の表示**は `slideView.notesOpen`（スライドを移っても保つ・保存しない。まだ選んでいなければ、窓の高さで決める：`deck` の `notesFit` が偽なら、畳んで始める）。畳むと、高さは見出し行だけ（舞台が広がる）：広げると、設定した高さに戻る。
//   **最大表示**（F74）は、舞台を最大にするので、いつもは出さない：小さな帯の「解説」（`MaxBar.tsx`）で開くシートで、状態は `stage.notes`（Esc で閉じる：`lib/escape.ts`）。高さは、通常と同じ値（仕切りもある）。
import { ChevronDown } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { type DeckBox, type DeckMetrics, measureDeck, notesFit, observeDeck } from '../htmlpage/deckLayout';
import { notesBounds, notesPx } from '../lib/notesHeight';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { NotesResizer } from './NotesResizer';

/** 解説の本文の `id`（見出し行のボタンの `aria-controls`・小さな帯の「解説」の `aria-controls`） */
export const NOTES_BODY_ID = 'slide-notes-body';

/** `。`（と、すぐ後ろの閉じ括弧）の後ろで、文を分ける。空白は、分けた所で捨てる（橋が詰めた 1 つの空白）。`。` のない文は、1 つのまま */
export function splitSentences(note: string): string[] {
  return note
    .split(/(?<=。[」』）)】]*)(?![」』）)】])/u)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/** 解説のないスライドの、本文の代わりの文（`MaxBar.tsx` の、帯のボタンの説明も、同じ文） */
export const NO_NOTE_TEXT = 'このスライドには、解説がありません';

interface Props {
  /** 本文の領域の寸法を測るための要素（`htmlpage/PageFrame.tsx` が渡す）。なければ（測れない環境・試験）、高さを決めず、仕切りも出さない・通常の表示では、広げて始める */
  deck?: DeckBox;
}

/** 本文の領域の寸法（`total`・`other`）を、変わるたびに測り直す（描く前）。測れなければ null */
function useDeckMetrics(deck: DeckBox | undefined): DeckMetrics | null {
  const [m, setM] = useState<DeckMetrics | null>(null);
  useLayoutEffect(() => {
    if (!deck) return;
    const update = (): void => {
      const next = measureDeck(deck);
      setM((prev) => (prev && next && prev.total === next.total && prev.other === next.other ? prev : next));
    };
    update();
    return observeDeck(deck, update);
  }, [deck]);
  return m;
}

export function SlideNotes({ deck }: Props) {
  const note = useSlides((s) => s.items[s.cur]?.note ?? '');
  const any = useSlides((s) => s.items.some((i) => i.note !== ''));
  const cur = useSlides((s) => s.cur);
  const ready = useSlides((s) => s.ready && s.items.length > 0);
  const max = useUi((s) => s.max);
  const sheet = useUi((s) => s.notes);
  const chosen = useUi((s) => s.notesOpen);
  const ratio = useUi((s) => s.ui.notesH);
  const [auto, setAuto] = useState<boolean | null>(null);
  const metrics = useDeckMetrics(deck);

  // 窓の高さで決める（選んでいないとき・スライドが届いたとき・1 回だけ）：描く前に決まる
  useLayoutEffect(() => {
    if (ready && any && auto === null && chosen === null)
      setAuto(deck ? notesFit(deck, useUi.getState().ui.notesH) : true);
  }, [ready, any, auto, chosen, deck]);

  // どのスライドにも解説がなければ、欄ごと出さない（常に一定：舞台は揺れない）
  if (!ready || !any || (max && !sheet)) return null;
  const open = max ? sheet : (chosen ?? auto ?? false);
  const toggle = (): void => {
    const ui = useUi.getState();
    if (max) ui.setNotes(!open);
    else ui.setNotesOpen(!open);
  };
  // 高さ：広げているときだけ固定（畳むと、見出し行だけ）。測れなければ、決めない
  const bounds = metrics ? notesBounds(metrics.total, metrics.other) : null;
  const px = open && metrics ? notesPx(ratio, metrics.total, metrics.other) : null;
  return (
    <section
      className="slide-notes"
      aria-label="このスライドの解説（AI の補足）"
      style={px === null ? undefined : { height: px }}
    >
      {px !== null && bounds && metrics ? (
        <NotesResizer px={px} min={bounds.min} max={bounds.max} total={metrics.total} />
      ) : null}
      <h2 className="sn-h">
        <button
          type="button"
          className="sn-toggle"
          aria-expanded={open}
          aria-controls={open ? NOTES_BODY_ID : undefined}
          onClick={toggle}
        >
          <ChevronDown className="sn-chev" aria-hidden="true" focusable="false" />
          <span className="sn-t">解説（AI の補足）</span>
          <span className="sn-n">{cur + 1} 枚目</span>
        </button>
      </h2>
      {open ? (
        // 本文は、スクロールできる：キーボードでも、読み進められるように、フォーカスを受ける。`key`：スライドを移ると、作り直す（先頭に戻る）
        // biome-ignore lint/a11y/noNoninteractiveTabindex: スクロールする領域は、キーボードで、フォーカスして読み進められる
        <section key={cur} id={NOTES_BODY_ID} className="sn-body" aria-label="解説の本文" tabIndex={0}>
          {note === '' ? (
            <p className="sn-none">{NO_NOTE_TEXT}</p>
          ) : (
            splitSentences(note).map((s, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文が続いてもよい。並びは変わらない（スライドごとに作り直す）
              <p key={i}>{s}</p>
            ))
          )}
        </section>
      ) : null}
    </section>
  );
}
