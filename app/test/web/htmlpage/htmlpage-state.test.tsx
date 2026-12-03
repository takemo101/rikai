// @vitest-environment jsdom
// 完全な HTML のページの、枠 1 つぶんのコメントの土台（`pageComments.ts`）の、利用者に見える振る舞い：位置と番号（`DocModel`）・強調の状態（`hl`・重ねた矩形）・再読み込み・`hit` の許可と頻度・片付け。
// 画面全体（App）で、枠からの知らせ（`page-doc`・`located`・`selection`・`hit`）を、枠の窓から送って確かめる。jsdom は iframe を読み込まず、測れない：枠の矩形は、テストが返す。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Anchor, Rect, Thread } from '../../../src/shared/types';
import { App } from '../../../src/web/App';
import { queryClient } from '../../../src/web/api/queryClient';
import { useDoc } from '../../../src/web/store/doc';
import { useUi } from '../../../src/web/store/ui';
import { blockHash, pageDoc, pageDocMessage, selectionMessage } from '../../support/page-frame';
import {
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  renderWithClient,
  resetAll,
  summary,
  thread,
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

const frame = () => document.querySelector<HTMLIFrameElement>('#article iframe.appframe');
const fromFrame = (data: Record<string, unknown>) => {
  const win = frame()?.contentWindow;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { __rikai: 1, ...data }, source: win }));
  });
};
const base: Anchor = {
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: '',
};
const word = (quote: string): Anchor => ({ ...base, quote });
const BLOCKS = ['はじめの文です。', 'ヘッダーのトークンを検証して渡す。', 'さいごの段落です。'];
const rect = (y: number): Rect => ({ x: 8, y, w: 300, h: 20 });

function server(threads: Thread[], over: Partial<{ closed: boolean }> = {}, versions = 1) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return {
        body: topicState({
          meta: meta({
            ...over,
            pages: { root: { title: '図解', parent: null, versions, createdAt: '', kind: 'html' } },
          }),
          threads,
        }),
      };
    if (/^\/api\/page\/demo\/root\/[12]$/.test(req.path))
      return { body: { kind: 'html', html: '<!doctype html><p>x</p>' } };
    return undefined;
  });
}

/** ページを開き、枠へ送ったメッセージを記録する */
async function openPage(threads: Thread[], versions = 1) {
  server(threads, {}, versions);
  location.hash = '#/demo/root';
  const view = renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(frame()?.contentWindow as Window, 'postMessage').mockImplementation(((m: Record<string, unknown>) => {
    sent.push(m);
  }) as never);
  return { sent, view };
}

/** 枠へ送ったメッセージのうち、`hl`・`locate` の、使う項目 */
interface Sent {
  id: string;
  rev: number;
  targets: { tid: string }[];
  marks: { tid: string; st: string }[];
}
const lastOf = (sent: Record<string, unknown>[], type: string): Sent =>
  sent.filter((m) => m.type === type).at(-1) as unknown as Sent;

/** 直近の `locate` に、`rects`（`tid` → 矩形）で答える（載っていない `tid` は、隠れている：矩形なし） */
async function answerLocate(sent: Record<string, unknown>[], rects: Record<string, Rect[]>, rev = 1) {
  await waitFor(() => expect(lastOf(sent, 'locate')).toBeDefined());
  const loc = lastOf(sent, 'locate');
  fromFrame({
    type: 'located',
    id: loc.id,
    rev,
    items: loc.targets.map((t: { tid: string }) => ({ tid: t.tid, rects: rects[t.tid] ?? [], ok: true })),
  });
}

