// スライド表示（F73）の操作帯（舞台の下）：◀ 戻る｜進み具合の線｜n / N｜次へ ▶｜一覧（概観：窓いっぱいの縮小図の格子を開く：`SlideOverview.tsx`）。
// 位置は、枠が持つ：◀ ▶ は、`move`（`shared/slides.ts` の純粋関数〔`prevPos`・`nextPos`〕で、頼んだ位置から数えて、`goto` で頼む）。**表示は、楽観的に書き換えない**（押したあとの位置は、枠の `slide-state` で決まる）。
// 端（最初・最後）は、押せない（`disabled`）。「n / N」・段階のあるスライドの「段階 a/b」は `aria-live="polite"`（読み上げ）。「次へ」は、段階を先に進め、出し終えたら次のスライドへ（`nextPos`）：進み具合の線にも、段階が入る。**キーボードの新しいショートカットは、ない**（Tab で入る・Enter／Space は、ボタンの標準）。
// 枠が読み込まれ、スライドが 0 枚のとき：「このページには、スライドがありません」と、「通常へ」。
// 本文（`PageFrame.tsx`）は命令的な島：帯の要素は、`PageFrame` が作って本文に置き、中身（React の根）は、`mountDeckPart`（`htmlpage/pageStage.tsx`）が載せる。
import { QueryClientProvider } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, LayoutGrid } from 'lucide-react';
import { useEffect } from 'react';
import { nextPos, prevPos } from '../../shared/slides';
import { queryClient } from '../api/queryClient';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { SlideOverview } from './SlideOverview';

export function DeckBar({ pageId }: { pageId: string }) {
  // スライド表示を離れる（通常へ・ページを移る・枠の作り直し）とき、概観を、開いたままにしない
  useEffect(() => () => useUi.getState().closeOverview(), []);
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const step = useSlides((s) => s.step);
  const ready = useSlides((s) => s.ready);
  const move = useSlides((s) => s.move);
  const n = items.length;
  if (ready && n === 0) {
    return (
      <div className="deckbar" role="status">
        <span className="dk-empty">このページには、スライドがありません。</span>
        <button type="button" className="tbtn" onClick={() => useUi.getState().setSlideView(pageId, false)}>
          通常へ
        </button>
      </div>
    );
  }
  const pos = { cur, step };
  const prev = n ? prevPos(items, pos) : null;
  const next = n ? nextPos(items, pos) : null;
  const steps = items[cur]?.steps ?? 0;
  const progress = n ? Math.min(1, (cur + (steps ? step / steps : 1)) / n) : 0;
  return (
    // biome-ignore lint/a11y/useSemanticElements: ボタンを連ねた操作帯（fieldset にすると、行の中で余白が崩れる）
    <div className="deckbar" role="group" aria-label="スライドの操作">
      <button
        type="button"
        className="tbtn dk-prev"
        aria-label="前へ戻る"
        title="前の段階へ戻ります。最初の段階なら、前のスライドへ戻ります"
        disabled={!prev}
        onClick={() => move?.('prev')}
      >
        <ChevronLeft aria-hidden="true" focusable="false" />
        戻る
      </button>
      <div
        className="dk-bar"
        role="progressbar"
        aria-label="スライドの進み具合"
        aria-valuemin={0}
        aria-valuemax={Math.max(n, 1)}
        aria-valuenow={n ? cur + 1 : 0}
        aria-valuetext={n ? `${cur + 1} / ${n}` : ''}
      >
        <i style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      <span className="dk-count" aria-live="polite">
        {n ? `${cur + 1} / ${n}` : '…'}
      </span>
      {steps > 0 ? (
        <span className="dk-step" aria-live="polite">
          {`段階 ${step}/${steps}`}
        </span>
      ) : null}
      <button
        type="button"
        className="tbtn dk-next"
        aria-label="次へ進む"
        title="段階があれば、次の段階を出します。出し終えたら、次のスライドへ進みます"
        disabled={!next}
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
      <QueryClientProvider client={queryClient}>
        <SlideOverview />
      </QueryClientProvider>
    </div>
  );
}
