// CLI（バンドルした 1 ファイル）の、ボード（F78）：`rikai new <topic> --board`（標準入力は Board JSON。画像は、まだなくてよい）・`--html`・`--flow` と同時は 400・誤りは、すべて集めて出し、何も作らない・
// `apply` のサンプル（画像を置いてから、版にする）・**別のプロセスの、同時の `apply`**（ロックで直列：版が重複しない）・status・help。資料・画像は、作り物。
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { parseArgs } from '../../src/cli/args';
import { infoReply } from '../../src/cli/help';
import { readBoard } from '../../src/shared/board';
import { BOARD3, frame, putAsset, putBoard3Images } from '../support/board';
import { solidPng } from '../support/png';
import { cliResult, type Project, removeProject, runCli, tempProject } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
});
afterEach(() => removeProject(p));

const dirOf = (slug: string) => path.join(p.dir, '.rikai', slug);
const execFileAsync = promisify(execFile);

test('rikai new --board：標準入力の Board JSON から、ボードのトピックを作る。画像はまだなくてよい。出力に kind: board・rootPage は v1.board.json・assets の場所。保存は、保存する形（asset なし）', () => {
  const r = JSON.parse(
    runCli(p.dir, ['new', 'onboarding', '--title', '最初の起動', '--board'], JSON.stringify(BOARD3)),
  );
  expect(r).toMatchObject({ ok: true, topic: 'onboarding', kind: 'board' });
  expect(r.rootPage).toBe(path.join(dirOf('onboarding'), 'pages', 'root', 'v1.board.json'));
  expect(r.assets).toBe(path.join(dirOf('onboarding'), 'assets'));
  expect(fs.readdirSync(r.assets)).toEqual([]);
  const saved = fs.readFileSync(r.rootPage, 'utf8');
  expect(saved.startsWith('{\n  "aspect": "4:3",\n  "frames": [\n')).toBe(true);
  expect(readBoard(saved)?.frames.every((f) => f.asset === undefined)).toBe(true);
  expect(JSON.parse(fs.readFileSync(path.join(dirOf('onboarding'), 'meta.json'), 'utf8'))).toMatchObject({
    schema: 4,
    pages: { root: { kind: 'board' } },
  });
});

test('rikai new：--board も --flow も --html もなければ、いままでどおり Markdown（kind が出ない）', () => {
  const md = JSON.parse(runCli(p.dir, ['new', 'plain'], '# 題\n'));
  expect(md).not.toHaveProperty('kind');
  expect(md.rootPage).toMatch(/v1\.md$/);
});

test('rikai new --board：--html・--flow と同時は 400（何も作らない）。--title の直後の --board を、値として飲み込まない', () => {
  for (const [flags, message] of [
    [['--html', '--board'], '--board は、--html と同時に指定できません'],
    [['--flow', '--board'], '--board は、--flow と同時に指定できません'],
    [['--html', '--flow', '--board'], '--html と --flow は、同時に指定できません'],
  ] as const) {
    const r = cliResult(p.dir, ['new', 'x', ...flags], JSON.stringify(BOARD3));
    expect(r.status, flags.join(' ')).toBe(1);
    expect(JSON.parse(r.stdout)).toEqual({ ok: false, errors: [message] });
    expect(fs.existsSync(dirOf('x'))).toBe(false);
  }
  const r = JSON.parse(runCli(p.dir, ['new', 'y', '--title', '--board'], JSON.stringify(BOARD3)));
  expect(r.kind).toBe('board');
  expect(parseArgs(['new', 'y', '--title', '--board'])).toEqual({
    pos: ['new', 'y'],
    flags: { title: undefined, board: true },
  });
});

test('rikai new --board の誤り：すべて集めて出し、終了コード 1・トピックのフォルダを作らない（JSON でない・空・座標・SVG の名前・重複 id）', () => {
  const r = cliResult(
    p.dir,
    ['new', 'bad', '--board'],
    JSON.stringify({
      frames: [
        { id: 'a', image: 'a.png', title: 't', x: 1 },
        { id: 'a', image: 'b.svg', title: 't' },
      ],
    }),
  );
  expect(r.status).toBe(1);
  expect(JSON.parse(r.stdout).errors).toEqual([
    'board.frames[0].x は使えません（座標・印は書けません。印は、人が画面で書きます）',
    'board.frames[1].id が重複しています',
    'board.frames[1].image: 名前が使えません（assets/ の直下の、png・jpg・gif・webp だけ）: b.svg',
  ]);
  expect(fs.existsSync(dirOf('bad'))).toBe(false);
  expect(JSON.parse(cliResult(p.dir, ['new', 'bad', '--board'], '# Markdown\n').stdout).errors[0]).toMatch(
    /Board JSON が不正です/,
  );
  expect(JSON.parse(cliResult(p.dir, ['new', 'bad', '--board'], '').stdout).errors).toEqual([
    '資料(Board JSON)が空です。標準入力で渡してください',
  ]);
  expect(fs.existsSync(dirOf('bad'))).toBe(false);
});