test('位置と番号：文・要素は枠の位置になり、番号は「見える（矩形がある）もの」だけに、文書の順で付く。見つからないものは、位置なし', async () => {
  const blockAnchor: Anchor = { ...base, blockId: 'f1', blockHash: blockHash(BLOCKS[1] as string), blockTag: 'p' };
  const { sent } = await openPage([
    thread({ id: 't1', anchor: word('トークンを検証'), messages: [] }), // 2 つ目のブロックの中（先頭ではない）
    thread({ id: 't2', anchor: word('さいごの'), messages: [] }), // 3 つ目
    thread({ id: 't3', anchor: word('はじめの'), messages: [] }), // 先頭だが、隠れている（矩形がない）
    thread({ id: 't4', anchor: word('どこにもない文章がここにある'), messages: [] }), // 見つからない
    thread({ id: 't5', anchor: blockAnchor, messages: [] }), // 2 つ目のブロックそのもの（文書の順で、t1 より前）
  ]);
  fromFrame(pageDocMessage(BLOCKS));
  await answerLocate(sent, { t1: [rect(60)], t2: [rect(120)], t5: [rect(50)] });
  const m = useDoc.getState().model;
  expect(m?.locs.get('t1')).toMatchObject({ kind: 'frame', shape: 'text', rects: [rect(60)] });
  expect(m?.locs.get('t2')).toMatchObject({ kind: 'frame', shape: 'text', rects: [rect(120)] });
  expect(m?.locs.get('t3')).toMatchObject({ kind: 'frame', shape: 'text', rects: [] });
  expect(m?.locs.get('t4')).toEqual({ kind: 'none' });
  expect(m?.locs.get('t5')).toMatchObject({ kind: 'frame', shape: 'block', rects: [rect(50)] });
  expect([...(m?.nums ?? [])]).toEqual([
    ['t5', 1],
    ['t1', 2],
    ['t2', 3],
  ]);
});

test('要素のコメントで、ブロックが見つからず、`id` つきの `sel` を枠に探させて、見つからなければ、位置なし。見つかれば、枠の位置（ブロック）', async () => {
  const lost: Anchor = {
    ...base,
    blockId: 'f9',
    blockHash: 'zzzz',
    blockTag: 'section',
    blockText: 'ない',
    sel: 'main > section#flow',
  };
  const { sent } = await openPage([thread({ id: 't1', anchor: lost, messages: [] })]);
  fromFrame(pageDocMessage(BLOCKS));
  await answerLocate(sent, {}); // 枠が見つけられなかった（矩形なし）
  expect(useDoc.getState().model?.locs.get('t1')).toEqual({ kind: 'none' });
  expect(useDoc.getState().model?.nums.size).toBe(0);
  sent.length = 0;
  fromFrame({ type: 'moved' }); // 枠の中が変わった：測り直す
  await answerLocate(sent, { t1: [rect(70)] }); // 次の測り直しで見つかった
  await waitFor(() => expect(useDoc.getState().model?.locs.get('t1')).toMatchObject({ kind: 'frame', shape: 'block' }));
  expect([...(useDoc.getState().model?.nums ?? [])]).toEqual([['t1', 1]]);
});

test('強調の状態：選んでいる（active）・解決済み（resolved）・ほか（live）。枠へ送る `hl` と、枠の上に重ねる矩形（強調 API のない枠）が、同じ分類', async () => {
  const { sent } = await openPage([
    thread({ id: 't1', anchor: word('ヘッダーのトークン'), resolved: true, messages: [] }),
    thread({ id: 't2', anchor: word('さいごの'), messages: [] }),
    thread({ id: 't3', anchor: word('はじめの'), messages: [] }),
  ]);
  const f = frame() as HTMLIFrameElement;
  vi.spyOn(f, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 700));
  fromFrame(pageDocMessage(BLOCKS, { caps: { highlight: false } }));
  await answerLocate(sent, { t1: [rect(60)], t2: [rect(120)], t3: [rect(20)] });
  act(() => useUi.getState().setActive('t2'));
  await waitFor(() => {
    const marks = lastOf(sent, 'hl').marks as { tid: string; st: string }[];
    expect(Object.fromEntries(marks.map((x) => [x.tid, x.st]))).toEqual({ t1: 'resolved', t2: 'active', t3: 'live' });
  });
  await waitFor(() => {
    const cls = [...document.querySelectorAll('#article .pgmk')].map((e) => e.className.replace('pgmk ', ''));
    expect(cls.sort()).toEqual(['active', 'live', 'resolved']);
  });
});

