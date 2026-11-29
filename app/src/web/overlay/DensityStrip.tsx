// 密度ストリップ（F65）：本文の右端の細い縦の帯。資料全体で、コメントがどこにあるかを、目盛り（スレッド 1 つに 1 つ）で見せる。
// 目盛りを押すと、そのコメントの対象へスクロールし、右のカードを選ぶ（本文の強調を押すのと同じ：`closeSolo`＋`focusThread`）。帯の中の薄い枠が、いま見えている範囲。
//
// **本文の列・幅・折り返しを変えない**：帯は、`#docscroll` の外（`#doc` の子）の絶対位置で、本文の右の余白（スクロールバーの内側）に置く。`#docscroll` の中の番号の層（`#badges`）・範囲の枠・関連の線には触れない。
// 帯の外側（`#density`）は、イベントを受けない（`pointer-events: none`）：目盛りの外では、文字の選択・範囲のドラッグ・スクロールバーを、妨げない。
// 置き直す契機は、`Overlays` と同じ（DocModel の変化・`ResizeObserver`〔本文・`#docscroll`。Mermaid・KaTeX・draw.io・画像の、後からの高さの変化も、ここで拾う〕・画像の読み込み・窓の大きさ・左の一覧の開閉・右の幅）。
// スクロールでは、置き直さない：見えている範囲の枠だけ、直接書き換える。
// 出さないとき：コメントの印を隠している間（`ui.marks`。F56）・目盛りがない・本文が 1 画面に収まる・本文の右の空きが足りない（狭い窓。本文に重ねない）・版を並べて比べている間（`view` が null）。
import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { OverlaysProps } from '../contracts';
import { frameOf } from '../doc/render/blocks';
import { $, trunc } from '../lib/dom';
import { clamp } from '../lib/geom';
import { quoteOf } from '../panel/logic';
import { type DocModel, type ThreadLoc, useDoc } from '../store/doc';
import { useUi } from '../store/ui';
import { chooseThread } from './chooseThread';
import {
  docRatio,
  hitExtents,
  orderTicks,
  STRIP_GAP,
  STRIP_INSET_BOTTOM,
  STRIP_INSET_TOP,
  STRIP_W,
  stepIndex,
  stripShown,
  TICK_LABEL,
  TICK_SIZE,
  tabStop,
  tickKind,
  viewportOf,
} from './strip';

interface Tick {
  tid: string;
  /** 本文の番号（番号の丸・カードと同じ） */
  n: number;
  /** 本文全体の高さに対する位置（0〜1） */
  ratio: number;
}

interface Placed {
  top: number;
  height: number;
  right: number;
  ticks: Tick[];
}

/** 対象の上端（ビューポート）。見えない所（閉じた `<details>` の中・本文から外れた古い要素）は null */
function topOf(loc: ThreadLoc | undefined): number | null {
  if (!loc || loc.kind === 'none') return null;
  if (loc.kind === 'text') {
    const first = loc.marks[0];
    return first?.isConnected ? (first.getClientRects()[0]?.top ?? null) : null; // 文：最初の強調の、最初の行（番号の丸と同じ）
  }
  if (!loc.el.isConnected) return null;
  const r = loc.el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  if (loc.kind === 'block') return r.top;
  // 画像・図の中の範囲：範囲の上端（番号の丸と同じ）。極端な比率でも、ブロックの外へは出さない
  const m = (loc.frame.isConnected ? loc.frame : frameOf(loc.el)).getBoundingClientRect();
  return m.height ? clamp(m.top + loc.rect.y * m.height, r.top, r.bottom) : r.top;
}

