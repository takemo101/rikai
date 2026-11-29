// 見出しの目次：左の一覧の下に、この資料の見出し（H1〜H3）を出す。読んでいる見出しが強調され（スクロール連動）、押すとその見出しへ移り（キーボードの焦点も）、コメントのある節には、件数が付く。
// 見出しは、本文（`#article`）の DOM から集める（`outlineHeadings.ts`。サーバーは関係しない）：本文を描き終えるたび（版の切り替え・更新・差分の表示・コメントの増減）に、集め直す。
// 件数は、節（その見出しから、次の同じ階層以上の見出しまで）の、未解決のコメントの数（左の「ページ」の件数と同じ数え方）。あなたの番のものがあれば、青で目立たせる。
// **左の一覧の中だけに収まる**：本文・番号の層・範囲の枠・関連の線には、触れない（列を増やさない）。コメントの印を隠すモード（F56）でも、件数は出す（本文に重なる印ではなく、右のカードや「ページ」の件数と同じ、一覧の数）。
import { CircleUser } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { isYourTurn } from '../lib/turn';
import type { View } from '../lib/view';
import { locEl, useDoc } from '../store/doc';
import { useUi } from '../store/ui';
import { activeHeading, collectHeadings, type Heading, indentOf, MIN_HEADINGS, sectionCounts } from './outlineHeadings';

/** 読んでいる位置の線：本文の容器の上の余白の下端から、この距離（px）の下 */
const LINE_BELOW_PAD = 16;

const scrollerOf = (h: Heading | undefined): HTMLElement | null => h?.el.closest<HTMLElement>('#docscroll') ?? null;
const padTopOf = (scroller: HTMLElement): number => Number.parseFloat(getComputedStyle(scroller).paddingTop) || 0;

/** 押した見出しへ移した直後の、スクロール位置（その位置にいる間は、押した見出しを、読んでいる見出しにする：文末の短い節は、線まで上がれない） */
interface Lock {
  index: number;
  top: number;
}

/**
 * 読んでいる見出しの番号（-1：まだ、最初の見出しに着いていない）。本文の容器のスクロール・大きさの変化（画像の読み込みなど）で、測り直す
 * （`requestAnimationFrame` で 1 フレームに 1 回）。`pin`：押した見出しへ移した直後に呼ぶ（その見出しを、読んでいる見出しにする）
 */
function useActiveHeading(headings: readonly Heading[]): { active: number; pin: (index: number, top: number) => void } {
  const [active, setActive] = useState(-1);
  const lock = useRef<Lock | null>(null);
  const measureNow = useRef<() => void>(() => {});
  useEffect(() => {
    const scroller = scrollerOf(headings[0]);
    if (!scroller) {
      setActive(-1);
      return;
    }
    let raf = 0;
    const measure = (): void => {
      raf = 0;
      const box = scroller.getBoundingClientRect();
      const line = box.top + padTopOf(scroller) + LINE_BELOW_PAD;
      const atBottom =
        scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      let i = activeHeading(
        headings.map((h) => h.el.getBoundingClientRect().top),
        line,
        atBottom ? box.bottom : null,
      );
      const held = lock.current;
      if (held && Math.abs(scroller.scrollTop - held.top) < 2) i = held.index;
      else lock.current = null;
      setActive(i);
    };
    measureNow.current = measure;
    const schedule = (): void => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    scroller.addEventListener('scroll', schedule, { passive: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(scroller);
    const article = headings[0]?.el.closest('#article');
    if (article) ro.observe(article);
    measure();
    return () => {
      scroller.removeEventListener('scroll', schedule);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [headings]);
  const pin = (index: number, top: number): void => {
    lock.current = { index, top };
    measureNow.current();
  };
  return { active, pin };
}

/** 見出しへ移る：容器の上の余白の下に、見出しの上端をそろえる。キーボードの焦点も、見出しへ移す（見出しは、もともと、焦点を受けない：押した間だけ `tabindex="-1"`）。移したあとの、容器のスクロール位置（移せなければ null） */
function goTo(h: Heading): number | null {
  const scroller = scrollerOf(h);
  if (!scroller || !h.el.isConnected) return null;
  scroller.scrollTop += h.el.getBoundingClientRect().top - (scroller.getBoundingClientRect().top + padTopOf(scroller));
  h.el.tabIndex = -1;
  h.el.addEventListener('blur', () => h.el.removeAttribute('tabindex'), { once: true });
  h.el.focus({ preventScroll: true });
  return scroller.scrollTop;
}

export function Outline({ view }: { view: View }) {
  const model = useDoc((s) => s.model);
  const seen = useUi((s) => s.seen);
  // 本文を描き終えるたびに（model が変わる）、DOM から集め直す。古い見出しを残さない
  const headings = useMemo(() => {
    const article = model ? document.getElementById('article') : null;
    return article ? collectHeadings(article) : [];
  }, [model]);
  const counts = useMemo(() => {
    if (!model) return [];
    const items = view.topic.threads.flatMap((t) => {
      const el = t.resolved ? null : locEl(model.locs.get(t.id));
      return el ? [{ el, yours: isYourTurn(t, seen) }] : [];
    });
    return sectionCounts(headings, items);
  }, [model, headings, view.topic.threads, seen]);
  const { active, pin } = useActiveHeading(headings);
  const nav = useRef<HTMLElement>(null);

  // 読んでいる見出しが、一覧の外（下・上）に出ないように：左の一覧が、見えているときだけ
  // biome-ignore lint/correctness/useExhaustiveDependencies: 読んでいる見出しが変わったときだけ
  useEffect(() => {
    const item = nav.current?.querySelector('[aria-current]');
    const side = item?.closest('#side');
    if (item && side && getComputedStyle(side).visibility === 'visible') item.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (headings.length < MIN_HEADINGS) return null;
  const indent = indentOf(headings);
  return (
    <nav ref={nav} className="toc" aria-label="この資料の見出し">
      <div className="side-h">見出し</div>
      <ul>
        {headings.map((h, i) => {
          const c = counts[i];
          const name = c?.total ? `コメント ${c.total} 件${c.yours ? `（あなたの番 ${c.yours}）` : ''}` : '';
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文字の見出しがありうる。順が、見出しの同一性
            <li key={i}>
              <button
                type="button"
                className="toc-item"
                data-lv={indent[i]}
                style={{ '--lv': indent[i] } as CSSProperties}
                title={h.text}
                aria-current={i === active ? 'location' : undefined}
                onClick={() => {
                  const top = goTo(h);
                  if (top === null) return;
                  pin(i, top);
                  useUi.getState().closeSideDrawer(); // 重ねて出している一覧（ドロワー）は、見出しを選んだら、しまう
                }}
              >
                <span className="t">{h.text}</span>
                {c?.total ? (
                  <span className={c.yours ? 'toc-n yours' : 'toc-n'} title={name} role="img" aria-label={name}>
                    {c.yours ? <CircleUser aria-hidden="true" focusable="false" /> : null}
                    {c.total}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
