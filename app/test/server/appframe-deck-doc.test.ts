// スライド表示（F73）の枠の文書：`frameDocument(…, { page: true, deck: true })` と、経路 `/appframe/…/page?deck=1`。
// **`deck` のない文書・応答は、1 バイトも変わらない**（凍結ハッシュのテスト `page-bridge-freeze.test.ts` と、ここ：クエリがちょうど `1` のときだけ deck）。
// 土台の CSS（`SLIDE_BASE_CSS`）は、外へ読みに行かない（N1）・`!important` は、スライドの幾何だけ。実際の見え方は、実際の Chrome の e2e（`e2e/slides.spec.ts`）。
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'vitest';
import { type AppType, createApp } from '../../src/server/app';
import { frameDocument } from '../../src/server/appframe-bridge';
import { PAGE_BRIDGE_SOURCE, pageBridgeSource } from '../../src/server/appframe-page-bridge';
import { SLIDE_BASE_CSS } from '../../src/shared/slide-stage';
import { makeTopic, type Project, removeProject, tempProject } from './helpers';
import { PUBLIC_DIR } from './http-helpers';

const PORT = 4323;
const TOKEN = 'd'.repeat(48);
const HOST = `127.0.0.1:${PORT}`;

let p: Project;
let app: AppType;
beforeEach(() => {
  p = tempProject();
  app = createApp({ store: p.store, token: TOKEN, port: PORT, publicDir: PUBLIC_DIR, actions: p.actions });
});
afterEach(() => removeProject(p));

const get = async (pth: string): Promise<Response> =>
  Promise.resolve(app.request(`http://127.0.0.1:${PORT}${pth}`, { headers: { Host: HOST, 'x-rikai-token': TOKEN } }));

const FOLLOW = '<style>body{color:var(--color-ink)}</style><section class="slide"><h1>一</h1></section>';
const PLAIN = '<section class="slide"><h1>一</h1></section>';

test('frameDocument：deck でない文書は、これまでと同じ（`deck` なし・`deck: false`・page でない deck）', () => {
  for (const content of [FOLLOW, PLAIN]) {
    for (const mode of ['light', 'dark', null] as const) {
      const legacy = frameDocument(content, mode, { page: true });
      assert.equal(frameDocument(content, mode, { page: true, deck: false }), legacy);
      assert.equal(frameDocument(content, mode, { page: true, deck: undefined }), legacy);
      // html-app の枠（page なし）に deck は、効かない
      assert.equal(frameDocument(content, mode, { deck: true }), frameDocument(content, mode));
      assert.ok(!legacy.includes('data-rk-deck'));
      assert.ok(!legacy.includes(SLIDE_BASE_CSS));
      assert.ok(legacy.includes(PAGE_BRIDGE_SOURCE));
    }
  }
});

test('frameDocument（deck）：`<html data-rk-deck>`（配色の対応があれば `data-follow`・`data-theme` と同居）・土台の CSS・スライドの橋・中身は最後。橋より前に CSS', () => {
  const plain = frameDocument(PLAIN, 'dark', { page: true, deck: true });
  assert.ok(plain.startsWith('<!doctype html>\n<html data-rk-deck>\n<meta charset="utf-8">\n<style>'));
  assert.ok(plain.endsWith(`\n${PLAIN}`));
  const follow = frameDocument(FOLLOW, 'dark', { page: true, deck: true });
  assert.ok(follow.startsWith('<!doctype html>\n<html data-follow data-rk-deck data-theme="dark">\n'));
  assert.ok(follow.endsWith(`\n${FOLLOW}`));
  for (const doc of [plain, follow]) {
    assert.ok(doc.includes(`<style>${SLIDE_BASE_CSS}</style>`));
    assert.ok(doc.includes(`<script>${pageBridgeSource(true)}</script>`));
    assert.ok(
      !doc.includes(`<script>${PAGE_BRIDGE_SOURCE}</script>`),
      '通常の橋は、入れない（deck の橋が、置き換わる）',
    );
    assert.ok(doc.indexOf(SLIDE_BASE_CSS) < doc.indexOf(pageBridgeSource(true)), 'CSS は、橋の前');
    assert.ok(
      doc.indexOf(pageBridgeSource(true)) < doc.lastIndexOf(doc.endsWith(PLAIN) ? PLAIN : FOLLOW),
      '橋は、中身の前',
    );
  }
  // 枠が足す `<style>` は、土台（と、配色の対応があるときの `BASE_STYLE`）だけ。動きの CSS は、ない
  assert.equal(plain.split('<style>').length - 1, 1);
  assert.equal(follow.split('<style>').length - 1, 3); // `BASE_STYLE` ＋ 土台 ＋ AI の中身の `<style>`
  for (const doc of [plain, follow]) {
    assert.ok(!doc.includes('@keyframes'));
    assert.ok(!doc.includes('rk-fade-up'));
  }
});

