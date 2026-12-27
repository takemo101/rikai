// @vitest-environment jsdom
// ボードのページ（F78：表示）の画面（jsdom）：グリッド・ストリップ・フォーカス（読むだけ）・比較が出る・AI の文字は文字として出る・view の切り替え・カードを押す／ダブルクリック／Enter・← →・Esc で戻る・
// 左のフレーム一覧（矢印キー・Tab の止まりは 1 つ）・画像の読み込みの失敗の札・記録と違う大きさの札・画像の版（v1・v2）・比較（仕切り・← → は仕切りを動かし、フレームを移さない）・Markdown の保存を出さない・前の版を取りにいかない。Markdown のページは、変わらない。
// 配置・拡大縮小・実際の画像の読み込み・最大表示・狭い窓は、実際のブラウザ（`e2e/board.spec.ts`）で確かめる。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Board } from '../../src/shared/board';
import { App } from '../../src/web/App';
import { escapeStep } from '../../src/web/lib/escape';
import { buildView, isBoardPage, isFlowPage, isHtmlPage } from '../../src/web/lib/view';
import { resetBoardSel, useBoardSel } from '../../src/web/store/boardSel';
import { useDoc } from '../../src/web/store/doc';
import { useUi } from '../../src/web/store/ui';
import {
  boardPage,
  byId,
  installDialog,
  installPointerCapture,
  mdPage,
  meta,
  renderWithClient,
  resetAll,
  serveTopic,
  topicState,
} from './helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  resetBoardSel();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const EVIL = '<img src=x onerror=alert(1)>';
const asset = (rev: number, hist: Array<{ image: string; rev: number }> = []) => ({
  w: 800,
  h: 600,
  sha: '0123456789abcdef',
  rev,
  hist: hist.map((h) => ({ ...h, w: 800, h: 600, sha: '0000000000000001' })),
});
const BOARD: Board = {
  aspect: '4:3',
  frames: [
    { id: 'a', image: 'a.png', title: '一つ目', caption: '説明 1', note: 'メモ 1', asset: asset(1) },
    {
      id: 'b',
      image: 'b2.png',
      title: `二つ目 ${EVIL}`,
      caption: '<script>alert(2)</script>',
      note: '音：なし',
      change: '</style><img src=y onerror=alert(3)>',
      asset: asset(2, [{ image: 'b1.png', rev: 1 }]),
    },
    { id: 'c', image: 'c.png', title: '三つ目' }, // 画像がまだない（asset なし）
  ],
};
const pages = {
  root: { title: 'ボード', parent: null, versions: 2, createdAt: '', kind: 'board' as const },
  plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
};

function serve(over: { seen?: string[] } = {}) {
  return serveTopic({
    state: topicState({ meta: meta({ pages }), threads: [] }),
    pages: {
      root: (v) => {
        over.seen?.push(`root@${v}`);
        return boardPage(BOARD);
      },
      plain: () => mdPage('# 平文\n\n本文です。\n'),
    },
  });
}

const cardEl = (id: string): HTMLElement =>
  document.querySelector(`#article li.bd-card[data-frame="${id}"]`) as HTMLElement;
const cardMain = (id: string): HTMLElement => cardEl(id).querySelector('.bd-card-main') as HTMLElement;
const listItem = (id: string): HTMLElement => document.querySelector(`nav.bd-list [data-frame="${id}"]`) as HTMLElement;
const viewBtn = (v: string): HTMLElement =>
  document.querySelector(`#article .bd-seg [data-view="${v}"]`) as HTMLElement;
const pos = (): string | null => document.querySelector('#article .bd-pos')?.textContent ?? null;
const go = (hash: string): void => {
  location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
};
async function openBoard(): Promise<void> {
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(cardEl('a')).toBeTruthy());
}
const key = (k: string, target: Element | Document = document): void => {
  fireEvent.keyDown(target, { key: k });
};

