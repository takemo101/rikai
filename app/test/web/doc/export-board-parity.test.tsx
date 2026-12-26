// @vitest-environment jsdom
// ボードの書き出し（F80）と、画面の、**作りの一致**：画面の部品（`FrameCard`・`FrameCaption`・`BoardControls`・`BoardBar`・`BoardStrip`・`FrameList`・`FrameImage`）を、React で描いた HTML と、書き出しの組み立て（`exportBoardDom.ts`）が作る要素が、
// **同じ要素・同じクラス・同じ名前（`aria-label`・`title`）・同じ文字**であること（画面の `board.css` が、書き出しにも、そのまま効く前提）。ずれたら、どちらかが直された印：落ちる。
// 比べないもの（書き出しだけ・画面だけ）：`id`・`data-*`（実行部が使う）・`style`・`tabindex`・画像の中身（画面は `<img>`・書き出しは背景の画像のクラス：`.bd-fimg` は、名前〔代替の文字〕だけを比べる）・lucide のクラスの接尾辞・畳んだ状態のための `hidden` の要素。
// 絵（lucide）は、画面の `lucide-react` が描く絵と、線の形（`d` など）を突き合わせる。
import { render } from '@testing-library/react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Film,
  Layers,
  LayoutGrid,
  Maximize,
  Maximize2,
  Minus,
  PanelLeft,
  Plus,
  Volume2,
} from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, test } from 'vitest';
import type { Board } from '../../../src/shared/board';
import { BoardBar } from '../../../src/web/board/BoardBar';
import { BoardControls } from '../../../src/web/board/BoardControls';
import { BoardStrip } from '../../../src/web/board/BoardStrip';
import { picsOf } from '../../../src/web/board/compareMath';
import { FrameCaption } from '../../../src/web/board/FrameCaption';
import { FrameCard } from '../../../src/web/board/FrameCard';
import { FrameImage } from '../../../src/web/board/FrameImage';
import {
  captionEl,
  cardEl,
  controlsEl,
  filmEl,
  frameImageEl,
  ICONS,
  listEl,
  topEl,
} from '../../../src/web/doc/export/exportBoardDom';
import { FrameList } from '../../../src/web/layout/FrameList';
import type { View } from '../../../src/web/lib/view';
import { resetBoardSel, useBoardSel } from '../../../src/web/store/boardSel';
import { resetAll } from '../helpers';

const asset = (rev: number, hist: Array<{ image: string; rev: number }> = []) => ({
  w: 800,
  h: 600,
  sha: '0123456789abcdef',
  rev,
  hist: hist.map((h) => ({ ...h, w: 800, h: 600, sha: '0000000000000001' })),
});
const BOARD: Board = {
  aspect: '16:9',
  frames: [
    { id: 'a', image: 'a.png', title: '一つ目', caption: '説明 1', note: 'メモ 1', asset: asset(1) },
    {
      id: 'b',
      image: 'b2.png',
      title: '二つ目 "&\'<>',
      caption: '説明 2',
      note: '音：なし',
      change: '理由を見せる画面を、1 枚はさみました。',
      asset: asset(3, [{ image: 'b1.png', rev: 2 }]),
    },
    { id: 'c', image: 'c.png', title: '三つ目（画像も説明もまだない）' },
  ],
};
const doc = document;
// 画面の解説欄の高さ（`vp`：測る窓）は、レイアウトのない jsdom では測れず、仕切りも高さも出ない（書き出しと同じ作りの比較）
const NO_VP = { current: null };

beforeEach(() => {
  resetAll();
  resetBoardSel();
});

const html = (s: string): HTMLElement => {
  const d = document.createElement('div');
  d.innerHTML = s;
  return d;
};
const CMP_ATTRS = [
  'role',
  'aria-label',
  'aria-pressed',
  'aria-current',
  'aria-hidden',
  'aria-live',
  'aria-expanded',
  'title',
  'type',
  'disabled',
];

