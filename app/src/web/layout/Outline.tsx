// 見出しの目次：左の一覧の下に、この資料の見出し（H1〜H3）を出す。読んでいる見出しが強調され（スクロール連動）、押すとその見出しへ移り（キーボードの焦点も）、コメントのある節には、件数が付く。
// 見出しは、本文（`#article`）の DOM から集める（`outlineHeadings.ts`。サーバーは関係しない）：本文を描き終えるたび（版の切り替え・更新・差分の表示・コメントの増減）に、集め直す。
// **完全な HTML のページ**（`PageInfo.kind` が `html`）は、本文が枠の中：見出しは、枠が送る文字の索引（H1〜H3）から（`htmlpage/pageOutline.ts`。置き場は `store/pageOutline.ts`）・位置は、枠の矩形を、画面の座標に直したもの（`Heading.top()`）。節の数え方・読んでいる見出しの判定・押したときのスクロールは、本文と同じ規則。
// 件数は、節（その見出しから、次の同じ階層以上の見出しまで）の、未解決のコメントの数（左の「ページ」の件数と同じ数え方）。あなたの番のものがあれば、青で目立たせる。件数の札は、ボタン：押すと、その節のコメントを選ぶ（もう一度押すと、次のコメント）。
// 先頭が、トピック・ページの題と同じ H1 なら、目次から省く（左の一覧で、同じ題が 3 行にならない）。H1 の件数は、「ページ」の件数と同じ数の重複。
// **左の一覧の中だけに収まる**：本文・番号の層・範囲の枠・関連の線には、触れない（列を増やさない）。コメントの印を隠すモード（F56）でも、件数は出す（本文に重なる印ではなく、右のカードや「ページ」の件数と同じ、一覧の数）。
import { CircleUser } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { alignDelta, COVER_GAP, coverTop } from '../lib/docCover';
import { isYourTurn } from '../lib/turn';
import { isHtmlPage, type View } from '../lib/view';
import { chooseThread } from '../overlay/chooseThread';
import { stepIndex } from '../overlay/strip';
import { locEl, locOrder, useDoc } from '../store/doc';
import { type PageOutlineHeading, usePageOutline } from '../store/pageOutline';
import { useUi } from '../store/ui';
import {
  activeHeading,
  collectHeadings,
  cycleNext,
  type DomHeading,
  dropTitleHeading,
  type Heading,
  indentOf,
  MIN_HEADINGS,
  type SectionCount,
  sectionCounts,
  sectionCountsAt,
} from './outlineHeadings';
import { SectionHead } from './SectionHead';

/** 読んでいる位置の線：見出しをそろえる位置（`topInsetOf`）から、この距離（px）の下 */
const LINE_BELOW_PAD = 16;

const scrollerOf = (): HTMLElement | null => document.getElementById('docscroll');
const padTopOf = (scroller: HTMLElement): number => Number.parseFloat(getComputedStyle(scroller).paddingTop) || 0;
/** 見出しの上端をそろえる、容器の上端からの距離：上の余白の下端。HTML のページは、上端に固定のバーがある（`lib/docCover.ts`）：その下（あきを空けて）。余白のほうが深ければ、余白の下端 */
const topInsetOf = (scroller: HTMLElement): number => {
  const cover = coverTop(scroller);
  return Math.max(padTopOf(scroller), cover ? cover + COVER_GAP : 0);
};

/** 押した見出しへ移した直後の、スクロール位置（その位置にいる間は、押した見出しを、読んでいる見出しにする：文末の短い節は、線まで上がれない） */
interface Lock {
  index: number;
  top: number;
}

/**
 * 読んでいる見出しの番号（-1：まだ、最初の見出しに着いていない）。本文の容器のスクロール・大きさの変化（画像の読み込みなど）で、測り直す
 * （`requestAnimationFrame` で 1 フレームに 1 回）。`pin`：押した見出しへ移した直後に呼ぶ（その見出しを、読んでいる見出しにする）。
 * `floor`：0 なら、最初の見出しより前でも、最初の見出しを「読んでいる」とする（題の H1 を省いて、目次の先頭が H1 でなくなったとき）。
 * `tick`：見出しの位置（`Heading.top()` の答え）が、測り直された回数（枠の中の見出しは、枠が矩形を返すたびに変わる）：変わったら、測り直す
 */