test('isBoardPage：kind が board のページだけ。Markdown（kind なし）・フローは偽。isHtmlPage・isFlowPage は、ボードで偽', () => {
  const view = (page: string) => ({ pages, page });
  expect(isBoardPage(view('root'))).toBe(true);
  expect(isBoardPage(view('plain'))).toBe(false);
  expect(isBoardPage(view('constructor'))).toBe(false);
  expect(isHtmlPage(view('root'))).toBe(false);
  expect(isFlowPage(view('root'))).toBe(false);
  const v = buildView(
    { slug: 'demo', page: 'root', version: null },
    { rev: 1, meta: meta({ pages }), threads: [], unsent: 0 },
  );
  expect(v && isBoardPage(v)).toBe(true);
});

test('ボードのページを開く：グリッドに、カードと番号・題・説明・メモ。画像の版は札（v2）。前の版は取りにいかない（変更を重ねるのは選んだときだけ）・DocModel は空・Markdown の保存を出さない・変更の切り替えは「並べて比べる」なし', async () => {
  const seen: string[] = [];
  serve({ seen });
  await openBoard();
  expect(byId('article')).toHaveClass('board');
  expect(byId('article')).toHaveAttribute('data-view', 'grid');
  expect(document.querySelectorAll('#article li.bd-card')).toHaveLength(3);
  expect(cardEl('a')).toHaveTextContent('一つ目');
  expect(cardEl('a')).toHaveTextContent('説明 1');
  expect(cardEl('a')).toHaveTextContent('メモ 1');
  expect(cardEl('a').querySelector('.bd-no')).toHaveTextContent('1');
  expect(cardEl('c').querySelector('.bd-no')).toHaveTextContent('3');
  expect(cardEl('c')).toHaveTextContent('（メモなし）');
  expect(cardEl('b').querySelector('.bd-chip')).toHaveTextContent('v2'); // 画像が新しくなったフレーム
  expect(cardEl('a').querySelector('.bd-chip')).toBeNull();
  // 画像は、`/asset/<トピック>/<名前>`（既存の画像配信）：asset の名前を、そのまま
  expect((cardEl('b').querySelector('img') as HTMLImageElement).getAttribute('src')).toBe('/asset/demo/b2.png');
  expect(cardEl('b').querySelector('img')).toHaveAttribute('loading', 'lazy');
  expect([...new Set(seen)]).toEqual(['root@2']); // 前の版（v1）は、取らない（比較は、画像の版〔asset.hist〕から）
  // DocModel：ボードの書き手（`useBoardComments`）が、コメントの位置の表を書く（コメントがなくても：key と空の表）
  expect(useDoc.getState().model).toMatchObject({ key: 'demo/root/2', pending: null });
  expect(useDoc.getState().model?.locs.size).toBe(0);
  // 保存のボタン：「ボード（JSON）を保存」「HTML を保存」だけ（`SaveBoard`）。Markdown・HTML のソース・PDF・PowerPoint・フローは、出さない
  for (const id of ['btn-save-md', 'btn-save-pdf', 'btn-save-pptx', 'btn-save-flow']) expect(byId(id), id).toBeNull();
  expect(byId('btn-save-board')).not.toBeNull();
  expect(byId('btn-save-html')).not.toBeNull();
  // 「通常｜変更を重ねる」は出す。「並べて比べる」は出さない。版の選択は、そのまま
  expect(document.querySelector('#docbar #btn-changes')).not.toBeNull();
  expect(document.querySelector('#docbar #btn-compare')).toBeNull();
  expect(document.querySelector('#docbar .verpick select')).toBeTruthy();
});

