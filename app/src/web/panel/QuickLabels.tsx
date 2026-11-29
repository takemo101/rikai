// クイックラベル：新しいコメントの入力欄の下の、理解のための問いのチップ（文字）。押すと、欄に文が入る（送らない：利用者が、直してから「コメントを追加」）。
import { QUICK_LABELS } from './logic';

interface Props {
  /** 押された問いの文を、入力欄へ入れる（入れ方・カーソル・フォーカスは、入力欄の持ち主が決める） */
  onPick: (text: string) => void;
}

export function QuickLabels({ onPick }: Props) {
  return (
    <fieldset className="qchips" aria-label="よく使う問い（押すと、コメント欄に入ります）">
      {QUICK_LABELS.map(({ label, text }) => (
        <button
          key={label}
          type="button"
          className="qchip"
          title={text}
          aria-label={`${label}：「${text}」をコメント欄に入れる`}
          onClick={() => onPick(text)}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}
