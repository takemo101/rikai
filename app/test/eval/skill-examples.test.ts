// SKILL.md・references/ の `apply` の例（AI が、そのまま真似る入力）を、本物の `cmdApply` に流す：入力の形を変えたとき、例だけが古くならないように（AGENTS.md：サンプルの入力を流して確かめる）。
// 作り物の資料・コメントだけを使い、一時のディレクトリで動かす（利用者の .rikai には触れない）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, test } from 'vitest';
import { createActions } from '../../src/server/actions';
import { type Agent, createAgent } from '../../src/server/agent';
import { createStore } from '../../src/server/store';
import type { PageKind } from '../../src/shared/types';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'rikai');
const read = (file: string): string => fs.readFileSync(path.join(SKILL_DIR, file), 'utf8');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** 作り物の資料に、人のコメントを `comments` 件つけて Submit したところ（スレッドは `t1`・`t3`・`t5`…：メッセージと番号を共有する） */
function submitted(kind: PageKind, root: string, comments: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-example-'));
  dirs.push(dir);
  const store = createStore(dir);
  const actions = createActions(store, {});
  store.newTopic('demo', '題名', '作り物の資料', root, kind);
  for (let i = 0; i < comments; i++)
    actions.comment({
      topic: 'demo',
      page: 'root',
      version: 1,
      anchor: { quote: '本文', prefix: '', suffix: '', label: '' },
      text: `作り物の質問 ${i + 1}`,
    });
  actions.submit({ topic: 'demo' });
  return createAgent(store);
}

