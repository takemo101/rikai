// スライドごとの、コメントの要約（理解の状態・未解決の数・確認問題）と、その言葉・読み上げの文：左の一覧（`SlideList`）・進み具合の線（`DeckScrub`）・概観（`SlideOverview`）が、同じものを使う。
// コメントは、位置から導いたスライド（`DocModel.slideOf`）で数える。
import { useMemo } from 'react';
import { type SlideStatus, slideStatus } from '../../shared/slides';
import type { Thread } from '../../shared/types';
import type { View } from '../lib/view';
import { isQuizThread } from '../panel/slideLogic';
import { useDoc } from '../store/doc';
import { useSlides } from '../store/slides';

export interface SlideSummary {
  status: SlideStatus;
  /** 未解決のコメントの数 */
  open: number;
  /** 確認問題（AI の未回答の質問）がある */
  quiz: boolean;
}

export const STATUS_TEXT: Record<SlideStatus, string> = {
  confused: 'わからない',
  open: 'コメントあり',
  done: '解決済み',
  none: '',
};

/** スライドごとの、コメント（位置から導いたスライドで分ける）：状態・未解決の数・確認問題の有無 */
export function summaryOf(
  threads: readonly Thread[],
  slideOf: ReadonlyMap<string, number> | undefined,
  count: number,
): SlideSummary[] {
  const by: Thread[][] = Array.from({ length: count }, () => []);
  for (const t of threads) {
    const i = slideOf?.get(t.id);
    if (i !== undefined) by[i]?.push(t);
  }
  return by.map((ts) => ({
    status: slideStatus(ts),
    open: ts.filter((t) => !t.resolved).length,
    quiz: ts.some(isQuizThread),
  }));
}

/** 読み上げ・`title` の文：状態の語・未解決の件数・確認問題の有無を「、」でつなぐ（何もなければ空） */
export const summaryNote = (sum: SlideSummary | undefined): string =>
  [sum ? STATUS_TEXT[sum.status] : '', sum?.open ? `未解決 ${sum.open} 件` : '', sum?.quiz ? '確認問題あり' : '']
    .filter(Boolean)
    .join('、');

/** いま見ているページ（`view`）のコメントを、届いているスライドごとに要約する。位置から導いたスライド（`slideOf`）は、描き終えた `DocModel` が、このページ・版のものであるときだけ使う（違えば、どのスライドにも数えない） */
export function useSlideSummaries(view: View | null): SlideSummary[] {
  const count = useSlides((s) => s.items.length);
  const model = useDoc((s) => s.model);
  const slideOf = view && model && model.key === view.key ? model.slideOf : undefined;
  const threads = view?.topic.threads;
  const page = view?.page;
  return useMemo(
    () => summaryOf(threads && page !== undefined ? threads.filter((t) => t.page === page) : [], slideOf, count),
    [threads, page, slideOf, count],
  );
}
