// フロー（F77）の、画面の言葉と、クラス名の表。**カードの種類・色調・向きは、検査済みの列挙**（`shared/flow.ts`）：画面は、**表から引く**（文字列を連結して、クラス名・属性・CSS を作らない：設計書 §4.4）。
// 用語：「フローのカード」は、画面では「カード」（右のパネルのスレッドのカードは「コメント」と言う）。
import type { FlowDirection, FlowKind, FlowTone } from '../../shared/flow';

export const KIND_LABEL: Record<FlowKind, string> = { start: '開始', step: '手順', decision: '判断', end: '終了' };
export const KIND_CLASS: Record<FlowKind, string> = {
  start: 'k-start',
  step: 'k-step',
  decision: 'k-decision',
  end: 'k-end',
};

export const TONE_LABEL: Record<FlowTone, string> = {
  neutral: '標準',
  info: '情報',
  good: '良い',
  warn: '注意',
  bad: '悪い',
};
export const TONE_CLASS: Record<FlowTone, string> = {
  neutral: 't-neutral',
  info: 't-info',
  good: 't-good',
  warn: 't-warn',
  bad: 't-bad',
};

export const DIRECTION_LABEL: Record<FlowDirection, string> = { LR: '左から右', TB: '上から下' };
