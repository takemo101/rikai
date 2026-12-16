// CLI（バンドルした 1 ファイル）の、フロー（F77）：`rikai new <topic> --flow`（標準入力は Flow JSON）・`--html` と同時は 400・誤りは、すべて集めて出し、何も作らない・`apply` のサンプル・help。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { parseArgs } from '../../src/cli/args';
import { infoReply } from '../../src/cli/help';
import { cliResult, type Project, removeProject, runCli, tempProject } from './helpers';

const SAMPLE = {
  cards: [
    { id: 'apply', kind: 'start', title: '申請する' },
    { id: 'check', kind: 'decision', title: '金額は 5 万円以上？' },
    { id: 'pay', kind: 'end', title: '支払う', tone: 'good' },
  ],
  edges: [
    { from: 'apply', to: 'check' },
    { from: 'check', to: 'pay', label: 'いいえ' },
  ],
};

let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => removeProject(p));

const dirOf = (slug: string) => path.join(p.dir, '.rikai', slug);

test('rikai new --flow：標準入力の Flow JSON から、フローのトピックを作る。出力に kind: flow・rootPage は v1.flow.json。保存は、保存する形', () => {
  const r = JSON.parse(runCli(p.dir, ['new', 'expense', '--title', '経費の申請', '--flow'], JSON.stringify(SAMPLE)));
  expect(r).toMatchObject({ ok: true, topic: 'expense', kind: 'flow' });
  expect(r.rootPage).toBe(path.join(dirOf('expense'), 'pages', 'root', 'v1.flow.json'));
  const saved = fs.readFileSync(r.rootPage, 'utf8');
  expect(saved.startsWith('{\n  "direction": "TB",\n  "cards": [\n')).toBe(true);
  expect(JSON.parse(fs.readFileSync(path.join(dirOf('expense'), 'meta.json'), 'utf8'))).toMatchObject({
    schema: 3,
    pages: { root: { kind: 'flow' } },
  });
});

test('rikai new：--flow も --html もなければ、いままでどおり Markdown（出力に kind が出ない）。--html は html', () => {
  const md = JSON.parse(runCli(p.dir, ['new', 'plain'], '# 題\n'));
  expect(md).not.toHaveProperty('kind');
  expect(md.rootPage).toMatch(/v1\.md$/);
  const html = JSON.parse(runCli(p.dir, ['new', 'page', '--html'], '<!doctype html><p>x'));
  expect(html.kind).toBe('html');
});

test('rikai new --flow：--html と同時は 400（何も作らない）。--title の直後の --flow を、値として飲み込まない', () => {
  const both = cliResult(p.dir, ['new', 'x', '--html', '--flow'], JSON.stringify(SAMPLE));
  expect(both.status).toBe(1);
  expect(JSON.parse(both.stdout)).toEqual({ ok: false, errors: ['--html と --flow は、同時に指定できません'] });
  expect(fs.existsSync(dirOf('x'))).toBe(false);
  const r = JSON.parse(runCli(p.dir, ['new', 'y', '--title', '--flow'], JSON.stringify(SAMPLE)));
  expect(r.kind).toBe('flow');
  expect(parseArgs(['new', 'y', '--title', '--flow'])).toEqual({
    pos: ['new', 'y'],
    flags: { title: undefined, flow: true },
  });
});

test('rikai new --flow の誤り：すべて集めて出し、終了コード 1・トピックのフォルダを作らない', () => {
  const r = cliResult(
    p.dir,
    ['new', 'bad', '--flow'],
    JSON.stringify({
      cards: [
        { id: 'a', title: 't', x: 1 },
        { id: 'a', title: 't' },
      ],
      edges: [{ from: 'a', to: 'a' }],
    }),
  );
  expect(r.status).toBe(1);
  expect(JSON.parse(r.stdout).errors).toEqual([
    'flow.cards[0].x は使えません（座標・大きさは書けません。rikai が自動で配置します）',
    'flow.cards[1].id が重複しています',
    'flow.edges[0] は自己ループ（from と to が同じ）にできません',
  ]);
  expect(fs.existsSync(dirOf('bad'))).toBe(false);
  expect(JSON.parse(cliResult(p.dir, ['new', 'bad', '--flow'], '# Markdown\n').stdout).errors[0]).toMatch(
    /Flow JSON が不正です/,
  );
  expect(JSON.parse(cliResult(p.dir, ['new', 'bad', '--flow'], '').stdout).errors).toEqual([
    '資料(Flow JSON)が空です。標準入力で渡してください',
  ]);
});

test('apply のサンプル（help の説明どおり）：子ページ・フローの新しい版・コメントのあるカードの要約。status・poll に、フローのページの kind・file', () => {
  runCli(p.dir, ['new', 'expense', '--flow'], JSON.stringify(SAMPLE));
  const applied = JSON.parse(
    runCli(
      p.dir,
      ['apply', 'expense'],
      JSON.stringify({
        pages: [{ id: 'rules', title: '規則', markdown: '# 規則\n' }],
        revisions: [
          {
            page: 'root',
            flow: { ...SAMPLE, cards: SAMPLE.cards.map((c) => (c.id === 'check' ? { ...c, page: 'rules' } : c)) },
          },
        ],
        threads: [{ page: 'root', body: 'このカードは？', anchor: { flow: { kind: 'card', id: 'check' } } }],
      }),
    ),
  );
  expect(applied).toMatchObject({
    ok: true,
    newPages: ['rules'],
    revised: { root: 2 },
    flow: [{ page: 'root', version: 2, cards: { kept: 3, added: 0, removed: 0 } }],
  });
  const [status] = JSON.parse(runCli(p.dir, ['status', 'expense'])) as {
    pages: Record<string, { kind?: string; file: string }>;
  }[];
  expect(status?.pages.root).toMatchObject({ kind: 'flow' });
  expect(status?.pages.root?.file).toMatch(/v2\.flow\.json$/);
  assert.equal(status?.pages.rules?.kind, undefined);
});

test('help：new の --flow・apply の revisions[]／pages[] の flow・flow[] の説明がある（トップのオプションにも）', () => {
  const top = infoReply([], {}, { stdout: false, stderr: false });
  const topText = top?.stdout ?? '';
  expect(topText).toMatch(/^ {2}--flow\b.*new:/m);
  const neu = infoReply(['help', 'new'], {}, { stdout: false, stderr: false })?.stdout ?? '';
  expect(neu).toContain('[--html | --flow | --board]');
  expect(neu).toContain('v1.flow.json');
  const apply = infoReply(['help', 'apply'], {}, { stdout: false, stderr: false })?.stdout ?? '';
  expect(apply).toContain('{page, flow, title?}');
  expect(apply).toContain('flow[]');
  const poll = infoReply(['help', 'poll'], {}, { stdout: false, stderr: false })?.stdout ?? '';
  expect(poll).toContain('anchor.flow');
});
