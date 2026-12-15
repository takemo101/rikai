// フローのページ（F77）の poll・pull・status の出力：`anchor.flow`（付け先）・`where`（`vN.flow.json` の行）・`pages[].kind: "flow"`・`file`（vN.flow.json）。
// **嘘の位置を出さない**：存在しない id・手で書き換えた版は、`where` を付けない。フローのページを、Markdown として読まない（文の位置・follow は出ない）。資料・コメントは、作り物。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { FeedbackItem } from '../../src/shared/types';
import { makeTopic, type Project, removeProject, tempProject } from './helpers';

const FLOW = {
  cards: [
    { id: 'apply', kind: 'start', title: '申請する' },
    { id: 'check', kind: 'decision', title: '金額は 5 万円以上？' },
    { id: 'pay', kind: 'end', title: '支払う' },
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'pay', label: 'いいえ' },
    { from: 'check', to: 'pay', label: '少額' },
    { id: 'again', from: 'pay', to: 'apply', label: '再申請' },
  ],
};

let p: Project;
beforeEach(() => {
  p = tempProject();
  makeTopic(p, 'demo');
  p.agent.cmdApply('demo', { pages: [{ id: 'flow', title: 'フロー', flow: FLOW }] });
});
afterEach(() => removeProject(p));

const flowFile = (v: number) => path.join(p.dir, '.rikai', 'demo', 'pages', 'flow', `v${v}.flow.json`);
const anchorOf = (flow: unknown, over: Record<string, unknown> = {}) => ({
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: '',
  flow,
  ...over,
});
const comment = (flow: unknown, over: Record<string, unknown> = {}, text = '質問です'): string =>
  p.actions.comment({ topic: 'demo', page: 'flow', version: 1, anchor: anchorOf(flow, over) as never, text }).thread;
const items = (): FeedbackItem[] => {
  const r = p.agent.peek('demo');
  if (r.status !== 'feedback') throw new Error(`feedback ではない: ${r.status}`);
  return r.items;
};

test('poll の出力：カード・線の anchor.flow と where（vN.flow.json の行）。導いた ID（#2）・書いた id の線も。headings は空・block・follow は付かない', () => {
  comment({ kind: 'card', id: 'check', title: '金額は 5 万円以上？' }, { label: 'カード：金額は 5 万円以上？' });
  comment({ kind: 'edge', id: 'check>pay#2', from: 'check', to: 'pay', label: '少額' });
  comment({ kind: 'edge', id: 'again' });
  p.actions.submit({ topic: 'demo' });
  const [card, edge2, again] = items();
  const lines = fs.readFileSync(flowFile(1), 'utf8').split('\n');
  const range = (item: FeedbackItem): string[] => {
    const [a, b] = item.anchor?.where?.lines ?? [0, 0];
    return lines.slice(a - 1, b);
  };
  expect(card?.anchor?.flow).toEqual({ kind: 'card', id: 'check', title: '金額は 5 万円以上？' });
  expect(card?.anchor?.label).toBe('カード：金額は 5 万円以上？');
  expect(card?.anchor?.where).toMatchObject({ headings: [], version: 1 });
  expect(card?.anchor?.where).not.toHaveProperty('block');
  expect(range(card as FeedbackItem)).toEqual([
    '    {',
    '      "id": "check",',
    '      "kind": "decision",',
    '      "title": "金額は 5 万円以上？"',
    '    },',
  ]);
  expect(edge2?.anchor?.flow).toEqual({ kind: 'edge', id: 'check>pay#2', from: 'check', to: 'pay', label: '少額' });
  expect(range(edge2 as FeedbackItem)).toEqual([
    '    {',
    '      "from": "check",',
    '      "to": "pay",',
    '      "label": "少額"',
    '    },',
  ]);
  expect(range(again as FeedbackItem)[1]).toBe('      "id": "again",');
  expect(card?.anchor).not.toHaveProperty('follow');
});

