// @vitest-environment jsdom
// 印刷用の使い捨ての枠（`openPrintFrame`：F76）：枠の組み立て（`sandbox` が**ちょうど** `allow-scripts allow-modals`・`allow-same-origin` なし・`srcdoc` なし・画面の外・隠す・フォーカスされない）・
// 受け口（`e.source` が枠の窓・形の検査）・書き出した HTML は、枠が「受け口ができた」と言ってから、1 回だけ渡す・片付け（`afterprint`・やめる・10 秒で始まらない・`print()` が返って 60 秒）・同時に 1 つだけ。
// 枠の中の実行部は `test/server/appframe-print.test.ts`、実際の Chrome は `e2e/slide-pdf.spec.ts`。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PRINT_SANDBOX } from '../../../src/shared/htmlapp-csp';
import {
  PRINT_BEGIN_MS,
  PRINT_FRAME_PATH,
  PRINT_KEEP_MS,
  PRINT_LIFE_MS,
  PRINT_LOAD_MS,
  PRINT_OPEN_MS,
  PRINT_READY_MS,
} from '../../../src/shared/print-frame';
import { openPrintFrame } from '../../../src/web/doc/export/printFrame';

const HTML = '<!doctype html><title>t</title><p>本文</p>';
const frames = (): HTMLIFrameElement[] => [...document.querySelectorAll<HTMLIFrameElement>('iframe')];
const only = (): HTMLIFrameElement => {
  const list = frames();
  expect(list).toHaveLength(1);
  return list[0] as HTMLIFrameElement;
};
/** 枠の窓から、知らせが届いたことにする */
const say = (frame: HTMLIFrameElement, data: unknown, source: unknown = frame.contentWindow): void => {
  window.dispatchEvent(new MessageEvent('message', { data, source: source as MessageEventSource | null }));
};
const evt = (type: string) => ({ __rikai: 1, type });
const posted = (frame: HTMLIFrameElement) => {
  const w = frame.contentWindow as Window;
  const spy = vi.spyOn(w, 'postMessage');
  return spy;
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const f of frames()) f.remove();
  vi.useRealTimers();
});

test('枠の組み立て：sandbox はちょうど `allow-scripts allow-modals`・`srcdoc` なし・画面の外・隠す・フォーカスされない・何も渡さない', () => {
  const s = openPrintFrame(HTML);
  expect(s).not.toBeNull();
  const f = only();
  expect(f.getAttribute('sandbox')).toBe('allow-scripts allow-modals');
  expect(f.getAttribute('sandbox')).toBe(PRINT_SANDBOX);
  expect((f.getAttribute('sandbox') ?? '').split(' ')).not.toContain('allow-same-origin');
  expect(f.hasAttribute('srcdoc')).toBe(false);
  expect(f.getAttribute('src')).toBe(PRINT_FRAME_PATH);
  expect(f.getAttribute('aria-hidden')).toBe('true');
  expect(f.getAttribute('tabindex')).toBe('-1');
  expect(f.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(f.getAttribute('allow')).toBe('');
  expect(f.hasAttribute('data-rikai-print')).toBe(true);
  expect(f.style.position).toBe('fixed');
  expect(f.style.left).toBe('-10000px');
  expect(f.style.pointerEvents).toBe('none');
  expect(f.parentElement).toBe(document.body);
  // 書き出した HTML は、まだ渡さない（枠の受け口ができてから）
  expect(f.outerHTML).not.toContain('本文');
});

test('枠が `print-ready` と言ったら、書き出した HTML を、その枠の窓へ、1 回だけ渡す（送り先 `*`：枠のオリジンは null）', () => {
  openPrintFrame(HTML);
  const f = only();
  const spy = posted(f);
  say(f, evt('print-ready'));
  say(f, evt('print-ready'));
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy).toHaveBeenCalledWith({ __rikai: 1, type: 'print-doc', html: HTML }, '*');
});

