// 完全な HTML のページを、隔離して配る経路（`/appframe/<トピック>/<ページ>/<版>/page`）：html-app の枠と同じ防御（CSP・Host・Origin・合言葉）・
// 種類と版の食い違いは 404・巨大なファイルは 413・資料の中の細工（`</body>` のあとの script・CSP の meta・base）が、応答の CSP と、橋の位置を、変えない。資料は、作り物。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'vitest';
import { type AppType, createApp } from '../../src/server/app';
import { frameDocument } from '../../src/server/appframe-bridge';
import { PAGE_BRIDGE_SOURCE } from '../../src/server/appframe-page-bridge';
import { MAX_HEIGHT } from '../../src/shared/htmlapp-resize';
import { PAGE_HTML_MAX, PAGE_MAX_HEIGHT } from '../../src/shared/htmlpage-bridge';
import { makeTopic, type Project, removeProject, tempProject } from './helpers';
import { PUBLIC_DIR } from './http-helpers';

const PORT = 4322;
const TOKEN = 'b'.repeat(48);
const HOST = `127.0.0.1:${PORT}`;

let p: Project;
let app: AppType;
beforeEach(() => {
  p = tempProject();
  app = createApp({ store: p.store, token: TOKEN, port: PORT, publicDir: PUBLIC_DIR, actions: p.actions });
});
afterEach(() => removeProject(p));

const call = (pth: string, headers: Record<string, string> = {}): Promise<Response> =>
  Promise.resolve(app.request(`http://127.0.0.1:${PORT}${pth}`, { headers: { Host: HOST, ...headers } }));
const authed = (extra: Record<string, string> = {}) => ({ 'x-rikai-token': TOKEN, ...extra });

const PAGE =
  '<!doctype html><html><head><title>図解</title></head><body><h1 id="top">題</h1><p>本文です。</p></body></html>';
const html = () => p.store.newTopic('pg', '図解', '試験', PAGE, 'html');

test('/appframe/…/page：橋が、資料より前に入る。html-app の枠と、同じ CSP・同じヘッダー。橋の高さの上限だけが違う', async () => {
  html();
  makeTopic(p, 'apps', '# 題\n\n```html-app\n<b>1</b>\n```\n');
  const r = await call('/appframe/pg/root/1/page', authed());
  assert.equal(r.status, 200);
  const app0 = await call('/appframe/apps/root/1/0', authed());
  assert.equal(app0.status, 200);
  // 防御は、html-app の枠と、1 文字も違わない
  for (const h of [
    'content-security-policy',
    'x-dns-prefetch-control',
    'referrer-policy',
    'x-content-type-options',
    'cache-control',
  ]) {
    assert.equal(r.headers.get(h), app0.headers.get(h), h);
  }
  assert.match(String(r.headers.get('content-security-policy')), /^sandbox allow-scripts; default-src 'none'; /);
  assert.match(
    String(r.headers.get('content-security-policy')),
    /connect-src 'none'; frame-src 'none'; .*frame-ancestors 'self'$/,
  );
  assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = await r.text();
  assert.ok(body.startsWith('<!doctype html>\n<meta charset="utf-8">\n<script>'), body.slice(0, 80));
  assert.ok(body.endsWith(`</script>\n${PAGE}`), '資料は、そのまま、最後');
  assert.ok(body.includes(`MAXH=${PAGE_MAX_HEIGHT}`), 'ページの橋：高さの上限は 30000');
  assert.ok(!body.includes(`MAXH=${MAX_HEIGHT}`));
  assert.ok((await app0.text()).includes(`MAXH=${MAX_HEIGHT}`), 'html-app の枠は、2400 のまま');
});

test('/appframe/…/page：合言葉・Host・Origin の検査は、html-app の枠と同じ（403）', async () => {
  html();
  assert.equal((await call('/appframe/pg/root/1/page')).status, 403, '合言葉なし');
  assert.equal((await call('/appframe/pg/root/1/page', { 'x-rikai-token': 'c'.repeat(48) })).status, 403, '別の合言葉');
  assert.equal((await call('/appframe/pg/root/1/page', authed({ Host: 'evil.example' }))).status, 403);
  assert.equal((await call('/appframe/pg/root/1/page', authed({ Origin: 'http://evil.example' }))).status, 403);
  assert.equal(
    (await call('/appframe/pg/root/1/page', { Cookie: `rikai_t_${PORT}=${TOKEN}` })).status,
    200,
    'Cookie の合言葉',
  );
  assert.equal((await call('/appframe/pg/root/1/page?mode=dark', authed())).status, 200);
});