test('pages：kind は flow・file は vN.flow.json（poll・pull・status）。Round に、anchor.flow が、保存される', () => {
  comment({ kind: 'card', id: 'pay' });
  p.actions.submit({ topic: 'demo' });
  const r = p.agent.peek('demo');
  if (r.status !== 'feedback') throw new Error('feedback');
  expect(r.pages.flow).toEqual({ title: 'フロー', version: 1, file: flowFile(1), kind: 'flow' });
  const status = p.agent.status('demo')[0];
  if (!status || 'unsupported' in status) throw new Error('status');
  expect(status.pages.flow).toEqual({ title: 'フロー', parent: 'root', versions: 1, file: flowFile(1), kind: 'flow' });
  expect(status.pages.root).not.toHaveProperty('kind');
  const round = JSON.parse(fs.readFileSync(path.join(p.dir, '.rikai', 'demo', 'rounds', '001.json'), 'utf8'));
  expect(round.items[0].anchor.flow).toEqual({ kind: 'card', id: 'pay' });
  expect(round.pages.flow.kind).toBe('flow');
});

test('where は、コメントを付けた版の行：版が進んだあとに送っても、付けた版の vN.flow.json を指す（createdOnVersion・latestVersion）。follow は出ない', () => {
  comment({ kind: 'card', id: 'check' });
  p.agent.cmdApply('demo', {
    revisions: [
      { page: 'flow', flow: { cards: [{ id: 'extra', title: '先頭に足す' }, ...FLOW.cards], edges: FLOW.edges } },
    ],
  });
  p.actions.submit({ topic: 'demo' });
  const [it] = items();
  expect(it).toMatchObject({ createdOnVersion: 1, latestVersion: 2 });
  expect(it?.anchor?.where).toEqual({ headings: [], lines: [9, 13], version: 1 });
  expect(fs.readFileSync(flowFile(1), 'utf8').split('\n')[9]).toBe('      "id": "check",');
  expect(it?.anchor).not.toHaveProperty('follow');
});

test('嘘の位置を出さない：存在しない id・手で書き換えた版（決まった形でない）・flow を持たないコメントは、where なし。文の位置を持つコメントを、Markdown として読まない', () => {
  comment({ kind: 'card', id: 'gone' });
  p.actions.comment({
    topic: 'demo',
    page: 'flow',
    version: 1,
    anchor: anchorOf(undefined, { quote: '申請する', blockHash: 'h' }) as never,
    text: '文のコメント',
  });
  p.actions.submit({ topic: 'demo' });
  const [gone, plain] = items();
  expect(gone?.anchor?.flow).toEqual({ kind: 'card', id: 'gone' });
  expect(gone?.anchor).not.toHaveProperty('where');
  expect(plain?.anchor).not.toHaveProperty('flow');
  expect(plain?.anchor).not.toHaveProperty('where');
  expect(plain?.anchor).not.toHaveProperty('follow');
});

test('文の位置を持つコメントが、フローのページに付き、版が進んでも、follow（文の探し直し）は出ない。フローの JSON を、Markdown として読まない', () => {
  p.actions.comment({
    topic: 'demo',
    page: 'flow',
    version: 1,
    anchor: anchorOf(undefined, { quote: '申請する', blockHash: 'h', blockTag: 'P', blockText: '申請する' }) as never,
    text: '文のコメント',
  });
  p.agent.cmdApply('demo', { revisions: [{ page: 'flow', flow: { cards: [{ id: 'x', title: '全然ちがう' }] } }] });
  p.actions.submit({ topic: 'demo' });
  const [it] = items();
  expect(it).toMatchObject({ createdOnVersion: 1, latestVersion: 2 });
  expect(it?.anchor).not.toHaveProperty('follow');
  expect(it?.anchor).not.toHaveProperty('where');
});

test('手で書き換えた版（整形が違う）は、where を出さない', () => {
  comment({ kind: 'card', id: 'check' });
  fs.writeFileSync(flowFile(1), JSON.stringify(JSON.parse(fs.readFileSync(flowFile(1), 'utf8'))));
  p.actions.submit({ topic: 'demo' });
  const [it] = items();
  expect(it?.anchor?.flow?.id).toBe('check');
  expect(it?.anchor).not.toHaveProperty('where');
});

test('Markdown のページのコメントの出力は、いままでと同じ（flow のキーが現れない・where は文の行）', () => {
  p.actions.comment({
    topic: 'demo',
    page: 'root',
    version: 1,
    anchor: {
      blockId: 'b1',
      blockHash: 'h1',
      blockTag: 'P',
      blockText: '本文です。',
      quote: '本文',
      prefix: '',
      suffix: '',
      label: '',
    },
    text: '質問',
  });
  p.actions.submit({ topic: 'demo' });
  const [it] = items();
  expect(it?.anchor).not.toHaveProperty('flow');
  expect(it?.anchor?.where?.lines).toBeDefined();
});