test('枠の窓以外から来た知らせ・形が違う知らせは、無視する（HTML も渡さない・片付かない）', () => {
  let began = 0;
  openPrintFrame(HTML, { onBegin: () => began++ });
  const f = only();
  const spy = posted(f);
  const other = document.createElement('iframe');
  document.body.append(other);
  say(f, evt('print-ready'), window); // 画面自身
  say(f, evt('print-ready'), other.contentWindow); // 別の枠
  say(f, evt('print-ready'), null);
  say(f, { __rikai: 1, type: 'print-ready', html: 'x' });
  say(f, { __rikai: 2, type: 'print-end' });
  say(f, { type: 'print-end' });
  say(f, 'print-end');
  say(f, null);
  say(f, evt('print-doc'));
  say(f, evt('print-begin'), window);
  expect(spy).not.toHaveBeenCalled();
  expect(began).toBe(0);
  expect(frames()).toContain(f);
  other.remove();
});

test('`afterprint`（`print-end`）で片付く：枠を外し、受け口も外す（そのあとの知らせは、効かない）', async () => {
  const s = openPrintFrame(HTML);
  const f = only();
  say(f, evt('print-ready'));
  say(f, evt('print-begin'));
  say(f, evt('print-end'));
  expect(frames()).toHaveLength(0);
  await expect(s?.done).resolves.toBe('done');
  // 残った窓から、また知らせが来ても、何も起きない（新しい枠を作った後でも、前の枠の知らせで、片付かない）
  const s2 = openPrintFrame(HTML);
  const f2 = only();
  say(f, evt('print-end'));
  expect(frames()).toEqual([f2]);
  s2?.cancel();
});

test('`print-begin` で、印刷の画面が開いた状態になる（`onBegin`：1 回）。そのあいだは、時間で片付けない', async () => {
  let began = 0;
  const s = openPrintFrame(HTML, { onBegin: () => began++ });
  const f = only();
  say(f, evt('print-ready'));
  say(f, evt('print-begin'));
  say(f, evt('print-begin'));
  expect(began).toBe(1);
  vi.advanceTimersByTime(PRINT_KEEP_MS * 5); // 印刷の画面を開いている間（`print()` が返らない間）は、片付けない
  expect(frames()).toHaveLength(1);
  say(f, evt('print-end'));
  await expect(s?.done).resolves.toBe('done');
});