test('再読み込み（`rev` が進まない `page-doc`）：測った矩形と選んだ文は、捨てる', async () => {
  const { sent } = await openPage([thread({ id: 't1', anchor: word('ヘッダーのトークン'), messages: [] })]);
  fromFrame(pageDocMessage(BLOCKS));
  await answerLocate(sent, { t1: [rect(60)] });
  expect(useDoc.getState().model?.locs.get('t1')).toMatchObject({ rects: [rect(60)] });
  expect(useDoc.getState().model?.nums.size).toBe(1);
  const parsed = pageDoc(BLOCKS);
  const at = parsed.raw.indexOf('トークンを検証');
  frame()?.setAttribute('tabindex', '0');
  frame()?.focus();
  fromFrame(selectionMessage(parsed, at, at + 7));
  expect((document.getElementById('actbar') as HTMLElement).hidden).toBe(false); // 文を選んでいる
  fromFrame(pageDocMessage(BLOCKS)); // 同じ `rev`（1）：再読み込み
  expect((document.getElementById('actbar') as HTMLElement).hidden).toBe(true);
  expect(useDoc.getState().model?.locs.get('t1')).toMatchObject({ kind: 'frame', rects: [] });
  expect(useDoc.getState().model?.nums.size).toBe(0);
});

test('`hit`：`hl` で教えたスレッドだけが選ばれる。教えていないスレッド・余分なキーは、捨てる。1 秒に 8 回までを受ける', async () => {
  const { sent } = await openPage([
    thread({ id: 't1', anchor: word('ヘッダーのトークン'), messages: [] }),
    thread({ id: 't2', anchor: word('さいごの'), messages: [] }),
    thread({ id: 't9', anchor: word('どこにもない文章がここにある'), messages: [] }), // 見つからない：`hl` に載らない
  ]);
  fromFrame(pageDocMessage(BLOCKS));
  await waitFor(() => expect(lastOf(sent, 'hl')).toBeDefined());
  fromFrame({ type: 'hit', tid: 't9' });
  expect(useUi.getState().active).toBeNull();
  fromFrame({ type: 'hit', tid: 't1', extra: 1 });
  expect(useUi.getState().active).toBeNull();
  fromFrame({ type: 'hit', tid: 't1' }); // 1 回目（ここまでで、受けたのは、検査に通らなかったものも数える）
  expect(useUi.getState().active).toBe('t1');
  for (let i = 0; i < 6; i++) fromFrame({ type: 'hit', tid: 't2' }); // 合計 9 回目の前まで
  expect(useUi.getState().active).toBe('t2');
  act(() => useUi.getState().setActive(null));
  fromFrame({ type: 'hit', tid: 't1' }); // 9 回目：上限（8）を超えた
  expect(useUi.getState().active).toBeNull();
});

test('片付け：ページを離れると、位置・選んだ文・印の層を消し、枠へ何も送らない', async () => {
  const { sent, view } = await openPage([thread({ id: 't1', anchor: word('ヘッダーのトークン'), messages: [] })]);
  fromFrame(pageDocMessage(BLOCKS));
  await answerLocate(sent, { t1: [rect(60)] });
  expect(useDoc.getState().model).not.toBeNull();
  view.unmount();
  expect(useDoc.getState().model).toBeNull();
  sent.length = 0;
  await new Promise((r) => setTimeout(r, 250));
  expect(sent).toEqual([]);
});

// ---- 不具合の修正（H1・H2・H3・BS-1） ----

