// 手動の付け直し（F70）と、AI への出力（follow）：付け直しは、スレッド・発言を残して、位置だけを書き換える（失敗したら、何も書かない）。
// 付け替え・要確認・孤児は、保存しない：poll・pull・閲覧で、threads.json は、1 バイトも変わらない。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'vitest';
import type { Anchor, FeedbackItem } from '../../src/shared/types';
import {
  addComment,
  httpError,
  makeTopic,
  type Project,
  readThreads,
  removeProject,
  submit,
  tempProject,
} from './helpers';

const V1 =
  '# 認証\n\nトークンの有効期限は 15 分で、期限が切れると再ログインが必要です。\n\n再試行は最大 3 回までです。\n\nこの段落は、あとで消えます。見本の一文です。\n';
const V2 =
  '# 認証\n\nトークンの有効期間は 15 分で、期限が切れると再ログインが必要です。\n\n再試行は最大 5 回までです。\n';

let p: Project;
beforeEach(() => {
  p = tempProject();
  makeTopic(p, 'demo', V1);
});
afterEach(() => removeProject(p));

const file = (): string => path.join(p.dir, '.rikai', 'demo', 'threads.json');
const anchor = (quote: string): Anchor => ({
  blockId: 'b1',
  blockHash: 'h',
  blockTag: 'P',
  blockText: '',
  quote,
  prefix: '',
  suffix: '',
  label: '',
});
const comment = (quote: string, text = '質問です'): string => addComment(p, { anchor: anchor(quote), text });
const revise = (md: string): void => {
  p.agent.cmdApply('demo', { revisions: [{ page: 'root', markdown: md }] });
};
const reanchor = (thread: string, version: number, a: unknown) =>
  p.actions.reanchor({ topic: 'demo', thread, version, anchor: a });

test('付け直し：位置と版が、最新版の新しい位置になる。スレッド・発言・ID は残る。付け直す前の位置は、記録に残る', () => {
  const t = comment('この段落は、あとで消えます。');
  revise(V2);
  const before = readThreads(p).threads[0];
  reanchor(t, 2, anchor('再試行は最大 5 回までです。'));
  const after = readThreads(p).threads[0];
  assert.equal(after?.id, t);
  assert.deepEqual(after?.messages, before?.messages);
  assert.equal(after?.anchor?.quote, '再試行は最大 5 回までです。');
  assert.equal(after?.version, 2);
  assert.equal(after?.reanchor?.fromVersion, 1);
  assert.equal(after?.reanchor?.from.quote, 'この段落は、あとで消えます。');
  assert.equal(after?.resolved, before?.resolved);
});

test('付け直しを元に戻す：位置・版・記録が、付け直す前と同じ（threads.json が、バイトまで同じ）。2 回は戻せない', () => {
  const t = comment('この段落は、あとで消えます。');
  revise(V2);
  const raw = fs.readFileSync(file(), 'utf8');
  reanchor(t, 2, anchor('再試行は最大 5 回までです。'));
  assert.notEqual(fs.readFileSync(file(), 'utf8'), raw);
  p.actions.unreanchor({ topic: 'demo', thread: t });
  assert.equal(fs.readFileSync(file(), 'utf8'), raw);
  assert.throws(() => p.actions.unreanchor({ topic: 'demo', thread: t }), httpError(409, /付け直していません/));
});

test('付け直しの失敗は、何も書かない：最新版でない（400）・存在しないスレッド（404）・位置が不正（400）・位置のないスレッド（400）・終了したトピック（409）', () => {
  const t = comment('この段落は、あとで消えます。');
  const ai = p.agent.cmdApply('demo', {
    revisions: [{ page: 'root', markdown: V2 }],
    threads: [{ page: 'root', body: 'AI からの質問です' }],
  }).newThreads[0] as string;
  const a = anchor('再試行は最大 5 回までです。');
  assert.throws(() => reanchor(t, 1, a), httpError(400, /最新版にだけ/));
  assert.throws(() => reanchor('t999', 2, a), httpError(404));
  assert.throws(() => reanchor(t, 2, null), httpError(400, /不正/));
  assert.throws(() => reanchor(t, 2, { ...a, quote: '', blockId: '', blockHash: '' }), httpError(400, /不正/));
  assert.throws(() => reanchor(ai, 2, a), httpError(400, /付け直す位置がありません/));
  assert.throws(() => p.actions.unreanchor({ topic: 'demo', thread: 't999' }), httpError(404));
  p.hooks.allClosed = () => {};
  p.actions.end({ topic: 'demo' });
  assert.throws(() => reanchor(t, 2, a), httpError(409, /終了しています/));
  assert.throws(() => p.actions.unreanchor({ topic: 'demo', thread: t }), httpError(409));
  const json = JSON.parse(fs.readFileSync(file(), 'utf8'));
  assert.equal(json.threads[0].anchor.quote, 'この段落は、あとで消えます。');
  assert.equal('reanchor' in json.threads[0], false);
});

