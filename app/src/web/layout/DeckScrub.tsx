// スライドの進み具合の線（動画のシークバーのように、スライドを選ぶ：操作帯 `DeckBar` の中央）。ポインターで押す（クリック）・つかんで動かす（ドラッグ）と、その位置のスライドへ移る。
// 線は、スライドの枚数 n で等分（左から i 番目の区間が i 番目のスライド：`scrubMath.ts`）。区間の境に、細い目盛り（枚数が多ければ、間引く）・現在のスライドの区間の真ん中に、つまみ（丸）。塗りは、いまの進み具合（段階も入る：`progress`）。
// 「わからない」（琥珀）・コメントあり（青）のスライドは、区間の真ん中の上に、小さな点（概観・左の一覧と同じ `slideStatus`。「解決済み」「なし」は出さない）。点は色だけの手がかりにしない：文字は、プレビュー・概観・左の一覧に出す。
// 移る：`go`（`jumpPos` ではなく `seekPos`：そのスライドの先頭＝最初の段階から。◀ ▶ と同じ規則）。**表示は、楽観的に書き換えない**（`aria-valuenow`・「n / N」は、枠の `slide-state`）：ただし、**ドラッグ中のつまみ・塗りだけ**は、ポインターの位置のスライド（頼んだ位置）に出す（枠の応えを待つと、つまみが、手から遅れる）。
// **頼む回数**：1 フレーム（`requestAnimationFrame`）に 1 回まで・同じ位置は、重ねて頼まない・待っているあいだに動いたら、最後の 1 つだけ。離した時点で、最後の位置が違えば、すぐ頼む。枠の切り替えの動きは、つかんでいる間、止める（`scrubbing` → `pageSlides.ts` が `fx` に反映）。
// プレビュー（動画のシークバーの形）：**マウス**が線の上にあるとき（押した状態も）、その位置の「n / N・題」と縮小図を、`document.body` へポータルで浮かせる（帯の `transform`・`overflow` の影響を受けない）。縮小図は、**すでにある絵（キャッシュ）だけ**：なければ、番号のカード（このために、撮影を頼まない）。
//   タッチ・ペンでは、縮小図は出さず、押している間だけ、「n / N・題」の札を出す。プレビューは、読み上げに出さない・操作を奪わない（`aria-hidden`・`pointer-events: none`）。
// キーボード（フォーカスがあるときだけ：スライダーの標準）：← →（1 枚）・Home End（最初・最後）・PageUp PageDown（5 枚）。IME の変換中・修飾キーつきは無視。**全体のショートカットではない**（この要素にフォーカスがあるときだけ）。
// 命令的な島（`PageFrame.tsx` → `mountDeckPart`）の中の別の React の根：`useView`（コメントの数）が要るので、呼ぶ側（`DeckBar`）が `QueryClientProvider` で包む。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SLIDE_GOTO_WAIT_MS, type SlidePos, type SlideStatus, seekPos } from '../../shared/slides';
import { isImeKey } from '../lib/keys';
import { useView } from '../lib/view';
import { useDoc } from '../store/doc';
import { slidesStore, useSlides } from '../store/slides';
import { STATUS_TEXT, summaryOf } from './SlideList';
import { SlideThumb } from './SlideThumb';
import { keyTarget, previewPosition, slideAt, tickStride } from './scrubMath';

/** つまみ・目盛りの位置（線の幅に対する %）：`i` 番目の区間の、`frac`（0〜1）の所 */
const pct = (i: number, frac: number, n: number): string => `${Number((((i + frac) / n) * 100).toFixed(3))}%`;

/**
 * 「頼む」係：1 フレームに 1 回まで・同じ位置は重ねて頼まない・最後の 1 つだけが効く。
 * `base()`：いま頼んでいる位置（直近に頼んだ位置：`SLIDE_GOTO_WAIT_MS` のうちは、枠の `slide-state` を待たずに、それを基準にする）。なければ、枠が知らせた現在のスライド。
 */
