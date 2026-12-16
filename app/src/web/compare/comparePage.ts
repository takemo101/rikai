// 完全な HTML のページ（`PageInfo.kind` が `html`）を、版を並べて比べる画面（F44）の本体（命令的な島）。Markdown の `compare.ts` とは別：HTML のページは、ブロックの行がなく、**見た目（枠 2 つ）と、ソースの差分**で比べる。
// 上：左右の版の、**読み取り専用の枠**（`appFrameDom` の `page`：`/appframe/<トピック>/<ページ>/<版>/page`・`sandbox="allow-scripts"`・`allow-same-origin` なし）を、左右に 1 つずつ。幅・外観は、比較用ツールバー（`compareFrames.ts`）が、
// 左右そろえて変える（`registerFrame` の `remember: false`：本文の枠の覚えに、混ぜない）。枠の中の状態（タブ・スライダー）は、左右で共有しない。コメントの入口・要素を選ぶ入口は、ない。
// 下：HTML のソースの差分（`sourceDiff.ts`：行ごと）。折りたたみ（開いたとき、はじめて組み立てる：変更の行が多くても、開くまで、重い描画をしない）。左右の版の本文（HTML のソース）は、通常の表示と同じ取得（`usePage`）。
// 描き直しのたびに、いまの枠を、橋から外す（`releaseApps`）。読み込みの失敗（枠の橋の知らせが来ない）は、その枠に説明と「もう一度読み込む」を出す（本文の枠と同じ）。

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { hasDeck } from '../../shared/deck-scan';
import { followsTheme } from '../../shared/htmlapp-theme';
import { PAGE_DOC_RATE, parsePageDoc } from '../../shared/htmlpage-bridge';
import { reveal } from '../../shared/reveal';
import { SLIDE_H, SLIDE_W } from '../../shared/slide-stage';
import { appFrameDom } from '../htmlapp/apps';
import { registerFrame } from '../htmlapp/frameBridge';
import { type AppFrame, framesIn, releaseApps } from '../htmlapp/frameRegistry';
import { compareFrameState } from '../htmlapp/frameState';
import { createPageLoad } from '../htmlpage/pageLoad';
import { createPageSlides } from '../htmlpage/pageSlides';
import { h } from '../lib/dom';
import { holdLast } from '../lib/rate';
import { resolvedTheme } from '../lib/theme';
import { createSlidesStore } from '../store/slides';
import { CompareSlides } from './CompareSlides';
import { type CompareInput, sideView } from './compare';
import { diffLines, type SourceDiff, sourceItems } from './sourceDiff';

export interface PageCompareResult {
  /** 動く枠（左右のページ）。比較用ツールバーが、まとめて幅・外観を変える */
  frames: readonly AppFrame[];
  /** ソースの差分の件数（片方の版が取れていないときは null） */
  source: { added: number; removed: number; limited: boolean } | null;
  /** 左右とも、スライドのあるページ：枠は、スライド表示（`?deck=1`・1920×1080 の舞台）。幅の切り替えは、効かない */
  deck: boolean;
}

/** ソースの差分に出す、1 行の文字数の上限（ミニファイされた巨大な 1 行で、画面を固めない）。超えた分は、数で知らせる */
export const LINE_SHOW_MAX = 2000;
/** ソースの差分に描く、行の数の上限（巨大な差分で、画面を固めない）。超えた分は、数で知らせる */
export const LINES_SHOW_MAX = 4000;

/** 差分の 1 行：行番号（左・右）・印（`+`・`-`・空白：色だけにしない）・文字（`reveal` で、見えない文字を見える形に） */
function lineEl(op: { t: 'eq' | 'del' | 'ins'; s: string; a: number | null; b: number | null }): HTMLElement {
  const text =
    op.s.length > LINE_SHOW_MAX
      ? `${op.s.slice(0, LINE_SHOW_MAX)}…（以降 ${op.s.length - LINE_SHOW_MAX} 文字は省略）`
      : op.s;
  return h(
    'div',
    { class: 'srcline', 'data-t': op.t },
    h('span', { class: 'srcno', 'aria-hidden': 'true', text: op.a ?? '' }),
    h('span', { class: 'srcno', 'aria-hidden': 'true', text: op.b ?? '' }),
    h('span', { class: 'srcsign', text: op.t === 'ins' ? '+' : op.t === 'del' ? '−' : ' ' }),
    h('span', { class: 'srctext', text: reveal(text) }),
  );
}

