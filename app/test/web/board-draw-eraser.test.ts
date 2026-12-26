// @vitest-environment jsdom
// 消しゴムの、画面から切り離した部分（F79：`board/draw/eraser.ts`）：なぞった点に当たる印の選び（`hitsAt`）と、消してトーストで伝える操作（`eraseMarks`）。
// 見ること：消せない印（送信済み）に当たったら、消さずに知らせる／消せたとき、入力欄の組・保存した印の数を足してトーストする／**保存に失敗して 1 つも消せなかったとき、「0 個消しました」を出さない**。
import { beforeEach, expect, test } from 'vitest';
import type { Board } from '../../src/shared/board';
import type { BoardMark, Thread } from '../../src/shared/types';
import type { Mutations } from '../../src/web/api/mutations';
import type { MarkEntry } from '../../src/web/board/boardThreads';
import { eraseMarks, hitsAt } from '../../src/web/board/draw/eraser';
import { addDraftMark, draftOf, type FrameCtx, resetBoardDraw } from '../../src/web/store/boardDraw';
import { resetBoardSel } from '../../src/web/store/boardSel';
import { useUi } from '../../src/web/store/ui';
import { msg, thread } from './helpers';

const FRAME: Board['frames'][number] = { id: 'a', image: 'a.png', title: '一つ目' };
const rect = (x: number): BoardMark => ({
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [x, 0.2],
    [x + 0.2, 0.4],
  ],
});
const owned = (id: string, over: Partial<Thread> = {}): Thread =>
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
      board: { frame: { id: 'a', image: 'a.png' }, marks: [rect(0.1), rect(0.6)] },
    },
    messages: [msg({ id: `m-${id}`, text: '本文' })],
    ...over,
  });
const entry = (tid: string): MarkEntry => ({
  tid,
  frame: 'a',
  image: 'a.png',
  coma: undefined,
  no: 1,
  tone: 'unsent',
  yours: false,
  marks: [rect(0.1), rect(0.6)],
});
const toastText = (): string | undefined => useUi.getState().toast?.msg;

beforeEach(() => {
  resetBoardDraw();
  resetBoardSel();
  useUi.setState({ toast: null, composer: null });
});

test('hitsAt：当たった印の添字を、コメントごとに返す。送信済みの印に当たったら、消さずに sentTouched', () => {
  const mine = owned('t1');
  const sent = owned('t2', { messages: [msg({ id: 'm2', sent: true })] });
  const base = { group: null, image: 'a.png', threads: [mine, sent], tol: 0.01, aspect: 0.75 };
  // 左の四角の上辺（x=0.2・y=0.2）
  const left = hitsAt({ ...base, entries: [entry('t1')], p: [0.2, 0.2] });
  expect([...left.hits]).toEqual([['t1', [0]]]);
  expect(left.sentTouched).toBe(false);
  const blocked = hitsAt({ ...base, entries: [entry('t2')], p: [0.2, 0.2] });
  expect(blocked.hits.size).toBe(0);
  expect(blocked.sentTouched).toBe(true);
  // 別の画像の印は、見ない
  const other = hitsAt({ ...base, image: 'b.png', entries: [entry('t1')], p: [0.2, 0.2] });
  expect(other.hits.size).toBe(0);
  // 入力欄の組の印は `draft`
  const draft = hitsAt({ ...base, group: [rect(0.1)], entries: [], p: [0.2, 0.2] });
  expect([...draft.hits]).toEqual([['draft', [0]]]);
});

test('eraseMarks：入力欄の組と保存した印を消して、足した数をトーストする', async () => {
  const ctx: FrameCtx = { page: 'root', frame: FRAME, n: 1, image: 'a.png', threads: [owned('t1')] };
  addDraftMark(ctx, rect(0.1));
  const calls: unknown[] = [];
  const actions = {
    marks: async (a: unknown) => {
      calls.push(a);
      return { ok: true };
    },
    delete: async () => null,
  } as unknown as Pick<Mutations, 'marks' | 'delete'>;
  const n = await eraseMarks({
    ctx,
    draft: new Set([0]),
    hits: new Map([['t1', new Set([1])]]),
    threads: ctx.threads,
    slug: 'demo',
    page: 'root',
    actions,
  });
  expect(n).toBe(2);
  expect(draftOf(ctx)).toHaveLength(0);
  expect(calls).toHaveLength(1);
  expect(toastText()).toBe('未送信の印を 2 個消しました');
});

test('eraseMarks：保存に失敗して 1 つも消せなかったら、「0 個消しました」を出さない（失敗の知らせだけ）', async () => {
  const ctx: FrameCtx = { page: 'root', frame: FRAME, n: 1, image: 'a.png', threads: [owned('t1')] };
  const actions = { marks: async () => null, delete: async () => null } as unknown as Pick<
    Mutations,
    'marks' | 'delete'
  >;
  const n = await eraseMarks({
    ctx,
    draft: undefined,
    hits: new Map([['t1', new Set([0])]]),
    threads: ctx.threads,
    slug: 'demo',
    page: 'root',
    actions,
  });
  expect(n).toBe(0);
  expect(toastText()).toBeUndefined();
});