test('`page-doc` が 1 秒に 4 つを超えて届いても、最後の 1 つは捨てず、あとで処理する（親が、古い `rev` のまま止まらない）', async () => {
  const { sent } = await openPage([thread({ id: 't1', anchor: word('ヘッダーのトークン'), messages: [] })]);
  const docOf = (n: number): Record<string, unknown> => ({
    ...pageDocMessage([{ text: `はじめの文${n}です。` }, { text: 'ヘッダーのトークンを検証して渡す。' }]),
    rev: n,
  });
  for (let n = 1; n <= 6; n++) fromFrame(docOf(n)); // 4 つまでは、すぐ。残りは、窓が空いたあと、最後の 1 つだけ
  await waitFor(() => expect(lastOf(sent, 'hl')?.rev).toBe(6), { timeout: 3000 });
  // 最後の `rev`（6）の `selection` が受かる（フォーカスが枠にあるとき）
  const text = docOf(6).text as string;
  const at = text.indexOf('ヘッダーのトークン');
  frame()?.setAttribute('tabindex', '0');
  frame()?.focus();
  const hash = (
    pageDocMessage([{ text: 'x' }, { text: 'ヘッダーのトークンを検証して渡す。' }]) as { blocks: { hash: string }[] }
  ).blocks[1]?.hash;
  fromFrame({
    type: 'selection',
    rev: 6,
    s: at,
    e: at + 9,
    quote: 'ヘッダーのトークン',
    prefix: text.slice(0, at),
    suffix: text.slice(at + 9, at + 41),
    blockId: 'f1',
    blockHash: hash,
    rect: { x: 20, y: 40, w: 200, h: 16 },
  });
  expect((document.getElementById('actbar') as HTMLElement).hidden).toBe(false);
});

test('「本文で見る」を、同じ候補で続けて押しても、毎回、本文が動く（矩形が前と同じでも、動かす）', async () => {
  const scrollBy = vi.fn();
  (HTMLElement.prototype as unknown as { scrollBy: unknown }).scrollBy = scrollBy;
  try {
    const { sent } = await openPage(
      [thread({ id: 't1', anchor: word('ヘッダーのトークンを検証してから、ハンドラーに渡す。'), messages: [] })],
      2,
    );
    fromFrame(
      pageDocMessage([{ text: '認証', heading: 2 }, { text: 'ヘッダーのトークンを確認して、ハンドラーに渡す。' }]),
    );
    await waitFor(() => expect(document.querySelector('.follow-note.review')).not.toBeNull());
    const btn = () =>
      [...document.querySelectorAll<HTMLButtonElement>('.follow-note.review button')].find((b) =>
        b.textContent?.includes('本文で見る'),
      ) as HTMLButtonElement;
    const answerCand = async () => {
      await waitFor(() => expect(lastOf(sent, 'locate').targets.some((t) => t.tid === 'cand')).toBe(true));
      const loc = lastOf(sent, 'locate');
      fromFrame({
        type: 'located',
        id: loc.id,
        rev: 1,
        items: loc.targets.map((t) => ({ tid: t.tid, rects: [rect(500)], ok: true })),
      });
    };
    sent.length = 0;
    fireEvent.click(btn());
    await answerCand();
    await waitFor(() => expect(scrollBy).toHaveBeenCalledTimes(1));
    sent.length = 0;
    fireEvent.click(btn());
    await answerCand(); // 矩形は、前と同じ
    await waitFor(() => expect(scrollBy).toHaveBeenCalledTimes(2));
  } finally {
    delete (HTMLElement.prototype as unknown as { scrollBy?: unknown }).scrollBy;
  }
});

test('開いている最中にトピックが終了したら、上のバーの「要素を選ぶ」を出さない（枠は、作り直さない）', async () => {
  let closed = false;
  mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return {
        body: topicState({
          meta: meta({
            closed,
            pages: { root: { title: '図解', parent: null, versions: 1, createdAt: '', kind: 'html' } },
          }),
          threads: [],
        }),
      };
    if (/^\/api\/page\/demo\/root\/1$/.test(req.path))
      return { body: { kind: 'html', html: '<!doctype html><p>x</p>' } };
    return undefined;
  });
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const pick = () => document.querySelector('.pagebar button[data-pick]');
  await waitFor(() => expect(pick()).not.toBeNull());
  const before = frame();
  closed = true;
  await act(async () => {
    await queryClient.invalidateQueries();
  });
  await waitFor(() => expect(pick()).toBeNull());
  expect(frame()).toBe(before); // 枠の中の状態（タブ・スライダー）を失わない
});

