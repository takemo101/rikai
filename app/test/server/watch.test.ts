// `rikai watch` の中身（agent.watch の列・行の整形・引数の検査）。プロセスとしての動き（標準出力・終了コード・EPIPE）は、cli-watch.test.ts。
// 時計は仮想（確認の間隔・timeout を、すぐ進める）。作り物の資料・コメントだけ。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { eventLine, timeoutSec } from '../../src/cli/watch';
import type { WatchEvent } from '../../src/server/agent';
import { addComment, makeTopic, type Project, removeProject, submit, tempProject } from './helpers';

let p: Project;
beforeEach(() => {
  vi.useFakeTimers();
  p = tempProject();
  makeTopic(p);
});
afterEach(() => {
  vi.useRealTimers();
  removeProject(p);
});

type Feedback = Extract<WatchEvent, { event: 'feedback' }>;

/**
 * 列の読み手。`next` は、仮想の時計を `ms` 進めて（確認の間隔は 10ms）、出来事が出ていれば返す（出ていなければ 'quiet'。取りに行った 1 件は、次の `next` に持ち越す）。
 * 何も出ない列は、止められない（出来事を待つ間は、return が順番待ちになる）：試験は、読み手を、そのまま捨てる（仮想の時計ごと、消える）
 */
function reader(timeoutSec = 30) {
  const it = p.agent.watch('demo', { timeoutSec, intervalMs: 10 });
  let pending: Promise<IteratorResult<WatchEvent>> | undefined;
  return {
    async next(ms = 100): Promise<WatchEvent | 'quiet' | 'done'> {
      pending ??= it.next();
      const cur = pending;
      await vi.advanceTimersByTimeAsync(ms);
      const r = await Promise.race([cur, Promise.resolve('quiet' as const)]); // 出ていれば、先に決まる（失敗は、そのまま投げる）
      if (r === 'quiet') return 'quiet';
      pending = undefined;
      return r.done ? 'done' : r.value;
    },
  };
}
const feedback = (e: WatchEvent | 'quiet' | 'done'): Feedback => {
  assert.ok(typeof e === 'object' && e.event === 'feedback', `feedback ではない: ${JSON.stringify(e)}`);
  return e;
};
const closeTopic = () =>
  p.store.mutate('demo', (m) => {
    m.closed = true;
    return {};
  });

test('起動の時点で、未処理の round があれば、すぐ出す（古い順に、1 件ずつ）。poll の feedback と同じ項目で、status は event に置き換わる', async () => {
  addComment(p);
  submit(p);
  addComment(p, { text: '2 つめ' });
  submit(p);
  const w = reader();
  const first = feedback(await w.next());
  assert.equal(first.round, 1);
  assert.equal(feedback(await w.next()).round, 2);
  // poll の出力（peek）から、status を除いて、event を足したもの。nextStep だけ、待ち方で違う（watch は、起動し直さない）
  const peek = p.agent.peek('demo');
  assert.equal(peek.status, 'feedback');
  const { status: _s, nextStep: pollStep, ...poll } = peek as Extract<typeof peek, { status: 'feedback' }>;
  const { event, nextStep, ...line } = first;
  assert.deepEqual(line, poll);
  assert.equal(event, 'feedback');
  assert.ok(!('status' in first), 'status は、出力にない（event が、同じ位置・同じ語）');
  assert.match(pollStep, /もう一度 rikai poll/);
  assert.match(nextStep, /起動し直さない/);
  assert.doesNotMatch(nextStep, /もう一度 rikai poll/);
});

test('「AI に送る」のたびに、次の 1 件。同じ round は、apply まで pending のままでも、2 回出さない。何もなければ、何も出さない', async () => {
  const w = reader();
  assert.equal(await w.next(2000), 'quiet'); // ハートビートも、出さない
  addComment(p);
  submit(p);
  assert.equal(feedback(await w.next()).round, 1);
  // 1 回目は、apply していない（pending のまま）。何度確認しても、出ない
  assert.equal(p.agent.peek('demo').status, 'feedback');
  assert.equal(await w.next(2000), 'quiet');
  // 2 回目：新しい round だけが出る
  addComment(p, { text: '2 つめ' });
  submit(p);
  assert.equal(feedback(await w.next()).round, 2);
  assert.equal(await w.next(2000), 'quiet');
});

