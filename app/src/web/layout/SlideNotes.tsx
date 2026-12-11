// スライド表示（F73）の解説欄（舞台の下）：現在のスライドの `aside.notes` の文字（AI の補足：理解のため。発表者の原稿ではない）。**文字だけ**：React の子として出す（`textContent` と同じ：HTML・Markdown を解釈しない：N3）。
// 枠が送る `note` は、検査済み・見える形（`parseSlides`）で、2000 字まで。スライドの中には出さない（`aside.notes` は、スライド表示で `display: none`）。空のとき：「このスライドの解説は、ありません」。
import { useSlides } from '../store/slides';

export function SlideNotes() {
  const note = useSlides((s) => s.items[s.cur]?.note ?? '');
  const ready = useSlides((s) => s.ready && s.items.length > 0);
  if (!ready) return null;
  return (
    <section className="slide-notes" aria-label="このスライドの解説（AI の補足）">
      <h2>解説（AI の補足）</h2>
      <p className={note ? undefined : 'none'}>{note || 'このスライドの解説は、ありません'}</p>
    </section>
  );
}
