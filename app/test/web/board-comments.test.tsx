// @vitest-environment jsdom
// ボードのコメント（F78・BD2）の画面（jsdom）：`DocModel` を書く（位置・番号・フレームごとの札）／グリッドのカードの札（数・色・文字）・札の行（わかった・わからない・AI の質問）／画像の上の番号の丸（その画像の名前の印だけ：前の画像を選ぶと前の画像への印）／
// 右のパネル（このフレーム｜すべて・AI の質問・「v1 への印」・比較へ）／ワンクリックのラベル（作る・「わかった」は解決まで・連打で 1 件・もう一度押すと取り消し）／「このフレーム全体にコメント」（入力欄の対象・点線の枠・送る形）／
// 版の追従（書きかけの入力欄：画像が新しくなったら「対象を失った下書き」）／印を隠す／過去の版・終了したトピックで入口を出さない。
// 配置・拡大縮小・最大表示の浮かぶカード・実際のマウスは、実際のブラウザ（`e2e/board-comments.spec.ts`）で確かめる。
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Board } from '../../src/shared/board';
import type { Anchor, Ask, BoardMark, Message, Thread } from '../../src/shared/types';
import { App } from '../../src/web/App';
import { resetBoardSel, useBoardSel } from '../../src/web/store/boardSel';
import { useDoc } from '../../src/web/store/doc';
import { useUi } from '../../src/web/store/ui';
import {
  boardPage,
  byId,
  type FakeRequest,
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
    { id: 'a', image: 'a.png', title: '一つ目', caption: '説明 1', asset: asset(1) },
    { id: 'b', image: 'b2.png', title: '二つ目', caption: '説明 2', asset: asset(2, [{ image: 'b1.png', rev: 1 }]) },
    { id: 'c', image: 'c.png', title: '三つ目', asset: asset(1) },
  ],
};
const pages = {
  root: { title: 'ボード', parent: null, versions: 2, createdAt: '', kind: 'board' as const },
  plain: { title: '平文', parent: 'root', versions: 1, createdAt: '' },
};

const RECT: BoardMark = {
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.2, 0.2],
    [0.5, 0.4],
  ],
};
const anchor = (id: string, image: string, n: number, marks?: BoardMark[]): Anchor => ({
  blockId: '',
  blockHash: '',
  blockTag: 'figure',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: marks ? `フレーム ${n}・四角：題` : `フレーム ${n}：題`,
  board: { frame: { id, image, n, title: '題' }, ...(marks ? { marks } : {}) },
});
const msg = (id: string, text: string, over: Partial<Message> = {}): Message => ({
  id,
  author: 'user',
  kind: 'comment',
  at: '2026-01-01T00:00:00Z',
  text,
  sent: false,
  ...over,
});
const thread = (id: string, a: Anchor, over: Partial<Thread> = {}): Thread => ({
  id,
  page: 'root',
  version: 2,
  anchor: a,
  resolved: false,
  resolveSent: true,
  createdAt: '2026-01-01T00:00:00Z',
  origin: 'user',
  messages: [msg(`m-${id}`, 'コメント')],
  ...over,
});
const ASK: Ask = {
  type: 'single_choice',
  question: 'この画面に、サンプルを置きますか？',
  options: [
    { id: 'y', label: '置く' },
    { id: 'n', label: '置かない' },
  ],
  allowOther: false,
};