test('AI の文字は、文字として出る：<img onerror>・<script>・</style> は、要素にならない（グリッド・一覧・ストリップ・比較）', async () => {
  serve();
  await openBoard();
  const evilLeaves =
    '#article img[src="x"], #article img[src="y"], #article script, nav.bd-list img[src="x"], #article [onerror]';
  expect(document.querySelector(evilLeaves)).toBeNull();
  expect(cardEl('b')).toHaveTextContent(EVIL);
  expect(cardEl('b')).toHaveTextContent('<script>alert(2)</script>');
  expect(listItem('b')).toHaveTextContent(EVIL);
  fireEvent.click(cardMain('b'));
  fireEvent.click(viewBtn('strip'));
  expect(document.querySelector('#article .bd-cap')).toHaveTextContent(EVIL);
  expect(document.querySelector('#article .bd-cap')).toHaveTextContent('</style><img src=y onerror=alert(3)>');
  expect(document.querySelector(evilLeaves)).toBeNull();
  fireEvent.click(viewBtn('compare'));
  expect(document.querySelector('#article .bd-cap')).toHaveTextContent('</style><img src=y onerror=alert(3)>');
  expect(document.querySelector(evilLeaves)).toBeNull();
});

test('view の切り替え：アイコンのボタン（aria-pressed・aria-label）。グリッド → ストリップ（フィルムの帯）→ フォーカス（帯なし）→ 比較。タブの文字は使わない', async () => {
  serve();
  await openBoard();
  const names = ['グリッド', 'ストリップ', '書き込み', '比較'];
  expect([...document.querySelectorAll('#article .bd-seg button')].map((b) => b.getAttribute('aria-label'))).toEqual(
    names,
  );
  expect([...document.querySelectorAll('#article .bd-seg button')].every((b) => !b.textContent)).toBe(true); // アイコンだけ
  expect(viewBtn('grid')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(viewBtn('strip'));
  expect(byId('article')).toHaveAttribute('data-view', 'strip');
  expect(viewBtn('strip')).toHaveAttribute('aria-pressed', 'true');
  expect(viewBtn('grid')).toHaveAttribute('aria-pressed', 'false');
  expect(document.querySelectorAll('#article nav.bd-film [data-frame]')).toHaveLength(3);
  expect(document.querySelector('#article li.bd-card')).toBeNull();
  expect(pos()).toBe('1 / 3');
  fireEvent.click(viewBtn('draw'));
  expect(byId('article')).toHaveAttribute('data-view', 'draw');
  expect(document.querySelector('#article nav.bd-film')).toBeNull(); // フォーカスには、フィルムの帯がない
  expect(document.querySelector('#article .bd-stage')).toBeTruthy();
  fireEvent.click(viewBtn('compare'));
  expect(byId('article')).toHaveAttribute('data-view', 'compare');
  fireEvent.click(viewBtn('grid'));
  expect(document.querySelectorAll('#article li.bd-card')).toHaveLength(3);
});

test('グリッド：1 回押すと選ぶ（開かない）・ダブルクリック・Enter・「書き込み」で、フォーカスを開く（Space は、選ぶだけ）', async () => {
  serve();
  await openBoard();
  expect(cardEl('a')).toHaveClass('cur'); // 既定は先頭
  fireEvent.click(cardMain('b'));
  expect(cardEl('b')).toHaveClass('cur');
  expect(cardMain('b')).toHaveAttribute('aria-current', 'true');
  expect(cardEl('a')).not.toHaveClass('cur');
  expect(byId('article')).toHaveAttribute('data-view', 'grid');
  expect(listItem('b')).toHaveAttribute('aria-current', 'true'); // 左の一覧と同じ選び
  // ダブルクリック
  fireEvent.click(cardMain('c'));
  fireEvent.click(cardMain('c'));
  fireEvent.doubleClick(cardMain('c'));
  expect(byId('article')).toHaveAttribute('data-view', 'draw');
  expect(useBoardSel.getState().cur).toBe('c');
  fireEvent.click(viewBtn('grid'));
  // Enter
  fireEvent.keyDown(cardMain('a'), { key: 'Enter' });
  expect(byId('article')).toHaveAttribute('data-view', 'draw');
  expect(useBoardSel.getState().cur).toBe('a');
  fireEvent.click(viewBtn('grid'));
  // 変換中の Enter は、開かない
  fireEvent.keyDown(cardMain('b'), { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(byId('article')).toHaveAttribute('data-view', 'grid');
  // 「書き込み」
  fireEvent.click(cardEl('b').querySelector('.bd-quick button') as HTMLElement);
  expect(byId('article')).toHaveAttribute('data-view', 'draw');
  expect(useBoardSel.getState().cur).toBe('b');
});

test('← →：ストリップ・フォーカス・比較で、前・次のフレーム（端では動かない）。グリッドでは効かない・変換中・修飾キーつきも', async () => {
  serve();
  await openBoard();
  key('ArrowRight');
  expect(useBoardSel.getState().cur).toBe('a'); // グリッドでは、効かない
  fireEvent.click(viewBtn('strip'));
  key('ArrowRight');
  expect(pos()).toBe('2 / 3');
  key('ArrowRight');
  key('ArrowRight');
  expect(pos()).toBe('3 / 3'); // 端
  key('ArrowLeft');
  expect(pos()).toBe('2 / 3');
  fireEvent.keyDown(document, { key: 'ArrowLeft', ctrlKey: true });
  fireEvent.keyDown(document, { key: 'ArrowLeft', isComposing: true, keyCode: 229 });
  expect(pos()).toBe('2 / 3');
  fireEvent.click(viewBtn('draw'));
  key('ArrowLeft');
  expect(pos()).toBe('1 / 3');
  fireEvent.click(viewBtn('compare'));
  key('ArrowRight');
  expect(pos()).toBe('2 / 3');
  // 入力欄・select にフォーカスがあれば、効かない
  const sel = document.querySelector('#article select') as HTMLSelectElement;
  sel.focus();
  key('ArrowRight', sel);
  expect(pos()).toBe('2 / 3');
});

test('フレームの id が constructor・toString などでも、比較の仕切りは既定（50%）で出る（継承プロパティを、状態の表から拾わない）', async () => {
  const board: Board = {
    aspect: '4:3',
    frames: ['constructor', 'toString', 'valueOf', 'hasOwnProperty'].map((id) => ({
      id,
      image: `${id}2.png`,
      title: id,
      asset: asset(2, [{ image: `${id}1.png`, rev: 1 }]),
    })),
  };
  serveTopic({
    state: topicState({ meta: meta({ pages }), threads: [] }),
    pages: { root: () => boardPage(board), plain: () => mdPage('# 平文\n') },
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(cardEl('constructor')).toBeTruthy());
  for (const id of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
    act(() => useBoardSel.getState().select(id));
    fireEvent.click(viewBtn('compare'));
    const div = document.querySelector('#article [data-divider]') as HTMLElement;
    expect(div.style.left, id).toBe('50%');
    expect((document.querySelector('#article [data-layer="left"]') as HTMLElement).style.clipPath, id).toMatch(
      /^inset\(0(px)? 50% 0(px)? 0(px)?\)$/,
    );
    fireEvent.click(viewBtn('grid'));
  }
});

test('Esc：フォーカス・比較 → 入る前の view（ストリップ）→ グリッド。グリッドでは、何もしない（false）', async () => {
  serve();
  await openBoard();
  expect(escapeStep()).toBe(false);
  fireEvent.click(viewBtn('strip'));
  fireEvent.click(viewBtn('draw'));
  act(() => {
    expect(escapeStep()).toBe(true);
  });
  expect(byId('article')).toHaveAttribute('data-view', 'strip');
  act(() => {
    expect(escapeStep()).toBe(true);
  });
  expect(byId('article')).toHaveAttribute('data-view', 'grid');
  expect(escapeStep()).toBe(false);
  fireEvent.click(viewBtn('compare'));
  act(() => {
    expect(escapeStep()).toBe(true);
  });
  expect(byId('article')).toHaveAttribute('data-view', 'grid');
});

test('Esc（最大表示）：ボードの view を戻したあと、もう一度で、最大表示を解く', async () => {
  serve();
  await openBoard();
  fireEvent.click(viewBtn('strip'));
  act(() => useUi.getState().enterMax());
  expect(useUi.getState().max).toBe(true);
  act(() => {
    expect(escapeStep()).toBe(true);
  });
  expect(byId('article')).toHaveAttribute('data-view', 'grid'); // view だけが戻る
  expect(useUi.getState().max).toBe(true);
  act(() => {
    expect(escapeStep()).toBe(true);
  });
  expect(useUi.getState().max).toBe(false);
});

test('左のフレーム一覧：フレームごとに 1 行（縮小図・題）・選ぶ・Tab の止まりは 1 つ・↑↓・Home・End で行から行へ。上のバーの数・グリッドの選びと同じ', async () => {
  serve();
  await openBoard();
  const items = [...document.querySelectorAll<HTMLElement>('nav.bd-list .bd-item')];
  expect(items.map((i) => i.dataset.frame)).toEqual(['a', 'b', 'c']);
  expect(items.map((i) => i.tabIndex)).toEqual([0, -1, -1]); // Tab の止まりは、選んでいる行だけ
  expect(listItem('b')).toHaveAccessibleName('フレーム 2：二つ目 <img src=x onerror=alert(1)>');
  fireEvent.click(listItem('c'));
  expect(useBoardSel.getState().cur).toBe('c');
  expect(cardEl('c')).toHaveClass('cur');
  expect([...document.querySelectorAll<HTMLElement>('nav.bd-list .bd-item')].map((i) => i.tabIndex)).toEqual([
    -1, -1, 0,
  ]);
  listItem('c').focus();
  fireEvent.keyDown(listItem('c'), { key: 'ArrowUp' });
  expect(document.activeElement).toBe(listItem('b'));
  fireEvent.keyDown(listItem('b'), { key: 'Home' });
  expect(document.activeElement).toBe(listItem('a'));
  fireEvent.keyDown(listItem('a'), { key: 'End' });
  expect(document.activeElement).toBe(listItem('c'));
  fireEvent.keyDown(listItem('c'), { key: 'ArrowDown' }); // 端
  expect(document.activeElement).toBe(listItem('c'));
  // 焦点が移るだけ：選びは、押すまで変わらない
  expect(useBoardSel.getState().cur).toBe('c');
});

test('ストリップ：画像の版（v1・v2）を切り替える。前の画像（asset.hist）を、そのまま見せる。フレームを移すと、いまの画像へ。画像の版が 1 つのフレームには、切り替えがない', async () => {
  serve();
  await openBoard();
  fireEvent.click(viewBtn('strip'));
  expect(document.querySelector('#article .bd-vseg')).toBeNull(); // a：画像の版は 1 つ
  key('ArrowRight'); // b
  const world = (): HTMLImageElement => document.querySelector('#article .bd-world img') as HTMLImageElement;
  expect(world().getAttribute('src')).toBe('/asset/demo/b2.png');
  const seg = document.querySelector('#article .bd-vseg') as HTMLElement;
  expect([...seg.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['v1', 'v2']);
  fireEvent.click(seg.querySelectorAll('button')[0] as HTMLElement);
  expect(world().getAttribute('src')).toBe('/asset/demo/b1.png');
  expect(document.querySelector('#article .bd-cap')).toHaveTextContent('v1');
  expect(seg.querySelectorAll('button')[0]).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(seg.querySelectorAll('button')[1] as HTMLElement);
  expect(world().getAttribute('src')).toBe('/asset/demo/b2.png');
});

test('画像：読み込めなければ「画像がありません（assets/名前）」の札（グリッド・ストリップ）。大きさが記録と違えば「記録と違います」', async () => {
  serve();
  await openBoard();
  const img = (id: string) => cardEl(id).querySelector('img') as HTMLImageElement;
  fireEvent.error(img('a'));
  expect(cardEl('a')).toHaveTextContent('画像がありません（assets/a.png）');
  expect(cardEl('a').querySelector('img')).toBeNull();
  expect(cardEl('b').querySelector('.bd-fimg-missing')).toBeNull(); // 他のカードは、そのまま
  fireEvent.click(cardMain('b'));
  fireEvent.click(viewBtn('strip'));
  const big = document.querySelector('#article .bd-world img') as HTMLImageElement;
  Object.defineProperty(big, 'naturalWidth', { value: 1000 });
  Object.defineProperty(big, 'naturalHeight', { value: 500 });
  fireEvent.load(big);
  expect(document.querySelector('#article .bd-world')).toHaveTextContent('画像が、記録と違います');
  // 記録どおり（800×600）なら、札を出さない
  fireEvent.click(document.querySelector('#article [aria-label="前のフレーム"]') as HTMLElement); // a
  const ok = document.querySelector('#article .bd-world img') as HTMLImageElement;
  Object.defineProperty(ok, 'naturalWidth', { value: 800 });
  Object.defineProperty(ok, 'naturalHeight', { value: 600 });
  fireEvent.load(ok);
  expect(document.querySelector('#article .bd-world')).not.toHaveTextContent('記録と違います');
});

test('画像がまだないフレーム（asset なし）：仮の大きさの舞台に出る。読み込みに失敗すれば札', async () => {
  serve();
  await openBoard();
  fireEvent.click(cardMain('c'));
  fireEvent.click(viewBtn('strip'));
  const world = document.querySelector('#article .bd-world') as HTMLElement;
  expect(world.style.width).toBe('1200px'); // 4:3：長い辺 1200
  expect(world.style.height).toBe('900px');
  fireEvent.error(world.querySelector('img') as HTMLElement);
  expect(world).toHaveTextContent('画像がありません（assets/c.png）');
});

test('比較：画像の版が 2 つのフレームは、重ねる（仕切り）・並べる・左右の版を選べる。1 つのフレームは「前の画像がありません」と、ある所への案内。← → は、仕切り（スライダー）では、仕切りを動かし、フレームを移さない', async () => {
  serve();
  await openBoard();
  fireEvent.click(viewBtn('compare'));
  expect(document.querySelector('#article .bd-emptymsg')).toHaveTextContent('このフレームには、前の画像がありません');
  fireEvent.click(document.querySelector('#article .bd-emptymsg button') as HTMLElement); // 前の画像のあるフレームを見る
  expect(useBoardSel.getState().cur).toBe('b');
  expect(pos()).toBe('2 / 3');
  const layers = document.querySelectorAll('#article .bd-cmp .bd-layer');
  expect(layers).toHaveLength(2);
  expect(layers[0]?.querySelector('img')?.getAttribute('src')).toBe('/asset/demo/b2.png'); // 下：いまの画像
  expect(layers[1]?.querySelector('img')?.getAttribute('src')).toBe('/asset/demo/b1.png'); // 上：前の画像（仕切りまで）
  expect(layers[1]).toHaveStyle({ clipPath: 'inset(0 50% 0 0)' });
  expect(document.querySelector('#article .bd-cmp')).toHaveTextContent('v1');
  expect(document.querySelector('#article .bd-cmp')).toHaveTextContent('v2（最新）');
  expect(document.querySelector('#article .bd-cap')).toHaveTextContent('AI の変更の説明');
  // 仕切り：スライダー（キーボード）
  const range = document.querySelector('#article input[type="range"]') as HTMLInputElement;
  expect(range).toHaveAttribute('aria-label', '仕切りの位置');
  fireEvent.change(range, { target: { value: '70' } });
  expect(layers[1]).toHaveStyle({ clipPath: 'inset(0 30% 0 0)' });
  range.focus();
  fireEvent.keyDown(range, { key: 'ArrowRight' });
  expect(pos()).toBe('2 / 3'); // フレームは移らない
  // 並べる
  fireEvent.click(document.querySelector('#article [aria-label="並べる"]') as HTMLElement);
  expect(document.querySelectorAll('#article .bd-cmp .bd-pane')).toHaveLength(2);
  expect(document.querySelector('#article input[type="range"]')).toBeNull(); // 並べるには、仕切りがない
  // 仕切りの位置は、フレームごとに覚える：重ねるに戻ると、70%
  fireEvent.click(document.querySelector('#article [aria-label^="重ねる"]') as HTMLElement);
  expect(document.querySelector('#article [data-layer="left"]')).toHaveStyle({ clipPath: 'inset(0 30% 0 0)' });
  // 左の版を選ぶ（v1 だけ：右の v2 と同じにはならない）
  const [left, right] = [...document.querySelectorAll<HTMLSelectElement>('#article select.bd-sel')];
  expect([left?.value, right?.value]).toEqual(['1', '2']);
  fireEvent.change(left as HTMLElement, { target: { value: '2' } }); // 左も v2 にすると、同じ画像を見比べない：左は、1 つ前へ
  expect(document.querySelector('#article [data-layer="left"] img')?.getAttribute('src')).toBe('/asset/demo/b1.png');
});

test('進み具合の線・◀ ▶・倍率のボタン：◀ ▶ でフレームを移す（端は無効）。線を押すと、そのあたりのフレームへ。拡大・縮小・全体のボタンは、名前を持つ', async () => {
  serve();
  await openBoard();
  fireEvent.click(viewBtn('strip'));
  const prev = document.querySelector('#article [aria-label="前のフレーム"]') as HTMLButtonElement;
  const next = document.querySelector('#article [aria-label="次のフレーム"]') as HTMLButtonElement;
  expect(prev).toBeDisabled();
  fireEvent.click(next);
  expect(pos()).toBe('2 / 3');
  fireEvent.click(next);
  expect(next).toBeDisabled();
  const bar = document.querySelector('#article .bd-bar') as HTMLElement;
  expect(bar).toHaveAttribute('tabindex', '-1');
  bar.getBoundingClientRect = () => ({
    left: 0,
    width: 300,
    top: 0,
    height: 16,
    right: 300,
    bottom: 16,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  fireEvent.click(bar, { clientX: 10 });
  expect(pos()).toBe('1 / 3');
  for (const name of ['縮小', '拡大', '全体に合わせる'])
    expect(document.querySelector(`#article [aria-label="${name}"]`), name).toBeTruthy();
  expect(document.querySelector('#article .bd-pct')).toHaveTextContent('%');
});

test('別のページ（Markdown）へ移る：ボードの一覧・状態は外れる。戻ると、view・いまのフレームが戻る', async () => {
  serve();
  await openBoard();
  fireEvent.click(viewBtn('strip'));
  key('ArrowRight');
  expect(pos()).toBe('2 / 3');
  go('#/demo/plain');
  await waitFor(() => expect(document.querySelector('#article .blk')).toBeTruthy());
  expect(document.querySelector('nav.bd-list')).toBeNull();
  expect(document.querySelector('#article.board')).toBeNull();
  expect(useBoardSel.getState().board).toBeNull();
  key('ArrowRight'); // ボードの ← → は、Markdown のページでは、効かない
  go('#/demo/root');
  await waitFor(() => expect(document.querySelector('#article.board')).toBeTruthy());
  expect(byId('article')).toHaveAttribute('data-view', 'strip');
  expect(pos()).toBe('2 / 3');
  // Markdown のページには、保存のボタンが出る（ボードで出さないだけ）
  go('#/demo/plain');
  await waitFor(() => expect(byId('btn-save-md')).toBeTruthy());
});

test('読めないボードの版（壊れている）：案内を出す。一覧は出ない', async () => {
  serveTopic({
    state: topicState({ meta: meta({ pages }), threads: [] }),
    pages: {
      root: () => ({ body: { kind: 'board', board: { aspect: '4:3', frames: [] } } }),
      plain: () => mdPage('x'),
    },
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(document.querySelector('#article.board')).toBeTruthy());
  expect(document.querySelector('#article .bd-msg')).toHaveTextContent('読めません');
  expect(document.querySelector('nav.bd-list')).toBeNull();
});