test('枠の中の `over` が続いても、`moved`（位置の測り直し）は落とさない：別々の頻度の上限で数える', async () => {
  const { sent } = await openPage([thread({ id: 't1', anchor: word('ヘッダーのトークン'), messages: [] })]);
  fromFrame(pageDocMessage(BLOCKS));
  await answerLocate(sent, { t1: [rect(60)] });
  sent.length = 0;
  for (let i = 0; i < 16; i++) fromFrame({ type: 'over' }); // 1 秒の上限（16）まで使い切る
  fromFrame({ type: 'moved' }); // 枠の中が動いた：測り直す
  await waitFor(() => expect(lastOf(sent, 'locate')).toBeDefined(), { timeout: 1000 });
});

// ---- 枠の中の、要素の外枠・範囲の枠の上のホバー・クリック（`zones`・`over`・`hit`） ----

const regionAnchor = (blockId: string, hash: string): Anchor => ({
  ...base,
  blockId,
  blockHash: hash,
  blockTag: 'p',
  rect: { x: 0.1, y: 0.25, w: 0.5, h: 0.5 },
});
const elemAnchor = (blockId: string, hash: string): Anchor => ({ ...base, blockId, blockHash: hash, blockTag: 'p' });
type ZoneMsg = {
  __rikai: number;
  type: string;
  rev: number;
  items: { tid: string; x: number; y: number; w: number; h: number }[];
};
const zonesOf = (sent: Record<string, unknown>[]): ZoneMsg => sent.filter((m) => m.type === 'zones').at(-1) as ZoneMsg;

/** 文（t1）・要素（t2：ブロック f1）・範囲（t3：ブロック f2 の箱の一部）の 3 つを付けて、位置を答えた状態 */
async function openZones() {
  const { sent } = await openPage([
    thread({ id: 't1', anchor: word('さいごの'), messages: [] }),
    thread({ id: 't2', anchor: elemAnchor('f1', blockHash(BLOCKS[1] as string)), messages: [] }),
    thread({ id: 't3', anchor: regionAnchor('f2', blockHash(BLOCKS[2] as string)), messages: [] }),
  ]);
  fromFrame(pageDocMessage(BLOCKS));
  await answerLocate(sent, { t1: [rect(120)], t2: [rect(50)], t3: [{ x: 8, y: 200, w: 300, h: 20 }] });
  await waitFor(() => expect(zonesOf(sent)).toBeDefined());
  return sent;
}

test('枠へ、押せる矩形（zones）を教える：範囲（基準の箱 × 比率）→ 要素（ブロックの箱）の順。文は含めない。測れていないものは含めない', async () => {
  const sent = await openZones();
  expect(zonesOf(sent)).toEqual({
    __rikai: 1,
    rev: 1,
    type: 'zones',
    items: [
      { tid: 't3', x: 38, y: 205, w: 150, h: 10 }, // 基準の箱（8, 200, 300×20）の、x 0.1・y 0.25・幅 0.5・高さ 0.5
      { tid: 't2', x: 8, y: 50, w: 300, h: 20 },
    ],
  });
});

test('印を隠す（F56）と、zones は空になる。戻すと、また教える。同じ内容は、続けて送らない', async () => {
  const sent = await openZones();
  const n = sent.filter((m) => m.type === 'zones').length;
  fromFrame({ type: 'moved' }); // 測り直し：同じ矩形
  await waitFor(() => expect(sent.filter((m) => m.type === 'locate').length).toBeGreaterThan(1));
  await answerLocate(sent, { t1: [rect(120)], t2: [rect(50)], t3: [{ x: 8, y: 200, w: 300, h: 20 }] });
  expect(sent.filter((m) => m.type === 'zones')).toHaveLength(n);
  act(() => useUi.getState().toggleMarks());
  await waitFor(() => expect(zonesOf(sent).items).toEqual([]));
  act(() => useUi.getState().toggleMarks());
  await waitFor(() => expect(zonesOf(sent).items).toHaveLength(2));
});