/** 比べる形：要素の名前・クラス・名前の属性・子（文字は、そのまま）。上の「比べないもの」は、落とす */
function sig(n: Node, key = ''): string {
  if (n.nodeType === 3) return JSON.stringify(n.textContent);
  if (n.nodeType !== 1) return '';
  const e = n as Element;
  e.normalize(); // React は、`{pct}%` を、2 つの文字に分ける：つなぐ
  if (e.hasAttribute('hidden')) return ''; // 畳んだ状態のための要素（実行部が出し入れする）
  const tag = e.localName;
  if (tag === 'svg') {
    return `svg[${[...e.children]
      .map(
        (c) =>
          `${c.localName}(${c
            .getAttributeNames()
            .filter((a) => a !== 'key')
            .sort()
            .map((a) => `${a}=${c.getAttribute(a)}`)
            .join(',')})`,
      )
      .join(' ')}]`;
  }
  const classes = [...e.classList].filter((c) => !/^(?:lucide-|rk-im)/.test(c) && c !== 'lucide').sort();
  if (classes.includes('bd-fimg') && !classes.includes('bd-fimg-missing')) {
    // 画像：画面は `<img alt>`・書き出しは `role="img" aria-label`（飾りは `aria-hidden`）。名前（代替の文字）だけ比べる
    const alt = e.querySelector('img')?.getAttribute('alt') ?? e.getAttribute('aria-label') ?? '';
    return `IMG(${JSON.stringify(alt)})`;
  }
  const attrs = CMP_ATTRS.filter((a) => e.hasAttribute(a))
    .map((a) => `${a}=${e.getAttribute(a)}`)
    .join(',');
  const kids = [...e.childNodes]
    .map((c) => sig(c))
    .filter(Boolean)
    .join(' ');
  return `${tag}.${classes.join('.')}{${attrs}}(${kids})${key}`;
}

/** 画面の部品を、描く（jsdom：ストアの状態も読む。`renderToStaticMarkup` は、ストアの初期値しか読まず、画像は `<link>` になる） */
const screen = (node: React.ReactElement): Element => render(node).container.firstElementChild as Element;

/**
 * **明示的な例外**：画面の「書き込み」（鉛筆・ペン・矢印などの印）は、書き出しにない（読むだけ）。書き出しは、この 2 か所だけ、意図して違う名前・絵にする（誤解を招かない）：カードの「開く」ボタン・上のバーの 3 つ目の view。
 * 画面の部品が描いた要素の、この 2 か所だけを、書き出しの名前・絵に置き換えてから比べる。**それ以外の構造・属性・文字は、置き換えない**（今までどおり、一致を見る）。
 */
const EXPORT_NAMES = {
  open: { label: '大きく見る', title: 'このフレームを、大きく見ます（ダブルクリック・Enter でも開けます）' },
  view: { label: '大きく見る', title: '大きく見る（1 枚を、大きく見る）' },
};
function swapForExport(root: Element, target: Element | null, label: string, title: string, aria: boolean): void {
  expect(target, '例外の対象が、画面にある').not.toBeNull();
  if (!target) return;
  // 絵：鉛筆 → 拡大（画面の lucide-react が描く Maximize2）
  target.querySelector('svg')?.replaceWith(html(renderToStaticMarkup(<Maximize2 />)).querySelector('svg') as Element);
  target.setAttribute('title', title);
  if (aria) target.setAttribute('aria-label', label);
  else (target.querySelector('span') as Element).textContent = label;
  expect(root).toBeTruthy();
}

test('グリッドのカード：画面の FrameCard と、同じ作り（画像の版の札あり・なし／メモあり・なし／選んでいる・いない）', () => {
  BOARD.frames.forEach((f, i) => {
    for (const selected of [false, true]) {
      const want = screen(
        <FrameCard
          slug="demo"
          frame={f}
          n={i + 1}
          aspect={BOARD.aspect}
          selected={selected}
          onPick={() => {}}
          onOpen={() => {}}
          mark={undefined}
          pending={false}
          canComment={false}
          onComment={() => {}}
          onBadge={() => {}}
          reg={() => {}}
        />,
      );
      swapForExport(
        want,
        want.querySelector('.bd-quick button'),
        EXPORT_NAMES.open.label,
        EXPORT_NAMES.open.title,
        false,
      );
      const got = cardEl(doc, BOARD, f, i, 1, selected); // 画像は、どれも入った姿（札は、下の `FrameImage` の試験）
      expect(sig(got), f.id).toBe(sig(want));
    }
  });
});

test('解説欄：画面の FrameCaption と、同じ作り（変更の説明・画像の版の札・説明なし・メモなし）', () => {
  BOARD.frames.forEach((f, i) => {
    const pics = picsOf(f);
    const rev = pics.length > 1 ? (pics[0]?.rev ?? 1) : null; // `BoardStage.tsx` と同じ式
    const want = screen(<FrameCaption frame={f} n={i + 1} rev={rev} vp={NO_VP} />);
    expect(sig(captionEl(doc, f, i + 1, false)), f.id).toBe(sig(want));
  });
});

test('画像の版の札の title は、画面（解説欄）と書き出しで、同じ文「画像の版：v3」', () => {
  const f = BOARD.frames[1] as (typeof BOARD.frames)[number];
  const title = (el: Element): string | null => el.querySelector('.bd-chip')?.getAttribute('title') ?? null;
  expect(title(screen(<FrameCaption frame={f} n={2} rev={3} vp={NO_VP} />))).toBe('画像の版：v3');
  expect(title(captionEl(doc, f, 2, false))).toBe('画像の版：v3');
});

