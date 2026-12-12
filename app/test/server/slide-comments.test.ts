// スライド（F73）のコメント（サーバー）：`anchor.slide` が、poll・pull の出力に出る・`where` がスライドの `section` の行を指す・ラベル（スライド全体を指す普通のコメント）の重複を、サーバーでも防ぐ（Q7）・AI の `threads[].anchor.slide` の検査。
// **嘘の位置を出さない**：自動の ID（ソースにない）・なくなったスライドは、`where` を出さない。Markdown のページの出力は、変えない。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { LABELS } from '../../src/shared/slides';
import type { FeedbackItem, Thread } from '../../src/shared/types';
import { httpError, makeTopic, type Project, readThreads, removeProject, singleAsk, tempProject } from './helpers';

const DECK = `<!doctype html>
<html lang="ja">
<head><title>認証</title></head>
<body>
<section class="slide" data-slide-id="s-intro">
  <h1>認証の仕組み</h1>
  <p>最初のスライドです。</p>
</section>
<section class="slide" id="s-token" data-title="トークン">
  <h2>トークン</h2>
  <p>期限が切れたら、更新用の鍵で取り直します。</p>
</section>
<section class="slide">
  <h2>自動 ID のスライド</h2>
  <p>ID を書いていません。</p>
</section>
</body>
</html>
`;

let p: Project;
beforeEach(() => {
  p = tempProject();
  p.store.newTopic('deck', '認証', '試験', DECK, 'html');
});
afterEach(() => removeProject(p));

const slideAnchor = (slide: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  blockId: '',
  blockHash: '',
  blockTag: 'section',
  blockText: '題',
  quote: '',
  prefix: '',
  suffix: '',
  label: 'スライド 2：トークン',
  slide,
  ...over,
});
const comment = (anchor: unknown, text: string, over: Record<string, unknown> = {}): string =>
  p.actions.comment({ topic: 'deck', page: 'root', version: 1, anchor: anchor as never, text, ...over }).thread;
const items = (): FeedbackItem[] => {
  const r = p.agent.peek('deck');
  assert.equal(r.status, 'feedback');
  return r.status === 'feedback' ? r.items : [];
};
const threads = (): Thread[] => readThreads(p, 'deck').threads;

test('poll の出力：anchor.slide が出る。where は、data-slide-id・id の section.slide の行（自動 ID・なくなったスライドには出さない）', () => {
  comment(slideAnchor({ id: 's-intro', n: 1, title: '認証の仕組み' }), 'このスライドが、わかりません');
  comment(slideAnchor({ id: 's-token', n: 2, title: 'トークン' }), '具体例で説明してください');
  comment(slideAnchor({ id: 'a-1x2y3z', n: 3, title: '自動 ID のスライド' }), 'もっと深掘りして説明してください');
  comment(slideAnchor({ id: 's-gone', n: 4, title: '消えた' }), 'このスライドは、飛ばしてかまいません');
  p.actions.submit({ topic: 'deck' });
  const [intro, token, auto, gone] = items();
  assert.deepEqual(intro?.anchor?.slide, { id: 's-intro', n: 1, title: '認証の仕組み' });
  assert.deepEqual(intro?.anchor?.where, { headings: [], lines: [5, 8], version: 1 });
  assert.deepEqual(token?.anchor?.where, { headings: ['認証の仕組み'], lines: [9, 12], version: 1 });
  assert.deepEqual(auto?.anchor?.slide, { id: 'a-1x2y3z', n: 3, title: '自動 ID のスライド' });
  assert.equal(auto?.anchor?.where, undefined);
  assert.equal(gone?.anchor?.where, undefined);
});

test('文のコメント：slide は手がかりとして出る。where は、引用の行（slide があっても、引用が優先）', () => {
  comment(slideAnchor({ id: 's-token', n: 2 }, { quote: '更新用の鍵で取り直します。', label: '' }), '質問');
  p.actions.submit({ topic: 'deck' });
  const [it] = items();
  assert.deepEqual(it?.anchor?.slide, { id: 's-token', n: 2 });
  assert.deepEqual(it?.anchor?.where?.lines, [11, 11]);
});

test('slide のないコメントの round は、slide のキーを持たない（Markdown・通常の表示：1 バイトも変わらない）', () => {
  comment({ ...slideAnchor({ id: 's-x' }), slide: undefined, quote: 'ID を書いていません。' }, '質問');
  p.actions.submit({ topic: 'deck' });
  const round = fs.readFileSync(path.join(p.dir, '.rikai', 'deck', 'rounds', '001.json'), 'utf8');
  expect(round).not.toContain('"slide"');
});

// ---- Q7：ラベルの重複（サーバー） ----

const LABEL = LABELS[0].text;
const labelAnchor = (id = 's-token') => slideAnchor({ id, n: 2, title: 'トークン' });

test('Q7：同じスライド・同じ文・未解決・未送信の人のスレッドがあれば、新しく作らず、その ID を返す（冪等：連打・2 つのタブ）', () => {
  const a = comment(labelAnchor(), LABEL);
  const b = comment(labelAnchor(), LABEL);
  assert.equal(b, a);
  assert.equal(threads().length, 1);
  assert.equal(threads()[0]?.messages.length, 1);
  // 空白の違いだけの文も、同じ（保存は trim 済み）
  assert.equal(comment(labelAnchor(), `  ${LABEL}\n`), a);
  assert.equal(threads().length, 1);
});