test('枠の中の over：矩形の tid ならカードを光らせる（右のカードは、動かさない）。tid なしは戻す。知らない tid・F56 の間は、光らせない', async () => {
  const sent = await openZones();
  const scrollIntoView = vi.fn();
  (HTMLElement.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = scrollIntoView;
  try {
    fromFrame({ type: 'over', tid: 't2' });
    expect(useUi.getState().linkedTid).toBe('t2');
    fromFrame({ type: 'over', tid: 't3' });
    expect(useUi.getState().linkedTid).toBe('t3');
    fromFrame({ type: 'over', tid: 't1' }); // 文の強調（hl の tid）
    expect(useUi.getState().linkedTid).toBe('t1');
    fromFrame({ type: 'over' });
    expect(useUi.getState().linkedTid).toBeNull();
    fromFrame({ type: 'over', tid: 't9' }); // 教えていない tid
    fromFrame({ type: 'over', tid: 't2', extra: 1 }); // 余分なキー
    expect(useUi.getState().linkedTid).toBeNull();
    expect(scrollIntoView).not.toHaveBeenCalled(); // 枠の中のポインターでは、パネルを動かさない（作り物の mouseover が、別のカードを光らせる）
    act(() => useUi.getState().toggleMarks());
    await waitFor(() => expect(zonesOf(sent).items).toEqual([]));
    fromFrame({ type: 'over', tid: 't2' });
    expect(useUi.getState().linkedTid).toBeNull();
  } finally {
    delete (HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
  }
});

test('枠の中の hit：要素・範囲の tid でカードを選ぶ。教えていない tid・F56 の間は、選ばない', async () => {
  const sent = await openZones();
  fromFrame({ type: 'hit', tid: 't2' });
  expect(useUi.getState().active).toBe('t2');
  fromFrame({ type: 'hit', tid: 't3' });
  expect(useUi.getState().active).toBe('t3');
  fromFrame({ type: 'hit', tid: 't9' });
  expect(useUi.getState().active).toBe('t3');
  act(() => useUi.getState().toggleMarks());
  await waitFor(() => expect(zonesOf(sent).items).toEqual([]));
  act(() => useUi.getState().setActive(null));
  fromFrame({ type: 'hit', tid: 't2' });
  expect(useUi.getState().active).toBeNull();
});

test('再読み込み（rev が戻る）：枠の橋は、新しくなり、zones を持たない。同じ内容でも、教え直す', async () => {
  const sent = await openZones();
  sent.length = 0;
  fromFrame(pageDocMessage(BLOCKS)); // 同じ `rev`（1）：再読み込み
  await answerLocate(sent, { t1: [rect(120)], t2: [rect(50)], t3: [{ x: 8, y: 200, w: 300, h: 20 }] });
  await waitFor(() => expect(zonesOf(sent)).toBeDefined());
  expect(zonesOf(sent).items).toHaveLength(2);
});

test('枠の中の over：要確認の候補（`cand`：スレッドではない強調）の tid は、カードを光らせない', async () => {
  const { sent } = await openPage(
    [thread({ id: 't1', anchor: word('ヘッダーのトークンを検証してから、ハンドラーに渡す。'), messages: [] })],
    2,
  );
  fromFrame(
    pageDocMessage([{ text: '認証', heading: 2 }, { text: 'ヘッダーのトークンを確認して、ハンドラーに渡す。' }]),
  );
  await waitFor(() => expect(document.querySelector('.follow-note.review')).not.toBeNull());
  const btn = [...document.querySelectorAll<HTMLButtonElement>('.follow-note.review button')].find((b) =>
    b.textContent?.includes('本文で見る'),
  ) as HTMLButtonElement;
  fireEvent.click(btn);
  await waitFor(() => expect(lastOf(sent, 'hl').marks.some((m) => m.tid === 'cand')).toBe(true));
  fromFrame({ type: 'over', tid: 'cand' }); // `hl` に載せた tid ではあるが、スレッドではない
  expect(useUi.getState().linkedTid).toBeNull();
});
