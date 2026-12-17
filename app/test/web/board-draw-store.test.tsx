// @vitest-environment jsdom
// ボードの書き込みの状態（F79：`store/boardDraw.ts`）と、入力カード（`board/draw/MarkComposer.tsx`）・Esc の段（`board/boardEsc.ts`）・浮かぶ入力カードを出す条件（`composerPopoverOn`）。
// 見ること：描いた印は、入力欄の組（`composer.anchor.board.marks`）に入る・続けて描くと同じ組・上限は足さない・元に戻す／やり直す（空に戻すと入力欄が閉じ、やり直すと開き直す）・消しゴム（組の印）・付箋ピンの文・
// Esc は 1 回で 1 段（線 → 入力カード〔空なら印も捨てる〕→ 選び → 道具 → ひとつ前の view）・付箋の文がないと送れない・まとめる先（未送信の、印のある、いちばん新しいコメント）。
// ポインターの座標・合成・実際のマウス・タッチは、`e2e/board-draw.spec.ts`（実際の Chrome）。
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import type { Board } from '../../src/shared/board';
import type { BoardMark, Thread } from '../../src/shared/types';
import { topicKey } from '../../src/web/api/queries';
import { queryClient } from '../../src/web/api/queryClient';
import { boardDrawEscStep } from '../../src/web/board/boardEsc';
import { canMerge, MarkComposer, mergeTarget } from '../../src/web/board/draw/MarkComposer';
import { getView } from '../../src/web/lib/view';
import { PanelContext } from '../../src/web/panel/panelContext';
import {
  addDraftMark,
  cancelDragging,
  canRedo,
  canUndo,
  draftOf,
  eraseDraft,
  type FrameCtx,
  frameKeyOf,
  redoDraft,
  resetBoardDraw,
  setDragHook,
  setPinText,
  undoDraft,
  useBoardDraw,
} from '../../src/web/store/boardDraw';
import { resetBoardSel, useBoardSel } from '../../src/web/store/boardSel';
import { composerPopoverOn } from '../../src/web/store/slices/stage';
import { useUi } from '../../src/web/store/ui';
import { meta, mockFetch, msg, renderWithClient, resetAll, thread, topicState } from './helpers';

const BOARD: Board = {
  aspect: '4:3',
  frames: [
    { id: 'a', image: 'a.png', title: '一つ目', asset: { w: 800, h: 600, sha: '0123456789abcdef', rev: 1, hist: [] } },
    { id: 'b', image: 'b.png', title: '二つ目', asset: { w: 800, h: 600, sha: '0123456789abcdef', rev: 1, hist: [] } },
  ],
};
const mark = (over: Partial<BoardMark> = {}): BoardMark => ({
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.2, 0.2],
    [0.4, 0.4],
  ],
  ...over,
});
const pin = (text = ''): BoardMark => ({ kind: 'pin', color: 'red', width: 2, points: [[0.5, 0.5]], text });

function setup(threads: Thread[] = [], over: { closed?: boolean } = {}) {
  location.hash = '#/demo/root';
  queryClient.setQueryData(
    topicKey('demo'),
    topicState({
      threads,
      meta: meta({
        closed: over.closed ?? false,
        pages: { root: { title: 'ボード', parent: null, versions: 1, createdAt: '', kind: 'board' } },
      }),
    }),
  );
  const view = getView();
  if (!view) throw new Error('view がない');
  return view;
}
const ctxOf = (threads: readonly Thread[] = [], frame = 0): FrameCtx => {
  const f = BOARD.frames[frame];
  if (!f) throw new Error('frame がない');
  return { page: 'root', frame: f, n: frame + 1, image: f.image, threads };
};
const marksIn = (): readonly BoardMark[] => useUi.getState().composer?.anchor.board?.marks ?? [];

beforeEach(() => {
  resetAll();
  resetBoardSel();
  resetBoardDraw();
});

