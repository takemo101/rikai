// @vitest-environment jsdom
// 完全な HTML のページの、版をまたぐ追従（F70）と目次（F61）を、画面全体（App）でつなぐ（S5b）：枠から届く `page-doc`・`located` が、右のカード（要確認・見つからない）・左の目次・入力欄の確かめに届く。
// jsdom は iframe を読み込まず、レイアウトを測れない：枠からの知らせは、テストが、枠の窓から送る。実際の強調・スクロール・実際の版の追従は、実際の Chrome の e2e（`e2e/page-follow.spec.ts`）で確かめる。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Anchor, Thread } from '../../src/shared/types';
import { App } from '../../src/web/App';
import { useDoc } from '../../src/web/store/doc';
import { useUi } from '../../src/web/store/ui';
import { pageDocMessage } from '../support/page-frame';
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
} from './helpers';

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
const base = { blockId: '', blockHash: '', blockTag: '', blockText: '', quote: '', prefix: '', suffix: '', label: '' };
const word = (quote: string): Anchor => ({ ...base, quote });

/** 版 2（最新）の HTML のページ。スレッドは、v1 で付けたもの */
function server(threads: Thread[]) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return {
        body: topicState({
          meta: meta({ pages: { root: { title: '図解', parent: null, versions: 2, createdAt: '', kind: 'html' } } }),
          threads,
        }),
      };
    if (/^\/api\/page\/demo\/root\/[12]$/.test(req.path))
      return { body: { kind: 'html', html: '<!doctype html><p>x</p>' } };
    if (req.path === '/api/reanchor') return { body: { ok: true } };
    return undefined;
  });
}

async function openPage(threads: Thread[]) {
  const api = server(threads);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(frame()).not.toBeNull());
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(frame()?.contentWindow as Window, 'postMessage').mockImplementation(((m: Record<string, unknown>) => {
    sent.push(m);
  }) as never);
  return { api, sent };
}

interface LocateMsg {
  id: string;
  targets: { tid: string }[];
}
/** 画面が枠へ送った、直近の `locate`（まだなければ、試験の誤り） */
function lastLocate(sent: Record<string, unknown>[]): LocateMsg {
  const m = sent.filter((x) => x.type === 'locate').at(-1);
  if (!m) throw new Error('locate を送っていない');
  const msg: LocateMsg = m as unknown as LocateMsg; // 画面が作ったメッセージ（形は、`pageComments.ts` が決める）
  return msg;
}

/** 直近の `locate` に応えて、`items` を返す（`rev`：文字の索引の版） */
async function answer(sent: Record<string, unknown>[], items: Array<{ tid: string; rects: object[] }>, rev = 1) {
  await waitFor(() => expect(sent.some((m) => m.type === 'locate')).toBe(true));
  fromFrame({
    type: 'located',
    id: lastLocate(sent).id,
    rev,
    items: items.map((i) => ({ ...i, ok: i.rects.length > 0 })),
  });
}

const rect = (y: number) => ({ x: 8, y, w: 300, h: 20 });

test('目次の見出しの位置は、`locate` の `h<n>` の矩形：スクロール先・読んでいる見出し', async () => {
  const { sent } = await openPage([]);
  fromFrame(
    pageDocMessage([{ text: '流れ', heading: 2 }, { text: '本文' }, { text: '失敗', heading: 2 }, { text: '本文 2' }]),
  );
  await waitFor(() => expect(document.querySelectorAll('.toc .toc-item')).toHaveLength(2));
  // 枠へ送る目標に、見出しが入る
  await waitFor(() => expect(sent.some((m) => m.type === 'locate')).toBe(true));
  const targets = lastLocate(sent).targets;
  expect(targets.map((t) => t.tid)).toEqual(['h0', 'h1']); // `PageDoc.headings` の添字（ブロックの番号ではない）
  await answer(sent, [
    { tid: 'h0', rects: [rect(40)] },
    { tid: 'h1', rects: [rect(900)] },
  ]);
  const scroller = document.getElementById('docscroll') as HTMLElement;
  const items = [...document.querySelectorAll<HTMLButtonElement>('.toc .toc-item')];
  fireEvent.click(items[1] as HTMLButtonElement);
  // jsdom は測れない：枠の左上 0・縮小なし・容器の上の余白 0 → スクロール位置 ＝ 見出しの y
  expect(scroller.scrollTop).toBe(900);
});

test('目次：見出しのない HTML は、目次を出さない。枠の見出しは、いまの版のものだけ（別のページの見出しを出さない）', async () => {
  await openPage([]);
  fromFrame(pageDocMessage(['見出しのない段落です。', '二つ目の段落。']));
  await waitFor(() => expect(useDoc.getState().model).not.toBeNull());
  expect(document.querySelector('.toc')).toBeNull();
});