test('Q7：スライドが違う・文が違う・別のラベルは、別のスレッド', () => {
  const a = comment(labelAnchor('s-token'), LABEL);
  assert.notEqual(comment(labelAnchor('s-intro'), LABEL), a);
  assert.notEqual(comment(labelAnchor('s-token'), LABELS[1].text), a);
  assert.equal(threads().length, 3);
});

test('Q7：解決済み・送信済み・AI 起点のスレッドは、重複とみなさない（もう一度作れる）', () => {
  const a = comment(labelAnchor(), LABEL);
  p.actions.resolve({ topic: 'deck', thread: a, resolved: true });
  const b = comment(labelAnchor(), LABEL);
  assert.notEqual(b, a);
  p.actions.submit({ topic: 'deck' }); // b が送信済みになる
  const c = comment(labelAnchor(), LABEL);
  assert.notEqual(c, b);
  assert.equal(threads().length, 3);
});

test('Q7：文のコメント・要素のコメント（quote・sel を持つ）・slide のないコメントは、同じ文でも、重ねて作れる（冪等は、スライド全体を指すものだけ）', () => {
  const q = slideAnchor({ id: 's-token' }, { quote: '更新用の鍵' });
  assert.notEqual(comment(q, LABEL), comment(q, LABEL));
  const sel = slideAnchor({ id: 's-token' }, { sel: 'section#s-token' });
  assert.notEqual(comment(sel, LABEL), comment(sel, LABEL));
  const none = { ...labelAnchor(), slide: undefined };
  assert.notEqual(comment(none, LABEL), comment(none, LABEL));
});

// ---- AI の threads[].anchor.slide（確認問題） ----

const ask = singleAsk;
const apply = (payload: unknown) => p.agent.cmdApply('deck', payload);
const snapshot = () =>
  JSON.stringify([
    fs.readFileSync(path.join(p.dir, '.rikai', 'deck', 'meta.json'), 'utf8'),
    fs.readFileSync(path.join(p.dir, '.rikai', 'deck', 'threads.json'), 'utf8'),
  ]);

test('apply：threads[].anchor.slide = { id } ＋ ask で、そのスライドの確認問題になる（quote なし）', () => {
  apply({
    threads: [{ page: 'root', anchor: { slide: { id: 's-token' } }, body: '期限が切れたら、何が起きる？', ask }],
  });
  const [t] = threads();
  assert.equal(t?.origin, 'ai');
  assert.deepEqual(t?.anchor?.slide, { id: 's-token' });
  assert.equal(t?.anchor?.quote, '');
  assert.equal(t?.messages[0]?.ask?.question, ask.question);
});

test('apply：自動の ID（a-…）は、ソースで確かめられないので通す', () => {
  apply({ threads: [{ page: 'root', anchor: { slide: { id: 'a-9k2' } }, body: '質問', ask }] });
  assert.deepEqual(threads()[0]?.anchor?.slide, { id: 'a-9k2' });
});

test('apply：存在しない id・不正な形・HTML でないページ・巨大な値は、エラー（何も書かない）', () => {
  const before = snapshot();
  const bad: Array<[unknown, RegExp]> = [
    [{ slide: { id: 's-nope' } }, /anchor\.slide\.id が存在しない/],
    [{ slide: { id: '-bad id' } }, /anchor\.slide\.id/],
    [{ slide: { id: '' } }, /anchor\.slide\.id/],
    [{ slide: { n: 2 } }, /anchor\.slide\.id/],
    [{ slide: 'token' }, /anchor\.slide はオブジェクト/],
    [{ slide: ['s-token'] }, /anchor\.slide はオブジェクト/],
    [{ slide: { id: `s${'x'.repeat(5000)}` } }, /anchor\.slide\.id/],
  ];
  for (const [anchor, re] of bad)
    assert.throws(
      () => apply({ threads: [{ page: 'root', anchor, body: '質問' }] }),
      httpError(400, re),
      JSON.stringify(anchor).slice(0, 60),
    );
  assert.equal(snapshot(), before);
  // タイトルが巨大でも、id が正しければ通る（title は、検査で省かれる）
  apply({ threads: [{ page: 'root', anchor: { slide: { id: 's-token', title: 'あ'.repeat(5000) } }, body: '質問' }] });
  assert.deepEqual(threads()[0]?.anchor?.slide, { id: 's-token' });
});

test('apply：Markdown のページに anchor.slide は付けられない', () => {
  makeTopic(p, 'md');
  assert.throws(
    () => p.agent.cmdApply('md', { threads: [{ page: 'root', anchor: { slide: { id: 's-token' } }, body: '質問' }] }),
    httpError(400, /HTML のページ/),
  );
});

test('apply：同じ apply で直した版（revisions）のスライドも確かめる：新しい版にある id は通る・なくなった id は、エラー', () => {
  const NEXT = DECK.replace('data-slide-id="s-intro"', 'data-slide-id="s-new"');
  apply({
    revisions: [{ page: 'root', html: NEXT }],
    threads: [{ page: 'root', anchor: { slide: { id: 's-new' } }, body: '質問' }],
  });
  assert.throws(
    () =>
      apply({
        revisions: [{ page: 'root', html: NEXT.replace('data-slide-id="s-new"', 'data-slide-id="s-newer"') }],
        threads: [{ page: 'root', anchor: { slide: { id: 's-new' } }, body: '質問' }],
      }),
    httpError(400, /anchor\.slide\.id が存在しない/),
  );
});