test('描いた印は、入力欄の組に入る：最初の印で入力欄が開き（対象＝フレーム・画像・位置・ラベル）、続けて描くと、同じ入力欄・同じ組に足される', () => {
  setup();
  expect(addDraftMark(ctxOf(), mark())).toBeNull();
  const c1 = useUi.getState().composer;
  expect(c1?.anchor.board?.frame).toMatchObject({ id: 'a', image: 'a.png', n: 1, title: '一つ目', rev: 1 });
  expect(c1?.anchor.label).toBe('フレーム 1・四角：一つ目');
  expect(c1?.anchor.rect).toBeUndefined();
  expect(addDraftMark(ctxOf(), mark({ kind: 'arrow' }))).toBeNull();
  const c2 = useUi.getState().composer;
  expect(c2?.id).toBe(c1?.id); // 同じ入力欄
  expect(marksIn().map((m) => m.kind)).toEqual(['rect', 'arrow']);
  expect(c2?.anchor.label).toBe('フレーム 1・四角・矢印：一つ目');
  expect(draftOf(ctxOf())).toHaveLength(2);
  expect(draftOf(ctxOf([], 1))).toHaveLength(0); // 別のフレームの組ではない
});

test('上限：1 コメントに 12 個・点 256・同じ画像に 60 個。足せない印は、理由を返し、組を変えない', () => {
  setup();
  for (let i = 0; i < 12; i++) expect(addDraftMark(ctxOf(), mark())).toBeNull();
  expect(addDraftMark(ctxOf(), mark())).toBe('perComment');
  expect(marksIn()).toHaveLength(12);
  useUi.getState().closeComposer();
  // すでに 59 個ある画像：1 つは足せる・2 つ目は足せない
  const on = (n: number): Thread =>
    thread({
      id: `t${n}`,
      anchor: {
        blockId: '',
        blockHash: '',
        blockTag: 'figure',
        blockText: '',
        quote: '',
        prefix: '',
        suffix: '',
        label: '',
        board: { frame: { id: 'a', image: 'a.png' }, marks: Array.from({ length: n }, () => mark()) },
      },
    });
  const threads = [on(12), on(12), on(12), on(12), on(11)];
  expect(addDraftMark(ctxOf(threads), mark())).toBeNull();
  expect(addDraftMark(ctxOf(threads), mark())).toBe('perFrame');
  expect(marksIn()).toHaveLength(1);
});

test('最新版でない・終了したトピックでは、入力欄を開かない（blocked：トーストは、入力欄を開く操作が出す）', () => {
  setup([], { closed: true });
  expect(addDraftMark(ctxOf(), mark())).toBe('blocked');
  expect(useUi.getState().composer).toBeNull();
});

test('元に戻す／やり直す：1 つずつ戻す・空に戻すと入力欄が閉じる・やり直すと開き直す。コメントにしたあとは戻せない', () => {
  setup();
  const ctx = ctxOf();
  const key = frameKeyOf(ctx);
  const st = () => useBoardDraw.getState().hist;
  const cid = () => useUi.getState().composer?.id ?? null;
  addDraftMark(ctx, mark());
  addDraftMark(ctx, mark({ kind: 'ellipse' }));
  expect(canUndo(st(), cid(), key)).toBe(true);
  expect(canRedo(st(), cid(), key)).toBe(false);
  undoDraft(ctx);
  expect(marksIn().map((m) => m.kind)).toEqual(['rect']);
  expect(canRedo(st(), cid(), key)).toBe(true);
  redoDraft(ctx);
  expect(marksIn().map((m) => m.kind)).toEqual(['rect', 'ellipse']);
  undoDraft(ctx);
  undoDraft(ctx); // 空に戻る：入力欄を閉じる
  expect(useUi.getState().composer).toBeNull();
  expect(canUndo(st(), cid(), key)).toBe(false);
  expect(canRedo(st(), cid(), key)).toBe(true);
  redoDraft(ctx); // 開き直す
  expect(marksIn().map((m) => m.kind)).toEqual(['rect']);
  expect(canUndo(st(), cid(), key)).toBe(true);
  redoDraft(ctx);
  expect(marksIn().map((m) => m.kind)).toEqual(['rect', 'ellipse']);
  // 新しい印を描くと、やり直しは捨てる
  undoDraft(ctx);
  addDraftMark(ctx, mark({ kind: 'arrow' }));
  expect(canRedo(st(), cid(), key)).toBe(false);
  // 別のフレームでは、使えない（やり直しが、ある間も）
  undoDraft(ctx);
  expect(canRedo(st(), cid(), key)).toBe(true);
  expect(canRedo(st(), cid(), frameKeyOf(ctxOf([], 1)))).toBe(false);
  expect(canUndo(st(), cid(), frameKeyOf(ctxOf([], 1)))).toBe(false);
  redoDraft(ctx);
  // コメントにして入力欄を閉じたあとは、戻せない
  useUi.getState().closeComposer();
  expect(canUndo(st(), cid(), key)).toBe(false);
});

