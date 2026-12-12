// スライド表示（F73）の操作帯（舞台の下）：◀ 戻る｜進み具合の線｜n / N｜次へ ▶｜一覧（概観：窓いっぱいの縮小図の格子を開く：`SlideOverview.tsx`）。
// 進み具合の線は、動画のシークバーのように、押す・つかんで動かすと、そのスライドへ移る（`DeckScrub.tsx`：スライダー・目盛り・つまみ・ホバーのプレビュー）。
// 最大表示（`#app.max`）では、`.max-float`（`styles/app.css`）：舞台の下に浮かび（置き場 `.deck-barhost` は高さ 0：場所を取らない）、マウスを止めて約 2 秒で薄くなる（`useIdle`）。通常の表示は、舞台の下に固定。
// 位置は、枠が持つ：◀ ▶ は、`move`（`shared/slides.ts` の純粋関数〔`prevSlide`・`nextSlide`〕で、頼んだスライドから数えて、`goto` で頼む）。**表示は、楽観的に書き換えない**（押したあとの位置は、枠の `slide-state` で決まる）。スライドは、静止した 1 枚の絵：段階はない（◀ ▶ は、前・次のスライドへ）。
// 端（最初・最後）は、押せない（`disabled`）。「n / N」は `aria-live="polite"`（読み上げ）。**キーボードの新しい全体のショートカットは、ない**（Tab で入る・Enter／Space は、ボタンの標準・線は、フォーカスがあるときだけ、← → など：スライダーの標準）。
// 枠が読み込まれ、スライドが 0 枚のとき：「このページには、スライドがありません」（戻る入口は、ない：スライドのあるページは、いつもスライド表示）。
// 本文（`PageFrame.tsx`）は命令的な島：帯の要素は、`PageFrame` が作って本文に置き、中身（React の根）は、`mountOnFrame`（`htmlapp/mountOnFrame.tsx`）が載せる。
import { QueryClientProvider } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, LayoutGrid } from 'lucide-react';
import { useEffect } from 'react';
import { nextSlide, prevSlide } from '../../shared/slides';
import { queryClient } from '../api/queryClient';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { DeckScrub } from './DeckScrub';
import { SlideOverview } from './SlideOverview';

export function DeckBar() {
  // スライド表示を離れる（ページを移る・枠の作り直し）とき、概観を、開いたままにしない
  useEffect(() => () => useUi.getState().closeOverview(), []);
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const ready = useSlides((s) => s.ready);
  const move = useSlides((s) => s.move);
  const n = items.length;
  if (ready && n === 0) {
    return (
      <div className="deckbar" role="status">
        <span className="dk-empty">このページには、スライドがありません。</span>
      </div>
    );
  }
  const prev = n ? prevSlide(n, cur) : null;
  const next = n ? nextSlide(n, cur) : null;
  return (
    // 命令的な島の中の別の React の根：外の `QueryClientProvider` は届かない。中の `DeckScrub`・`SlideOverview` が `useView`（TanStack Query）を使うので、ここで 1 回包む
    <QueryClientProvider client={queryClient}>
      {/* biome-ignore lint/a11y/useSemanticElements: ボタンを連ねた操作帯（fieldset にすると、行の中で余白が崩れる） */}
      <div className="deckbar max-float" role="group" aria-label="スライドの操作">
        <button
          type="button"
          className="tbtn dk-prev"
          aria-label="前へ戻る"
          title="前のスライドへ戻ります（←）"
          disabled={prev === null}
          onClick={() => move?.('prev')}
        >
          <ChevronLeft aria-hidden="true" focusable="false" />
          戻る
        </button>
        <DeckScrub />
        <span className="dk-count" aria-live="polite">
          {n ? `${cur + 1} / ${n}` : '…'}
        </span>
        <button
          type="button"
          className="tbtn dk-next"
          aria-label="次へ進む"
          title="次のスライドへ進みます（→）"
          disabled={next === null}
          onClick={() => move?.('next')}
        >
          次へ
          <ChevronRight aria-hidden="true" focusable="false" />
        </button>
        <button
          type="button"
          className="tbtn dk-list"
          aria-label="スライドの一覧（概観）を開く"
          aria-haspopup="dialog"
          title="すべてのスライドを、縮小図で並べて開きます"
          onClick={() => useUi.getState().openOverview()}
        >
          <LayoutGrid aria-hidden="true" focusable="false" />
          一覧
        </button>
        <SlideOverview />
      </div>
    </QueryClientProvider>
  );
}
