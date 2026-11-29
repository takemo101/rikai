// SKILL.md の eval のアダプタ：コマンドを子プロセスで動かし、プロンプトを標準入力へ、標準出力を応答として受ける（実際の AI は呼ばない）。
import assert from 'node:assert/strict';
import os from 'node:os';
import { describe, test } from 'vitest';
import { commandAdapter, DEFAULT_COMMAND, parseCommand } from '../../eval/adapter';
import { CASES } from '../../eval/cases';

const ctx = { cwd: os.tmpdir(), timeoutMs: 5000, case: CASES[0] as (typeof CASES)[number] };
const node = (code: string) => commandAdapter([process.execPath, '-e', code]);

describe('commandAdapter', () => {
  test('プロンプトを標準入力へ渡し、標準出力を返す（作業ディレクトリは cwd）', async () => {
    const echo = node('process.stdin.pipe(process.stdout)');
    assert.equal(await echo.run('こんにちは', ctx), 'こんにちは');
    const pwd = node('process.stdout.write(process.cwd())');
    assert.equal(await pwd.run('', { ...ctx, cwd: '/tmp' }), (await import('node:fs')).realpathSync('/tmp'));
  });

  test('終了コードが 0 でなければ、標準エラーの末尾つきで失敗する（成功には見せない）', async () => {
    await assert.rejects(
      node('console.error("認証がありません"); process.exit(3)').run('x', ctx),
      /終了コード 3.*認証がありません/s,
    );
  });

  test('時間切れ・起動の失敗も、失敗として返す', async () => {
    await assert.rejects(node('setTimeout(() => {}, 60000)').run('x', { ...ctx, timeoutMs: 200 }), /時間切れ/);
    await assert.rejects(commandAdapter(['rikai-eval-no-such-command']).run('x', ctx), /起動できません/);
  });
});

describe('parseCommand・既定のコマンド', () => {
  test('空白で分ける／JSON の配列も読める／空・不正は断る', () => {
    assert.deepEqual(parseCommand('node my-adapter.js --fast'), ['node', 'my-adapter.js', '--fast']);
    assert.deepEqual(parseCommand('["node", "a b.js"]'), ['node', 'a b.js']);
    assert.throws(() => parseCommand('   '), /空/);
    assert.throws(() => parseCommand('[1]'), /文字列の配列/);
  });

  test('既定は、ツールなし・セッションを残さない・利用者のスキルを使わない `claude -p`', () => {
    const c = [...DEFAULT_COMMAND];
    assert.deepEqual(c.slice(0, 2), ['claude', '-p']);
    assert.equal(c[c.indexOf('--tools') + 1], '');
    for (const f of ['--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config'])
      assert.ok(c.includes(f), f);
  });
});