test('組の印を消す（消しゴム）：履歴に残る。全部消すと、入力欄の対象を閉じる（書きかけの文は残る）', () => {
  setup();
  const ctx = ctxOf();
  addDraftMark(ctx, mark());
  addDraftMark(ctx, mark({ kind: 'arrow' }));
  addDraftMark(ctx, mark({ kind: 'ellipse' }));
  useUi.getState().setComposerDraft('書きかけ');
  eraseDraft(ctx, new Set([1]));
  expect(marksIn().map((m) => m.kind)).toEqual(['rect', 'ellipse']);
  undoDraft(ctx);
  expect(marksIn().map((m) => m.kind)).toEqual(['rect', 'arrow', 'ellipse']);
  eraseDraft(ctx, new Set([0, 1, 2]));
  expect(useUi.getState().composer).toBeNull();
  expect(useUi.getState().drafts.composer).toBe('書きかけ'); // 文は残す
});

test('付箋ピンの文：組の印に入る。空のままは、あとで検査される（`normMarks`）。付箋でない印には入らない', () => {
  setup();
  const ctx = ctxOf();
  addDraftMark(ctx, pin());
  addDraftMark(ctx, mark());
  setPinText(ctx, 0, '「保存」より「作る」？');
  setPinText(ctx, 1, '入らない');
  expect(marksIn()[0]?.text).toBe('「保存」より「作る」？');
  expect(marksIn()[1]?.text).toBeUndefined();
});

test('浮かぶ入力カードを出す条件：書き込みの view で、印のある入力欄は、最大表示でなくても。印のない入力欄（全体へのコメント）は、最大表示のときだけ', () => {
  setup();
  const on = () => composerPopoverOn(useUi.getState());
  addDraftMark(ctxOf(), mark());
  expect(on()).toBe(false); // 書き込みの view でない
  act(() => useUi.getState().setDrawView(true));
  expect(on()).toBe(true);
  act(() => useUi.getState().hideComposerPopover());
  expect(on()).toBe(false); // カードを閉じた（入力欄・下書きは残る）
  act(() => useUi.getState().closeComposer());
  useUi.getState().startComposer({
    blockId: '',
    blockHash: '',
    blockTag: 'figure',
    blockText: '',
    quote: '',
    prefix: '',
    suffix: '',
    label: 'フレーム 1：一つ目',
    board: { frame: { id: 'a', image: 'a.png' } },
  });
  expect(on()).toBe(false); // 印がない
  act(() => useUi.getState().enterMax());
  expect(on()).toBe(true);
});