test('土台の CSS：外へ読みに行かない（`@import`・`url(`・`http`・`expression`）・`!important` は、スライドの幾何だけ・`transform` に付けない（AI の見た目を取り上げない）', () => {
  for (const bad of ['@import', 'url(', 'http', 'expression', 'javascript:'])
    assert.ok(!SLIDE_BASE_CSS.includes(bad), bad);
  const props = new Set<string>();
  for (const m of SLIDE_BASE_CSS.matchAll(/([a-z-]+):[^;{}]*!important/g)) props.add(m[1] as string);
  assert.deepEqual(
    [...props].sort(),
    [
      'aspect-ratio',
      'box-sizing',
      'display',
      'height',
      'left',
      'margin',
      'max-height',
      'max-width',
      'overflow',
      'padding',
      'position',
      'top',
      'width',
    ].sort(),
  );
  assert.ok(!/transform[^;]*!important/.test(SLIDE_BASE_CSS));
  // 現在でないスライドを隠し、現在の 1 枚を 1920×1080 に固定する
  assert.match(SLIDE_BASE_CSS, /section\.slide:not\(\[data-rk-cur\]\)\{display:none!important\}/);
  assert.match(SLIDE_BASE_CSS, /section\.slide\[data-rk-cur\]\{[^}]*width:1920px!important;height:1080px!important/);
  assert.match(SLIDE_BASE_CSS, /aside\.notes\{display:none!important\}/);
});

test('/appframe/…/page：`deck=1` のときだけ、スライドの橋と土台の CSS。`deck=1` のない応答は、deck と無関係のクエリがあっても、同じ（クエリは、ちょうど `1` が 1 つのときだけ）', async () => {
  p.store.newTopic('pg', '図解', '試験', `<!doctype html><html><body>${FOLLOW}</body></html>`, 'html');
  const plain = await (await get('/appframe/pg/root/1/page?mode=light')).text();
  assert.ok(!plain.includes('data-rk-deck'));
  for (const q of ['deck=0', 'deck=true', 'deck=1&deck=1', 'deck=', 'deck=%31x', 'deck=1%20', 'Deck=1', 'deck[]=1']) {
    assert.equal(await (await get(`/appframe/pg/root/1/page?mode=light&${q}`)).text(), plain, q);
  }
  assert.equal(
    await (await get('/appframe/pg/root/1/page')).text(),
    frameDocument(`<!doctype html><html><body>${FOLLOW}</body></html>`, null, { page: true }),
  );
  const deck = await get('/appframe/pg/root/1/page?mode=light&deck=1');
  assert.equal(deck.status, 200);
  const body = await deck.text();
  assert.ok(body.includes('data-rk-deck'));
  assert.ok(body.includes(SLIDE_BASE_CSS));
  assert.equal(
    deck.headers.get('content-security-policy'),
    (await get('/appframe/pg/root/1/page?mode=light')).headers.get('content-security-policy'),
  );
  assert.match(String(deck.headers.get('content-security-policy')), /^sandbox allow-scripts; /);
  assert.ok(!String(deck.headers.get('content-security-policy')).includes('allow-same-origin'));
});

test('/appframe/…/<n>（html-app の枠）・Markdown のページの `/page`：`deck=1` を付けても、これまでどおり（deck の橋は、入らない）', async () => {
  makeTopic(p, 'apps', '# 題\n\n```html-app\n<b>1</b>\n```\n');
  const a = await get('/appframe/apps/root/1/0?mode=light');
  const b = await get('/appframe/apps/root/1/0?mode=light&deck=1');
  assert.equal(a.status, 200);
  assert.equal(await b.text(), await a.text());
  assert.equal((await get('/appframe/apps/root/1/page?deck=1')).status, 404);
});