/** `fence` の開きから、閉じまでの中身（`from` より後ろの、最初の 1 つ） */
function fenced(md: string, opener: RegExp, from = 0): string {
  const at = md.slice(from).search(opener);
  assert.ok(at >= 0, `例が見つからない: ${opener}`);
  const rest = md.slice(from + at);
  const body = /^[^\n]*\n([\s\S]*?)\n(?:`{3,}|JSON)\s*$/m.exec(rest);
  assert.ok(body, `例の終わりが見つからない: ${opener}`);
  return body[1] as string;
}

describe('SKILL.md・references/ の apply の例は、本物の cmdApply に通る', () => {
  test('SKILL.md「4. 反映する」の例：返信・ask・新版・子ページ・新しいスレッドが、すべて通る', () => {
    const payload = JSON.parse(fenced(read('SKILL.md'), /^rikai apply <topic> <<'JSON'$/m)) as unknown;
    const agent = submitted('md', '# 題名\n\n本文です。\n', 1);
    const r = agent.cmdApply('demo', payload);
    assert.equal(r.ok, true);
    assert.deepEqual(r.repliedThreads, ['t1']);
    assert.deepEqual(r.newPages, ['idempotency-detail']);
    assert.equal(r.unansweredThreads, undefined);
  });

  test('html-page.md「直す」の例：HTML のページの入力が通り、出力の例は、実際の出力と同じ', () => {
    const md = read('references/html-page.md');
    const input = fenced(md, /^```json\n\{\n {2}"round": 1,/m);
    const out = fenced(md, /^```text\n\{"ok": true,/m);
    const html = '<!doctype html>\n<html lang="ja"><body><main><h1>題名</h1><p>本文です。</p></main></body></html>';
    const agent = submitted('html', html, 3);
    const r = agent.cmdApply('demo', JSON.parse(input));
    assert.deepEqual(r, JSON.parse(out));
  });

  test('flow.md の例：`new --flow` の例が通り、`apply` の例（直す・子ページ・anchor.flow の質問）が通って、出力の例は、実際の出力と同じ。存在しないカード・種類の取り違えは、断られる', () => {
    const md = read('references/flow.md');
    const newInput = /<<'JSON'\n([\s\S]*?)\nJSON\n```/.exec(md)?.[1];
    assert.ok(newInput, 'flow.md に、new の例がない');
    const input = fenced(md, /^```json\n\{\n {2}"round": 1,/m);
    const out = fenced(md, /^```text\n\{"ok": true,/m);
    const seed = (): Agent => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-example-'));
      dirs.push(dir);
      const store = createStore(dir);
      const actions = createActions(store, {});
      store.newTopic('demo', '題名', '作り物の資料', newInput, 'flow');
      const flow = { quote: '', prefix: '', suffix: '', label: '' };
      actions.comment({
        topic: 'demo',
        page: 'root',
        version: 1,
        anchor: { ...flow, flow: { kind: 'card', id: 'check' } },
        text: '作り物の指示 1',
      });
      actions.comment({
        topic: 'demo',
        page: 'root',
        version: 1,
        anchor: { ...flow, flow: { kind: 'edge', id: 'verdict>reject' } },
        text: '作り物の指示 2',
      });
      actions.submit({ topic: 'demo' });
      return createAgent(store);
    };
    assert.deepEqual(seed().cmdApply('demo', JSON.parse(input)), JSON.parse(out));
    // 存在しないカードを指す質問・フローを JSON の文字にしたもの・Markdown の欄（種類の取り違え）は、何も書かれずに断られる
    const base: { threads: Record<string, unknown>[]; revisions: Record<string, unknown>[] } = JSON.parse(input);
    const ghost = { ...base, threads: [{ ...base.threads[0], anchor: { flow: { kind: 'card', id: 'nothing' } } }] };
    assert.throws(() => seed().cmdApply('demo', ghost), /nothing/);
    const asText = { ...base, revisions: [{ ...base.revisions[0], flow: JSON.stringify(base.revisions[0]?.flow) }] };
    assert.throws(() => seed().cmdApply('demo', asText), /オブジェクト/);
    const asMarkdown = { ...base, revisions: [{ page: 'root', markdown: '# 題' }] };
    assert.throws(() => seed().cmdApply('demo', asMarkdown), /フロー/);
  });

  test('poll-output.md「フローのコメント」の出力の例は、flow.md の例のフローに、実際にコメントを付けて出した pages・items と同じ', () => {
    const newInput = /<<'JSON'\n([\s\S]*?)\nJSON\n```/.exec(read('references/flow.md'))?.[1];
    assert.ok(newInput, 'flow.md に、new の例がない');
    const sample = JSON.parse(fenced(read('references/poll-output.md'), /^```json\n\{\n {2}"pages": \{/m));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-example-'));
    dirs.push(dir);
    const store = createStore(dir);
    const actions = createActions(store, {});
    store.newTopic('expense-flow', '資料', '作り物の資料', newInput, 'flow');
    const blank = { quote: '', prefix: '', suffix: '' };
    actions.comment({
      topic: 'expense-flow',
      page: 'root',
      version: 1,
      anchor: {
        ...blank,
        label: 'カード：金額は 5 万円以上？',
        flow: { kind: 'card', id: 'check', title: '金額は 5 万円以上？' },
      },
      text: '5 万円未満でも、備品の購入は、上長の承認が要ります。この判断に、備品かどうかの分岐を足してもらえますか？',
    });
    actions.comment({
      topic: 'expense-flow',
      page: 'root',
      version: 1,
      anchor: {
        ...blank,
        label: '線：承認された？ → 差し戻す（却下）',
        flow: { kind: 'edge', id: 'verdict>reject', from: 'verdict', to: 'reject', label: '却下' },
      },
      text: '社内では「却下」ではなく「差し戻し」と呼んでいます。この線の言葉を直してください。',
    });
    actions.submit({ topic: 'expense-flow' });
    const fb = createAgent(store).peek('expense-flow');
    assert.equal(fb.status, 'feedback');
    const actual = JSON.parse(JSON.stringify({ pages: fb.pages, items: fb.items }).replaceAll(dir, '<project>'));
    assert.deepEqual(actual, sample);
  });

  test('slides.md「確認問題」の例：スライドを指す threads[]（anchor.slide ＋ ask）が通り、存在しないスライドの ID は、断られる', () => {
    const md = read('references/slides.md');
    const input = JSON.parse(fenced(md, /^```json\n\{\n {2}"round": 1,/m)) as {
      threads: { anchor: { slide: { id: string } } }[];
    };
    const deckHtml = /^(`{3,})html\n(<!doctype html[\s\S]*?)\n\1$/m.exec(read('references/slides-examples.md'))?.[2];
    assert.ok(deckHtml, 'slides-examples.md に、例のスライドがない');
    const r = submitted('html', deckHtml, 1).cmdApply('demo', input);
    assert.equal(r.ok, true);
    assert.deepEqual(r.repliedThreads, ['t1']);
    assert.equal(r.newThreads.length, 1);
    const wrong = structuredClone(input);
    (wrong.threads[0] as { anchor: { slide: { id: string } } }).anchor.slide.id = 's-nothing';
    assert.throws(() => submitted('html', deckHtml, 1).cmdApply('demo', wrong), /s-nothing/);
    assert.throws(() => submitted('md', '# 題名\n\n本文です。\n', 1).cmdApply('demo', input), /HTML のページにだけ/);
  });
});
