// 完全な HTML のページ（`PageInfo.kind` が `html`）の本文（`<article id="article" class="htmlpage">`）。**命令的な島**（`doc/Article.tsx` と同じ）：子を持たない要素で出し、中身は、この効果が DOM で作る。
// 中身は、隔離した枠（iframe）1 つだけ：`sandbox="allow-scripts"`（`allow-same-origin` なし：オリジンのない文書になり、この画面の DOM・合言葉・`/api` に触れない）・`allow=""`・`referrerpolicy="no-referrer"`。
// `src` は `/appframe/<トピック>/<ページ>/<版>/page`：サーバーが `vN.html` を読み、`APP_CSP` つきで配る（この画面が送った中身は、使わない）。画面の CSP の `frame-src` は、`/appframe/` の下だけ。
// 枠の作り方・橋の受け口・高さの追従・外観の追従は、**html-app の枠と同じ道具**を使う（`htmlapp/apps.ts` の `appFrameDom`・`htmlapp/frameBridge.ts` の `registerFrame`）。違うのは、高さの上限（`PAGE_MAX_HEIGHT`）と、`100vh` の循環の扱い（橋が `pin` を送ったら、枠を本文の見える高さに固定する：`pageFit.ts`）。
// 外観：資料が、画面の配色への対応を示したとき（`followsTheme`：オプトイン）だけ、画面の外観に従う。示さない資料は、ライト（枠の地は白）。
// 読み込みの失敗：枠の中身（サーバーの応答）が読み込めないと、橋が動かず、高さの知らせ（`resize`）が届かない：読み込みが終わって 4 秒たっても届かないとき、説明と「もう一度読み込む」を出す。
// **コメント**（文字列：S3）：文を選ぶ・強調・番号の丸は、`usePageComments`（`pageComments.ts`）が、枠につなぐ。要素のコメント（S2）：上のバー（`PageBar.tsx`）の「要素を選ぶ」→ `pagePick.ts`。範囲のコメント（S4）：本文の右下の「範囲を選ぶ」→ `pageRegion.ts`。
// **スライド表示**（F73）：規約のページ（`hasDeck`：`<section class="slide">` が 2 枚以上）は、いつもスライド表示（枠を `?deck=1` で作る：`deck`）。「通常」へ戻す切り替えは、ない（規約のないページ・`data-no-deck` のページが、通常の表示）。
//   本文は、上のバー（幅は出さない）・舞台（枠を 1920×1080 に固定して、窓に合わせて縮める：`frameBridge.ts` の `stage`）・操作帯（`layout/DeckBar.tsx`）・解説欄（`layout/SlideNotes.tsx`：**高さは固定**〔本文の領域に対する割合：仕切りで変える〕。解説のないスライドでは、同じ高さで「解説がありません」。デッキのどこにも解説がなければ出ない。高さの測り方・浮かぶ「範囲を選ぶ」の置き場：`deckLayout.ts`）。`auto=false` で登録し、`resize`・`pin` は無視する。
//   コメント（文・要素・範囲・ラベル）は、通常の表示と同じ土台（`usePageComments`・`pageComments.ts` の `deck`）：隠れたスライドの文字にも付く（現在のスライドだけが、舞台に印として出る）。スライドの一覧・位置は `pageSlides.ts` が検査して `store/slides.ts` へ。外観のモードは、橋が枠へ送る（枠は、作り直さない）。
import { QueryClientProvider } from '@tanstack/react-query';
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import { hasDeck } from '../../shared/deck-scan';
import { followsTheme } from '../../shared/htmlapp-theme';
import { SLIDE_H, SLIDE_W } from '../../shared/slide-stage';
import { queryClient } from '../api/queryClient';
import type { ArticleProps } from '../contracts';
import { APP_NOTICE } from '../htmlapp/appName';
import { appFrameDom } from '../htmlapp/apps';
import { type FrameHandlers, registerFrame } from '../htmlapp/frameBridge';
import { releaseApps } from '../htmlapp/frameRegistry';
import { type FrameState, initialFrameState } from '../htmlapp/frameState';
import { mountOnFrame } from '../htmlapp/mountOnFrame';
import { DeckBar } from '../layout/DeckBar';
import { SlideNotes } from '../layout/SlideNotes';
import { trackDeckUnder } from '../lib/deckLayout';
import { coverTop } from '../lib/docCover';
import { h } from '../lib/dom';
import { escapeStep } from '../lib/escape';
import { resolvedTheme } from '../lib/theme';
import { DeckLabels } from '../panel/SlideLabels';
import { useUi } from '../store/ui';
import { mountPageBar, type PageBarHandle } from './PageBar';
import type { PageComments } from './pageComments';
import { padWhileFramed } from './pageFocus';
import { createPageLoad } from './pageLoad';
import { openPagePick, pagePickParser } from './pagePick';
import { createPageSlides } from './pageSlides';
import { useSlideKeys } from './slideKeys';
import { type PageCommentsHandle, usePageComments } from './usePageComments';