/** 目盛りの位置を測る。出さないときは null */
function measure(
  scroller: HTMLElement,
  article: HTMLElement,
  model: DocModel,
  threadIds: ReadonlySet<string>,
): Placed | null {
  const host = scroller.offsetParent;
  if (!(host instanceof HTMLElement)) return null;
  const sr = scroller.getBoundingClientRect();
  const room = sr.left + scroller.clientLeft + scroller.clientWidth - article.getBoundingClientRect().right;
  const height = scroller.clientHeight - STRIP_INSET_TOP - STRIP_INSET_BOTTOM;
  const ticks: Tick[] = [];
  for (const [tid, n] of model.nums) {
    if (!threadIds.has(tid)) continue;
    const top = topOf(model.locs.get(tid));
    if (top !== null) ticks.push({ tid, n, ratio: docRatio(top, sr.top, scroller.scrollTop, scroller.scrollHeight) });
  }
  if (
    !stripShown({
      count: ticks.length,
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      room,
      stripHeight: height,
    })
  )
    return null;
  return {
    top: scroller.offsetTop + STRIP_INSET_TOP,
    height,
    right: host.clientWidth - (scroller.offsetLeft + scroller.clientLeft + scroller.clientWidth) + STRIP_GAP,
    ticks: orderTicks(ticks),
  };
}

const same = (a: Placed | null, b: Placed | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.top === b.top &&
    a.height === b.height &&
    a.right === b.right &&
    a.ticks.length === b.ticks.length &&
    a.ticks.every((t, i) => t.tid === b.ticks[i]?.tid && t.n === b.ticks[i]?.n && t.ratio === b.ticks[i]?.ratio));

