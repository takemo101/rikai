// 版の違いの印（F77：「変更を重ねる」。FL3 が、`FlowCanvas` の `marks` に、カード・線の `id` → 印を渡す）。**色だけにしない**：記号（`+`・`−`・`≠`）・文字（追加・削除・変更）・破線（削除）・`aria-label`。
// クラス名・文字は、この表から引く（AI の文字から、クラス名を作らない）。
export type FlowDiffMark = 'add' | 'del' | 'chg';

export const DIFF_MARK: Record<FlowDiffMark, { cls: string; sign: string; label: string }> = {
  add: { cls: 'flow-mark-add', sign: '+', label: '追加' },
  del: { cls: 'flow-mark-del', sign: '−', label: '削除' },
  chg: { cls: 'flow-mark-chg', sign: '≠', label: '変更' },
};

/** 印の表（`id` → 印）。カードと線で `id` が同じなら、同じ印になる（導いた線の `id` は `>` を含むので、カードとは混ざらない：書いた `id` が、カードの `id` と同じときだけ） */
export type FlowDiffMarks = Readonly<Record<string, FlowDiffMark>>;

/** 表から、その `id` の印を引く（継承したキー・`__proto__` を引かない） */
export const diffMarkOf = (marks: FlowDiffMarks | undefined, id: string): FlowDiffMark | undefined =>
  marks && Object.hasOwn(marks, id) ? marks[id] : undefined;