/** `markdown`：HTML のページでは、HTML のソース（`usePage` が返す文字列）。外観への対応の判定に使う */
export function PageFrame({ view, markdown: source }: ArticleProps) {
  const ref = useRef<HTMLElement>(null);
  const barRef = useRef<PageBarHandle | null>(null);
  const comments = usePageComments(view);
  const [attempt, setAttempt] = useState(0); // 「もう一度読み込む」を押すたびに増やす（枠を作り直す）
  const follows = followsTheme(source);
  const title = view.pages[view.page]?.title ?? view.page;
  // スライド表示：規約のページ（ソースの字句の検査）は、いつもスライド
  const deck = useMemo(() => hasDeck(source), [source]);
  useSlideKeys(deck); // ← →：前へ・次へ（枠の外にフォーカスがあるとき。枠の中のキーは、橋が `key` で知らせる）

  // biome-ignore lint/correctness/useExhaustiveDependencies: view は、毎回作り直される。ページ・版（枠の `src`）・外観への対応・スライド表示か・やり直しの回数が、枠を作り直す条件
  useEffect(() => {
    const art = ref.current;
    if (!art) return;
    const state = initialFrameState(view.key, 0, resolvedTheme(), follows);
    const { wrap, iframe } = appFrameDom(view, 0, deck ? SLIDE_H : null, state.mode, {
      title: `ページ「${title}」（${APP_NOTICE}）`,
      eager: true, // 本文の枠は 1 つ（遅延読み込みにしない）
      page: true,
      deck,
    });
    const bar = h('div', { class: 'pagebar' }); // 幅・外観・要素を選ぶ（`PageBar.tsx`）。スライド表示では、幅を出さない
    const ctx: MountCtx = {
      art,
      view,
      state,
      follows,
      comments,
      retry: () => setAttempt((n) => n + 1),
      barRef,
      iframe,
      wrap,
      bar,
    };
    return deck ? mountDeck(ctx) : mountPlain(ctx);
  }, [view.slug, view.page, view.version, follows, deck, attempt]);

  // 開いている最中にトピックが終了した（F54）：「要素を選ぶ」を、バーから外す。枠は、作り直さない（枠の中の状態を失う）
  useEffect(() => {
    barRef.current?.setCanPick(!view.readOnly);
  }, [view.readOnly]);

  return <article id="article" className={deck ? 'htmlpage deck' : 'htmlpage'} ref={ref} />;
}

/** 枠を作ったあとの、組み立ての入力（効果の 1 回ぶん）。`art`：本文の島（`#article`）・`retry`：「もう一度読み込む」（枠を作り直す） */
interface MountCtx {
  art: HTMLElement;
  view: ArticleProps['view'];
  state: FrameState;
  follows: boolean;
  comments: PageCommentsHandle;
  retry(): void;
  barRef: MutableRefObject<PageBarHandle | null>;
  iframe: HTMLIFrameElement;
  wrap: HTMLElement;
  bar: HTMLElement;
}

/** 枠の中の要素・Esc の配線（通常の表示とスライド表示で同じ） */
function pageHandlers(bound: PageComments): Required<Pick<FrameHandlers, 'pagePick' | 'onPick' | 'onEsc'>> {
  return {
    pagePick: pagePickParser(bound), // 選んだ要素：`block` を、文字の索引と照らす
    onPick: (pick, stateJson, block) => openPagePick(pick, stateJson, block ?? null),
    // 最大表示（F74）：枠の中にフォーカスがあるときの Esc も、最大表示（浮かぶカード・欄・最大表示そのもの）に効く。最大表示でなければ、何もしない（本文の枠の、これまでの動き）
    onEsc: () => {
      if (useUi.getState().max) escapeStep();
    },
  };
}

