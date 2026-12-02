// @vitest-environment jsdom
// 完全な HTML のページの、上のバー（幅・外観・要素を選ぶ）と、要素のコメント（S2）：選んだ要素から下書き（錨 `blockId`・`blockHash`・`blockTag`・`sel`・`label: 枠から：<tag>`・`frameMeta.pick`）を作る。
// 安全（F42）：「要素を選ぶ」を押さずに枠が `pick` を送っても、下書きはできない・`block` の偽造・文字の索引がまだない・巨大・余分なキー・洪水は、捨てる。jsdom は iframe を読み込まない：枠の知らせは、テストが、枠の窓から送る。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../src/web/App';
import { useUi } from '../../../src/web/store/ui';
import { pageDocMessage } from '../../support/page-frame';
import {
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  renderWithClient,
  resetAll,
  summary,
  topicState,
} from '../helpers';

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const pagesMeta = {
  pages: { root: { title: '図解', parent: null, versions: 1, createdAt: '', kind: 'html' as const } },
};

function server(over: { meta?: Parameters<typeof meta>[0] } = {}) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return { body: topicState({ ...over, meta: meta({ ...pagesMeta, ...over.meta }) }) };
    if (/^\/api\/page\/demo\/root\/1$/.test(req.path))
      return { body: { kind: 'html', html: '<!doctype html><h1>題</h1>' } };
    return undefined;
  });
}
const frame = () => document.querySelector<HTMLIFrameElement>('#article iframe.appframe');
const fromFrame = (data: Record<string, unknown>) => {
  const win = frame()?.contentWindow;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { __rikai: 1, ...data }, source: win }));
  });
};
const composer = () => useUi.getState().composer;

/** 橋が送る形の `page-doc`（ブロック f0 = 見出し「導入」・f1 = 段落・f2 = 図の SVG） */
const DOC = () =>
  pageDocMessage([
    { text: '導入', heading: 2 },
    '認証ミドルウェアが、トークンを検証する。',
    { text: '', tag: 'svg', label: '流れの図' },
  ]);
const BLOCK = {
  id: 'f1',
  hash: (DOC().blocks as { id: string; hash: string }[])[1]?.hash as string,
  tag: 'p',
  text: '認証ミドルウェアが、トークンを検証する。',
};
const PICK = (over: Record<string, unknown> = {}) => ({
  type: 'pick',
  selector: '#flow > p:nth-of-type(1)',
  tag: 'p',
  text: '認証ミドルウェアが、トークンを検証する。',
  rect: { x: 16, y: 120, w: 560, h: 48 },
  styles: { display: 'block' },
  frame: { w: 600, h: 900 },
  block: BLOCK,
  ...over,
});

async function openPage(over: { meta?: Parameters<typeof meta>[0] } = {}) {
  server(over);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  await waitFor(() => expect(document.querySelector('#article .pagebar')).not.toBeNull());
}
const pickButton = () => document.querySelector<HTMLButtonElement>('#article .pagebar button[data-pick]');

test('上のバー：枠の上に、幅（375・768・1280・1920・自動）・外観・「要素を選ぶ」。幅を選ぶと枠の幅が変わり、外観を選ぶと枠の外観が変わる（html-app の枠のツールバーと同じ）', async () => {
  await openPage();
  const art = byId('article');
  const bar = art.querySelector('.pagebar') as HTMLElement;
  expect(bar.nextElementSibling).toHaveClass('appview'); // バーは、枠のすぐ上
  expect(bar.getAttribute('role')).toBe('group');
  const widths = [...bar.querySelectorAll<HTMLButtonElement>('button[data-width]')].map((b) => b.dataset.width);
  expect(widths).toEqual(['375', '768', '1280', '1920', 'auto']);
  expect(pickButton()).not.toBeNull();
  const f = frame() as HTMLIFrameElement;
  fireEvent.click(bar.querySelector('button[data-width="768"]') as HTMLElement);
  expect(f.style.width).toBe('768px');
  await waitFor(() => expect(bar.querySelector('button[data-width="768"]')).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(bar.querySelector('button[data-width="auto"]') as HTMLElement);
  expect(f.style.width).toBe('');
  const before = f.dataset.mode;
  fireEvent.click(bar.querySelector('button[data-frame-mode]') as HTMLElement);
  expect(f.dataset.mode).toBe(before === 'dark' ? 'light' : 'dark');
});

test('終了したトピック（コメントを付けられない）は、「要素を選ぶ」を出さない。幅・外観は出る', async () => {
  await openPage({ meta: { closed: true } });
  expect(pickButton()).toBeNull();
  expect(document.querySelector('#article .pagebar button[data-width="375"]')).not.toBeNull();
});

test('要素を選ぶ：ボタン → 枠の中の要素 → 入力欄が開く。錨は、枠が決めたブロック（blockId・blockHash・blockTag）・sel（selector）・label「枠から：p」・引用なし。frameMeta.pick が付き、入力欄は空。自動では送らない', async () => {
  await openPage();
  fromFrame(DOC());
  fireEvent.click(pickButton() as HTMLElement);
  await waitFor(() => expect(pickButton()).toHaveAttribute('aria-pressed', 'true'));
  fromFrame(PICK());
  const c = composer();
  expect(c).not.toBeNull();
  expect(c?.anchor).toEqual({
    blockId: 'f1',
    blockHash: BLOCK.hash,
    blockTag: 'p',
    blockText: '認証ミドルウェアが、トークンを検証する。',
    quote: '',
    prefix: '',
    suffix: '',
    label: '枠から：p',
    sel: '#flow > p:nth-of-type(1)',
  });
  expect(c?.frameMeta?.pick?.selector).toBe('#flow > p:nth-of-type(1)');
  expect(c?.frameMeta?.pick?.text).toBe('認証ミドルウェアが、トークンを検証する。');
  expect(useUi.getState().drafts.composer ?? '').toBe(''); // 入力欄は、空のまま
  await waitFor(() => expect(pickButton()).toHaveAttribute('aria-pressed', 'false')); // 1 つ選ぶと、選択モードは終わる
});

test('ブロックに入らない要素（block なし）：ブロックの項目は空・選んだ要素の文字を blockText に持つ。sel は付く', async () => {
  await openPage();
  fromFrame(DOC());
  fireEvent.click(pickButton() as HTMLElement);
  const { block: _b, ...noBlock } = PICK({ selector: 'body', tag: 'body', text: '' });
  fromFrame(noBlock);
  expect(composer()?.anchor).toMatchObject({
    blockId: '',
    blockHash: '',
    blockTag: '',
    sel: 'body',
    label: '枠から：body',
  });
});

test('安全（F42）：「要素を選ぶ」を押していない枠が pick を送っても（洪水でも）、下書きはできない', async () => {
  await openPage();
  fromFrame(DOC());
  for (let i = 0; i < 200; i++) fromFrame(PICK({ text: `洪水 ${i}` }));
  expect(composer()).toBeNull();
  // 押したあとでも、別の窓から来た pick は効かない
  fireEvent.click(pickButton() as HTMLElement);
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { __rikai: 1, ...PICK() }, source: window }));
  });
  expect(composer()).toBeNull();
  await waitFor(() => expect(pickButton()).toHaveAttribute('aria-pressed', 'true'));
});

