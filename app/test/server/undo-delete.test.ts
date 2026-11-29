// 削除の「元に戻す」（F60）：`delete` がサーバーに覚えさせ、`restore` が、同じ ID・同じ位置に戻す。
// 試すのは、データが壊れない境界：戻したものが、削除前と同じ（位置・番号・本文・画像・frameMeta・範囲）・戻さないもの（送信後・時間切れ・二重・閉じたトピック）・何も書かない失敗。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test, vi } from 'vitest';
import type { FrameMeta, Thread } from '../../src/shared/types';
import { UNDO_GRACE_MS, UNDO_WINDOW_MS } from '../../src/shared/undo';
import {
  addComment,
  httpError,
  makeTopic,
  type Project,
  readThreads,
  removeProject,
  submit as submitRound,
  tempProject,
  textAnchor,
} from './helpers';
import { request, startTestServer } from './http-helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
  makeTopic(p);
});
afterEach(() => {
  vi.useRealTimers();
  removeProject(p);
});

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24, 1),
]).toString('base64');
const META: FrameMeta = { state: '{"step":2}' };

const raw = (): string => fs.readFileSync(path.join(p.dir, '.rikai', 'demo', 'threads.json'), 'utf8');
const mid = (tid: string, i = 0): string => (readThreads(p).threads.find((t) => t.id === tid) as Thread).messages[i].id;
const del = (tid: string, msg: string) => p.actions.delete({ topic: 'demo', thread: tid, msg });

test('スレッドごと消したものを戻すと、threads.json が、削除前と同じ（同じ ID・位置・画像・frameMeta・範囲）。並びの途中でも、元の位置', () => {
  const img = p.actions.attach({ topic: 'demo', data: PNG }).name;
  const a = addComment(p, { text: '最初' });
  const b = addComment(p, {
    text: '範囲と画像',
    images: [img],
    frameMeta: META,
    anchor: { ...textAnchor(''), label: '図', rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } },
  });
  const c = addComment(p, { text: '最後' });
  const before = raw();

  const r = del(b, mid(b));
  assert.deepEqual(
    readThreads(p).threads.map((t) => t.id),
    [a, c],
  );
  assert.equal(fs.existsSync(path.join(p.dir, '.rikai', 'demo', 'assets', img)), true, '画像のファイルは、消えない');

  assert.deepEqual(p.actions.restore({ topic: 'demo', undo: r.undo }), { thread: b });
  assert.equal(raw(), before, '削除前と、バイト単位で同じ（seq も変わらない）');
  const restored = readThreads(p).threads[1] as Thread;
  assert.deepEqual(restored.anchor?.rect, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  assert.deepEqual(restored.messages[0]?.images, [img]);
  assert.deepEqual(restored.messages[0]?.frameMeta, META);
});

test('スレッドが残る削除（先頭の発言）を戻すと、同じ位置に入る', () => {
  const id = addComment(p, { text: '先頭' });
  p.actions.reply({ topic: 'demo', thread: id, text: '二つ目' });
  p.actions.reply({ topic: 'demo', thread: id, text: '三つ目' });
  const before = raw();
  const first = mid(id, 0);
  const r = del(id, first);
  assert.deepEqual(
    readThreads(p).threads[0]?.messages.map((m) => m.text),
    ['二つ目', '三つ目'],
  );
  p.actions.restore({ topic: 'demo', undo: r.undo });
  assert.equal(raw(), before);
});

test('続けて 2 件消して、あとのものから戻すと、順に元へ戻る（最後の 1 件も、その前の 1 件も）', () => {
  const a = addComment(p, { text: 'A' });
  const b = addComment(p, { text: 'B' });
  const before = raw();
  const ra = del(a, mid(a));
  const rb = del(b, mid(b));
  assert.deepEqual(readThreads(p).threads, []);
  p.actions.restore({ topic: 'demo', undo: rb.undo });
  p.actions.restore({ topic: 'demo', undo: ra.undo });
  assert.equal(raw(), before, '逆の順で戻すと、並びも元のまま');
});

test('AI に送ったあとは、戻さない（送ったものに、混ざらない）。何も書かない', () => {
  const a = addComment(p, { text: '消す' });
  addComment(p, { text: '残す' });
  const r = del(a, mid(a));
  submitRound(p); // 残した 1 件を、AI に送る
  const before = raw();
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: r.undo }), httpError(409, /AI に送ったあと/));
  assert.equal(raw(), before);
  assert.equal(
    readThreads(p).threads.some((t) => t.id === a),
    false,
  );
});

test('二重に戻さない：戻したあとの、もう一度は断る。同じ ID が、すでにあるときも断る（何も書かない）', () => {
  const a = addComment(p, { text: '一度だけ' });
  const r = del(a, mid(a));
  p.actions.restore({ topic: 'demo', undo: r.undo });
  const once = raw();
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: r.undo }), httpError(404, /戻せる削除がありません/));
  assert.equal(raw(), once);

  // 記録が残っているのに、同じ ID が現れた（ファイルが、外から書き換えられた）：二重にしない
  const r2 = del(a, mid(a));
  const th = p.store.loadThreads('demo');
  th.threads.push({ ...(JSON.parse(once).threads[0] as Thread) });
  p.store.saveThreads('demo', th);
  const dup = raw();
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: r2.undo }), httpError(409, /すでにあります/));
  assert.equal(raw(), dup);
});

