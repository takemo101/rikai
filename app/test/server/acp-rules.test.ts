// ACP の許可の規則と OS の制限。秘密らしいファイル・`.rikai/` の合言葉・書き込みが、聞かずに通らないこと。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { decide, outcomeOf, readRules, readToolCall, type ToolCall } from '../../src/server/acp/permission';
import { AGENT_PROFILES, type AgentProfile, isOmpRikaiCommand, locateAgent } from '../../src/server/acp/profiles';
import { canSandbox, sandboxed } from '../../src/server/acp/sandbox';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

function project(files: readonly string[], base = os.tmpdir()): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(base, '.rikai-acp-test-')));
  made.push(root);
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), 'x');
  }
  return root;
}

const call = (kind: string, file?: string, name = ''): ToolCall =>
  readToolCall(
    { toolCallId: '1', kind, name, ...(file === undefined ? {} : { locations: [{ path: file }] }) },
    () => undefined,
  ) as ToolCall;

describe('許可の規則', () => {
  const secrets = [
    '.env',
    '.env.local',
    'conf/prod.env',
    'tls/server.pem',
    'a.KEY',
    'id_rsa',
    'x.p12',
    'credentials.json',
  ];
  const root = project([
    'src/a.ts',
    'docs/memo.md',
    ...secrets,
    '.rikai/.server.json',
    '.rikai/.agent.json',
    '.rikai/.server.log',
    '.rikai/demo/meta.json',
    '.rikai/demo/pages/root/v1.md',
    '.rikai/demo/rounds/1.json',
  ]);
  const outside = project(['o.txt']);
  fs.symlinkSync(path.join(root, '.env'), path.join(root, 'docs/plain.txt'));
  fs.symlinkSync(path.join(outside, 'o.txt'), path.join(root, 'docs/out.txt'));
  const verdict = (c: ToolCall, sandbox = true) =>
    decide(c, { isRikai: () => false, isReadable: readRules(root, sandbox) });

  test('プロジェクトのファイルと、round の出力が指す .rikai の中身は、聞かずに読める', () => {
    for (const f of [
      'src/a.ts',
      path.join(root, '.rikai/demo/pages/root/v1.md'),
      '.rikai/demo/meta.json',
      '.rikai/demo/rounds/1.json',
    ])
      expect(verdict(call('read', f)), f).toBe('allow');
  });

  test('秘密らしいファイル・外・合言葉の置き場は、読むたびに聞く', () => {
    const asked = [
      ...secrets,
      'docs/plain.txt',
      'docs/out.txt',
      '../nothing',
      path.join(outside, 'o.txt'),
      '.rikai/.server.json',
      '.rikai/.agent.json',
      '.rikai/.server.log',
      'none.txt',
    ];
    for (const f of asked) expect(verdict(call('read', f)), f).toBe('ask');
    expect(verdict(call('read'))).toBe('ask');
  });

  test('2 つ目の場所が秘密でも聞く', () => {
    const two = readToolCall(
      { toolCallId: '1', kind: 'read', locations: [{ path: 'src/a.ts' }, { path: '.env' }] },
      () => undefined,
    ) as ToolCall;
    expect(verdict(two)).toBe('ask');
  });

  test('フォルダ：中身を読む検索は、秘密らしいファイルがあれば聞く。名前の一覧は許す', () => {
    expect(verdict(call('search', '.', 'grep'))).toBe('ask');
    expect(verdict(call('search', 'src', 'grep'))).toBe('allow');
    expect(verdict(call('search', '.', 'glob'))).toBe('allow');
    expect(verdict(call('search', 'src', 'grep'), false)).toBe('ask');
    expect(verdict(call('search', '.rikai', 'grep'))).toBe('ask');
    expect(verdict(call('search', 'src', 'web_search'))).toBe('ask');
  });

  test('書き換えは断り、コマンドは聞く。「いつも許可」は選ばない', () => {
    for (const kind of ['edit', 'delete', 'move', 'switch_mode'])
      expect(verdict(call(kind, 'src/a.ts'))).toBe('reject');
    expect(verdict(call('execute'))).toBe('ask');
    expect(outcomeOf(true, [{ optionId: 'a', kind: 'allow_always' }])).toEqual({ outcome: { outcome: 'cancelled' } });
  });
});

