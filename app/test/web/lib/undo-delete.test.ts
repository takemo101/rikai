// @vitest-environment jsdom
// スレッドごと削除→「元に戻す」の帯（`lib/undoDelete.ts`）：帯は、削除したカードの場所（次のカードの前・高さ）に出る。失敗したら出さない。`nextCardTid` は、入力欄・案内を飛ばし、行を包むカードも見つける。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mutations } from '../../../src/web/api/mutations';
import { deleteThreadWithUndo, nextCardTid } from '../../../src/web/lib/undoDelete';
import { initialUi, useUi } from '../../../src/web/store/ui';

beforeEach(() => {
  localStorage.clear();
  useUi.setState(initialUi());
});
afterEach(() => document.body.replaceChildren());

const list = (html: string): HTMLElement => {
  const root = document.createElement('div');
  root.id = 'threads';
  root.innerHTML = html;
  document.body.append(root);
  return root;
};
const card = (tid: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`.thread[data-tid="${tid}"]`);
  if (!el) throw new Error(tid);
  return el;
};

test('nextCardTid：次のカード。入力欄・案内は飛ばし、行（rowopen）に包まれたカードも見つける。末尾は null', () => {
  list(`
    <div class="thread" data-tid="a"></div>
    <div class="hint"></div>
    <div class="composer"></div>
    <div class="rowopen"><div class="thread" data-tid="b"></div></div>
    <div class="thread" data-tid="c"></div>`);
  expect(nextCardTid(card('a'))).toBe('b');
  expect(nextCardTid(card('b'))).toBe('c');
  expect(nextCardTid(card('c'))).toBeNull();
});

test('削除に成功したら、次のカードの前に・消したカードの高さで、帯を出す', async () => {
  list('<div class="thread" data-tid="a"></div><div class="thread" data-tid="b"></div>');
  vi.spyOn(card('a'), 'getBoundingClientRect').mockReturnValue({ height: 88 } as DOMRect);
  const remove = vi.fn(async (_body: unknown, opts?: { onOk?: (r: unknown) => void }) => {
    const r = { undo: 'u-1', round: 2 };
    opts?.onOk?.(r);
    return r;
  });
  const r = await deleteThreadWithUndo({
    remove: remove as unknown as Mutations['delete'],
    slug: 'demo',
    page: 'root',
    thread: 'a',
    msg: 'm1',
  });
  expect(r).not.toBeNull();
  expect(remove.mock.calls[0]?.[0]).toEqual({ topic: 'demo', thread: 'a', msg: 'm1' });
  expect(useUi.getState().undoStrip).toMatchObject({
    topic: 'demo',
    page: 'root',
    undo: 'u-1',
    round: 2,
    thread: 'a',
    msg: 'm1',
    where: 'panel',
    before: 'b',
    beforeMsg: null,
    height: 88,
    focus: false,
  });
});

test('削除に失敗したら（null）、帯を出さない。カードが見つからなくても、場所なしで出す', async () => {
  list('<div class="thread" data-tid="a"></div>');
  const fail = (async () => null) as unknown as Mutations['delete'];
  expect(await deleteThreadWithUndo({ remove: fail, slug: 'demo', page: 'root', thread: 'a', msg: 'm1' })).toBeNull();
  expect(useUi.getState().undoStrip).toBeNull();

  const ok = (async (_b: unknown, opts?: { onOk?: (r: unknown) => void }) => {
    const r = { undo: 'u-2', round: 0 };
    opts?.onOk?.(r);
    return r;
  }) as unknown as Mutations['delete'];
  await deleteThreadWithUndo({ remove: ok, slug: 'demo', page: 'root', thread: 'gone', msg: 'm1' });
  expect(useUi.getState().undoStrip).toMatchObject({ thread: 'gone', before: null, height: 0 });
});
