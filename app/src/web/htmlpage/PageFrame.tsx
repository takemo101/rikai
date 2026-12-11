// 完全な HTML のページ（`PageInfo.kind` が `html`）の本文（`<article id="article" class="htmlpage">`）。**命令的な島**（`doc/Article.tsx` と同じ）：子を持たない要素で出し、中身は、この効果が DOM で作る。
// 中身は、隔離した枠（iframe）1 つだけ：`sandbox="allow-scripts"`（`allow-same-origin` なし：オリジンのない文書になり、この画面の DOM・合言葉・`/api` に触れない）・`allow=""`・`referrerpolicy="no-referrer"`。
// `src` は `/appframe/<トピック>/<ページ>/<版>/page`：サーバーが `vN.html` を読み、`APP_CSP` つきで配る（この画面が送った中身は、使わない）。画面の CSP の `frame-src` は、`/appframe/` の下だけ。
// 枠の作り方・橋の受け口・高さの追従・外観の追従は、**html-app の枠と同じ道具**を使う（`htmlapp/apps.ts` の `appFrameDom`・`htmlapp/frameBridge.ts` の `registerFrame`）。違うのは、高さの上限（`PAGE_MAX_HEIGHT`）と、`100vh` の循環の扱い（橋が `pin` を送ったら、枠を本文の見える高さに固定する：`pageFit.ts`）。
// 外観：資料が、画面の配色への対応を示したとき（`followsTheme`：オプトイン）だけ、画面の外観に従う。示さない資料は、ライト（枠の地は白）。
// 読み込みの失敗：枠の中身（サーバーの応答）が読み込めないと、橋が動かず、高さの知らせ（`resize`）が届かない：読み込みが終わって 4 秒たっても届かないとき、説明と「もう一度読み込む」を出す。
// **コメント**（文字列：S3）：文を選ぶ・強調・番号の丸は、`usePageComments`（`pageComments.ts`）が、枠につなぐ。要素のコメント（S2）：上のバー（`PageBar.tsx`）の「要素を選ぶ」→ `pagePick.ts`。範囲のコメント（S4）：本文の右下の「範囲を選ぶ」→ `pageRegion.ts`。
import { useEffect, useRef, useState } from 'react';
import { followsTheme } from '../../shared/htmlapp-theme';
import type { ArticleProps } from '../contracts';
import { APP_NOTICE } from '../htmlapp/appName';
import { appFrameDom } from '../htmlapp/apps';
import { registerFrame } from '../htmlapp/frameBridge';
import { releaseApps } from '../htmlapp/frameRegistry';
import { initialFrameState } from '../htmlapp/frameState';
import { coverTop } from '../lib/docCover';
import { h } from '../lib/dom';
import { escapeStep } from '../lib/escape';
import { resolvedTheme } from '../lib/theme';
import { useUi } from '../store/ui';
import { mountPageBar, type PageBarHandle } from './PageBar';
import { padWhileFramed } from './pageFocus';
import { createPageLoad } from './pageLoad';
import { openPagePick, pagePickParser } from './pagePick';
import { usePageComments } from './usePageComments';

/** `markdown`：HTML のページでは、HTML のソース（`usePage` が返す文字列）。外観への対応の判定に使う */
export function PageFrame({ view, markdown: source }: ArticleProps) {
  const ref = useRef<HTMLElement>(null);
  const barRef = useRef<PageBarHandle | null>(null);
  const comments = usePageComments(view);
  const [attempt, setAttempt] = useState(0); // 「もう一度読み込む」を押すたびに増やす（枠を作り直す）
  const follows = followsTheme(source);
  const title = view.pages[view.page]?.title ?? view.page;

  // biome-ignore lint/correctness/useExhaustiveDependencies: view は、毎回作り直される。ページ・版（枠の `src`）・外観への対応・やり直しの回数が、枠を作り直す条件
  useEffect(() => {
    const art = ref.current;
    if (!art) return;
    const state = initialFrameState(view.key, 0, resolvedTheme(), follows);
    const { wrap, iframe } = appFrameDom(view, 0, null, state.mode, {
      title: `ページ「${title}」（${APP_NOTICE}）`,
      eager: true, // 本文の枠は 1 つ（遅延読み込みにしない）
      page: true,
    });
    const bar = h('div', { class: 'pagebar' }); // 幅・外観・要素を選ぶ（`PageBar.tsx`）
    // 読み込みの失敗の帯・`100vh` の循環（枠の高さを増やすと、中身が伸びる）の固定：橋が検出したら、枠を、本文の見える高さに固定する（枠の中でスクロールする：`pageLoad.ts`・`pageFit.ts`）
    const load = createPageLoad(iframe, {
      fit: {
        visible: () => {
          const sc = art.closest<HTMLElement>('#docscroll');
          return sc ? sc.clientHeight - coverTop(sc) : null;
        },
        flush: art,
      },
      onRetry: () => setAttempt((n) => n + 1),
      onResize: () => bound.onResize(),
    });
    art.replaceChildren(bar, wrap, load.note);
    const bound = comments.attach(iframe, art); // 枠の中の文のコメント（位置・強調・選択）
    const frame = registerFrame(iframe, 0, true, follows, state, {
      ...load.handlers,
      onOther: bound.onMessage,
      pagePick: pagePickParser(bound), // 選んだ要素：`block` を、文字の索引と照らす
      // 最大表示（F74）：枠の中にフォーカスがあるときの Esc も、最大表示（浮かぶカード・欄・最大表示そのもの）に効く。最大表示でなければ、何もしない（本文の枠の、これまでの動き）
      onEsc: () => {
        if (useUi.getState().max) escapeStep();
      },
      onPick: (pick, stateJson, block) => openPagePick(pick, stateJson, block ?? null),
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
  }, [view.slug, view.page, view.version, follows, attempt]);

  // 開いている最中にトピックが終了した（F54）：「要素を選ぶ」を、バーから外す。枠は、作り直さない（枠の中の状態を失う）
  useEffect(() => {
    barRef.current?.setCanPick(!view.readOnly);
  }, [view.readOnly]);

  return <article id="article" className="htmlpage" ref={ref} />;
}