test('操作帯：画面の BoardControls と、同じ作り（先頭・途中・末尾：◀ ▶ の無効）', () => {
  for (const i of [0, 1, 2]) {
    const want = screen(
      <BoardControls
        i={i}
        n={3}
        pct={100}
        onZoomIn={() => {}}
        onZoomOut={() => {}}
        onFit={() => {}}
        onPrev={() => {}}
        onNext={() => {}}
        onJump={() => {}}
      />,
    );
    expect(sig(controlsEl(doc, 3, i)), `i=${i}`).toBe(sig(want));
  }
});

test('上のバー：画面の BoardBar の、比較以外の view の切り替え・数・案内と、同じ作り（書き出しは、比較を出さない）', () => {
  const want = screen(<BoardBar count={3} />);
  const wantButtons = [...want.querySelectorAll('.bd-seg button')];
  expect(wantButtons.map((b) => b.getAttribute('data-view'))).toEqual(['grid', 'strip', 'draw', 'compare']);
  wantButtons.find((b) => b.getAttribute('data-view') === 'compare')?.remove();
  swapForExport(
    want,
    want.querySelector('.bd-seg [data-view=draw]'),
    EXPORT_NAMES.view.label,
    EXPORT_NAMES.view.title,
    true,
  );
  expect(sig(topEl(doc, { ...BOARD, frames: BOARD.frames }))).toBe(sig(want));
});

test('フィルムの帯：画面の BoardStrip と、同じ作り', () => {
  useBoardSel.getState().publish('demo/root', 'demo/root/1', BOARD);
  const want = screen(<BoardStrip slug="demo" board={BOARD} marks={new Map()} />);
  expect(sig(filmEl(doc, BOARD, [1, 1, 1], 0))).toBe(sig(want));
});

test('左のフレーム一覧：画面の FrameList と、同じ作り（縮小図・番号の丸・画像の版の札・題・見出し・選んでいる行）', () => {
  useBoardSel.getState().publish('demo/root', 'demo/root/1', BOARD);
  const want = screen(<FrameList view={{ slug: 'demo', page: 'root', key: 'demo/root/1', topic: {} } as View} />);
  const got = listEl(doc, BOARD, [1, 1, 1], 0).querySelector('nav') as Element;
  expect(sig(got)).toBe(sig(want));
});

test('フレームの画像：読み込めない画像の札は、画面の FrameImage と同じ作り（名前つき）。画像は、名前（代替の文字）が同じ', () => {
  // 札：画面は、`onError` のあとの姿（`useState`）。静的には描けない：同じ部品の出力と、文字・クラスを突き合わせる
  const missing = frameImageEl(doc, null, 'x.png', 'タイトル');
  expect(missing.className).toBe('bd-fimg bd-fimg-missing');
  expect(missing.getAttribute('role')).toBe('img');
  expect(missing.getAttribute('aria-label')).toBe('タイトル：画像がありません（assets/x.png）');
  expect(missing.querySelector('.bd-imgmsg')?.textContent).toBe('画像がありません（assets/x.png）');
  expect(frameImageEl(doc, null, 'x.png', '').getAttribute('aria-hidden')).toBe('true'); // 縮小図は、飾り
  const shown = screen(<FrameImage src="/asset/demo/x.png" name="x.png" alt="タイトル" size={null} />);
  expect(sig(frameImageEl(doc, 1, 'x.png', 'タイトル'))).toBe(sig(shown));
});

// ---- 絵（lucide） ----

test('絵：書き出しの線の形は、画面の lucide-react が描く絵と、同じ', () => {
  const pairs: Array<[keyof typeof ICONS, React.ReactElement]> = [
    ['layoutGrid', <LayoutGrid key="1" />],
    ['film', <Film key="2" />],
    ['maximize2', <Maximize2 key="3" />],
    ['layers', <Layers key="4" />],
    ['volume2', <Volume2 key="5" />],
    ['chevronLeft', <ChevronLeft key="6" />],
    ['chevronRight', <ChevronRight key="7" />],
    ['chevronDown', <ChevronDown key="8" />],
    ['minus', <Minus key="9" />],
    ['plus', <Plus key="10" />],
    ['maximize', <Maximize key="11" />],
    ['panelLeft', <PanelLeft key="12" />],
  ];
  for (const [name, node] of pairs) {
    const svg = html(renderToStaticMarkup(node)).firstElementChild as Element;
    const want = [...svg.children].map((c) => [
      c.localName,
      Object.fromEntries(c.getAttributeNames().map((a) => [a, c.getAttribute(a)])),
    ]);
    const got = ICONS[name].map(([tag, attrs]) => [tag, attrs]);
    expect(got, name).toEqual(want);
  }
});
