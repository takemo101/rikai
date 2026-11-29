// クイックラベル：新しいコメントの入力欄の下の、理解のための問いのチップ（文字）。押すと、欄に文が入る（送らない：利用者が、直してから「コメントを追加」）。
// すでに欄に入っている問いのチップは「押した」状態（`aria-pressed`）で、もう一度押すと、その行が取り除かれる（同じ問いが重ならない・入れ間違えを、その場で戻せる）。
import { hasQuickLabel, QUICK_LABELS } from './logic';

interface Props {
  /** 入力欄の、いまの文（どの問いが入っているかを、チップに映す） */
  draft: string;
  /** 押された問いの文を、入力欄へ入れる・取り除く（入れ方・カーソル・フォーカスは、入力欄の持ち主が決める） */
  onPick: (text: string) => void;
}

export function QuickLabels({ draft, onPick }: Props) {
  return (
    <fieldset className="qchips">
      <legend>よく使う問い（押すと、欄に入ります）</legend>
      {QUICK_LABELS.map(({ label, text }) => {
        const on = hasQuickLabel(draft, text);
        return (
          <button
            key={label}
            type="button"
            className="qchip"
            aria-pressed={on}
            title={on ? `${text}（もう一度押すと、欄から取り除きます）` : text}
            aria-label={`${label}：「${text}」`}
            onClick={() => onPick(text)}
          >
            {label}
          </button>
        );
      })}
    </fieldset>
  );
}