test('節ごとのコメントの数：枠の中のコメントの位置（order）から。件数の札が出る', async () => {
  const { sent } = await openPage([
    thread({ id: 't1', anchor: word('ヘッダーのトークン'), messages: [] }),
    thread({ id: 't2', anchor: word('401 を返す'), messages: [] }),
  ]);
  fromFrame(
    pageDocMessage([
      { text: '流れ', heading: 2 },
      { text: 'ヘッダーのトークンを検証する。' },
      { text: '失敗', heading: 2 },
      { text: '401 を返す。' },
    ]),
  );
  await answer(sent, [
    { tid: 't1', rects: [rect(80)] },
    { tid: 't2', rects: [rect(300)] },
  ]);
  await waitFor(() => expect(document.querySelectorAll('.toc .toc-nb')).toHaveLength(2));
  const rows = [...document.querySelectorAll('.toc li')];
  expect(rows.map((r) => r.querySelector('.toc-n')?.textContent)).toEqual(['1', '1']);
});

test('要確認：近い文が、候補になる。「本文で見る」は、枠へ候補の `hl`（cand）と矩形の要求を送る。「ここに付ける」は、枠の文字から作ったアンカーで付け直す', async () => {
  const { api, sent } = await openPage([
    thread({ id: 't1', anchor: word('ヘッダーのトークンを検証してから、ハンドラーに渡す。'), messages: [] }),
  ]);
  fromFrame(
    pageDocMessage([
      { text: '認証', heading: 2 },
      { text: 'ヘッダーのトークンを確認して、ハンドラーに渡す。' },
      { text: 'ここは別の文。' },
    ]),
  );
  await waitFor(() => expect(useDoc.getState().model?.follow.get('t1')?.state).toBe('review'));
  await waitFor(() => expect(document.querySelector('.follow-note.review')).not.toBeNull());
  const cand = useDoc.getState().model?.follow.get('t1')?.candidates[0];
  expect(cand?.text).toContain('確認して');
  sent.length = 0;
  fireEvent.click(
    [...document.querySelectorAll<HTMLButtonElement>('.follow-note.review button')].find((b) =>
      b.textContent?.includes('本文で見る'),
    ) as HTMLButtonElement,
  );
  await waitFor(() =>
    expect(sent.filter((m) => m.type === 'hl').at(-1)).toMatchObject({
      marks: expect.arrayContaining([expect.objectContaining({ tid: 'cand', st: 'cand' })]),
    }),
  );
  await waitFor(() => expect(sent.some((m) => m.type === 'locate')).toBe(true));
  const targets = lastLocate(sent).targets;
  expect(targets.some((t) => t.tid === 'cand')).toBe(true);
  // 付け直す：枠の文字の索引から、アンカーを作る（本文の DOM は、読まない）
  fireEvent.click(
    [...document.querySelectorAll<HTMLButtonElement>('.follow-note.review button')].find((b) =>
      b.textContent?.includes('ここに付ける'),
    ) as HTMLButtonElement,
  );
  await waitFor(() => expect(api.calls.some((c) => c.path === '/api/reanchor')).toBe(true));
  const call = api.calls.find((c) => c.path === '/api/reanchor');
  expect(call?.body).toMatchObject({
    topic: 'demo',
    thread: 't1',
    version: 2,
    anchor: { quote: 'ヘッダーのトークンを確認して、ハンドラーに渡す。', blockId: 'f1' },
  });
});

test('印を隠している間（F56）は、候補を塗らない（`hl` に cand を入れない）。動かすための `locate` は送る', async () => {
  const { sent } = await openPage([
    thread({ id: 't1', anchor: word('ヘッダーのトークンを検証してから、ハンドラーに渡す。'), messages: [] }),
  ]);
  fromFrame(pageDocMessage([{ text: 'ヘッダーのトークンを確認して、ハンドラーに渡す。' }]));
  await waitFor(() => expect(document.querySelector('.follow-note.review')).not.toBeNull());
  act(() => useUi.getState().toggleMarks());
  sent.length = 0;
  fireEvent.click(
    [...document.querySelectorAll<HTMLButtonElement>('.follow-note.review button')].find((b) =>
      b.textContent?.includes('本文で見る'),
    ) as HTMLButtonElement,
  );
  await waitFor(() => expect(sent.some((m) => m.type === 'locate')).toBe(true));
  expect(JSON.stringify(sent.filter((m) => m.type === 'hl'))).not.toContain('"cand"');
});

test('見つからない：文が消えた版は、位置なしで、「修正で文が変わりました」', async () => {
  await openPage([thread({ id: 't1', anchor: word('この文は新しい版にない。'), messages: [] })]);
  fromFrame(pageDocMessage(['まったく別の、新しい文章だけの版。']));
  await waitFor(() => expect(document.querySelector('.thread[data-tid="t1"] .chip.warn')).not.toBeNull());
  expect(useDoc.getState().model?.locs.get('t1')?.kind).toBe('none');
  expect(useDoc.getState().model?.follow.get('t1')?.state).toBe('orphan');
});