test('poll・pull は、threads.json を、書き換えない（位置の探し直しは、出力にだけ付く）', () => {
  const moved = comment('トークンの有効期限は 15 分で、期限が切れると再ログインが必要です。');
  const num = comment('再試行は最大 3 回までです。');
  const gone = comment('この段落は、あとで消えます。見本の一文です。');
  submit(p);
  revise(V2);
  // 返信して、送り直す（V2 に直したあとの round）
  for (const t of [moved, num, gone]) p.actions.reply({ topic: 'demo', thread: t, text: '続き' });
  submit(p);
  const raw = fs.readFileSync(file(), 'utf8');
  const meta = fs.readFileSync(path.join(p.dir, '.rikai', 'demo', 'meta.json'), 'utf8');
  const r = p.agent.peek('demo');
  assert.equal(r.status, 'feedback');
  const items = (r.status === 'feedback' ? r.items : []) as FeedbackItem[];
  const by = (t: string) => items.find((i) => i.thread === t)?.anchor;
  assert.equal(by(moved)?.follow?.state, 'moved');
  assert.equal(by(moved)?.follow?.now, 'トークンの有効期間は 15 分で、期限が切れると再ログインが必要です。');
  assert.equal(by(moved)?.quote, 'トークンの有効期限は 15 分で、期限が切れると再ログインが必要です。'); // 元の引用は、そのまま
  assert.equal(by(num)?.follow?.state, 'review');
  assert.equal(by(num)?.follow?.reason, 'number');
  assert.equal(by(num)?.follow?.candidates?.[0]?.text, '再試行は最大 5 回までです。');
  assert.equal(by(gone)?.follow?.state, 'orphan');
  p.agent.peek('demo');
  assert.equal(fs.readFileSync(file(), 'utf8'), raw);
  assert.equal(fs.readFileSync(path.join(p.dir, '.rikai', 'demo', 'meta.json'), 'utf8'), meta);
});

test('そのまま見つかるコメント・付けた版が最新版のコメントには、follow が付かない（出力が、これまでと同じ）', () => {
  const t = comment('再試行は最大 3 回までです。');
  submit(p);
  assert.equal(
    'follow' in ((p.agent.peek('demo') as { items: FeedbackItem[] }).items.find((i) => i.thread === t)?.anchor ?? {}),
    false,
  );
  p.agent.cmdApply('demo', { round: 1, replies: [{ thread: t, body: '返信' }] });
  revise(V1.replace('# 認証', '# 認証（改）')); // 引用は、そのまま見つかる
  p.actions.reply({ topic: 'demo', thread: t, text: '続き' });
  submit(p);
  const a = (p.agent.peek('demo') as { items: FeedbackItem[] }).items[0]?.anchor;
  assert.equal(a && 'follow' in a, false);
});

test('apply の結果に、位置が変わったコメントが出る（解決済みは出ない・そのまま見つかるものも出ない）', () => {
  const moved = comment('トークンの有効期限は 15 分で、期限が切れると再ログインが必要です。');
  const num = comment('再試行は最大 3 回までです。');
  const done = comment('この段落は、あとで消えます。見本の一文です。');
  p.actions.resolve({ topic: 'demo', thread: done, resolved: true });
  const res = p.agent.cmdApply('demo', { revisions: [{ page: 'root', markdown: V2 }] });
  assert.deepEqual(
    res.follow?.map((f) => [f.thread, f.state, f.reason]),
    [
      [moved, 'moved', 'similar'],
      [num, 'review', 'number'],
    ],
  );
  const same = p.agent.cmdApply('demo', {
    revisions: [{ page: 'root', markdown: V2.replace('# 認証', '# 認証（改）') }],
  });
  assert.deepEqual(
    same.follow?.map((f) => f.thread),
    [moved, num], // 位置のないままのものは、解決済みでなければ、毎回出る（moved は、元の引用で探すので、ずっと moved）
  );
});

test('付け直したコメントは、出力に、付け直す前の引用と版（reanchored）が出る。送ったあとに付け直したときは、where・follow を出さない（嘘の位置を出さない）', () => {
  const t = comment('この段落は、あとで消えます。見本の一文です。');
  submit(p);
  p.agent.cmdApply('demo', {
    round: 1,
    revisions: [{ page: 'root', markdown: V2 }],
    replies: [{ thread: t, body: '直しました' }],
  });
  p.actions.reply({ topic: 'demo', thread: t, text: '続き' });
  submit(p);
  reanchor(t, 2, anchor('再試行は最大 5 回までです。'));
  const a = (p.agent.peek('demo') as { items: FeedbackItem[] }).items[0]?.anchor;
  assert.deepEqual(a?.reanchored, { fromVersion: 1, quote: 'この段落は、あとで消えます。見本の一文です。' });
  assert.equal(a?.where, undefined);
  assert.equal(a?.follow, undefined);
});