/** 4 つのスレッド：a＝未送信の全体コメント・解決済みの「わかった」／b＝前の画像（b1）への印（送信済み・AI の返信つき）／c＝AI の質問 */
const THREADS: Thread[] = [
  thread('t1', anchor('a', 'a.png', 1)),
  thread('t4', anchor('a', 'a.png', 1), {
    resolved: true,
    messages: [msg('m-t4', 'このフレームは、わかりました', { sent: true })],
  }),
  thread('t2', anchor('b', 'b1.png', 2, [RECT]), {
    messages: [
      msg('m-t2', '許可しないが目立たない', { sent: true }),
      {
        id: 'm-t2r',
        author: 'ai',
        kind: 'reply',
        at: '2026-01-02T00:00:00Z',
        text: '直しました',
        sent: true,
        revision: 2,
      },
    ],
  }),
  // AI のスレッド：`apply` が、最新のボードから手がかり（位置・題）を付ける。ラベルは持たない
  thread(
    't3',
    { ...anchor('c', 'c.png', 3), label: '', board: { frame: { id: 'c', image: 'c.png', n: 3, title: '三つ目' } } },
    {
      origin: 'ai',
      messages: [
        { id: 'm-t3', author: 'ai', kind: 'reply', at: '2026-01-02T00:00:00Z', text: '質問です', sent: true, ask: ASK },
      ],
    },
  ),
];

interface Opts {
  threads?: Thread[];
  closed?: boolean;
  calls?: FakeRequest[];
  versions?: number;
}
function serve(o: Opts = {}) {
  const versions = o.versions ?? 2;
  return serveTopic({
    state: () =>
      topicState({
        meta: meta({
          closed: !!o.closed,
          pages: { root: { ...pages.root, versions }, plain: pages.plain },
        }),
        threads: o.threads ?? THREADS,
      }),
    pages: { root: () => boardPage(BOARD), plain: () => mdPage('# 平文\n\n本文です。\n') },
    extra: (req) => {
      o.calls?.push(req);
      if (req.method === 'POST') return { body: { ok: true, thread: 't99', undo: 'u', round: 1 } };
      return undefined;
    },
  });
}

const cardEl = (id: string): HTMLElement =>
  document.querySelector(`#article li.bd-card[data-frame="${id}"]`) as HTMLElement;
const viewBtn = (v: string): HTMLElement =>
  document.querySelector(`#article .bd-seg [data-view="${v}"]`) as HTMLElement;
const panelThreads = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('#threads .thread[data-tid]')].map((e) => e.dataset.tid ?? '');
const label = (id: string): HTMLElement => document.querySelector(`#threads [data-label="${id}"]`) as HTMLElement;
const tab = (key: string): HTMLElement => document.querySelector(`#threads [data-bdfilter="${key}"]`) as HTMLElement;
async function openBoard(hash = '#/demo/root'): Promise<void> {
  location.hash = hash;
  renderWithClient(<App />);
  await waitFor(() => expect(cardEl('a')).toBeTruthy());
  await waitFor(() => expect(useDoc.getState().model?.boardFrames).toBeTruthy());
}
const posts = (calls: FakeRequest[], path: string): FakeRequest[] =>
  calls.filter((c) => c.method === 'POST' && c.path === path);

test('DocModel を書く：位置（board）・番号（印のある人のコメント）・付け先・フレームごとの札。後の版・位置なしは入らない', async () => {
  serve();
  await openBoard();
  const m = useDoc.getState().model;
  expect(m?.key).toBe('demo/root/2');
  expect(m?.locs.get('t1')).toMatchObject({ kind: 'board', frame: 'a', image: 'same', placed: true });
  expect(m?.locs.get('t2')).toMatchObject({ kind: 'board', frame: 'b', image: 'older' });
  expect(m?.boardAt?.get('t2')).toEqual({ frame: 'b', index: 1, image: 'older', rev: 1 });
  expect(m?.nums.get('t2')).toBe(1); // 印のある人のコメントの番号
  expect(m?.nums.has('t1')).toBe(false); // 印のないコメント・AI の質問は、番号なし
  expect(m?.nums.has('t3')).toBe(false);
  expect(m?.boardFrames?.get('a')).toMatchObject({ open: 1, unsent: 1, done: 0, ok: true });
  expect(m?.boardFrames?.get('b')).toMatchObject({ open: 1, unsent: 0 });
  expect(m?.boardFrames?.get('c')).toMatchObject({ ask: true, yours: true });
  // 入力中の対象はなし
  expect(m?.pendingBoard ?? null).toBeNull();
});