test('要素のコメント：ブロックが見つからず `id` つきの `sel`：枠に探させる。枠が見つけられなければ（矩形なし）、見つからない。見つければ、位置になる', async () => {
  const el: Anchor = {
    ...base,
    blockId: 'f9',
    blockHash: 'gone',
    blockTag: 'section',
    blockText: '古い節',
    sel: 'section#flow',
  };
  const { sent } = await openPage([thread({ id: 't1', anchor: el, messages: [] })]);
  fromFrame(pageDocMessage(['まったく違う、新しい段落。']));
  await waitFor(() => expect(sent.some((m) => m.type === 'locate')).toBe(true));
  const targets = lastLocate(sent).targets;
  expect(targets).toEqual([{ tid: 't1', k: 'blk', id: '', sel: 'section#flow', tag: 'section' }]);
  await answer(sent, [{ tid: 't1', rects: [rect(120)] }]);
  expect(useDoc.getState().model?.locs.get('t1')).toMatchObject({ kind: 'frame', shape: 'block' });
  sent.length = 0;
  // 枠の中の変化（`moved`）で測り直したら、もう見つからない（`id` を消した版など）
  fromFrame({ type: 'moved' });
  await answer(sent, [{ tid: 't1', rects: [] }]);
  expect(useDoc.getState().model?.locs.get('t1')?.kind).toBe('none');
});

test('入力中に版が変わった：新しい版に、対象が見つかれば、入力欄は残る。見つからなければ、書きかけは「対象を失った下書き」へ', async () => {
  await openPage([]);
  fromFrame(pageDocMessage(['認証は、ヘッダーのトークンで行う。']));
  act(() => {
    useUi.getState().startComposer(word('ヘッダーのトークン'));
    useUi.getState().moveComposer(true); // 新しい版が届いた（`verify`）
  });
  expect(useUi.getState().composer?.verify).toBe(true);
  fromFrame(pageDocMessage(['認証は、ヘッダーのトークンで行う。（追記）'], { rev: 2 }));
  await waitFor(() => expect(useUi.getState().composer?.verify).toBeUndefined());
  expect(useUi.getState().composer?.anchor.quote).toBe('ヘッダーのトークン');
});

test('入力中に版が変わった：対象が新しい版にない（verify）：入力欄を閉じ、書きかけを残す', async () => {
  await openPage([]);
  act(() => {
    useUi.getState().startComposer(word('消えた文章の対象'));
    useUi.getState().setComposerDraft('書きかけのコメント');
    useUi.getState().moveComposer(true);
  });
  fromFrame(pageDocMessage(['まったく別の文章だけの版。']));
  await waitFor(() => expect(useUi.getState().composer).toBeNull());
  expect(useUi.getState().lostDraft?.text).toBe('書きかけのコメント');
});

test('敵意のある枠：見出しが 301（上限超え）の page-doc は、丸ごと捨てる（目次は出ない）。古い rev の located・知らない tid の located は、見出しの位置にならない', async () => {
  const { sent } = await openPage([]);
  const many = Array.from({ length: 301 }, (_, i) => ({ text: `節 ${i}`, heading: 2 as const }));
  fromFrame(pageDocMessage(many));
  await new Promise((r) => setTimeout(r, 150));
  expect(document.querySelector('.toc')).toBeNull();
  expect(sent.some((m) => m.type === 'locate')).toBe(false);

  fromFrame(pageDocMessage([{ text: '流れ', heading: 2 }, { text: '本文' }, { text: '失敗', heading: 2 }]));
  await waitFor(() => expect(document.querySelectorAll('.toc .toc-item')).toHaveLength(2));
  await waitFor(() => expect(sent.some((m) => m.type === 'locate')).toBe(true));
  const scroller = document.getElementById('docscroll') as HTMLElement;
  const click = (i: number) =>
    fireEvent.click([...document.querySelectorAll<HTMLButtonElement>('.toc .toc-item')][i] as HTMLButtonElement);
  // 古い rev（いまは 1）の located：捨てる
  fromFrame({ type: 'located', id: lastLocate(sent).id, rev: 7, items: [{ tid: 'h1', rects: [rect(500)], ok: true }] });
  click(1);
  expect(scroller.scrollTop).toBe(0);
  // 要求していない tid（`h99`）を含む located：丸ごと捨てる
  await answer(sent, [
    { tid: 'h1', rects: [rect(500)] },
    { tid: 'h99', rects: [rect(1)] },
  ]);
  click(1);
  expect(scroller.scrollTop).toBe(0);
  // 正しい応答：位置になる
  sent.length = 0;
  fromFrame({ type: 'moved' });
  await answer(sent, [{ tid: 'h1', rects: [rect(500)] }]);
  click(1);
  expect(scroller.scrollTop).toBe(500);
});
