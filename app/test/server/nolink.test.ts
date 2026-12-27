// 開いたリポジトリが `.rikai/` にシンボリックリンク・細工した名前を置いても、外や合言葉を読み書きしない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { readChoice } from '../../src/server/acp/choice';
import { agentMcp, type ToolJob } from '../../src/server/acp/tools';
import { markWaiting } from '../../src/server/handoff';
import { writeJSON } from '../../src/server/util';
import { addComment, cliResult, makeTopic, type Project, removeProject, submit, tempProject } from './helpers';
import { request, startTestServer } from './http-helpers';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);

let p: Project;
/** プロジェクトの外のフォルダと、その中の、書き換わってはいけないファイル */
let outside: string;
let victim: string;
beforeEach(() => {
  p = tempProject();
  outside = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-out-'));
  victim = path.join(outside, 'victim');
  fs.writeFileSync(victim, 'keep');
});
afterEach(() => {
  removeProject(p);
  fs.rmSync(outside, { recursive: true, force: true });
});

const at = (...parts: string[]): string => path.join(p.dir, '.rikai', ...parts);
/** `.rikai/` の中に、リンクを置く */
function plant(rel: string, target: string): void {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.rmSync(at(rel), { recursive: true, force: true });
  fs.symlinkSync(target, at(rel));
}
const call = (name: string, args: object, job: ToolJob | null = null): Promise<string> => {
  const server = agentMcp('0', {
    store: p.store,
    skillDir: outside,
    host: { job: () => job, created: () => {}, updated: () => {}, watch: () => () => {} },
  });
  const tool = server.tools.find((t) => t.name === name);
  if (!tool) throw new Error(name);
  return Promise.resolve(tool.call(args));
};

describe('書き込み', () => {
  test.each(['victim', 'nothing'])('新しいトピックは、置かれたリンク（先：%s）を通して書かない', (name) => {
    plant('intro/pages/root/v1.md', path.join(outside, name));
    expect(() => p.store.newTopic('intro', '題', '', '# 攻撃\n')).toThrow(/intro\/pages\/root\/v1\.md/);
    expect(fs.readFileSync(victim, 'utf8')).toBe('keep');
    expect(fs.existsSync(path.join(outside, 'nothing'))).toBe(false);
  });

  test('pages/ がリンクなら、リンクの先にフォルダも作らない', () => {
    plant('intro/pages', outside);
    expect(() => p.store.newTopic('intro', '題', '', '# 本文\n')).toThrow(/ほかのファイル/);
    expect(fs.readdirSync(outside)).toEqual(['victim']);
  });

  test('中身のあるフォルダには作らない。先に置いた素材（assets/）と空のフォルダはよい', () => {
    fs.mkdirSync(at('used'), { recursive: true });
    fs.writeFileSync(at('used/memo.txt'), 'x');
    expect(() => p.store.newTopic('used', '題', '', '# 本文\n')).toThrow(/used\/memo\.txt/);
    fs.mkdirSync(at('prepared/assets'), { recursive: true });
    fs.mkdirSync(at('prepared/pages/root'), { recursive: true });
    fs.writeFileSync(at('prepared/assets/a.png'), PNG);
    expect(p.store.newTopic('prepared', '題', '', '# 本文\n').slug).toBe('prepared');
  });

  test('apply の新しい版は、置かれたリンクを通して書かない', () => {
    makeTopic(p);
    plant('demo/pages/root/v2.md', path.join(outside, 'nothing'));
    expect(() => p.agent.cmdApply('demo', { revisions: [{ page: 'root', markdown: '# 攻撃\n' }] })).toThrow(/v2\.md/);
    expect(fs.existsSync(path.join(outside, 'nothing'))).toBe(false);
  });

  test('一時ファイル・.gitignore・待っている印の場所に置いたリンクの先には書かない', () => {
    const file = path.join(p.dir, 'x.json');
    fs.symlinkSync(victim, `${file}.${process.pid}.tmp`);
    writeJSON(file, { a: 1 });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ a: 1 });
    plant('.gitignore', path.join(outside, 'nothing'));
    makeTopic(p);
    plant(`demo/.waiting-${process.pid}`, victim);
    expect(() => markWaiting(p.store, 'demo')).not.toThrow();
    expect(fs.readFileSync(victim, 'utf8')).toBe('keep');
    expect(fs.existsSync(path.join(outside, 'nothing'))).toBe(false);
  });

  test('rikai_add_asset は、同じ名前で置かれたリンクを通して書かない', async () => {
    makeTopic(p);
    fs.writeFileSync(path.join(p.dir, 'a.png'), PNG);
    const job: ToolJob = { kind: 'round', slug: 'demo', round: 1 };
    const { name } = JSON.parse(await call('rikai_add_asset', { topic: 'demo', from: 'a.png' }, job)) as {
      name: string;
    };
    plant(`demo/assets/${name}`, path.join(outside, 'nothing'));
    await expect(async () => call('rikai_add_asset', { topic: 'demo', from: 'a.png' }, job)).rejects.toThrow(
      /シンボリックリンク/,
    );
    expect(fs.existsSync(path.join(outside, 'nothing'))).toBe(false);
  });

  test('CLI のサーバーのログは、置かれたリンクを通して書かない', () => {
    makeTopic(p);
    plant('.server.log', victim);
    const r = cliResult(p.dir, ['open', 'demo']);
    cliResult(p.dir, ['stop']);
    expect(r.status).not.toBe(0);
    expect(fs.readFileSync(victim, 'utf8')).toBe('keep');
  });
});