test('/appframe/…/page：種類・版・ページの食い違いは 404。HTML のページの /n も 404（種類が違うものを、別の経路で配らない）', async () => {
  html();
  makeTopic(p, 'plain');
  p.agent.cmdApply('pg', { pages: [{ id: 'notes', title: 'メモ', markdown: '# メモ\n' }] });
  const status = async (pth: string) => (await call(pth, authed())).status;
  assert.equal(await status('/appframe/plain/root/1/page'), 404, 'Markdown のページに /page');
  assert.equal(await status('/appframe/pg/notes/1/page'), 404, 'Markdown の子ページに /page');
  assert.equal(await status('/appframe/pg/root/1/0'), 404, 'HTML のページに /0');
  assert.equal(await status('/appframe/pg/root/2/page'), 404, '存在しない版');
  assert.equal(await status('/appframe/pg/root/0/page'), 404);
  assert.equal(await status('/appframe/pg/nothing/1/page'), 404, '存在しないページ');
  assert.equal(await status('/appframe/pg/__proto__/1/page'), 404);
  assert.equal(await status('/appframe/pg/constructor/1/page'), 404);
  assert.equal(await status('/appframe/pg/%E0%A4%A/1/page'), 404, '読めない符号');
  assert.equal(await status('/appframe/pg/root/1/pages'), 404);
  assert.equal(await status('/appframe/pg/root/1/page/x'), 404);
  assert.equal(await status('/appframe/pg/root/1/PAGE'), 404);
  assert.equal(await status('/appframe/nope/root/1/page'), 404, '存在しないトピック');
  // 新しい版は配る
  p.agent.cmdApply('pg', { revisions: [{ page: 'root', html: '<p>v2</p>' }] });
  assert.ok((await (await call('/appframe/pg/root/2/page', authed())).text()).endsWith('<p>v2</p>'));
  assert.ok((await (await call('/appframe/pg/root/1/page', authed())).text()).endsWith(PAGE), '古い版も、そのまま');
});

test('/appframe/…/page：上限（PAGE_HTML_MAX）を超えるファイルは配らない（413）。ちょうどは配る。ファイルがなければ 404', async () => {
  html();
  const file = path.join(p.dir, '.rikai', 'pg', 'pages', 'root', 'v1.html');
  fs.writeFileSync(file, 'a'.repeat(PAGE_HTML_MAX));
  assert.equal((await call('/appframe/pg/root/1/page', authed())).status, 200);
  fs.writeFileSync(file, 'a'.repeat(PAGE_HTML_MAX + 1));
  assert.equal((await call('/appframe/pg/root/1/page', authed())).status, 413);
  fs.rmSync(file);
  assert.equal((await call('/appframe/pg/root/1/page', authed())).status, 404);
});

test('/appframe/…/page：資料が何を書いても、応答の CSP は同じ。橋は、資料より前（後ろの script・CSP の meta・base・doctype の重複）', async () => {
  const hostile = [
    '<!doctype html><html lang="ja"><head>',
    '<meta http-equiv="Content-Security-Policy" content="default-src *; script-src *; connect-src *">',
    '<base href="https://evil.example/">',
    '<meta http-equiv="refresh" content="0;url=https://evil.example/">',
    '</head><body><p>本文</p></body></html>',
    '<script>fetch("https://evil.example/")</script>',
    '<script>/* </body> のあと */</script>',
  ].join('\n');
  p.store.newTopic('evil', '細工', '', hostile, 'html');
  html();
  const csp = String((await call('/appframe/pg/root/1/page', authed())).headers.get('content-security-policy'));
  const r = await call('/appframe/evil/root/1/page', authed());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-security-policy'), csp, '細工した資料でも、CSP のヘッダーは同じ');
  const body = await r.text();
  assert.ok(
    body.endsWith(`</script>\n${hostile}`),
    '資料は、一切、書き換えない・取り除かない（隔離は、ヘッダーが守る）',
  );
  assert.ok(body.indexOf('<script>') < body.indexOf('evil.example'), '橋は、資料より前');
  assert.equal(
    body.indexOf('<script>'),
    '<!doctype html>\n<meta charset="utf-8">\n'.length,
    '橋が、先頭（文書の最初のタグの次）',
  );
});