export function DensityStrip({ view, scrollRef }: OverlaysProps) {
  const marks = useUi((s) => s.ui.marks);
  const layoutKey = useUi((s) => s.ui); // 左の一覧の開閉・右の幅：本文の高さが変わらず、位置だけ動くこともある
  const active = useUi((s) => s.active);
  const model = useDoc((s) => s.model);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [last, setLast] = useState<string | null>(null); // Tab で止まる 1 つ（直前にフォーカスした目盛り）
  const viewRef = useRef(view);
  viewRef.current = view;
  const stripRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  // 見えている範囲の枠：スクロールのたびに、直接書き換える（React を通さない）
  const paintFrame = useCallback(() => {
    const el = frameRef.current;
    const sc = scrollRef.current;
    if (!el || !sc) return;
    const v = viewportOf(sc.scrollTop, sc.clientHeight, sc.scrollHeight);
    el.style.top = `${v.top * 100}%`;
    el.style.height = `${v.height * 100}%`;
  }, [scrollRef]);

  const place = useRef(() => {});
  place.current = () => {
    const scroller = scrollRef.current;
    const v = viewRef.current;
    const m = useDoc.getState().model;
    const article = scroller ? $('#article', scroller) : null;
    if (!scroller || !article || !v || !m || m.key !== v.key || !useUi.getState().ui.marks) {
      setPlaced((p) => (p === null ? p : null));
      return;
    }
    // 本文を描き直している途中（古い DocModel の要素が、本文から外れている）：新しい DocModel が届くまで、いまの帯を、そのままにする
    const first = m.blocks[0];
    if (first && !first.el.isConnected) return;
    const next = measure(scroller, article, m, new Set(v.topic.threads.map((t) => t.id)));
    setPlaced((p) => (same(p, next) ? p : next));
  };
  const schedule = useRef(() => {});
  schedule.current = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      place.current();
    });
  };

  // DocModel・ページ・トピックのスレッド・印の表示が変わった：すぐ置く
  const threads = view?.topic.threads;
  // biome-ignore lint/correctness/useExhaustiveDependencies: これらが、置き直す契機
  useLayoutEffect(() => {
    place.current();
  }, [model, view?.key, threads, marks]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: layoutKey が、契機
  useEffect(() => {
    schedule.current();
  }, [layoutKey]);

  // 本文の大きさが変わるとき（図の描画・数式・画像の読み込み・折りたたみ・幅の変更・窓）。本文の要素は、DocModel ごとに、つなぎ直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: model が変わると、本文（#article）の要素が、作り直されることがある
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const article = $('#article', scroller);
    const go = (): void => schedule.current();
    const ro = new ResizeObserver(go);
    ro.observe(scroller);
    if (article) {
      ro.observe(article);
      article.addEventListener('load', go, true);
      article.addEventListener('error', go, true);
    }
    window.addEventListener('resize', go);
    return () => {
      ro.disconnect();
      article?.removeEventListener('load', go, true);
      article?.removeEventListener('error', go, true);
      window.removeEventListener('resize', go);
    };
  }, [scrollRef, model]);

  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  // スクロール：見えている範囲の枠だけ動かす。帯を出した直後・置き直しの直後にも、合わせる
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    scroller.addEventListener('scroll', paintFrame, { passive: true });
    return () => scroller.removeEventListener('scroll', paintFrame);
  }, [scrollRef, paintFrame]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 置き直した（placed）あと、枠を合わせる
  useLayoutEffect(() => {
    paintFrame();
  }, [placed, paintFrame]);

  const ticks = useMemo(() => {
    const byId = new Map(threads?.map((t) => [t.id, t]));
    const known = (placed?.ticks ?? []).flatMap((t) => {
      const thread = byId.get(t.tid);
      return thread ? [{ ...t, thread }] : [];
    });
    const hits = hitExtents(
      known.map((t) => t.ratio * (placed?.height ?? 0)),
      placed?.height ?? 0,
    );
    return known.map((t, i) => {
      const kind = tickKind(t.thread, view?.topic.meta.pending);
      const quote = trunc(quoteOf(t.thread).replace(/\s+/g, ' ').trim(), 40);
      return { ...t, kind, quote, hit: hits[i] ?? { up: 0, down: 0 } };
    });
  }, [placed, threads, view?.topic.meta.pending]);

  if (!marks || !placed || !ticks.length) return null;

  // 目盛りを押す：本文の強調を押すのと同じ（`chooseThread`）
  const choose = (tid: string): void => {
    const thread = viewRef.current?.topic.threads.find((t) => t.id === tid);
    if (thread) chooseThread(thread);
  };
  // 矢印・Home・End：目盛りの間を動く（目盛りの数だけ Tab を止めない：roving tabindex）
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const els = [...(stripRef.current?.querySelectorAll<HTMLButtonElement>('.ds-tick') ?? [])];
    const i = els.findIndex((b) => b === document.activeElement);
    const next = i < 0 ? null : stepIndex(e.key, i, els.length);
    if (next === null) return;
    e.preventDefault();
    els[next]?.focus();
  };
  const stop = tabStop(
    ticks.map((t) => t.tid),
    last,
    active,
    (id) => ticks.find((t) => t.tid === id)?.kind === 'mine',
  );

  return (
    <div
      id="density"
      ref={stripRef}
      role="toolbar"
      aria-orientation="vertical"
      aria-label="コメントの位置（資料全体。矢印キーで移動）"
      style={{
        top: `${placed.top}px`,
        height: `${placed.height}px`,
        right: `${placed.right}px`,
        width: `${STRIP_W}px`,
      }}
      onKeyDown={onKeyDown}
    >
      <div className="ds-track" aria-hidden="true">
        <div className="ds-frame" ref={frameRef} />
      </div>
      {ticks.map((t) => {
        const label = `コメント ${t.n}（${TICK_LABEL[t.kind]}）`;
        return (
          <button
            key={t.tid}
            type="button"
            className={`ds-tick ds-${t.kind}`}
            data-tid={t.tid}
            data-kind={t.kind}
            style={
              {
                top: `${t.ratio * placed.height - t.hit.up}px`,
                height: `${t.hit.up + t.hit.down}px`,
                '--up': `${t.hit.up}px`,
                '--w': `${TICK_SIZE[t.kind].w}px`,
                '--h': `${TICK_SIZE[t.kind].h}px`,
              } as CSSProperties
            }
            tabIndex={t.tid === stop ? 0 : -1}
            aria-label={label}
            aria-current={t.tid === active ? 'true' : undefined}
            title={t.quote ? `${label}：${t.quote}` : label}
            onFocus={() => setLast(t.tid)}
            onClick={() => choose(t.tid)}
          />
        );
      })}
    </div>
  );
}
