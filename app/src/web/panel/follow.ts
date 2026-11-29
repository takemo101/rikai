// 近い文の探し直し（F70）の、カードの文言の判定（純粋。React・ストア・DOM に触れない）。
import type { FollowReason } from '../../shared/reanchor';
import type { Thread } from '../../shared/types';
import type { FollowView } from '../store/doc';

/** 札の種類：moved＝自動で付け替えた・review＝要確認・orphan＝見つからない（`null`＝そのまま見つかる・位置を決める対象でない） */
export type FollowKind = 'moved' | 'review' | 'orphan';

/**
 * カードの札の種類。`placed`：本文に位置があるか。`follow`：探し直しの結果（そのまま見つかる・ブロックのコメントには、ない）。
 * 位置がなく（`placed` が false）、探し直しの結果が review でなければ、孤児（版が違うスレッド〔`future`〕・位置のない AI の質問は、対象外）
 */
export function followKind(
  t: Pick<Thread, 'anchor' | 'version'>,
  viewVersion: number,
  placed: boolean | undefined,
  follow: FollowView | undefined,
): FollowKind | null {
  if (!t.anchor || t.version > viewVersion) return null;
  if (follow?.state === 'moved' && placed) return 'moved';
  if (placed !== false) return null; // まだ、本文を描いていない（undefined）か、位置がある
  return follow?.state === 'review' ? 'review' : 'orphan';
}

/** 要確認の理由を、利用者の言葉で（色だけに頼らず、理由も文字で言う） */
export const REVIEW_REASON: Record<FollowReason, string> = {
  similar: '近い文が見つかりましたが、確信が足りません。',
  negation: '近い文が見つかりましたが、否定の言葉が違います（意味が逆かもしれません）。',
  number: '近い文が見つかりましたが、数字が違います。',
  ambiguous: '近い文が複数あります。どれか、決められません。',
  order: '語順が変わったようです。',
  brief: '近い文が見つかりましたが、元の文が短いので、確信が足りません。',
  context: '同じ文が見つかりましたが、前後の文章が、ほとんど違います（別の所かもしれません）。',
  none: '',
  short: '',
  long: '',
  budget: '',
};

/** 位置の候補の見出し（近さは、％で。文字だけで伝える：色に頼らない） */
export const percent = (score: number): string => `${Math.round(score * 100)}%`;