/** html-app の枠の橋の、`update()` のうち、ページだけが違う所（循環の検出と、止め方） */
const LEGACY_UPDATE = `var driven=innerHeight!==seenH;
seenH=innerHeight;
if(m===last)return;
if(frozen){
if(m>last&&m-innerHeight===frozenExcess)return;
frozen=false;root.style.overflowY='';echo=0;lastExcess=-1;
}
if(m>last){
excess=m-innerHeight;
echo=driven&&excess>0&&excess===lastExcess?echo+1:0;
lastExcess=excess;
}else echo=0;
if(echo>=ECHO){frozen=true;frozenExcess=excess;root.style.overflowY=excess<=SLACK&&m<=MAXH?'hidden':'auto';send(m,now);return;}`;

test('frameDocument：page は、橋の高さの上限と、下の余白の測り（tail）・`100vh` の循環の止め方（pin・scroll）だけを変える（html-app の枠と、橋の残りは同じ）。page なしは、従来と同じ文書', () => {
  const content = '<p>x</p>';
  const legacy = frameDocument(content, null);
  assert.equal(frameDocument(content, null, {}), legacy);
  assert.equal(frameDocument(content, null, { page: false }), legacy);
  assert.ok(!legacy.includes('function tail('), 'html-app の枠の橋には、tail がない');
  const page = frameDocument(content, null, { page: true });
  assert.notEqual(page, legacy);
  // ページ用の差を戻すと、従来の文書と一致する（違いは、上限・tail の関数・測りの式だけ）
  const undo = (doc: string): string =>
    doc
      .replace(`\n<script>${PAGE_BRIDGE_SOURCE}</script>`, '')
      .replace(`MAXH=${PAGE_MAX_HEIGHT}`, `MAXH=${MAX_HEIGHT}`)
      .replace(/function tail\(b\)\{[\s\S]*?\nreturn m;\n\}\n/, '')
      .replace('+tail(b)', '+(parseFloat(getComputedStyle(b).marginBottom)||0)')
      // `100vh` の循環の止め方（`pin`・`scroll`）：ページだけ（html-app の枠は、従来の止め方）
      .replace(',pinned=false,pm=0,GROW=0.9;', ';')
      .replace(/var driven=innerHeight!==seenH,dI=[\s\S]*?\nif\(m===last\)return;/, LEGACY_UPDATE)
      .replace(/if\(d\.type==='scroll'\)\{[^\n]*\n/, '');
  assert.equal(undo(page), legacy, '違うのは、高さの上限・tail・測りの式・100vh の循環の止め方（pin・scroll）だけ');
  // 外観に対応を示す中身でも、同じ
  const follows = '<p style="color:var(--color-ink)">x</p>';
  assert.equal(undo(frameDocument(follows, 'dark', { page: true })), frameDocument(follows, 'dark'));
});

test('/api/page：HTML のページは { kind: "html", html }・Markdown のページは従来どおり { markdown }（キーが増えない）', async () => {
  html();
  makeTopic(p, 'plain', '# 題\n');
  const h = (await (await call('/api/page/pg/root/1', authed())).json()) as Record<string, unknown>;
  assert.deepEqual(h, { kind: 'html', html: PAGE });
  const m = (await (await call('/api/page/plain/root/1', authed())).json()) as Record<string, unknown>;
  assert.deepEqual(m, { markdown: '# 題\n' });
  assert.equal((await call('/api/page/pg/root/2', authed())).status, 404);
  // トピックの状態：ページの種類が、そのまま届く（画面が、枠で出すかを決める）
  const topic = (await (await call('/api/topic/pg', authed())).json()) as {
    meta: { pages: Record<string, { kind?: string }> };
  };
  assert.equal(topic.meta.pages.root?.kind, 'html');
  const plain = (await (await call('/api/topic/plain', authed())).json()) as {
    meta: { pages: Record<string, { kind?: string }> };
  };
  assert.equal('kind' in (plain.meta.pages.root ?? {}), false);
});