function useActiveHeading(
  headings: readonly Heading[],
  floor: -1 | 0,
  tick: number,
): { active: number; pin: (index: number, top: number) => void } {
  const [active, setActive] = useState(-1);
  const lock = useRef<Lock | null>(null);
  const measureNow = useRef<() => void>(() => {});
  useEffect(() => {
    const scroller = headings.length ? scrollerOf() : null;
    if (!scroller) {
      setActive(-1);
      return;
    }
    let raf = 0;
    const measure = (): void => {
      raf = 0;
      const box = scroller.getBoundingClientRect();
      // 枠が窓の高さに固定されている（`100vh` のスライド：`htmlpage/pageFit.ts`）：見出しは、節の中ほどにある。読んでいる見出しは、枠の見える範囲の真ん中の線で決める
      const inset = topInsetOf(scroller);
      const line = headings.some((h) => h.fitted?.())
        ? box.top + inset + (scroller.clientHeight - inset) / 2
        : box.top + inset + LINE_BELOW_PAD;
      const atBottom =
        scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      let i = activeHeading(
        headings.map((h) => h.top()),
        line,
        atBottom ? box.bottom : null,
      );
      const held = lock.current;
      if (held && Math.abs(scroller.scrollTop - held.top) < 2) i = held.index;
      else lock.current = null;
      setActive(Math.max(i, floor));
    };
    measureNow.current = measure;
    const schedule = (): void => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    scroller.addEventListener('scroll', schedule, { passive: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(scroller);
    const article = document.getElementById('article');
    if (article) ro.observe(article);
    measure();
    return () => {
      scroller.removeEventListener('scroll', schedule);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [headings, floor]);
  // 見出しの位置が測り直された（枠の中の見出し）：読んでいる見出しを、測り直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick の変化だけが、きっかけ
  useEffect(() => {
    measureNow.current();
  }, [tick]);
  const pin = (index: number, top: number): void => {
    lock.current = { index, top };
    measureNow.current();
  };
  return { active, pin };
}

/**
 * 見出しへ移る：容器の上の余白の下に、見出しの上端をそろえる。キーボードの焦点も、見出しへ移す（見出しは、もともと、焦点を受けない：押した間だけ `tabindex="-1"`）。移したあとの、容器のスクロール位置（移せなければ null）。
 * 枠が窓の高さに固定されている（`100vh` の循環：`htmlpage/pageFit.ts`）ときは、枠の中の文書をスクロールする：容器は動かないので、位置は返さず（'frame'）、押した見出しを「読んでいる見出し」に留めない（枠が、スクロール後の位置を知らせて、測り直す）
 */
function goTo(h: Heading): number | 'frame' | null {
  const scroller = scrollerOf();
  const top = h.top();
  const el = (h as Partial<DomHeading>).el; // 枠の中の見出しは、要素を持たない（焦点は、移さない）
  if (!scroller || !Number.isFinite(top) || (el && !el.isConnected)) return null;
  const delta = alignDelta(top, scroller.getBoundingClientRect().top, topInsetOf(scroller));
  if (h.scrollBy?.(delta)) return 'frame';
  scroller.scrollTop += delta;
  if (el) {
    el.tabIndex = -1;
    el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
    el.focus({ preventScroll: true });
  }
  return scroller.scrollTop;
}

/** 読んでいる見出しが、左の一覧の端（上下 2 行ぶん）に近い・外にあるとき、一覧の真ん中へ寄せる（端に張りつけない：次の見出しが、見える）。一覧が見えていない（隠している）ときは、何もしない */
function revealCurrent(nav: HTMLElement | null): void {
  const item = nav?.querySelector<HTMLElement>('[aria-current]');
  const side = item?.closest<HTMLElement>('#side');
  if (!item || !side || getComputedStyle(side).visibility !== 'visible') return;
  const i = item.getBoundingClientRect();
  const s = side.getBoundingClientRect();
  if (i.top >= s.top + i.height * 2 && i.bottom <= s.bottom - i.height * 2) return;
  side.scrollTop += i.top + i.height / 2 - (s.top + s.height / 2);
}

export function Outline({ view }: { view: View }) {
  const model = useDoc((s) => s.model);
  const seen = useUi((s) => s.seen);
  const title = view.topic.meta.title;
  const pageTitle = view.pages[view.page]?.title;
  const isPage = isHtmlPage(view);
  const pageKey = usePageOutline((s) => s.key);
  const pageHeadings = usePageOutline((s) => s.headings);
  const pageTick = usePageOutline((s) => s.tick);
  // 本文を描き終えるたびに（model が変わる）、DOM から集め直す。古い見出しを残さない。先頭が、題と同じ H1 なら省く（左の一覧が、同じ題を、トピック行・ページ行で、すでに出している）。
  // 完全な HTML のページは、枠が送った見出し（いまの版のものだけ）
  const { headings, titleDropped, dom } = useMemo(() => {
    if (isPage) {
      const all = pageKey === view.key ? pageHeadings : [];
      const rest = dropTitleHeading(all, [title, pageTitle]);
      return { headings: rest as readonly Heading[], titleDropped: rest.length < all.length, dom: null };
    }
    const article = model ? document.getElementById('article') : null;
    const all = article ? collectHeadings(article) : [];
    const rest = dropTitleHeading(all, [title, pageTitle]);
    return { headings: rest as readonly Heading[], titleDropped: rest.length < all.length, dom: rest };
  }, [model, title, pageTitle, isPage, pageKey, pageHeadings, view.key]);
  const counts = useMemo((): SectionCount[] => {
    if (!model) return [];
    const open = view.topic.threads.filter((t) => !t.resolved);
    if (dom) {
      const items = open.flatMap((t) => {
        const el = locEl(model.locs.get(t.id));
        return el ? [{ id: t.id, el, yours: isYourTurn(t, seen) }] : [];
      });
      return sectionCounts(dom, items);
    }
    // 枠の中のコメントは、文字の索引の位置（`ThreadLoc.order`）で、見出し（`PageHeading.s`）と並べる
    const items = open.flatMap((t) => {
      const at = locOrder(model.locs.get(t.id));
      return at === null ? [] : [{ id: t.id, at, yours: isYourTurn(t, seen) }];
    });
    return sectionCountsAt(headings as readonly PageOutlineHeading[], items);
  }, [model, headings, dom, view.topic.threads, seen]);
  // 題の H1 を省いたとき：最初の見出しより前（H1 の節の導入）にいる間は、最初の見出しを、読んでいる見出しにする（H1 を出していたときの、先頭の強調に近い）。
  // 完全な HTML のページも同じ：ページの余白・上の飾りで、最初の見出しが、読んでいる位置の線より下にあっても、先頭にいる間は、最初の見出しを強調する
  const { active, pin } = useActiveHeading(headings, titleDropped || isPage ? 0 : -1, isPage ? pageTick : 0);
  const nav = useRef<HTMLElement>(null);
  const [focused, setFocused] = useState<number | null>(null); // 目次の中で、焦点のある項目（外にあるとき null）

  // 読んでいる見出しが、一覧の中の見える所に来るように：左の一覧が、見えているときだけ。見出しが変わったとき・重ねて出す一覧（ドロワー）や左の一覧を、開いたとき
  const drawerOpen = useUi((s) => s.narrowSideOpen);
  const sideOpen = useUi((s) => s.ui.sideOpen);
  const folded = useUi((s) => s.ui.sideFold.tocFolded); // 節の見出しを押して畳んでいる間は、見えない（位置を寄せない）
  const lastActive = useRef(-1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 見出し・一覧の開閉が変わったときだけ
  useEffect(() => {
    // まだ読み進めていない（目次が出た直後・本文の先頭にいる）間は、左の一覧を動かさない：目次が一覧の下のほうにあっても、いまのトピック・ページが、見える所に残る
    const arrived = lastActive.current < 0 && active >= 0;
    lastActive.current = active;
    if (folded || arrived || active <= 0) return;
    const frame = requestAnimationFrame(() => revealCurrent(nav.current));
    return () => cancelAnimationFrame(frame);
  }, [active, drawerOpen, sideOpen, folded]);

  if (headings.length < MIN_HEADINGS) return null; // 題の H1 を省いたあとの数で数える（1 行だけの目次は、移る先として役に立たない）
  const indent = indentOf(headings);
  // Tab の止まりは 1 つ（見出しの数だけ Tab 順を長くしない）：目次の中に焦点があるときは、そこ・ないときは、読んでいる見出し（なければ先頭）。矢印・Home・End で、見出しの間を動く
  // 件数の札（コメントを選ぶボタン）は、Tab の止まりにしない（`tabIndex=-1`）：行の項目から、← → で、札へ動く
  const stop = Math.min(focused ?? Math.max(active, 0), headings.length - 1);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const key = e.key;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft'].includes(key)) return;
    const here = document.activeElement;
    const row = here instanceof HTMLElement && nav.current?.contains(here) ? here.closest('li') : null;
    const inRow = [...(row?.querySelectorAll<HTMLElement>('.toc-item, .toc-nb') ?? [])]; // 行の中：項目・札の順
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const at = here instanceof HTMLElement ? inRow.indexOf(here) : -1;
      const to = at < 0 ? null : stepIndex(key, at, inRow.length);
      if (to === null || to === at) return;
      e.preventDefault();
      inRow[to]?.focus();
      return;
    }
    const els = [...(nav.current?.querySelectorAll<HTMLElement>('.toc-item') ?? [])];
    const i = inRow[0] ? els.indexOf(inRow[0]) : -1; // 札に焦点があるときも、その行の項目から動く
    const next = i < 0 ? null : stepIndex(key, i, els.length);
    if (next === null) return;
    e.preventDefault();
    els[next]?.focus();
  };
  // 件数の札を押す：その節のコメントを選ぶ（密度ストリップの目盛り・番号の丸と同じ `focusThread`）。選んでいるコメントが、その節にあれば次へ（巡る）
  const pick = (ids: readonly string[], button: HTMLElement): void => {
    const tid = cycleNext(ids, useUi.getState().active);
    const thread = view.topic.threads.find((t) => t.id === tid);
    if (!thread) return;
    chooseThread(thread);
    useUi.getState().closeSideDrawer(); // 重ねて出している一覧（ドロワー）は、コメントを選んだら、しまう
    // 「あなたの番」の札は、選ぶと（見たことになって）なくなることがある：焦点が、消えた札に残って失われないよう、行の項目へ戻す
    const row = button.closest('li');
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) row?.querySelector<HTMLElement>('.toc-item')?.focus();
    });
  };
  return (
    <nav
      ref={nav}
      className="toc"
      aria-label="この資料の見出し"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); // 目次の外へ出た
      }}
    >
      <SectionHead foldKey="tocFolded" label="見出し" count={headings.length} />
      <ul hidden={folded}>
        {headings.map((h, i) => {
          const c = counts[i];
          const total = c?.ids.length ?? 0;
          const yours = c?.yoursIds.length ?? 0;
          const totalName = `この節のコメント ${total} 件を選ぶ`;
          const yoursName = `この節のあなたの番 ${yours} 件を選ぶ`;
          const cycle = (n: number): string => (n > 1 ? '（押すたびに、次のコメントへ）' : '');
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文字の見出しがありうる。順が、見出しの同一性
            <li key={i} className={i === active ? 'toc-row cur' : 'toc-row'}>
              <button
                type="button"
                className="toc-item"
                data-lv={indent[i]}
                style={{ '--lv': indent[i] } as CSSProperties}
                title={h.text}
                tabIndex={i === stop ? 0 : -1}
                aria-current={i === active ? 'location' : undefined}
                onFocus={() => setFocused(i)}
                onClick={() => {
                  const top = goTo(h);
                  if (top === null) return;
                  if (top !== 'frame') pin(i, top);
                  useUi.getState().closeSideDrawer(); // 重ねて出している一覧（ドロワー）は、見出しを選んだら、しまう
                }}
              >
                <span className="t">{h.text}</span>
              </button>
              {total ? (
                <span className="toc-ns">
                  <button
                    type="button"
                    className="toc-nb"
                    tabIndex={-1}
                    title={`${totalName}${cycle(total)}`}
                    aria-label={totalName}
                    onFocus={() => setFocused(i)}
                    onClick={(e) => pick(c?.ids ?? [], e.currentTarget)}
                  >
                    <span className="toc-n">{total}</span>
                  </button>
                  {yours ? (
                    <button
                      type="button"
                      className="toc-nb"
                      tabIndex={-1}
                      title={`${yoursName}${cycle(yours)}`}
                      aria-label={yoursName}
                      onFocus={() => setFocused(i)}
                      onClick={(e) => pick(c?.yoursIds ?? [], e.currentTarget)}
                    >
                      <span className="toc-n yours">
                        <CircleUser aria-hidden="true" focusable="false" />
                        {yours}
                      </span>
                    </button>
                  ) : null}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