/** 通常の表示：上のバー・枠・読み込みの失敗の帯 */
function mountPlain(ctx: MountCtx): () => void {
  const { art, view, state, follows, comments, barRef, iframe, wrap, bar } = ctx;
  // 読み込みの失敗の帯・`100vh` の循環（枠の高さを増やすと、中身が伸びる）の固定：橋が検出したら、枠を、本文の見える高さに固定する（枠の中でスクロールする：`pageLoad.ts`・`pageFit.ts`）
  const load = createPageLoad(iframe, {
    fit: {
      visible: () => {
        const sc = art.closest<HTMLElement>('#docscroll');
        return sc ? sc.clientHeight - coverTop(sc) : null;
      },
      flush: art,
    },
    onRetry: ctx.retry,
    onResize: () => bound.onResize(),
  });
  art.replaceChildren(bar, wrap, load.note);
  const bound = comments.attach(iframe, art); // 枠の中の文のコメント（位置・強調・選択）
  const frame = registerFrame(iframe, 0, true, follows, state, {
    ...load.handlers,
    onOther: bound.onMessage,
    ...pageHandlers(bound),
  });
  barRef.current = mountPageBar(bar, frame, !view.readOnly);
  const scroller = art.closest<HTMLElement>('#docscroll');
  const unpad = scroller ? padWhileFramed(iframe, scroller) : () => {}; // 枠の中へ Tab で移った要素が、固定のバーの下に隠れない（`pageFocus.ts`）
  return () => {
    unpad();
    barRef.current = null;
    load.dispose();
    bound.dispose();
    releaseApps(art); // 枠を橋から外す（メッセージの受け口も、枠が 0 になれば外れる）
    art.replaceChildren();
  };
}

/** スライド表示の本文：上のバー・舞台・操作帯・解説欄。コメントの土台は、通常の表示と同じ（`deck`：スライドの一覧が届いてから位置づける） */
function mountDeck(ctx: MountCtx): () => void {
  const { art: host, view, state, follows, comments, barRef, iframe, wrap, bar } = ctx;
  const stagewrap = h('div', { class: 'stagewrap' }, wrap); // 舞台の置き場（枠の縮小の基準：`.appview`）
  const deckbar = h('div', { class: 'deckhost deck-barhost' }); // 操作帯の置き場（最大表示では、高さ 0 の目印：帯は、舞台の下に浮かぶ：`styles/app.css` の `.max-float`）
  const labels = h('div', { class: 'deckhost deck-labels' }); // ワンクリックのラベル（最大表示のあいだだけ見える：`panel/slides.css`）
  const notes = h('div', { class: 'deckhost deck-notes' }); // 解説欄（高さは固定：本文の領域に対する割合。仕切りで変える：`htmlpage.css`・`layout/SlideNotes.tsx`）
  // 読み込みの失敗の帯：高さの知らせは、スライド表示の枠では無視する（`auto=false`）ので、最初の `slides` が届いたことを、読み込めたしるしにする
  const load = createPageLoad(iframe, { onRetry: ctx.retry });
  host.replaceChildren(bar, stagewrap, deckbar, labels, notes, load.note);
  const slides = createPageSlides(iframe, { key: view.key, onArrive: load.arrived });
  const bound = comments.attach(iframe, host, { deck: true, onDoc: slides.onDoc }); // `page-doc` の検査・頻度は、ここ（スライドへも渡す） // 枠の中の文・要素・範囲のコメント（位置・強調・選択）
  const frame = registerFrame(iframe, 0, false, follows, state, {
    onOther: (data) => {
      slides.onMessage(data); // `page-doc` は、受けない（`bound` が検査して、`slides.onDoc` へ渡す）
      bound.onMessage(data);
    },
    ...pageHandlers(bound),
    stage: { w: SLIDE_W, h: SLIDE_H },
  });
  barRef.current = mountPageBar(bar, frame, !view.readOnly, true);
  mountOnFrame(deckbar, frame, <DeckBar />);
  mountOnFrame(
    labels,
    frame,
    <QueryClientProvider client={queryClient}>
      <DeckLabels />
    </QueryClientProvider>,
  );
  mountOnFrame(notes, frame, <SlideNotes deck={{ host, stage: stagewrap, notes }} />);
  const untrack = trackDeckUnder(host, stagewrap); // 浮かぶ「範囲を選ぶ」の置き場：舞台の領域の隅（解説・操作帯の上）
  return () => {
    untrack();
    barRef.current = null;
    load.dispose();
    slides.dispose();
    bound.dispose();
    releaseApps(host);
    host.replaceChildren();
  };
}