test('apply した round は、列を作り直しても出ない。apply していない round は、作り直すと、また出る（取りこぼさない）', async () => {
  const t1 = addComment(p);
  submit(p);
  addComment(p, { text: '2 つめ' });
  submit(p);
  const first = reader();
  assert.equal(feedback(await first.next()).round, 1);
  assert.equal(feedback(await first.next()).round, 2);

  p.agent.cmdApply('demo', { round: 1, replies: [{ thread: t1, body: '返信' }] });
  const again = reader();
  assert.equal(feedback(await again.next()).round, 2, 'round 1 は処理済み。2 は、まだ');
  assert.equal(await again.next(2000), 'quiet');
});

test('closed は、未処理の round がなくなってから出す（poll と同じ）。出して、列は終わる', async () => {
  const id = addComment(p);
  submit(p);
  addComment(p, { text: '送らないまま' }); // 未送信のコメントが 1 件、残る
  const w = reader();
  assert.equal(feedback(await w.next()).round, 1);
  closeTopic(); // 終了を押した。でも、round 1 は、返信していない：closed は、まだ出ない
  assert.equal(await w.next(2000), 'quiet');
  p.agent.cmdApply('demo', { round: 1, replies: [{ thread: id, body: '返信' }] });
  assert.deepEqual(await w.next(), { event: 'closed', unsent: 1 });
  assert.equal(await w.next(), 'done', 'closed のあとは、終わり');
});

test('終了したトピックを、未処理の round なしで始めると、すぐ closed（poll と同じ）', async () => {
  closeTopic();
  const w = reader();
  assert.deepEqual(await w.next(), { event: 'closed', unsent: 0 });
  assert.equal(await w.next(), 'done');
});

test('終了の前に送られた round（まだ返信していない）は、closed より先に出る。返信するまで、closed は出ない', async () => {
  const id = addComment(p);
  submit(p);
  closeTopic();
  const w = reader();
  assert.equal(feedback(await w.next()).round, 1);
  assert.equal(await w.next(2000), 'quiet');
  p.agent.cmdApply('demo', { round: 1, replies: [{ thread: id, body: '返信' }] });
  assert.deepEqual(await w.next(), { event: 'closed', unsent: 0 });
});

test('timeout：起動からの秒数を過ぎると、timeout を出して終わる。届いた round は、timeout の前に出る', async () => {
  addComment(p);
  submit(p);
  const w = reader(5);
  assert.equal(feedback(await w.next()).round, 1);
  assert.equal(await w.next(4000), 'quiet', '起動から 5 秒までは、待つ');
  assert.deepEqual(await w.next(2000), { event: 'timeout' });
  assert.equal(await w.next(), 'done');
});

test('存在しないトピック・不正な名前は、列を作る時点で投げる（待たない）', () => {
  const opts = { timeoutSec: 30, intervalMs: 10 };
  assert.throws(() => p.agent.watch('nothing', opts), /トピックがありません: nothing/);
  assert.throws(() => p.agent.watch('Bad Name', opts), /トピック名は/);
});

test('待っている間に、トピックが消えたら、握りつぶさず、投げる', async () => {
  const w = reader();
  assert.equal(await w.next(), 'quiet');
  fs.rmSync(p.store.tdir('demo'), { recursive: true });
  await assert.rejects(w.next(), /トピックがありません: demo/);
});

test('eventLine：1 行（改行を含まない）。行を割りうる文字（U+2028・U+2029・U+0085・改行・制御文字）は、escape して、読み戻すと同じ値', () => {
  const text = 'a\nb\r\nc\u2028d\u2029e\u0085f\u000bg\u000ch\u001ci\u001dj\u001ek 日本語 😀';
  const ev = { event: 'feedback', items: [{ new: [{ text }] }] };
  const line = eventLine(ev);
  const lineBreaks = '\n\r\u000b\u000c\u001c\u001d\u001e\u0085\u2028\u2029'; // Python の str.splitlines() が、行を割る文字（と、改行）
  assert.ok(![...lineBreaks].some((ch) => line.includes(ch)), '行を割る文字が、そのまま残っている');
  assert.deepEqual(JSON.parse(line), ev);
});

test('--timeout：なければ既定（12 時間）。0 より大きい数だけ受ける。読めない値・0・負・無限・値なしは、黙って既定にせず、失敗（400）', () => {
  assert.equal(timeoutSec({}), 43200);
  assert.equal(timeoutSec({ timeout: '600' }), 600);
  assert.equal(timeoutSec({ timeout: '0.5' }), 0.5);
  for (const bad of ['0', '-5', 'abc', '', ' ', 'Infinity', 'NaN', undefined, true]) {
    assert.throws(
      () => timeoutSec({ timeout: bad }),
      (e: unknown) => e instanceof Error && 'status' in e && e.status === 400 && /--timeout は/.test(e.message),
      `値: ${String(bad)}`,
    );
  }
});