test('Esc の段：描いている線 → 入力カード（空なら印も捨てる・書きかけがあれば、カードだけ閉じる）→ 選び → 道具 → false（ひとつ前の view は、別の段）', () => {
  setup();
  useBoardSel.getState().publish('demo/root', 'demo/root/1', BOARD);
  useBoardSel.getState().setView('draw');
  act(() => useUi.getState().setDrawView(true));
  const ctx = ctxOf();
  // 描いている最中の線
  let cancelled = 0;
  setDragHook(() => cancelled++);
  expect(useBoardDraw.getState().dragging).toBe(true);
  expect(boardDrawEscStep()).toBe(true);
  expect(cancelled).toBe(1);
  expect(useBoardDraw.getState().dragging).toBe(false);
  expect(cancelDragging()).toBe(false);
  // 入力カード（空）：印も捨てる
  addDraftMark(ctx, mark());
  expect(boardDrawEscStep()).toBe(true);
  expect(useUi.getState().composer).toBeNull();
  // 書きかけがある：カードだけを閉じる（印・書きかけは残る）
  addDraftMark(ctx, mark());
  useUi.getState().setComposerDraft('書きかけ');
  expect(boardDrawEscStep()).toBe(true);
  expect(useUi.getState().composerHidden).toBe(useUi.getState().composer?.id);
  expect(marksIn()).toHaveLength(1);
  expect(useUi.getState().drafts.composer).toBe('書きかけ');
  useUi.getState().closeComposer();
  // 選び → 道具
  useUi.getState().setActive('t1');
  useBoardDraw.getState().setTool('pen');
  expect(boardDrawEscStep()).toBe(true);
  expect(useUi.getState().active).toBeNull();
  expect(useBoardDraw.getState().tool).toBe('pen');
  expect(boardDrawEscStep()).toBe(true);
  expect(useBoardDraw.getState().tool).toBe('select');
  expect(boardDrawEscStep()).toBe(false); // 何も残っていない：ひとつ前の view へ戻る段（`boardEscStep`）が処理する
  // 書き込みの view でなければ、何もしない
  useBoardSel.getState().setView('strip');
  useBoardDraw.getState().setTool('pen');
  expect(boardDrawEscStep()).toBe(false);
  expect(useBoardDraw.getState().tool).toBe('pen');
});

// ---- まとめる ----

const markedThread = (
  id: string,
  over: Partial<Thread> = {},
  marks: BoardMark[] = [mark()],
  image = 'a.png',
  frame = 'a',
): Thread =>
  thread({
    id,
    anchor: {
      blockId: '',
      blockHash: '',
      blockTag: 'figure',
      blockText: '',
      quote: '',
      prefix: '',
      suffix: '',
      label: 'x',
      board: { frame: { id: frame, image, n: 1, title: '一つ目' }, marks },
    },
    messages: [msg({ id: `m-${id}`, text: `本文 ${id}` })],
    ...over,
  });

test('まとめる先：同じフレーム・同じ画像の、人が作った・すべての発言が未送信・印のある、いちばん新しいコメント', () => {
  const t1 = markedThread('t1');
  const t3 = markedThread('t3');
  const sent = markedThread('t5', { messages: [msg({ id: 'ms', sent: true })] });
  const ai = markedThread('t6', { origin: 'ai' });
  const other = markedThread('t7', {}, [mark()], 'a.png', 'b');
  const older = markedThread('t8', {}, [mark()], 'a-old.png');
  const noMarks = markedThread('t9', {}, []);
  const replied = markedThread('t4', { messages: [msg({ id: 'm1' }), msg({ id: 'm2', author: 'ai', sent: true })] });
  expect(mergeTarget([t1, t3, sent, ai, other, older, noMarks, replied], 'root', 'a', 'a.png')?.id).toBe('t3');
  expect(mergeTarget([sent, ai, other], 'root', 'a', 'a.png')).toBeNull();
  expect(mergeTarget([t1], 'other-page', 'a', 'a.png')).toBeNull();
  // 数の比べ方：t10 は、t9 より新しい（文字の順でなく、数の順）
  expect(mergeTarget([markedThread('t9'), markedThread('t10')], 'root', 'a', 'a.png')?.id).toBe('t10');
});

test('まとめられるか：足したあとが、1 コメントの上限（印 12・点 256）に収まる', () => {
  const rects = (n: number): BoardMark[] => Array.from({ length: n }, () => mark());
  expect(canMerge(rects(11), rects(1))).toBe(true);
  expect(canMerge(rects(11), rects(2))).toBe(false);
  const pen = (n: number): BoardMark => ({
    kind: 'pen',
    color: 'red',
    width: 2,
    points: Array.from({ length: n }, (_, i): [number, number] => [i / 100, 0.5]),
  });
  expect(canMerge([pen(64), pen(64)], [pen(64), pen(64)])).toBe(true); // 点の合計 256
  expect(canMerge([pen(64), pen(64), pen(64)], [pen(64), mark()])).toBe(false);
});

// ---- 入力カード（jsdom） ----