/** 差分の本体（行の並び）を、組み立てる。変更の前後の数行だけ（続きは、数に畳む）。描く行の上限を超えたら、そこで切って、数で知らせる */
function diffBody(d: SourceDiff): HTMLElement {
  const items = sourceItems(d.ops);
  const body = h('div', { class: 'srcdiff', role: 'group', 'aria-label': 'HTML のソースの差分（左から右へ）' });
  let shown = 0;
  for (const it of items) {
    if (shown >= LINES_SHOW_MAX) {
      body.append(
        h('div', { class: 'srcskip', text: `以降の行は、省略しました（描く行の上限 ${LINES_SHOW_MAX} 行）` }),
      );
      break;
    }
    if (it.kind === 'skip') body.append(h('div', { class: 'srcskip', text: `… 同じ ${it.lines} 行 …` }));
    else {
      body.append(lineEl(it.op));
      shown++;
    }
  }
  return body;
}

/** ソースの差分：件数と、折りたたみ。同じソースなら、変更がないことだけ */
function sourceSection(left: string, right: string): { el: HTMLElement; summary: PageCompareResult['source'] } {
  const d = diffLines(left, right);
  const summary = { added: d.added, removed: d.removed, limited: d.limited };
  if (left === right)
    return {
      el: h('p', { class: 'cmpnote srcsame', text: 'HTML のソースは、左右で同じです（変更はありません）' }),
      summary,
    };
  const note = d.limited
    ? '変更が多すぎて、行の対応づけをしていません（変更のある部分を、削除と追加として並べています）'
    : null;
  const details = h(
    'details',
    { class: 'diffbox cmpsrc' },
    h('summary', { text: `HTML のソースの差分（左 → 右）：追加 ${d.added} 行・削除 ${d.removed} 行` }),
  );
  let built = false;
  details.addEventListener('toggle', () => {
    if (!details.open || built) return;
    built = true;
    if (note) details.append(h('div', { class: 'diffnote', text: note }));
    details.append(diffBody(d));
  });
  return { el: details, summary };
}

/** 片側（左・右）の欄：版の札（狭い窓で、どちらの版か分かるように）と、枠の置き場。枠を登録するのは、画面に付けたあと（幅を測る） */
function cellEl(side: 'l' | 'r', version: number, available: boolean, deck: boolean): HTMLElement {
  const name = side === 'l' ? '左' : '右';
  if (!available) return h('div', { class: `cmpcell cmpgap cmp${side}`, 'aria-hidden': 'true' });
  return h(
    'div',
    { class: `cmpcell htmlpage cmp${side}${deck ? ' deckcell' : ''}` },
    h('span', { class: 'cmpside', text: `${name} v${version}` }),
  );
}