test('グリッドのカード：札（数・色・読み上げ）・札の行（文字：件数・わかった・AI の質問）。あなたの番は、青の太い縁', async () => {
  serve();
  await openBoard();
  const a = cardEl('a').querySelector('.bd-fb') as HTMLElement;
  expect(a).toHaveClass('unsent');
  expect(a).toHaveTextContent('1');
  expect(a.getAttribute('aria-label')).toContain('未解決のコメント 1 件');
  expect(a.getAttribute('aria-label')).toContain('うち未送信 1 件');
  expect(cardEl('a').querySelector('[data-chip="count"]')).toHaveTextContent('1 件（未送信 1）');
  expect(cardEl('a').querySelector('[data-chip="ok"]')).toHaveTextContent('わかった'); // 色だけにしない：文字
  expect(cardEl('b').querySelector('.bd-fb')).toHaveClass('sent');
  expect(cardEl('b').querySelector('[data-chip="count"]')).toHaveTextContent('1 件');
  expect(cardEl('c').querySelector('.bd-fb')).toHaveClass('yours');
  expect(cardEl('c').querySelector('[data-chip="ask"]')).toHaveTextContent('AI の質問');
  // フレームの状態（confused ＞ open ＞ ok ＞ done ＞ none）：a＝未解決＋「わかった」→ open・c＝AI の質問 → open
  expect(cardEl('a')).toHaveAttribute('data-status', 'open');
  expect(cardEl('b')).toHaveAttribute('data-status', 'open');
  expect(cardEl('c')).toHaveAttribute('data-status', 'open');
  // 左の一覧にも（行の縮小図の上：小さな札）
  expect(document.querySelector('nav.bd-list [data-frame="a"] .bd-fb')).toHaveTextContent('1');
});

test('札の押下：そのフレームを選び、最初のコメントを開く（右のパネルのカードが選ばれる）', async () => {
  serve();
  await openBoard();
  fireEvent.click(cardEl('b').querySelector('.bd-fb') as HTMLElement);
  expect(useBoardSel.getState().cur).toBe('b');
  expect(useUi.getState().active).toBe('t2');
  expect(panelThreads()).toEqual(['t2']); // 「このフレーム」
});

test('右のパネル：このフレーム｜すべて（件数つき・直交するタブとは別）。選ぶフレームを替えると、中身が替わる。「すべて」は、フレームの順', async () => {
  serve();
  await openBoard();
  expect(tab('frame')).toHaveAttribute('aria-selected', 'true');
  expect(tab('frame')).toHaveTextContent('2'); // a：未送信の t1・解決済みの「わかった」t4
  expect(tab('all')).toHaveTextContent('4');
  expect(byId('threads').querySelector('[data-bd-scope]')).toHaveTextContent('フレーム 1「一つ目」');
  // 未解決のタブ（既定）：t1 だけ。「すべて」のタブで、t4 も
  expect(panelThreads()).toEqual(['t1']);
  fireEvent.click(byId('threads').querySelector('.tabs:not(.slfilter) button:last-child') as HTMLElement);
  expect(panelThreads()).toEqual(['t1']); // 解決済みは、1 行（`.donerow`）
  expect(document.querySelector('#threads .donerow[data-tid="t4"]')).toBeTruthy();
  fireEvent.click(cardEl('c').querySelector('.bd-card-main') as HTMLElement);
  expect(panelThreads()).toEqual(['t3']);
  fireEvent.click(tab('all'));
  expect(panelThreads()).toEqual(['t1', 't2', 't3']); // フレームの順
  expect(byId('threads').querySelector('[data-bd-scope]')).toHaveTextContent('すべてのフレーム');
});