test('作る → 画像を置く → apply（help の説明どおり）：画像の検査と asset・board[] の要約・status の kind と file', () => {
  runCli(p.dir, ['new', 'onboarding', '--board'], JSON.stringify(BOARD3));
  // 画像がまだないまま apply すると、位置と名前を示して断る
  const early = cliResult(
    p.dir,
    ['apply', 'onboarding'],
    JSON.stringify({ revisions: [{ page: 'root', board: BOARD3 }] }),
  );
  expect(early.status).toBe(1);
  expect(JSON.parse(early.stdout).errors).toEqual([
    'revisions[0].board.frames[0].image: assets/s1.png がありません',
    'revisions[0].board.frames[1].image: assets/a1.png がありません',
    'revisions[0].board.frames[2].image: assets/n1.png がありません',
  ]);
  putBoard3Images(p, 'onboarding');
  const applied = JSON.parse(
    runCli(p.dir, ['apply', 'onboarding'], JSON.stringify({ revisions: [{ page: 'root', board: BOARD3 }] })),
  );
  expect(applied).toMatchObject({
    ok: true,
    revised: { root: 2 },
    board: [
      {
        page: 'root',
        version: 2,
        frames: { kept: 3, added: 0, removed: 0, imageChanged: 0, reordered: false },
        commented: [],
      },
    ],
  });
  const [status] = JSON.parse(runCli(p.dir, ['status', 'onboarding'])) as {
    pages: Record<string, { kind?: string; file: string }>;
  }[];
  expect(status?.pages.root).toMatchObject({ kind: 'board' });
  expect(status?.pages.root?.file).toMatch(/v2\.board\.json$/);
});

test('別のプロセスの、同時の apply：ロックで直列になり、版が重複しない（2 つとも成功して、v2・v3 が別々の内容で残る）', async () => {
  runCli(p.dir, ['new', 'race', '--board'], JSON.stringify(BOARD3));
  putBoard3Images(p, 'race');
  for (const n of ['x1.png', 'x2.png']) putAsset(p, 'race', n, solidPng(40, 30, [n === 'x1.png' ? 5 : 6, 7, 8]));
  const cli = process.env.RIKAI_CLI as string;
  const run = async (title: string, image: string) => {
    const child = execFileAsync(process.execPath, [cli, 'apply', 'race', '--root', p.dir], {
      env: { ...process.env, NO_OPEN: '1' },
    });
    const board = { frames: [frame('splash', image, title)] };
    child.child.stdin?.end(JSON.stringify({ revisions: [{ page: 'root', board }] }));
    return JSON.parse((await child).stdout) as { ok: boolean; revised: Record<string, number> };
  };
  const results = await Promise.all([run('甲', 'x1.png'), run('乙', 'x2.png')]);
  expect(results.every((r) => r.ok)).toBe(true);
  expect(results.map((r) => r.revised.root).sort()).toEqual([2, 3]);
  const meta = JSON.parse(fs.readFileSync(path.join(dirOf('race'), 'meta.json'), 'utf8'));
  expect(meta.pages.root.versions).toBe(3);
  const titles = [2, 3].map(
    (v) =>
      readBoard(fs.readFileSync(path.join(dirOf('race'), 'pages', 'root', `v${v}.board.json`), 'utf8'))?.frames[0]
        ?.title,
  );
  expect([...titles].sort()).toEqual(['乙', '甲']);
  // 後の版は、前の版との突き合わせで、rev が上がっている（同じ id の画像が変わった）
  const last = readBoard(fs.readFileSync(path.join(dirOf('race'), 'pages', 'root', 'v3.board.json'), 'utf8'));
  expect(last?.frames[0]?.asset?.rev).toBe(2);
}, 60_000);

test('help：new の --board・apply の revisions[]／pages[]／threads[] の board・board[]・poll の anchor.board の説明がある（トップのオプションにも）', () => {
  const top = infoReply([], {}, { stdout: false, stderr: false });
  expect(top?.stdout ?? '').toMatch(/^ {2}--board\b.*new:/m);
  const neu = infoReply(['help', 'new'], {}, { stdout: false, stderr: false })?.stdout ?? '';
  expect(neu).toContain('[--html | --flow | --board]');
  expect(neu).toContain('v1.board.json');
  expect(neu).toContain('画像がまだなくてよい');
  expect(neu).toContain('SVG');
  const apply = infoReply(['help', 'apply'], {}, { stdout: false, stderr: false })?.stdout ?? '';
  expect(apply).toContain('{page, board, title?}');
  expect(apply).toContain('{id, title, board, parent?}');
  expect(apply).toContain('anchor: {board:');
  expect(apply).toContain('board[]');
  const poll = infoReply(['help', 'poll'], {}, { stdout: false, stderr: false })?.stdout ?? '';
  for (const word of ['anchor.board', 'composite', 'olderImage', 'bbox', 'pointsCount']) expect(poll).toContain(word);
});