function renderCard(threads: Thread[] = []) {
  const view = setup(threads);
  useBoardSel.getState().publish('demo/root', view.key, BOARD);
  return { view, ...renderWithClient(<MarkCardHost view={view} />) };
}
function MarkCardHost({ view }: { view: NonNullable<ReturnType<typeof getView>> }) {
  const composer = useUi((s) => s.composer);
  return composer ? (
    <PanelContext.Provider
      value={{
        focusThread: (tid) => useUi.getState().setActive(tid),
        afterComment: () => useUi.getState().closeDrainedComposer(), // 右のパネルと同じ：送った分の書きかけが残っていなければ、閉じる
      }}
    >
      <MarkComposer view={view} composer={composer} />
    </PanelContext.Provider>
  ) : null;
}

test('入力カード：付箋ピンは文がないと送れない（「コメントする」「印だけ」が無効）。文を入れると送れる。本文があると「印だけ」は無効', async () => {
  const { view } = renderCard();
  act(() => void addDraftMark(ctxOf(view.topic.threads), pin()));
  const submit = await screen.findByRole('button', { name: /コメントする/ });
  const only = screen.getByRole('button', { name: '印だけ' });
  expect(submit).toBeDisabled();
  expect(only).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText('付箋に書く文（80 字まで）'), {
    target: { value: '「保存」より「作る」？' },
  });
  expect(submit).toBeEnabled();
  expect(only).toBeEnabled();
  fireEvent.change(screen.getByLabelText('コメント'), { target: { value: '本文' } });
  expect(only).toBeDisabled(); // 本文があるときは、「コメントする」
  expect(marksIn()[0]?.text).toBe('「保存」より「作る」？');
});

test('入力カード：「コメントする」は、印つきの位置（anchor.board.marks）・本文で /api/comment を呼ぶ。「印だけ」は、本文を空で送る', async () => {
  const { calls } = mockFetch((req) =>
    req.path === '/api/comment' ? { body: { ok: true, thread: 't9' } } : { body: topicState() },
  );
  const { view } = renderCard();
  act(() => void addDraftMark(ctxOf(view.topic.threads), mark()));
  fireEvent.change(await screen.findByLabelText('コメント'), { target: { value: '日付は、必ず選ばせたい' } });
  fireEvent.click(screen.getByRole('button', { name: /コメントする/ }));
  await waitFor(() => expect(calls.some((c) => c.path === '/api/comment')).toBe(true));
  const call = calls.find((c) => c.path === '/api/comment');
  expect(call?.body).toMatchObject({
    topic: 'demo',
    page: 'root',
    text: '日付は、必ず選ばせたい',
    anchor: { board: { frame: { id: 'a', image: 'a.png' }, marks: [{ kind: 'rect', color: 'red', width: 2 }] } },
  });
  await waitFor(() => expect(useUi.getState().composer).toBeNull()); // 送った分の書きかけを取り除いたので、入力欄が閉じる
  expect(useUi.getState().drafts.composer).toBe('');
});

test('入力カード：まとめる先があれば、「前の N にまとめる」が出る（上限を超えるときは出ない）。押すと、marks API で、前のコメントの印に足す', async () => {
  const prev = markedThread('t1');
  const { calls } = mockFetch((req) =>
    req.path === '/api/marks' || req.path === '/api/edit'
      ? { body: { ok: true, thread: 't1' } }
      : { body: topicState() },
  );
  const { view } = renderCard([prev]);
  act(() => void addDraftMark(ctxOf([prev]), mark({ kind: 'arrow' })));
  const merge = await screen.findByRole('button', { name: '前の 1 にまとめる' });
  fireEvent.change(screen.getByLabelText('コメント'), { target: { value: '同じ件' } });
  fireEvent.click(merge);
  await waitFor(() => expect(calls.some((c) => c.path === '/api/edit')).toBe(true));
  const m = calls.find((c) => c.path === '/api/marks');
  expect(m?.body).toMatchObject({ topic: 'demo', thread: 't1', marks: [{ kind: 'rect' }, { kind: 'arrow' }] });
  expect(calls.find((c) => c.path === '/api/edit')?.body).toMatchObject({
    thread: 't1',
    msg: 'm-t1',
    text: '本文 t1\n同じ件',
  });
  await waitFor(() => expect(useUi.getState().composer).toBeNull()); // 入力欄を閉じる
  expect(useUi.getState().active).toBe('t1');
  expect(view.topic.threads).toHaveLength(1);
});