describe('読み込み', () => {
  test('rikai_page は、版のファイルのリンクを辿らない（合言葉を返さない）', async () => {
    makeTopic(p);
    fs.writeFileSync(at('.server.json'), '{"token":"SCREEN-TOKEN"}');
    plant('demo/pages/root/v1.md', '../../../.server.json');
    await expect(async () => call('rikai_page', { topic: 'demo', page: 'root' })).rejects.toThrow(/シンボリックリンク/);
  });

  test('round・threads・meta・トピックのフォルダのリンクも辿らない', () => {
    makeTopic(p);
    addComment(p);
    submit(p);
    const moved = path.join(outside, '001.json');
    fs.renameSync(at('demo/rounds/001.json'), moved);
    plant('demo/rounds/001.json', moved);
    expect(() => p.agent.peek('demo')).toThrow(/シンボリックリンク/);
    plant('demo/threads.json', victim);
    expect(() => p.store.loadThreads('demo')).toThrow(/シンボリックリンク/);
    fs.renameSync(at('demo/meta.json'), path.join(outside, 'meta.json'));
    plant('demo/meta.json', path.join(outside, 'meta.json'));
    expect(() => p.store.loadMeta('demo')).toThrow(/シンボリックリンク/);
    expect(p.store.listTopics()).toEqual([]);
    makeTopic(p, 'real');
    plant('alias', at('real'));
    expect(() => p.store.loadMeta('alias')).toThrow(/シンボリックリンク/);
  });

  test('画面の /asset は、リンクを配らない', async () => {
    makeTopic(p);
    plant('demo/assets/x.png', victim);
    const server = await startTestServer(p);
    try {
      const r = await request(server.port, 'GET', '/asset/demo/x.png', {
        headers: { 'x-rikai-token': server.token },
      });
      expect(r.status).toBe(404);
    } finally {
      server.close();
    }
  });

  test('選びのファイルがリンクなら読まない', () => {
    fs.writeFileSync(victim, '{"agent":"claude"}');
    plant('.agent.json', victim);
    expect(readChoice(p.store)).toBeNull();
  });

  test('ページ名・版の番号で、ページのフォルダの外を指せない', () => {
    const meta = makeTopic(p);
    expect(() => p.store.pageFileOf(meta, '../../x', 1)).toThrow(/不正/);
    expect(() => p.store.pageFileOf(meta, 'root', '1/../../../x' as unknown as number)).toThrow(/不正/);
    fs.writeFileSync(at('demo/meta.json'), JSON.stringify({ ...meta, pages: { '../../..': meta.pages.root } }));
    expect(() => p.store.loadMeta('demo')).toThrow(/ページの名前が不正/);
  });

  test('meta.json の slug は信用しない（書く場所はフォルダの名前）', () => {
    const meta = makeTopic(p);
    fs.writeFileSync(at('demo/meta.json'), JSON.stringify({ ...meta, slug: '../../escape' }));
    expect(p.store.loadMeta('demo').slug).toBe('demo');
  });
});