export function renderPageCompare(el: HTMLElement, input: CompareInput): PageCompareResult {
  const { view, left, right } = input;
  const cleanups: Array<() => void> = []; // 枠を外すとき（`releaseApps`）に、いっしょに片づけるもの
  releaseApps(el); // いまの枠（描き直しで消える）を、橋から外す
  const sides = [
    { side: 'l' as const, ...left, label: '左' },
    { side: 'r' as const, ...right, label: '右' },
  ];
  const both = left.md !== null && right.md !== null;
  // 両方の版がスライドのあるページ：枠はスライド表示（`?deck=1`）・スライドの一覧（変わったスライドに印）を足す。片方でも違えば、いまの画面のまま
  const deck = both && hasDeck(left.md as string) && hasDeck(right.md as string);
  const cells = sides.map((s) => cellEl(s.side, s.version, s.md !== null, deck));
  const source = both ? sourceSection(left.md as string, right.md as string) : null;
  el.replaceChildren(h('div', { class: 'cmprow', 'data-status': 'same' }, cells));
  const stores = { l: createSlidesStore(), r: createSlidesStore() };
  if (deck) {
    const host = h('div', { class: 'cmpslides-host' }); // 目印（CSS の規則はない）：スライドの一覧の根の置き場。e2e（`slide-compare.spec.ts`）が、スライドでない比べる画面に出ないことを見る
    el.append(host);
    /** 押した行：左右の枠を、同じ `id` のスライドへ（`goto`）。その版にないスライドは、その枠を動かさない */
    const pick = (id: string): void => {
      for (const st of [stores.l.getState(), stores.r.getState()]) {
        const at = st.items.findIndex((it) => it.id === id);
        if (at >= 0) st.go?.(at);
      }
    };
    const root = createRoot(host);
    root.render(
      createElement(CompareSlides, {
        left: { version: left.version, store: stores.l },
        right: { version: right.version, store: stores.r },
        onPick: pick,
      }),
    );
    // 描き直し・閉じるで、枠を橋から外すとき（`releaseApps`）、一覧の根も外す（React の描画の最中でなく、あとで）
    cleanups.push(() => queueMicrotask(() => root.unmount()));
  }
  if (source) el.append(source.el);
  // 枠は、画面に付けてから登録する（置き場の幅を測る）
  sides.forEach((s, i) => {
    const cell = cells[i] as HTMLElement;
    if (s.md === null) return;
    const follows = followsTheme(s.md);
    const state = compareFrameState(input.frames.width, input.frames.mode, resolvedTheme(), follows);
    const sv = sideView(view, s.version);
    const { wrap, iframe } = appFrameDom(sv, 0, null, state.mode, {
      title: `${s.label}の版（v${s.version}）のページ（隔離されています）`,
      eager: true,
      page: true,
      deck,
    });
    const load = createPageLoad(iframe, {
      // `100vh` の循環：橋が検出したら、枠を、本文の見える高さ（比べる画面の見出しの下）に固定する。左右の枠が、別々に固定する（枠の中でスクロールする：`htmlpage/pageFit.ts`）。
      // スライド表示の枠は、1920×1080 に固定（高さは定数：固定しない：`fit` を渡さない）
      fit: deck
        ? undefined
        : {
            visible: () => {
              const sc = el.closest<HTMLElement>('#docscroll');
              return sc ? sc.clientHeight - (sc.querySelector<HTMLElement>('.cmphead')?.offsetHeight ?? 0) : null;
            },
          },
      onRetry: () => iframe.setAttribute('src', iframe.getAttribute('src') ?? ''), // 同じ URL で、読み込み直す（枠の中の文書には、触れない）
    });
    cell.append(wrap, load.note);
    if (deck) {
      // スライド表示の枠：読み取り専用（動きは止める・強調しない）。1920×1080 の舞台を、欄の幅に縮める。スライドの一覧・位置は、その枠の置き場（`stores`）へ
      const slides = createPageSlides(iframe, {
        key: sv.key,
        store: stores[s.side],
        compare: true,
        onArrive: load.arrived,
      });
      // 比べる画面にはコメントの土台がない：`page-doc` の検査・頻度の上限は、ここ（通常は `pageComments.ts`）
      const docGate = holdLast(PAGE_DOC_RATE, (data: object) => {
        const next = parsePageDoc(data, { deck: true });
        if (next) slides.onDoc(next);
      });
      const frame = registerFrame(iframe, i, false, follows, state, {
        remember: false,
        onEsc: input.onEsc,
        // `resize`・`pin` は、枠の高さが定数のため、受けない（`auto=false`）：`load.handlers` は渡さない
        onOther: (data) => {
          if ('type' in data && data.type === 'page-doc') docGate.push(data);
          else slides.onMessage(data);
        },
        stage: { w: SLIDE_W, h: SLIDE_H },
      });
      frame.onRelease(() => {
        docGate.dispose();
        slides.dispose();
        load.dispose();
        for (const fn of cleanups.splice(0)) fn();
      });
      return;
    }
    const frame = registerFrame(iframe, i, true, follows, state, {
      remember: false,
      onEsc: input.onEsc,
      ...load.handlers,
    });
    frame.onRelease(load.dispose);
  });
  return { frames: framesIn(el), source: source?.summary ?? null, deck };
}