test('`afterprint` が来なくても、`print()` が返ってから 60 秒で、片付く', async () => {
  const s = openPrintFrame(HTML);
  const f = only();
  say(f, evt('print-ready'));
  say(f, evt('print-begin'));
  say(f, evt('print-returned'));
  vi.advanceTimersByTime(PRINT_KEEP_MS - 1);
  expect(frames()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(frames()).toHaveLength(0);
  await expect(s?.done).resolves.toBe('timeout');
});

test('見張りは、段ごと：枠の作成から `print-ready` まで 10 秒・`print-ready` から `print-call` まで 60 秒（重いデッキの読み込みを、誤報にしない）・`print-call` から `print-begin` まで 10 秒。どこで切れても `blocked`', async () => {
  // 枠が、何も言わない（読み込めない・実行部が動かない）
  const a = openPrintFrame(HTML);
  vi.advanceTimersByTime(PRINT_READY_MS - 1);
  expect(frames()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(frames()).toHaveLength(0);
  await expect(a?.done).resolves.toBe('blocked');
  // `print-ready` のあと、読み込みが終わらない（`print-call` が来ない）
  const b = openPrintFrame(HTML);
  say(only(), evt('print-ready'));
  vi.advanceTimersByTime(PRINT_LOAD_MS - 1);
  expect(frames()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  await expect(b?.done).resolves.toBe('blocked');
  // `print-call` のあと、印刷の画面が出ない（`print()` が、何もせず返った）
  const c = openPrintFrame(HTML);
  const f = only();
  say(f, evt('print-ready'));
  say(f, evt('print-call'));
  say(f, evt('print-returned'));
  vi.advanceTimersByTime(PRINT_BEGIN_MS - 1);
  expect(frames()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(frames()).toHaveLength(0);
  await expect(c?.done).resolves.toBe('blocked');
});

test('重いデッキ：`print-ready` から `print-call` まで 50 秒かかっても、誤報にならない（`print-call` から数え直す）', async () => {
  const s = openPrintFrame(HTML);
  const f = only();
  say(f, evt('print-ready'));
  vi.advanceTimersByTime(PRINT_LOAD_MS - 1000);
  expect(frames()).toHaveLength(1);
  say(f, evt('print-call'));
  vi.advanceTimersByTime(PRINT_BEGIN_MS - 1000);
  expect(frames()).toHaveLength(1);
  say(f, evt('print-begin'));
  say(f, evt('print-end'));
  await expect(s?.done).resolves.toBe('done');
});

test('`print-begin` が来れば、段の見張りは解ける。でも、枠の寿命の上限（10 分）は、解けない：`print-begin` を何度送っても、延びない', async () => {
  const s = openPrintFrame(HTML);
  const f = only();
  say(f, evt('print-ready'));
  say(f, evt('print-call'));
  say(f, evt('print-begin'));
  vi.advanceTimersByTime(PRINT_OPEN_MS - 2000);
  say(f, evt('print-begin')); // 2 回目は、上限を延ばさない
  say(f, evt('print-call'));
  say(f, evt('print-ready'));
  vi.advanceTimersByTime(1999);
  expect(frames()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(frames()).toHaveLength(0);
  await expect(s?.done).resolves.toBe('timeout');
});

test('偽の知らせを、何度送っても、見張りは延びない：`print-ready`・`print-call` は 1 回だけ効く。`print-begin` なしでは、寿命の上限（5 分）の前に、段の見張りで必ず片付く', async () => {
  const s = openPrintFrame(HTML);
  const f = only();
  for (let t = 0; t < PRINT_LIFE_MS; t += 1000) {
    say(f, evt('print-ready'));
    say(f, evt('print-call'));
    say(f, evt('print-returned'));
    vi.advanceTimersByTime(1000);
    if (!frames().length) break;
  }
  expect(frames()).toHaveLength(0);
  await expect(s?.done).resolves.toMatch(/blocked|timeout/);
});

test('`print-begin` が来れば、印刷の画面が、開いている：札の合図（`onBegin`）が、1 回。`print-begin` を送らない環境（`print-end` だけ）も、`done`', async () => {
  const s = openPrintFrame(HTML);
  const f = only();
  say(f, evt('print-ready'));
  say(f, evt('print-call'));
  vi.advanceTimersByTime(PRINT_BEGIN_MS * 3);
  expect(frames()).toHaveLength(0);
  await expect(s?.done).resolves.toBe('blocked');
  const t = openPrintFrame(HTML);
  const g = only();
  say(g, evt('print-end')); // `print-begin` を出さない環境
  expect(frames()).toHaveLength(0);
  await expect(t?.done).resolves.toBe('done');
});

test('やめる（`cancel`）：すぐ片付く・`cancelled`・何度呼んでも同じ。片付いたあとは、時間でも、何も起きない', async () => {
  const s = openPrintFrame(HTML);
  const f = only();
  say(f, evt('print-ready'));
  s?.cancel();
  s?.cancel();
  expect(frames()).toHaveLength(0);
  await expect(s?.done).resolves.toBe('cancelled');
  const spy = vi.spyOn(window, 'removeEventListener');
  vi.advanceTimersByTime(PRINT_KEEP_MS * 2);
  expect(spy).not.toHaveBeenCalled();
});

test('同時に 1 つだけ：枠が残っている間は、新しい枠を作らない（null）。片付いたら、また作れる', () => {
  const s = openPrintFrame(HTML);
  expect(openPrintFrame(HTML)).toBeNull();
  expect(openPrintFrame(HTML)).toBeNull();
  expect(frames()).toHaveLength(1);
  s?.cancel();
  const t = openPrintFrame(HTML);
  expect(t).not.toBeNull();
  expect(frames()).toHaveLength(1);
  t?.cancel();
});

test('資料が、片付けのあとに、残りの窓から知らせを送っても、何も起きない（受け口は外れている）', () => {
  const s = openPrintFrame(HTML);
  const f = only();
  const win = f.contentWindow;
  s?.cancel();
  const spy = posted(f);
  window.dispatchEvent(new MessageEvent('message', { data: evt('print-ready'), source: win as MessageEventSource }));
  expect(spy).not.toHaveBeenCalled();
});