test('AI の質問：カードに「？」・対象の行（フレーム 3：三つ目）・質問の選択肢（既存の部品）。印・番号は付かない', async () => {
  serve();
  await openBoard();
  fireEvent.click(cardEl('c').querySelector('.bd-card-main') as HTMLElement);
  const card = document.querySelector('#threads .thread[data-tid="t3"]') as HTMLElement;
  expect(card.querySelector('[data-bd-q]')).toBeTruthy();
  expect(card.querySelector('.quote')).toHaveTextContent('フレーム 3：三つ目');
  expect(card.querySelector('[data-bd-kinds]')).toHaveTextContent('フレーム全体');
  expect(card).toHaveTextContent('この画面に、サンプルを置きますか？');
  expect(card.querySelectorAll('input[type="radio"], button.opt, label').length).toBeGreaterThan(0);
});

test('版の追従：画像が新しくなったフレームのコメントは「v1 への印」。画像の上（いまの画像）には、印を描かない・前の画像を選ぶと描く・「v1 と v2 を比べる」で比較へ', async () => {
  serve();
  await openBoard();
  fireEvent.click(tab('all'));
  const card = document.querySelector('#threads .thread[data-tid="t2"]') as HTMLElement;
  expect(card.querySelector('[data-bd-older]')).toHaveTextContent('v1 への印');
  expect(card.querySelector('.no')).toHaveTextContent('1');
  expect(card.querySelector('[data-bd-kinds]')).toHaveTextContent('四角');
  expect(card.querySelector('[data-board-older]')).toHaveTextContent('いまの画像の上には、出しません');
  // フォーカス：いまの画像（b2）の上には、印がない
  fireEvent.click(cardEl('b').querySelector('.bd-card-main') as HTMLElement);
  fireEvent.click(viewBtn('draw'));
  expect(document.querySelector('#article .bd-marks')).toBeNull();
  // 画像の版 v1 を選ぶと、前の画像への印が出る（番号の丸：状態の色）
  fireEvent.click(document.querySelector('#article .bd-vseg button[aria-pressed="false"]') as HTMLElement);
  const no = document.querySelector('#article .bd-marks .bd-mno') as HTMLElement;
  expect(no).toHaveTextContent('1');
  expect(no).toHaveClass('sent');
  expect(no.getAttribute('aria-label')).toBe('コメント 1・四角・送信済み');
  expect(document.querySelectorAll('#article .bd-marks svg path')).toHaveLength(2); // 白い縁取り＋印
  fireEvent.click(no);
  expect(useUi.getState().active).toBe('t2');
  // 比較へ
  fireEvent.click(document.querySelector('#threads [data-bd-jump]') as HTMLElement);
  expect(byId('article')).toHaveAttribute('data-view', 'compare');
  expect(useBoardSel.getState().cmp.b).toEqual({ left: 1, right: null });
  // 比較の左（前の画像）の上に、前の画像への印・右（いまの画像）には出ない
  const left = document.querySelector('#article [data-layer="left"] .bd-marks');
  expect(left?.querySelector('.bd-mno')).toHaveTextContent('1');
  expect(document.querySelectorAll('#article .bd-marks')).toHaveLength(1);
});

test('印を隠す（F56）：画像の角の札・左の一覧の丸・画像の上の印を、すべて出さない。札の行（文字）は残る', async () => {
  serve();
  await openBoard();
  expect(document.querySelectorAll('.bd-fb').length).toBeGreaterThan(0);
  act(() => useUi.getState().toggleMarks());
  expect(document.querySelectorAll('.bd-fb')).toHaveLength(0);
  expect(cardEl('a').querySelector('[data-chip="count"]')).toBeTruthy();
  fireEvent.click(cardEl('b').querySelector('.bd-card-main') as HTMLElement);
  fireEvent.click(viewBtn('draw'));
  fireEvent.click(document.querySelector('#article .bd-vseg button[aria-pressed="false"]') as HTMLElement);
  expect(document.querySelector('#article .bd-marks')).toBeNull();
  act(() => useUi.getState().toggleMarks());
  expect(document.querySelector('#article .bd-marks')).toBeTruthy();
});

