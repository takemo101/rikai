import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'vitest';
import type { Anchor, FeedbackItem } from '../../src/shared/types';
import { addComment, makeTopic, type Project, removeProject, submit, tempProject, textAnchor } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => removeProject(p));

// 同じ文が 2 回ある作り物の資料（DOM の順：b0 見出し・b1 段落・b2 見出し・b3 段落）
const V1 = '# 設計\n\nリトライの流れを確認する。\n\n## 再試行\n\nリトライの流れを確認する。\n';
const V2 = '# 設計\n\n前書きを足した。\n\n補足の段落。\n\n## 再試行\n\nリトライの流れを確認する。\n';
// 画面が付ける blockText は、そのブロックの描いた文字（textContent）
const anchor = (over: Partial<Anchor>): Anchor => ({
  ...textAnchor('リトライの流れ'),
  blockText: 'リトライの流れを確認する。',
  ...over,
});
const feedback = (): FeedbackItem[] => {
  const r = p.agent.peek('demo');
  assert.equal(r.status, 'feedback');
  return r.status === 'feedback' ? r.items : [];
};

test('同じ文が 2 つの資料で、付けたブロックの行を出す。保存した round・threads.json は、変えない', () => {
  makeTopic(p, 'demo', V1);
  addComment(p, { anchor: anchor({ blockId: 'b1' }) });
  addComment(p, { anchor: anchor({ blockId: 'b3' }), text: '2 つめ' });
  const t3 = p.actions.comment({ topic: 'demo', page: 'root', version: 1, anchor: null, text: '全体への質問' });
  submit(p);

  const items = feedback();
  assert.deepEqual(
    items.map((i) => i.anchor?.where),
    [
      { headings: ['設計'], block: 1, lines: [3, 3], version: 1 },
      { headings: ['設計', '再試行'], block: 1, lines: [7, 7], version: 1 },
      undefined,
    ],
  );
  assert.equal(items[2]?.thread, t3.thread);
  assert.equal(items[2]?.anchor, null, '全体のコメントは、anchor なしのまま');

  const stored = JSON.parse(fs.readFileSync(path.join(p.store.tdir('demo'), 'rounds', '001.json'), 'utf8'));
  assert.ok(JSON.stringify(stored).includes('リトライ'));
  assert.ok(!JSON.stringify(stored).includes('"where"'), '保存した round に where は入らない');
  assert.ok(!JSON.stringify(p.store.loadThreads('demo')).includes('"where"'));
});

test('版が変わったあとでも、コメントを付けた版（createdOnVersion）の資料の行を出す', () => {
  makeTopic(p, 'demo', V1);
  addComment(p, { anchor: anchor({ blockId: 'b3' }) });
  submit(p);
  p.agent.cmdApply('demo', { round: 1, revisions: [{ page: 'root', markdown: V2 }], replies: [] });
  const t = p.store.loadThreads('demo').threads[0];
  assert.ok(t);
  p.actions.reply({ topic: 'demo', thread: t.id, text: '追いコメント' });
  submit(p);
  const [follow] = feedback();
  assert.equal(follow?.createdOnVersion, 1);
  assert.deepEqual(follow?.anchor?.where, { headings: ['設計', '再試行'], block: 1, lines: [7, 7], version: 1 });
});

test('引用が見つからない・同じ文でブロックも分からない場合は、where を付けない（嘘の位置を出さない）', () => {
  makeTopic(p, 'demo', V1);
  addComment(p, { anchor: anchor({ quote: '資料にない文', blockId: '' }) });
  addComment(p, { anchor: anchor({ blockId: '' }) });
  submit(p);
  assert.deepEqual(
    feedback().map((i) => i.anchor?.where),
    [undefined, undefined],
  );
});

test('壊れたデータで、同じ ID のスレッドが 2 つあっても、先頭のスレッドを使う（where を出す。付け直された別の版のものを、使わない）', () => {
  makeTopic(p, 'demo', V1);
  addComment(p, { anchor: anchor({ blockId: 'b1' }) });
  submit(p);
  const th = p.store.loadThreads('demo');
  const first = th.threads[0];
  assert.ok(first);
  th.threads.push({ ...first, version: first.version + 4 }); // 同じ ID の 2 つめ：先頭を使えば、付けた版と同じなので where が出る
  p.store.saveThreads('demo', th);
  assert.deepEqual(feedback()[0]?.anchor?.where, { headings: ['設計'], block: 1, lines: [3, 3], version: 1 });
});
