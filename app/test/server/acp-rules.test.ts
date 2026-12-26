// ACP の許可の規則と OS の制限。秘密らしいファイル・`.rikai/` の合言葉・書き込みが、聞かずに通らないこと。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import {
  decide,
  outcomeOf,
  readRules,
  readToolCall,
  requestText,
  type ToolCall,
} from '../../src/server/acp/permission';
import {
  AGENT_PROFILES,
  type AgentProfile,
  isOmpRikaiCommand,
  locateAgent,
  searchDirs,
} from '../../src/server/acp/profiles';
import { canSandbox, sandboxed, sandboxRules } from '../../src/server/acp/sandbox';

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

test('道具が読み替えうる書き方（~・@ の頭、..）は、置いた囮があっても聞く', () => {
  const root = project(['src/a.ts', '~/.config/gh/hosts.yml', '@notes.md']);
  const verdict = (raw: object) =>
    decide(readToolCall({ toolCallId: '1', kind: 'read', ...raw }, () => undefined) as ToolCall, {
      isRikai: () => false,
      isReadable: readRules(root, true),
    });
  expect(verdict({ locations: [{ path: 'src/a.ts' }] })).toBe('allow');
  for (const file of ['~/.config/gh/hosts.yml', '@notes.md', 'src/../src/a.ts', `${root}/src/../src/a.ts`])
    expect(verdict({ locations: [{ path: file }] }), file).toBe('ask');
  // 知らせの場所が読み替えられていても、入力の書き方で聞く
  expect(verdict({ locations: [{ path: 'src/a.ts' }], rawInput: { file_path: '~/a.ts' } })).toBe('ask');
});

test('許可を聞く文は、コマンドのほかの入力も見せる', () => {
  const raw = { toolCallId: '1', kind: 'execute', rawInput: { command: 'ls', cwd: '/etc', escalate: true } };
  const { detail } = requestText(readToolCall(raw, () => undefined) as ToolCall);
  expect(detail).toContain('"cwd": "/etc"');
  expect(detail).toContain('"escalate": true');
});

test('実行ファイルは、相対の場所（開いたプロジェクトの中を指す）では探さない', () => {
  const env = { PATH: ['.', 'node_modules/.bin', '/usr/bin'].join(path.delimiter) };
  const dirs = searchDirs(env, '/home/x');
  expect(dirs).toContain('/usr/bin');
  expect(dirs.filter((d) => !path.isAbsolute(d))).toEqual([]);
});

test('規則に入れると壊れる名前の場所は、規則を作らない', () => {
  const p = AGENT_PROFILES.find((x) => x.id === 'claude') as AgentProfile;
  for (const root of ['/tmp/a"b', '/tmp/a\nb']) expect(() => sandboxRules(p, root), root).toThrow();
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

test.skipIf(!canSandbox || nested)('OS の制限：制限の外で動くアプリを起こせない（LaunchServices）', () => {
  const root = project([]);
  const app = path.join(root, 'Probe.app/Contents');
  fs.mkdirSync(path.join(app, 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(app, 'MacOS/probe'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(
    path.join(app, 'Info.plist'),
    '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>probe</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>',
  );
  const p = AGENT_PROFILES.find((x) => x.id === 'claude') as AgentProfile;
  const [command = '', ...args] = sandboxed(['/usr/bin/open', '-g', path.dirname(app)], p, root);
  expect(spawnSync(command, args).status).not.toBe(0);
});

test.skipIf(!canSandbox || nested)('OS の制限：.rikai がリンクでも、先の合言葉は読めない', () => {
  const root = project(['data/.server.json', 'data/note.md']);
  fs.symlinkSync('data', path.join(root, '.rikai'));
  const p = AGENT_PROFILES.find((x) => x.id === 'claude') as AgentProfile;
  const run = (file: string) => {
    const [command = '', ...args] = sandboxed(['/bin/cat', file], p, root);
    return spawnSync(command, args, { cwd: root }).status;
  };
  expect(run('.rikai/note.md')).toBe(0);
  expect(run('.rikai/.server.json')).not.toBe(0);
});