test('「このフレーム全体にコメント」：入力欄（対象の行・カードの点線の枠）→ 追加で、印なしの anchor.board を送る（本文は利用者の言葉）', async () => {
  const calls: FakeRequest[] = [];
  serve({ calls });
  await openBoard();
  fireEvent.click(byId('threads').querySelector('[data-act="frame-comment"]') as HTMLElement);
  const composer = useUi.getState().composer;
  expect(composer?.anchor.board).toEqual({ frame: { id: 'a', image: 'a.png', n: 1, title: '一つ目', rev: 1 } });
  expect(composer?.anchor.label).toBe('フレーム 1：一つ目');
  await waitFor(() =>
    expect(document.querySelector('#threads .thread.composer .quote')).toHaveTextContent('フレーム 1：一つ目'),
  );
  expect(cardEl('a')).toHaveClass('pending');
  expect(useDoc.getState().model?.pendingBoard).toBe(cardEl('a'));
  const area = document.querySelector('#threads textarea[data-key="composer"]') as HTMLTextAreaElement;
  fireEvent.change(area, { target: { value: 'この画面の文言を見直したい' } });
  fireEvent.click(document.querySelector('#threads .thread.composer button.primary') as HTMLElement);
  await waitFor(() => expect(posts(calls, '/api/comment')).toHaveLength(1));
  const body = posts(calls, '/api/comment')[0]?.body as { anchor: Anchor; text: string; version: number; page: string };
  expect(body).toMatchObject({ topic: 'demo', page: 'root', version: 2, text: 'この画面の文言を見直したい' });
  expect(body.anchor.board?.marks).toBeUndefined();
  expect(body.anchor.board?.frame).toMatchObject({ id: 'a', image: 'a.png' });
});

test('グリッドのカードの「コメント」：そのフレームを選んで、全体への入力欄を開く', async () => {
  serve();
  await openBoard();
  fireEvent.click(cardEl('c').querySelector('[data-act="comment"]') as HTMLElement);
  expect(useBoardSel.getState().cur).toBe('c');
  expect(useUi.getState().composer?.anchor.board?.frame.id).toBe('c');
  expect(cardEl('c')).toHaveClass('pending');
});

test('ワンクリックのラベル：「わからない」＝コメントを 1 件作る（入力欄は開かない）。連打しても、1 回だけ送る', async () => {
  const calls: FakeRequest[] = [];
  serve({ calls, threads: [] });
  await openBoard();
  fireEvent.click(label('confused'));
  fireEvent.click(label('confused'));
  fireEvent.click(label('confused'));
  await waitFor(() => expect(posts(calls, '/api/comment')).toHaveLength(1));
  const body = posts(calls, '/api/comment')[0]?.body as { anchor: Anchor; text: string };
  expect(body.text).toBe('このフレームが、わかりません');
  expect(body.anchor.board?.marks).toBeUndefined();
  expect(body.anchor.board?.frame).toMatchObject({ id: 'a', image: 'a.png', n: 1 });
  expect(useUi.getState().composer).toBeNull();
  expect(posts(calls, '/api/resolve')).toHaveLength(0);
});

test('ワンクリックのラベル：「わかった」＝コメントを作ったあと、続けて解決にする（履歴に残る）', async () => {
  const calls: FakeRequest[] = [];
  serve({ calls, threads: [] });
  await openBoard();
  fireEvent.click(label('ok'));
  await waitFor(() => expect(posts(calls, '/api/resolve')).toHaveLength(1));
  expect(posts(calls, '/api/comment')[0]?.body).toMatchObject({ text: 'このフレームは、わかりました' });
  expect(posts(calls, '/api/resolve')[0]?.body).toEqual({ topic: 'demo', thread: 't99', resolved: true });
});

