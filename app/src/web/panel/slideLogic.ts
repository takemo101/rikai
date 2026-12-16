// スライド専用の、純粋な判定（React・ストアに触れない）：ラベルのコメント（F73：ワンクリックの問い）・確認問題。右のパネル全般の判定は `logic.ts`。
import { awaitsAnswer } from '../../shared/fresh';
import { LABELS, type LabelId } from '../../shared/slides';
import type { Anchor, SlideRef, Thread } from '../../shared/types';

/** スライド全体だけを指す位置（ラベル・確認問題）：`slide` があり、文・要素・範囲を持たない */
export const isSlideWide = (a: Anchor | null | undefined): boolean =>
  !!a?.slide && !a.quote && !a.sel && !a.rect && !a.blockId && !a.blockHash;

/** ラベルのコメントの対象：そのスライド全体（`blockTag: 'section'`・`blockText`：題・`label`：`スライド n：題`）。位置の手がかり（文・要素）は、持たない */
export function slideLabelAnchor(slide: Required<Pick<SlideRef, 'id' | 'n' | 'title'>>): Anchor {
  return {
    blockId: '',
    blockHash: '',
    blockTag: 'section',
    blockText: slide.title.slice(0, 200),
    quote: '',
    prefix: '',
    suffix: '',
    label: `スライド ${slide.n}：${slide.title}`.slice(0, 120),
    slide,
  };
}

/**
 * ラベル `id` を押して作ったスレッド（押した状態）：スライド全体を指す・人が作った・未解決の・最初の発言が、ラベルの文のもの。呼ぶ側は、**そのスライドの**スレッドだけを渡す
 * （位置から導いたスライド：`DocModel.slideOf`。版を進めて `id` が変わっても、付いてくる）。**文の一致**で決める（F62 の `hasQuickLabel` と同じ考え方：直して文が変わったものは、ラベルではない）。
 * 解決したら、外れる（もう一度押すと、新しいスレッドを作る）
 */
export function labelThreadOf(threadsOfSlide: readonly Thread[], id: LabelId): Thread | undefined {
  const text = LABELS.find((l) => l.id === id)?.text;
  return threadsOfSlide.find(
    (t) =>
      t.origin === 'user' &&
      !t.resolved &&
      isSlideWide(t.anchor) &&
      t.messages[0]?.author === 'user' &&
      t.messages[0]?.text === text,
  );
}

/** 取り消せるか：未送信で、返信もない（1 つの発言だけ）。送信済み・AI が返信したあとは、取り消さない（AI の返信が消える） */
export const labelUndoable = (t: Pick<Thread, 'messages'>): boolean =>
  t.messages.length === 1 && t.messages[0]?.author === 'user' && !t.messages[0].sent;

/** 確認問題（AI が、スライドに付けた、答えを求める質問）か：AI 起点・未解決・未回答の質問がある（どのスライドかは、呼ぶ側が決める：`DocModel.slideOf`）。回答したら、外れる */
export const isQuizThread = (t: Pick<Thread, 'origin' | 'resolved' | 'messages'>): boolean =>
  t.origin === 'ai' && !t.resolved && t.messages.some((m) => awaitsAnswer(t, m));

/** 「このスライド」のコメント：位置から導いたスライド（`DocModel.slideOf`）が `cur` のもの（位置が決まらないものは、入らない）。位置づけが済む前（`slideOf` なし）は、絞らない。一覧と、タブの件数が、同じものを使う */
export const scopeToSlide = <T extends Pick<Thread, 'id'>>(
  threads: readonly T[],
  slideOf: ReadonlyMap<string, number> | undefined,
  cur: number,
): readonly T[] => (slideOf ? threads.filter((t) => slideOf.get(t.id) === cur) : threads);
