// 配布物（skills/rikai/ に、コミットしたバンドル）が、ソースから、いま作り直したものと同じであること（SPEC §8 の判断：docs/decisions/0008-distribute-built-artifacts.md。成果物が古くなっていない）
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'vitest';
import { bundle, skillDir } from '../scripts/build';

const appDir = path.resolve(skillDir, '..', '..', 'app');

/** ディレクトリの中の、全ファイル（相対パス → 中身のバイト列）。比べるための写し。画面の配布物には、.woff2 のバイナリがある：文字列に復号すると、異なる不正なバイト列が同じ置換文字になり、差を見逃す */
function snapshot(dir: string, base = dir, out = new Map<string, Buffer>()): Map<string, Buffer> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) snapshot(p, base, out);
    else out.set(path.relative(base, p), fs.readFileSync(p));
  }
  return out;
}

test('snapshot は、バイナリを、バイトのまま比べる（異なる不正な UTF-8 のバイト列が、同じ置換文字に復号されて、同じとみなされない）', () => {
  const make = (bytes: number[]) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-snapshot-'));
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'assets', 'x.woff2'), Buffer.from(bytes));
    return dir;
  };
  // wOF2 のあとに、不正な UTF-8（0xff・0xfe と 0xfd・0xfc）。文字列に復号すると、どちらも同じ U+FFFD の並びになる
  const dirs = [
    make([0x77, 0x4f, 0x46, 0x32, 0xff, 0xfe]),
    make([0x77, 0x4f, 0x46, 0x32, 0xfd, 0xfc]),
    make([0x77, 0x4f, 0x46, 0x32, 0xff, 0xfe]),
  ];
  try {
    const [a, b, same] = dirs.map((d) => snapshot(d));
    assert.notDeepEqual(a, b, '異なるバイト列が、同じ写しになった（差を検出できない）');
    assert.deepEqual(a, same, '同じバイト列は、同じ写しになる');
  } finally {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('コミットしたバンドルは、ソースから作り直したものと、同じ（古くなっていない）', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-build-'));
  try {
    await bundle(out);
    for (const f of ['rikai.js', 'rikai-htmlapp-worker.js', 'THIRD-PARTY-LICENSES.txt']) {
      const fresh = fs.readFileSync(path.join(out, f), 'utf8');
      const committed = fs.readFileSync(path.join(skillDir, f), 'utf8');
      assert.equal(committed, fresh, `${f} が、ソースと違う。\`pnpm run build\` で作り直して、コミットする`);
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('配布した rikai.js の --version は、package.json の version と同じ（ビルドで埋め込む。実行時にファイルを読まない：rikai.js だけを、別の場所へ置いても同じ）', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(skillDir, '..', '..', 'package.json'), 'utf8')) as {
    version: string;
  };
  const alone = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-version-'));
  try {
    fs.copyFileSync(path.join(skillDir, 'rikai.js'), path.join(alone, 'rikai.js')); // package.json も public/ も、隣にない
    for (const flag of ['--version', '-v', 'version'])
      assert.equal(
        execFileSync(process.execPath, [path.join(alone, 'rikai.js'), flag], { cwd: alone, encoding: 'utf8' }),
        `rikai ${pkg.version}\n`,
      );
  } finally {
    fs.rmSync(alone, { recursive: true, force: true });
  }
});

test('画面（skills/rikai/public/）にも、同じ version が埋め込まれている（左の一覧の下端の「v…」・上のバーのロゴの title）', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(skillDir, '..', '..', 'package.json'), 'utf8')) as {
    version: string;
  };
  const dir = path.join(skillDir, 'public', 'assets');
  const quoted = new RegExp(`["'\`]${pkg.version.replaceAll('.', '\\.')}["'\`]`); // 圧縮で、引用符が変わる（" ' `）
  const hit = fs
    .readdirSync(dir)
    .some((f) => f.endsWith('.js') && quoted.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.ok(hit, `画面のバンドルに、${pkg.version} がない（\`pnpm run build:web\` で作り直す）`);
});

test('バンドルに入った依存の、ライセンスが添えてある', () => {
  const text = fs.readFileSync(path.join(skillDir, 'THIRD-PARTY-LICENSES.txt'), 'utf8');
  for (const name of ['hono', '@hono/node-server', 'zod', 'marked'])
    assert.match(text, new RegExp(`^## ${name} `, 'm'));
  assert.doesNotMatch(text, /ライセンス：（不明）/);
});

test('コミットした画面（skills/rikai/public/）は、ソースから作り直したものと、同じ（古くなっていない）', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-web-build-'));
  try {
    // vitest の中は NODE_ENV=test（React の開発版が入る）。本番と同じ環境で、別のプロセスで、ビルドする
    const { NODE_ENV: _drop, ...env } = process.env;
    execFileSync(
      process.execPath,
      [path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', out, '--emptyOutDir'],
      {
        cwd: appDir,
        env,
        stdio: 'pipe',
      },
    );
    const fresh = snapshot(out);
    const committed = snapshot(path.join(skillDir, 'public'));
    assert.deepEqual(
      [...committed.keys()].sort(),
      [...fresh.keys()].sort(),
      'ファイルの一覧が違う。`pnpm run build:web` で作り直して、コミットする',
    );
    for (const [file, bytes] of fresh)
      assert.ok(
        committed.get(file)?.equals(bytes),
        `${file} が、ソースと違う。\`pnpm run build:web\` で作り直して、コミットする`,
      );
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}, 60_000);

test('画面にバンドルした依存の、ライセンスが添えてある', () => {
  const text = fs.readFileSync(path.join(skillDir, 'public', 'THIRD-PARTY-LICENSES.txt'), 'utf8');
  for (const name of ['react', 'react-dom', 'mermaid', 'dompurify', 'marked', '@tanstack/query-core', 'zustand'])
    assert.match(text, new RegExp(`^### ${name} `, 'm'));
  assert.doesNotMatch(text, /ライセンス：（不明）/);
});

test('画面のライセンス：同じ名前の別の版も、版ごとに載る（marked が 2 つの版で入っている）', () => {
  const text = fs.readFileSync(path.join(skillDir, 'public', 'THIRD-PARTY-LICENSES.txt'), 'utf8');
  const marked = [...text.matchAll(/^### marked (\S+)$/gm)].map((m) => m[1]);
  assert.ok(marked.length >= 2, `marked の版が 1 つしかない: ${marked.join(', ')}`);
  assert.equal(new Set(marked).size, marked.length);
});