test('ラベルの押した状態：aria-pressed・チェック。「わかった」は解決済みでも押した状態・送信済みは押せない（取り消さない）', async () => {
  const calls: FakeRequest[] = [];
  serve({ calls });
  await openBoard();
  // a：「わかった」（t4：解決済み・送信済み）が押した状態・送信済みなので、押せない
  expect(label('ok')).toHaveAttribute('aria-pressed', 'true');
  expect(label('ok')).toHaveAttribute('aria-disabled', 'true');
  expect(label('ok').querySelector('svg')).toBeTruthy();
  fireEvent.click(label('ok'));
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  expect(label('confused')).toHaveAttribute('aria-pressed', 'false');
});

test('ラベルを、もう一度押すと：未送信なら、スレッドごと削除する（F60 の「元に戻す」）', async () => {
  const calls: FakeRequest[] = [];
  serve({
    calls,
    threads: [thread('t7', anchor('a', 'a.png', 1), { messages: [msg('m-t7', 'このフレームが、わかりません')] })],
  });
  await openBoard();
  expect(label('confused')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(label('confused'));
  await waitFor(() => expect(posts(calls, '/api/delete')).toHaveLength(1));
  expect(posts(calls, '/api/delete')[0]?.body).toMatchObject({ topic: 'demo', thread: 't7', msg: 'm-t7' });
});

test('画像が新しくなったあと：古い画像への「わからない」は押した状態にしない（新しい画像で、押し直せる）', async () => {
  serve({
    threads: [
      thread('t5', anchor('b', 'b1.png', 2), {
        messages: [msg('m-t5', 'このフレームが、わかりません', { sent: true })],
      }),
    ],
  });
  await openBoard();
  fireEvent.click(cardEl('b').querySelector('.bd-card-main') as HTMLElement);
  expect(label('confused')).toHaveAttribute('aria-pressed', 'false');
  expect(label('confused')).not.toHaveAttribute('aria-disabled');
  expect(cardEl('b').querySelector('[data-chip="confused"]')).toBeNull(); // カードの「わからない」の札も、古い画像のものは出さない
});

test('版の追従：書きかけの入力欄の対象は、新しい版でも同じ画像なら続ける・画像が新しくなっていたら「対象を失った下書き」へ（別の画像に付けない）', async () => {
  serve();
  await openBoard();
  // 同じ画像：続ける
  act(() => {
    useUi.getState().startComposer(anchor('a', 'a.png', 1));
    useUi.getState().setComposerDraft('書きかけ');
    useUi.getState().moveComposer(true);
  });
  await waitFor(() => expect(useUi.getState().composer?.verify).toBeFalsy());
  expect(useUi.getState().composer?.anchor.board?.frame.id).toBe('a');
  // 画像が新しくなった（古い画像 b1 に付けた書きかけ）：失う
  act(() => {
    useUi.getState().closeComposer();
    useUi.getState().startComposer(anchor('b', 'b1.png', 2));
    useUi.getState().setComposerDraft('古い画像への書きかけ');
    useUi.getState().moveComposer(true);
  });
  await waitFor(() => expect(useUi.getState().composer).toBeNull());
  expect(useUi.getState().lostDraft).toMatchObject({ text: '古い画像への書きかけ', reason: '画像が新しくなりました' });
});

test('版の追従：id が変わったフレームは、題が同じなら付いてくる（moved）・近いだけなら要確認（review）・なければ「すべて」に残る（orphan）', async () => {
  const moved = thread('m1', {
    ...anchor('old-home', 'x.png', 9),
    board: { frame: { id: 'old-home', image: 'x.png', title: '二つ目' } },
  });
  const review = thread('r1', {
    ...anchor('old-x', 'x.png', 9),
    board: { frame: { id: 'old-x', image: 'x.png', title: '二つ目です' } },
  });
  const orphan = thread('o1', {
    ...anchor('gone', 'x.png', 9),
    board: { frame: { id: 'gone', image: 'x.png', title: '全然ちがう題' } },
  });
  serve({ threads: [moved, review, orphan] });
  await openBoard();
  expect(useDoc.getState().model?.boardAt?.get('m1')?.frame).toBe('b'); // 題が同じ：付け替えて見せる
  expect(useDoc.getState().model?.boardAt?.has('r1')).toBe(false);
  expect(useDoc.getState().model?.boardFollow?.get('r1')?.state).toBe('review');
  expect(useDoc.getState().model?.boardFollow?.get('o1')?.state).toBe('orphan');
  fireEvent.click(tab('all'));
  const notes = [...document.querySelectorAll('#threads [data-board-follow]')].map((e) =>
    e.getAttribute('data-board-follow'),
  );
  expect(notes.sort()).toEqual(['moved', 'orphan', 'review']);
  expect(document.querySelectorAll('#threads .thread .follow-note button.link')).toHaveLength(1); // review の候補（「ここに付ける」は出さない）
  expect(document.querySelector('#threads .follow-note button.link')).toHaveTextContent('フレーム 2「二つ目」を見る');
});

test('過去の版・終了したトピック：コメントの入口（ラベル・全体へのコメント・カードの「コメント」）を出さない。読むものは、そのまま出る', async () => {
  serve({
    threads: [thread('t1', anchor('a', 'a.png', 1), { version: 1 })], // v1 のコメントだけが、v1 に出る（後の版のコメントは、出ない）
  });
  await openBoard('#/demo/root/v1'); // 最新版は v2
  expect(document.querySelector('#threads [data-act="frame-comment"]')).toBeNull();
  expect(label('confused')).toHaveAttribute('aria-disabled', 'true');
  expect(cardEl('a').querySelector('[data-act="comment"]')).toBeNull();
  expect(cardEl('a').querySelector('.bd-fb')).toBeTruthy(); // 札は、そのまま
});

test('終了したトピック：入口を出さない（ラベルの帯ごと）', async () => {
  serve({ closed: true });
  await openBoard();
  expect(document.querySelector('#threads [data-bd-labels]')).toBeNull();
  expect(document.querySelector('#threads [data-act="frame-comment"]')).toBeNull();
  expect(cardEl('a').querySelector('[data-act="comment"]')).toBeNull();
});

test('コメントのないボード：案内（フレームを選んで…）。Markdown 向けの「本文の文を選ぶと…」は出さない・関連の線のボタンも出さない', async () => {
  serve({ threads: [] });
  await openBoard();
  const empty = byId('threads').querySelector('.empty') as HTMLElement;
  expect(empty).toHaveTextContent('このフレーム全体にコメント');
  expect(empty).not.toHaveTextContent('本文の文を選ぶ');
  expect(empty.querySelector('details')).toBeNull(); // 「ほかの付け方（範囲を選ぶ）」は、ボードにない
  expect(document.getElementById('links-toggle')).toBeNull();
  expect(document.getElementById('marks-toggle')).toBeTruthy();
  expect(byId('threads').querySelector('[data-bdfilter]')).toBeNull(); // コメントがなければ、絞り込みも出さない
});

test('ボードを離れると、ボードの DocModel を残さない（Markdown のページへ移る：本文が、自分の位置の表を書く）', async () => {
  serve();
  await openBoard();
  expect(useDoc.getState().model?.boardFrames).toBeTruthy();
  location.hash = '#/demo/plain';
  fireEvent(window, new HashChangeEvent('hashchange'));
  await waitFor(() => expect(document.querySelector('#article h1')).toBeTruthy());
  expect(useDoc.getState().model?.boardFrames).toBeUndefined();
  expect(useDoc.getState().model?.key).toBe('demo/plain/1');
  expect(useBoardSel.getState().board).toBeNull();
});