function useSeeker(): {
  request: (idx: number, now?: boolean) => void;
  current: () => number;
  cancel: () => void;
} {
  const s = useRef({ raf: 0, want: -1, last: -1, lastAt: Number.NEGATIVE_INFINITY });

  const base = useCallback((): number => {
    const st = s.current;
    return performance.now() - st.lastAt < SLIDE_GOTO_WAIT_MS ? st.last : slidesStore.getState().cur;
  }, []);

  const cancel = useCallback((): void => {
    const st = s.current;
    if (st.raf) cancelAnimationFrame(st.raf);
    st.raf = 0;
    st.want = -1;
  }, []);

  const flush = useCallback((): void => {
    const st = s.current;
    if (st.raf) cancelAnimationFrame(st.raf);
    st.raf = 0;
    const idx = st.want;
    st.want = -1;
    if (idx < 0 || idx === base()) return;
    const { items, go } = slidesStore.getState();
    const pos: SlidePos | null = seekPos(items, idx);
    if (!pos || !go) return;
    st.last = idx;
    st.lastAt = performance.now();
    go(pos);
  }, [base]);

  const request = useCallback(
    (idx: number, now = false): void => {
      const st = s.current;
      st.want = idx;
      if (now) flush();
      else if (!st.raf)
        st.raf = requestAnimationFrame(() => {
          st.raf = 0;
          flush();
        });
    },
    [flush],
  );

  const current = useCallback((): number => (s.current.want >= 0 ? s.current.want : base()), [base]);
  useEffect(() => cancel, [cancel]);
  return { request, current, cancel };
}

interface Preview {
  /** ポインターの画面の x */
  x: number;
  idx: number;
  /** タッチ・ペン：縮小図を出さない（押している間の札だけ） */
  touch: boolean;
}

