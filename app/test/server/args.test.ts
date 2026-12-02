// CLI の引数の解釈（cli/args.ts）：値を取るオプションと、取らないオプション（--help・--version・-h・-v・--no-open）の区別。
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { parseArgs, pollTimeoutSec } from '../../src/cli/args';
import { WAIT_TIMEOUT_SEC } from '../../src/server/agent';
import { httpError } from './helpers';

test('--help・-h・--version・-v は、値を取らない（次の引数を、飲み込まない）', () => {
  assert.deepEqual(parseArgs(['--help', 'poll']), { pos: ['poll'], flags: { help: true } });
  assert.deepEqual(parseArgs(['poll', '-h']), { pos: ['poll'], flags: { help: true } });
  assert.deepEqual(parseArgs(['-v', 'x']), { pos: ['x'], flags: { version: true } });
  assert.deepEqual(parseArgs(['--version', 'x']), { pos: ['x'], flags: { version: true } });
  assert.deepEqual(parseArgs(['open', 'demo', '--no-open', 'x']), {
    pos: ['open', 'demo', 'x'],
    flags: { 'no-open': true },
  });
});

test('値を取るオプションは、次の引数を値にする（-v・-h のような値も、そのまま値）', () => {
  assert.deepEqual(parseArgs(['new', 'demo', '--title', '-v', '--source', '-h']), {
    pos: ['new', 'demo'],
    flags: { title: '-v', source: '-h' },
  });
  assert.deepEqual(parseArgs(['poll', 'demo', '--timeout', '5', '--root', '/x']), {
    pos: ['poll', 'demo'],
    flags: { timeout: '5', root: '/x' },
  });
});

test('値を取るオプションの直後が、別のオプション（--名前）なら、値として飲み込まない（値なし）。- 1 つの値は、そのまま値', () => {
  assert.deepEqual(parseArgs(['new', 'h', '--title', '--html']), {
    pos: ['new', 'h'],
    flags: { title: undefined, html: true },
  });
  assert.deepEqual(parseArgs(['poll', 'demo', '--timeout', '--root', '/x']), {
    pos: ['poll', 'demo'],
    flags: { timeout: undefined, root: '/x' },
  });
  assert.deepEqual(parseArgs(['poll', 'demo', '--timeout', '-5']), { pos: ['poll', 'demo'], flags: { timeout: '-5' } });
  assert.deepEqual(parseArgs(['poll', 'demo', '--timeout']), { pos: ['poll', 'demo'], flags: { timeout: undefined } });
});

test('poll の --timeout：正の数を使う。0・数でない値・値なしは、既定（12 時間）に戻す。負の値は、400', () => {
  assert.equal(pollTimeoutSec({ timeout: '5' }), 5);
  assert.equal(pollTimeoutSec({ timeout: '0.5' }), 0.5);
  for (const lenient of ['0', 'abc', '', undefined])
    assert.equal(pollTimeoutSec({ timeout: lenient }), WAIT_TIMEOUT_SEC, `${lenient}`);
  assert.equal(pollTimeoutSec({}), WAIT_TIMEOUT_SEC);
  for (const negative of ['-5', '-0.1', '-Infinity'])
    assert.throws(() => pollTimeoutSec({ timeout: negative }), httpError(400, /負の値は指定できません/), negative);
});