test('スキルは使わせない。場所の無い検索は root を見る（root の外を指す探し方は聞く）', () => {
  const root = project(['src/a.ts']);
  const verdict = (raw: object) =>
    decide(readToolCall({ toolCallId: '1', ...raw }, () => undefined) as ToolCall, {
      isRikai: () => false,
      isReadable: readRules(root, true),
    });
  expect(verdict({ kind: 'other', name: 'skill' })).toBe('reject');
  expect(verdict({ kind: 'search', name: 'glob', locations: [], rawInput: { pattern: 'src/**' } })).toBe('allow');
  expect(verdict({ kind: 'search', name: 'glob', rawInput: { pattern: '/etc/**' } })).toBe('ask');
  expect(verdict({ kind: 'search', name: 'glob', rawInput: { pattern: '../**' } })).toBe('ask');
  expect(verdict({ kind: 'search', name: 'glob', rawInput: { path: os.homedir() } })).toBe('ask');
});

test('omp のコマンドは、rikai の道具だけなら許し、ほかが混じれば許さない', () => {
  expect(isOmpRikaiCommand('mcp__rikai_add_asset from=a.png 2>&1')).toBe(true);
  expect(isOmpRikaiCommand("mcp__rikai_apply @- <<'E'\n{}\nE")).toBe(true);
  for (const bad of ['mcp__rikai_apply @.env', 'mcp__rikai_status; cat .env', "mcp__rikai_apply <<'E'\n{}\nE\nrm x\nE"])
    expect(isOmpRikaiCommand(bad), bad).toBe(false);
});

test('聞かずに書くエージェントは、OS の制限がなければ起こせない', () => {
  const omp = AGENT_PROFILES.find((p) => p.id === 'omp') as AgentProfile;
  const profile = { ...omp, command: path.basename(process.execPath) };
  const dirs = [path.dirname(process.execPath)];
  expect(locateAgent(profile, dirs, false).ok).toBe(false);
  expect(locateAgent(profile, dirs, true).ok).toBe(true);
});

// すでに制限の中（入れ子にできない）なら、確かめられない
const nested =
  canSandbox && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', 'true']).status !== 0;

test.skipIf(!canSandbox || nested)('OS の制限：プロジェクトは一時フォルダの下でも書けず、合言葉は読めない', () => {
  const root = project(['a.txt', '.rikai/.server.json', '.rikai/.server.json.1.tmp', '.rikai/.agent.json']);
  const p = AGENT_PROFILES.find((x) => x.id === 'claude') as AgentProfile;
  const run = (script: string) => {
    const [command = '', ...args] = sandboxed(['/bin/sh', '-c', script], p, root);
    return spawnSync(command, args, { cwd: root }).status;
  };
  expect(run('cat a.txt')).toBe(0);
  for (const script of [
    'echo y > a.txt',
    'echo y > new.txt',
    'cat .rikai/.server.json',
    'cat .rikai/.server.json.1.tmp',
    'cat .rikai/.agent.json',
  ])
    expect(run(script), script).not.toBe(0);
});

test.skipIf(!canSandbox || nested)(
  'OS の制限：プロジェクトの秘密らしいファイルは、大文字小文字を問わず読めない',
  () => {
    const secrets = ['.env', 'conf/Prod.ENV', 'tls/KEY.PEM', 'id_ed25519', 'Credentials.json', '.aws/config', '.npmrc'];
    const root = project(['src/a.ts', 'environment.md', ...secrets]);
    const p = AGENT_PROFILES.find((x) => x.id === 'claude') as AgentProfile;
    const run = (script: string) => {
      const [command = '', ...args] = sandboxed(['/bin/sh', '-c', script], p, root);
      return spawnSync(command, args, { cwd: root }).status;
    };
    expect(run('cat src/a.ts environment.md && ls -a . conf')).toBe(0);
    for (const file of secrets) expect(run(`cat '${file}'`), file).not.toBe(0);
    // 大文字小文字の違う名前で開いても同じ（macOS の既定のファイルシステムは区別しない）
    expect(run('cat .ENV')).not.toBe(0);
  },
);