export function DeckScrub() {
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const step = useSlides((s) => s.step);
  const n = items.length;
  const view = useView();
  const model = useDoc((s) => s.model);
  const slideOf = view && model && model.key === view.key ? model.slideOf : undefined;
  const threads = view?.topic.threads;
  const page = view?.page;
  const sums = useMemo(
    () => summaryOf(threads && page ? threads.filter((t) => t.page === page) : [], slideOf, n),
    [threads, page, slideOf, n],
  );

  const barRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const pointer = useRef<number | null>(null); // つかんでいるポインターの ID（なければ null）
  const grabbed = useRef<{ left: number; width: number } | null>(null); // つかんだ時点の線の位置・幅（つかんでいる間の x → スライドは、これで決める：帯の中身が変わって線が動いても、ずれない）
  const seeker = useSeeker();
  const [drag, setDrag] = useState<number | null>(null); // つかんでいる間の、ポインターの位置のスライド
  const [pv, setPv] = useState<Preview | null>(null);
  const [trackW, setTrackW] = useState(0);

  // 線の幅（目盛りの間引き）：大きさが変わったら測り直す
  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = (): void => {
      const w = el.getBoundingClientRect().width;
      setTrackW((prev) => (prev === w ? prev : w));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 外れる（ページを移る・枠の作り直し・通常へ）とき、つかんだままにしない
  useEffect(
    () => () => {
      pointer.current = null;
      slidesStore.getState().setScrubbing(false);
    },
    [],
  );

  if (n === 0) {
    return (
      <div className="dk-bar" aria-hidden="true">
        <span className="dk-track">
          <i className="dk-fill" style={{ width: '0%' }} />
        </span>
      </div>
    );
  }

  const at = (clientX: number): number => {
    const r = grabbed.current ?? trackRef.current?.getBoundingClientRect();
    return r ? slideAt(clientX, r, n) : 0;
  };
  const pos = { cur, step };
  // つかんでいる間は、ポインターの位置（頼んだ位置：先頭＝最初の段階）に、つまみ・塗りを出す
  const shown = (drag !== null ? seekPos(items, drag) : null) ?? pos;
  const steps = items[shown.cur]?.steps ?? 0;
  const progress = Math.min(1, (shown.cur + (steps ? shown.step / steps : 1)) / n);
  const title = items[cur]?.title ?? '';

  const stride = tickStride(n, trackW);
  const ticks: number[] = [];
  for (let i = stride; i < n; i += stride) ticks.push(i);

  const end = (): void => {
    pointer.current = null;
    grabbed.current = null;
    setDrag(null);
    slidesStore.getState().setScrubbing(false);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (pointer.current !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const idx = at(e.clientX);
    if (idx < 0) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // 取り込めなくても、線の上の動きは、拾える（外へ出たときだけ、途切れる）
    }
    pointer.current = e.pointerId;
    const r = trackRef.current?.getBoundingClientRect();
    grabbed.current = r ? { left: r.left, width: r.width } : null;
    slidesStore.getState().setScrubbing(true);
    setDrag(idx);
    setPv({ x: e.clientX, idx, touch: e.pointerType !== 'mouse' });
    seeker.request(idx);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (pointer.current === e.pointerId) {
      const idx = at(e.clientX);
      setDrag(idx);
      setPv({ x: e.clientX, idx, touch: e.pointerType !== 'mouse' });
      seeker.request(idx);
    } else if (pointer.current === null && e.pointerType === 'mouse') {
      setPv({ x: e.clientX, idx: at(e.clientX), touch: false });
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (pointer.current !== e.pointerId) return;
    seeker.request(at(e.clientX), true); // 離した位置が、最後に頼んだ位置と違えば、いますぐ（次のフレームを待たない）
    end();
    setPv(e.pointerType === 'mouse' ? { x: e.clientX, idx: at(e.clientX), touch: false } : null);
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (pointer.current !== e.pointerId) return;
    seeker.cancel(); // 取り消し：待っている頼みは、出さない（すでに頼んだ分は、そのまま）
    end();
    setPv(null);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (isImeKey(e.nativeEvent) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const to = keyTarget(e.key, seeker.current(), n);
    if (to === null) return;
    e.preventDefault();
    seeker.request(to);
  };

  const hovered = pv ? items[pv.idx] : undefined;
  const status = pv ? sums[pv.idx]?.status : undefined;

  return (
    <div
      ref={barRef}
      className="dk-bar"
      role="slider"
      tabIndex={0}
      aria-label="スライドを選ぶ"
      aria-orientation="horizontal"
      aria-valuemin={1}
      aria-valuemax={n}
      aria-valuenow={cur + 1}
      aria-valuetext={`${cur + 1} / ${n}：${title}`}
      data-scrub={drag !== null ? '1' : undefined}
      onPointerDown={onPointerDown}
      onPointerEnter={onPointerMove}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={(e) => {
        if (pointer.current === e.pointerId) onPointerCancel(e);
      }}
      onPointerLeave={(e) => {
        if (pointer.current === null && e.pointerType === 'mouse') setPv(null);
      }}
      onKeyDown={onKeyDown}
    >
      <span ref={trackRef} className="dk-track" aria-hidden="true">
        <i className="dk-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
        {ticks.map((i) => (
          <b key={i} className="dk-tick" style={{ left: pct(i, 0, n) }} />
        ))}
        {sums.map((sum, i) =>
          sum.status === 'confused' || sum.status === 'open' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: 位置（スライドの番号）そのものが、点の同一性
            <s key={i} className="dk-dot" data-status={sum.status} style={{ left: pct(i, 0.5, n) }} />
          ) : null,
        )}
        <span className="dk-thumb" style={{ left: pct(shown.cur, 0.5, n) }} />
      </span>
      {pv && hovered ? (
        <ScrubPreview
          x={pv.x}
          idx={pv.idx}
          n={n}
          title={hovered.title}
          statusId={status && status !== 'none' ? status : ''}
          touch={pv.touch}
          bar={barRef}
          item={hovered}
        />
      ) : null}
    </div>
  );
}

interface PreviewProps {
  x: number;
  idx: number;
  n: number;
  title: string;
  /** 理解の状態（`slideStatus`）：なし（`none`）は、空 */
  statusId: SlideStatus | '';
  touch: boolean;
  bar: React.RefObject<HTMLDivElement | null>;
  item: React.ComponentProps<typeof SlideThumb>['item'];
}

/** ポインターの上に浮かぶ、その位置のスライドの縮小図と「n / N・題」。`document.body` に出す（帯の `transform`・`overflow` の外）。置く位置は、描くたびに測り直す（出してから大きさを測る：ちらつかない） */
function ScrubPreview({ x, idx, n, title, statusId, touch, bar, item }: PreviewProps) {
  const status = statusId ? STATUS_TEXT[statusId] : '';
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const b = bar.current?.getBoundingClientRect();
    if (!el || !b) return;
    const p = previewPosition(
      x,
      b,
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    el.style.left = `${Math.round(p.left)}px`;
    el.style.top = `${Math.round(p.top)}px`;
    el.dataset.placement = p.placement;
  });
  return createPortal(
    <div ref={ref} className="dk-pv" aria-hidden="true" data-kind={touch ? 'label' : 'thumb'}>
      {touch ? null : <SlideThumb index={idx} item={item} passive className="dk-pv-thumb" />}
      <div className="dk-pv-cap">
        <span className="dk-pv-n">{`${idx + 1} / ${n}`}</span>
        <span className="dk-pv-t">{title}</span>
        {status ? (
          <span className="dk-pv-s" data-status={statusId}>
            {status}
          </span>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