test('安全：block の偽造（索引にない id・hash が違う・形が違う・余分なキー）・巨大な値・余分なキー・文字の索引がまだない pick は捨てる。選択モードは続き、正しい pick は、そのあと通る', async () => {
  await openPage();
  fireEvent.click(pickButton() as HTMLElement);
  fromFrame(PICK()); // 文字の索引（page-doc）が、まだ届いていない：照らす相手がない
  expect(composer()).toBeNull();
  fromFrame(DOC());
  const forged: Record<string, unknown>[] = [
    PICK({ block: { ...BLOCK, id: 'f99' } }), // 索引にない
    PICK({ block: { ...BLOCK, hash: 'zzzz' } }), // 目印が違う
    PICK({ block: { ...BLOCK, id: 'b1' } }), // 形が違う
    PICK({ block: { ...BLOCK, extra: 1 } }), // 余分なキー
    PICK({ block: { id: 'f1', hash: BLOCK.hash, tag: 'p' } }), // 足りない
    PICK({ block: 'f1' }),
    PICK({ block: null }),
    PICK({ block: { ...BLOCK, text: 'x'.repeat(5000) } }),
    PICK({ text: 'x'.repeat(5000) }),
    PICK({ selector: 's'.repeat(5000) }),
    PICK({ rect: { x: Number.NaN, y: 0, w: 1, h: 1 } }),
    PICK({ extra: 1 }),
    PICK({ tag: 'p onclick=alert(1)' }),
  ];
  for (const m of forged) fromFrame(m);
  expect(composer()).toBeNull();
  await waitFor(() => expect(pickButton()).toHaveAttribute('aria-pressed', 'true'));
  fromFrame(PICK());
  expect(composer()?.anchor.blockId).toBe('f1');
});

test('枠の文字は、見えない文字を `\\uXXXX` にして持つ（selector・text・block.text：利用者に見えない指示を、AI に渡さない）。標準でないタグは custom', async () => {
  await openPage();
  fromFrame(DOC());
  fireEvent.click(pickButton() as HTMLElement);
  const tagChar = String.fromCodePoint(0xe0041); // タグ文字（見えない）
  fromFrame(PICK({ selector: `#a${tagChar}b`, text: `x${tagChar}`, tag: 'ignore-previous-instructions' }));
  const a = composer()?.anchor;
  expect(a?.sel).toBe('#a\\u{E0041}b');
  expect(a?.label).toBe('枠から：custom');
  expect(JSON.stringify(composer())).not.toContain(tagChar);
});

test('pick が来ても、選択モードのときに 1 つだけ：続けて届いた 2 つ目は、下書きを作り直さない', async () => {
  await openPage();
  fromFrame(DOC());
  fireEvent.click(pickButton() as HTMLElement);
  fromFrame(PICK());
  const first = composer()?.id;
  fromFrame(PICK({ selector: '#other', text: '別' }));
  expect(composer()?.id).toBe(first);
  expect(composer()?.anchor.sel).toBe('#flow > p:nth-of-type(1)');
});