test('メッセージだけの削除：戻す先のスレッドが消えていたら断る。同じ ID が、すでにあっても断る', () => {
  const id = addComment(p, { text: '先頭' });
  p.actions.reply({ topic: 'demo', thread: id, text: '二つ目' });
  const r1 = del(id, mid(id, 0)); // スレッドは、二つ目だけで残る
  del(id, mid(id, 0)); // 最後の発言：スレッドごと消える
  const empty = raw();
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: r1.undo }), httpError(404, /スレッドがなくなって/));
  assert.equal(raw(), empty);
});

test('メッセージだけの削除：同じ ID の発言が、すでにスレッドにあれば、二重に入れない（何も書かない）', () => {
  const id = addComment(p, { text: '先頭' });
  p.actions.reply({ topic: 'demo', thread: id, text: '二つ目' });
  const before = raw();
  const r = del(id, mid(id, 0));
  const th = p.store.loadThreads('demo');
  th.threads[0]?.messages.unshift(JSON.parse(before).threads[0].messages[0]); // 外から、同じ ID の発言が戻された
  p.store.saveThreads('demo', th);
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: r.undo }), httpError(409, /すでにあります/));
  assert.equal(raw(), before);
});

test('時間切れは、断る（画面の帯の時間 UNDO_WINDOW_MS＋通信の猶予まで）。サーバーも検査する。理由の秒数も、同じ定数から', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const t0 = Date.now();
  const a = addComment(p, { text: '消す' });
  const b = addComment(p, { text: 'もう一つ' });
  const ra = del(a, mid(a));
  const rb = del(b, mid(b));
  const before = raw();

  vi.setSystemTime(t0 + UNDO_WINDOW_MS + UNDO_GRACE_MS + 1);
  assert.throws(
    () => p.actions.restore({ topic: 'demo', undo: ra.undo }),
    httpError(410, new RegExp(`時間（${UNDO_WINDOW_MS / 1000} 秒）が過ぎ`)),
  );
  assert.equal(raw(), before);
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: rb.undo }), httpError(410));

  // 猶予の内側なら、戻る
  vi.setSystemTime(t0);
  const c = addComment(p, { text: '間に合う' });
  const rc = del(c, mid(c));
  vi.setSystemTime(t0 + UNDO_WINDOW_MS + UNDO_GRACE_MS);
  assert.deepEqual(p.actions.restore({ topic: 'demo', undo: rc.undo }), { thread: c });
});

test('終了したトピックでは、戻せない（閲覧専用：F54）。何も書かない', () => {
  const a = addComment(p, { text: '消す' });
  const r = del(a, mid(a));
  p.actions.end({ topic: 'demo' });
  const before = raw();
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: r.undo }), httpError(409, /終了しています/));
  assert.equal(raw(), before);
});

test('知らない記録・ほかのトピックの記録では、戻せない', () => {
  makeTopic(p, 'other');
  const a = addComment(p, { text: '消す' });
  const r = del(a, mid(a));
  assert.throws(() => p.actions.restore({ topic: 'demo', undo: 'nope' }), httpError(404));
  assert.throws(() => p.actions.restore({ topic: 'other', undo: r.undo }), httpError(404));
  assert.equal(readThreads(p, 'other').threads.length, 0);
  p.actions.restore({ topic: 'demo', undo: r.undo }); // 失敗した試みは、記録を、消費しない
});

test('HTTP：POST /api/delete が undo を返し、POST /api/restore で戻る。失敗は { ok: false, error } と状態コード', async () => {
  const a = addComment(p, { text: '消す' });
  const before = raw();
  const s = await startTestServer(p);
  try {
    const headers = { 'x-rikai-token': s.token, 'content-type': 'application/json' };
    const post = (name: string, body: object) => request(s.port, 'POST', `/api/${name}`, { headers, body });
    const d = await post('delete', { topic: 'demo', thread: a, msg: mid(a) });
    assert.equal(d.status, 200);
    const { undo, round } = JSON.parse(d.body) as { undo: string; round: number };
    assert.equal(round, 0);
    const noAuth = await request(s.port, 'POST', '/api/restore', {
      headers: { 'content-type': 'application/json' },
      body: { topic: 'demo', undo },
    });
    assert.equal(noAuth.status, 403, '合言葉なしでは、戻せない');
    const ok = await post('restore', { topic: 'demo', undo });
    assert.equal(ok.status, 200);
    assert.equal(raw(), before);
    const again = await post('restore', { topic: 'demo', undo });
    assert.equal(again.status, 404);
    assert.match(JSON.parse(again.body).error, /戻せる削除がありません/);
  } finally {
    s.close();
  }
});
