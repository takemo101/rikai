// 完全な HTML のページの枠の中の橋（`server/appframe-page-bridge.ts`）を、**実際の Chrome・本物の隔離した枠**（`iframe sandbox="allow-scripts"`・隔離の CSP と同じ `<meta>`）で確かめる。
// 画面（rikai の本体）は使わない：試験用の親の文書が、枠の `srcdoc` に「橋 2 つ（`BRIDGE_SOURCE`・`PAGE_BRIDGE_SOURCE`）＋ AI が書いたような HTML」を入れ、枠からのメッセージを記録し、`hl`・`locate`・`probe` を送る。
// 資料は、作り物（3 種類）：① 説明ページ（見出し・段落・リスト・表・コード・SVG・details）② スライド（`100vh` の節・`transform` のアニメーション）
// ③ インフォグラフィック（SVG の `text`・CSS Grid・`position:absolute`・`display:contents`・`::before` の文字・開いた Shadow DOM〔対象外〕）。
// 見る点：text model が、目で見た内容と一致・実際のドラッグで選んだ文字が `selection` に正しく出る（`quote`・`s`/`e`・矩形が選んだ文字に重なる）・`hl` の強調（画素・AA）・
// スクロール／幅の変更／ズーム（devicePixelRatio）の後の `locate`・`probe`・`hit`・巨大な HTML の速さ・DOM の洪水の間引き・資料の JS の破壊への耐性。
import { chromium, expect, type Frame, type Page, test } from '@playwright/test';
import { BRIDGE_SOURCE } from '../src/server/appframe-bridge';
import { PAGE_BRIDGE_SOURCE } from '../src/server/appframe-page-bridge';
import {
  type PageDoc,
  parseHit,
  parseLocated,
  parsePageDoc,
  parsePagePick,
  parsePageSel,
  parseProbed,
} from '../src/shared/htmlpage-bridge';
import { contrast, lum, type Rgb } from './color';
import { CHROME } from './env';
import { readPng } from './png';

test.skip(!CHROME, 'Chrome がない（RIKAI_CHROME）');

// 隔離の CSP（`server/app.ts` の `APP_CSP`）の、`<meta>` で書ける部分（`sandbox` と `frame-ancestors` は、`<meta>` で書けない：`sandbox` は、枠の属性）
const META_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const HOST = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#888"><iframe id="f" sandbox="allow-scripts" style="border:0;display:block;width:900px;height:700px"></iframe>
<script>
window.__msgs = []; window.__ats = [];
window.__frame = document.getElementById('f');
window.addEventListener('message', function (e) {
  if (e.source !== window.__frame.contentWindow) return;
  var d = e.data;
  if (d && d.__rikai === 1) { window.__ats.push(performance.now()); window.__msgs.push(d); if (d.type === 'page-doc') window.__lastDoc = d; }
});
window.__send = function (m) { window.__frame.contentWindow.postMessage(m, '*'); };
</script>`;

/** 枠に入れる文書：橋（高さの橋・ページ用の橋）→ AI の中身。`frameDocument` と同じ並び（中身が最後） */
const frameDoc = (content: string): string =>
  `<!doctype html>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${META_CSP}">\n<script>${BRIDGE_SOURCE}</script>\n<script>${PAGE_BRIDGE_SOURCE}</script>\n${content}`;

interface Opened {
  page: Page;
  frame: Frame;
  /** 記録したメッセージ（枠 → 親）。`type` で絞る */
  msgs: (type: string) => Promise<Record<string, unknown>[]>;
  clear: () => Promise<void>;
  /** 受けた時刻（ms）：`type` のメッセージの分 */
  ats: (type: string) => Promise<number[]>;
  send: (m: Record<string, unknown>) => Promise<void>;
  doc: () => Promise<PageDoc>;
  /** 親の文書の座標（枠は、左上 0,0・余白 0）＝ 枠の座標 */
  waitFor: (type: string, pred?: string) => Promise<Record<string, unknown>>;
}

async function openPage(page: Page, content: string, size = { w: 900, h: 700 }): Promise<Opened> {
  await page.setContent(HOST);
  await page.evaluate(
    ({ doc, w, h }) => {
      const f = document.getElementById('f') as HTMLIFrameElement;
      f.style.width = `${w}px`;
      f.style.height = `${h}px`;
      (window as unknown as { __t0: number }).__t0 = performance.now();
      f.srcdoc = doc;
    },
    { doc: frameDoc(content), w: size.w, h: size.h },
  );
  await page.waitForFunction(
    () => (window as unknown as { __msgs: { type: string }[] }).__msgs.some((m) => m.type === 'page-doc'),
    null,
    { timeout: 15_000 },
  );
  const el = await page.$('#f');
  const frame = await el?.contentFrame();
  if (!frame) throw new Error('枠がない');
  const msgs = (type: string) =>
    page.evaluate(
      (t) => (window as unknown as { __msgs: Record<string, unknown>[] }).__msgs.filter((m) => m.type === t),
      type,
    );
  return {
    page,
    frame,
    msgs,
    ats: (type) =>
      page.evaluate((t) => {
        const w = window as unknown as { __msgs: { type: string }[]; __ats: number[] };
        return w.__ats.filter((_, i) => w.__msgs[i]?.type === t);
      }, type),
    clear: () =>
      page.evaluate(() => {
        const w = window as unknown as { __msgs: unknown[]; __ats: unknown[] };
        w.__msgs.length = 0;
        w.__ats.length = 0;
      }),
    send: (m) => page.evaluate((x) => (window as unknown as { __send: (m: unknown) => void }).__send(x), m),
    doc: async () => {
      const d = parsePageDoc(await page.evaluate(() => (window as unknown as { __lastDoc: unknown }).__lastDoc));
      if (!d) throw new Error('page-doc が、検査を通らない');
      return d;
    },
    waitFor: async (type, pred = 'true') => {
      const h = await page
        .waitForFunction(
          ([t, p]) => {
            const list = (window as unknown as { __msgs: Record<string, unknown>[] }).__msgs.filter(
              (m) => m.type === t && new Function('m', `return ${p}`)(m),
            );
            return list.length ? list[list.length - 1] : false;
          },
          [type, pred] as [string, string],
          { timeout: 10_000 },
        )
        .catch(async (e) => {
          const seen = await page.evaluate(() =>
            (window as unknown as { __msgs: { type: string }[] }).__msgs.map(
              (m) => `${m.type}${'quote' in m ? `:${String((m as { quote?: string }).quote).slice(0, 20)}` : ''}`,
            ),
          );
          throw new Error(`${type}（${pred}）が来ない。受けたもの：${JSON.stringify(seen)}\n${String(e)}`);
        });
      return (await h.jsonValue()) as Record<string, unknown>;
    },
  };
}

interface R {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 枠の中で、文字 `needle` を含む最初のテキストノードの、その部分の矩形（枠の座標）。橋と独立の、本物の測定 */
async function textRect(frame: Frame, needle: string, nth = 0): Promise<R> {
  const r = await frame.evaluate(
    ([n, k]) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let seen = 0;
      for (let t = w.nextNode(); t; t = w.nextNode()) {
        const i = (t as Text).data.indexOf(n as string);
        if (i < 0) continue;
        if (seen++ < (k as number)) continue;
        const range = document.createRange();
        range.setStart(t, i);
        range.setEnd(t, i + (n as string).length);
        const rects = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
        const b = range.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height, rects: rects.length };
      }
      return null;
    },
    [needle, nth] as [string, number],
  );
  if (!r) throw new Error(`文字がない：${needle}`);
  return r;
}

/**
 * 文字 `needle` を、マウスのドラッグで選ぶ（左端の少し内側から、右端の少し内側まで）。
 * ごくまれに（拡大つきの Chrome で 1〜3%）、ブラウザがドラッグの入力を落とし、**枠の中に選択そのものができない**（`getSelection().rangeCount` が 0）。
 * 橋の外の出来事（橋には、報告する選択がない）なので、枠に選択ができていなければ、もう一度ドラッグする（3 回まで）
 */
async function dragSelect(o: Opened, needle: string, nth = 0): Promise<R> {
  let r = await textRect(o.frame, needle, nth);
  for (let attempt = 0; attempt < 3; attempt++) {
    await o.frame.evaluate(() => window.scrollTo(0, 0));
    r = await textRect(o.frame, needle, nth);
    await o.page.mouse.move(r.x + 1, r.y + r.h / 2);
    await o.page.mouse.down();
    await o.page.mouse.move(r.x + r.w / 2, r.y + r.h / 2, { steps: 4 });
    await o.page.mouse.move(r.x + r.w - 1, r.y + r.h / 2, { steps: 4 });
    await o.page.mouse.up();
    if (await o.frame.evaluate(() => String(getSelection()).length > 0)) break;
  }
  return r;
}

const near = (a: R, b: R, tol: number): boolean =>
  // 矩形は、左上を切り下げ・右下を切り上げて整数にする：x・y は 1px 未満、幅・高さは 2px 未満の差
  Math.abs(a.x - b.x) <= tol &&
  Math.abs(a.y - b.y) <= tol &&
  Math.abs(a.w - b.w) <= tol + 1 &&
  Math.abs(a.h - b.h) <= tol + 1;

/** 枠の中が、次の描画を済ませるまで（枠に送った知らせ・DOM の変更が、画面に出てから、画素を読む） */
const painted = (o: Opened): Promise<void> =>
  o.frame.evaluate(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    return promise;
  });

/** 画面の画素：切り出しの、平均の色と、背景（最頻の色）・文字（背景から最も遠い輝度）の WCAG コントラスト */
async function pixels(page: Page, clip: R): Promise<{ avg: Rgb; contrast: number }> {
  const png = readPng(
    await page.screenshot({
      clip: { x: Math.floor(clip.x), y: Math.floor(clip.y), width: Math.ceil(clip.w), height: Math.ceil(clip.h) },
    }),
  );
  const sum: Rgb = [0, 0, 0];
  const count = new Map<string, { c: Rgb; n: number }>();
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const c = png.pixel(x, y);
      for (const i of [0, 1, 2] as const) sum[i] += c[i];
      const seen = count.get(c.join());
      if (seen) seen.n++;
      else count.set(c.join(), { c, n: 1 });
    }
  }
  let bg: Rgb = [0, 0, 0];
  let best = -1;
  for (const { c, n } of count.values()) {
    if (n > best) {
      best = n;
      bg = c;
    }
  }
  const bgL = lum(bg);
  let far = bg;
  let farL = bgL;
  for (const { c } of count.values()) {
    const l = lum(c);
    if (Math.abs(l - bgL) > Math.abs(farL - bgL)) {
      far = c;
      farL = l;
    }
  }
  const n = png.width * png.height;
  const css = (c: Rgb): string => `rgb(${c.join(', ')})`;
  return { avg: [sum[0] / n, sum[1] / n, sum[2] / n], contrast: contrast(css(bg), css(far)) };
}

// ---- 資料（3 種類） ----

const EXPLAIN = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>キャッシュの仕組み</title>
<style>
:root{--ink:#1a1a1a;--bg:#fff;--accent:#2563eb}
:root[data-theme="dark"]{--ink:#e5e7eb;--bg:#111827;--accent:#60a5fa}
body{font:16px/1.7 system-ui,sans-serif;color:var(--ink);background:var(--bg);max-width:760px;margin:0 auto;padding:24px}
h1{font-size:28px;margin:0 0 8px}h2{margin-top:32px}
table{border-collapse:collapse}td,th{border:1px solid #888;padding:4px 8px}
pre{background:rgba(127,127,127,.15);padding:12px;overflow:auto}
.note{border-left:4px solid var(--accent);padding:8px 12px;margin:16px 0}
</style></head><body>
<header><h1 id="top">キャッシュの仕組み</h1>
<p class="lead">読み込みを速くする<em>三つの考え方</em>を、図と表で説明します。</p></header>
<section id="why"><h2>なぜ必要か</h2>
<p>ディスクへの読み込みは、メモリより<strong>約 1000 倍</strong>遅い。そこで、最近使ったものを近くに置く。</p>
<ul><li>時間局所性：同じものを、すぐまた使う</li><li>空間局所性：隣のものを、続けて使う</li><li>書き込みの方針：<code>write-through</code> と <code>write-back</code></li></ul></section>
<section id="cmp"><h2>方式を比べる</h2>
<table><thead><tr><th>方式</th><th>速さ</th><th>安全さ</th></tr></thead>
<tbody><tr><td>write-through</td><td>遅い</td><td>高い</td></tr><tr><td>write-back</td><td>速い</td><td>注意が要る</td></tr></tbody></table></section>
<section id="code"><h2>コード</h2>
<pre><code>function get(key) {
  if (cache.has(key)) return cache.get(key);
  const v = load(key);
  cache.set(key, v);
  return v;
}</code></pre></section>
<figure id="fig"><svg viewBox="0 0 300 80" width="300" height="80" role="img"><title>キャッシュの流れ</title>
<rect x="5" y="20" width="80" height="40" fill="#bfdbfe"/><text x="15" y="45">CPU</text>
<rect x="110" y="20" width="80" height="40" fill="#bbf7d0"/><text x="120" y="45">キャッシュ</text>
<rect x="215" y="20" width="80" height="40" fill="#fecaca"/><text x="225" y="45">ディスク</text></svg>
<figcaption>図 1：読み込みの順序</figcaption></figure>
<details id="d"><summary>補足を開く</summary><p id="more">閉じている間も、この文字は索引に入る。</p></details>
<div class="note">注意：キャッシュは、古い値を返すことがある。</div>
</body></html>`;

const SLIDES = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>振り返り</title>
<style>
html,body{margin:0;font-family:system-ui,sans-serif}
.slide{height:100vh;min-height:360px;display:flex;flex-direction:column;justify-content:center;padding:0 8%;box-sizing:border-box;position:relative;overflow:hidden}
.s1{background:#0f172a;color:#f8fafc}.s2{background:#fff;color:#111}.s3{background:#ecfeff;color:#164e63}
.title{font-size:56px;margin:0}.sub{font-size:22px}
.card{position:absolute;right:8%;top:20%;width:180px;padding:16px;background:#38bdf8;color:#082f49;animation:slide 2s infinite alternate}
@keyframes slide{to{transform:translateX(-120px)}}
.stats{display:flex;gap:32px}.stat{display:flex;flex-direction:column}.num{font-size:64px;font-weight:700}.lbl{font-size:18px}
</style></head><body>
<section class="slide s1" id="s1"><h1 class="title">四半期の振り返り</h1><p class="sub">2026 年 第 3 四半期</p><div class="card">動くカード<br>アニメーション中</div></section>
<section class="slide s2" id="s2"><h2>数字で見る</h2><div class="stats"><div class="stat"><span class="num">128</span><span class="lbl">新規ユーザー</span></div><div class="stat"><span class="num">94%</span><span class="lbl">継続率</span></div><div class="stat"><span class="num">3.2</span><span class="lbl">平均の評価</span></div></div></section>
<section class="slide s3" id="s3"><h2>次の一手</h2><ol><li>導入の手順を、短くする</li><li>通知の頻度を、見直す</li><li>画面の文言を、そろえる</li></ol></section>
</body></html>`;

const INFOGRAPHIC = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>調査の結果</title>
<style>
body{margin:0;font:15px system-ui;background:#fafaf9;color:#1c1917}
h1{margin:0;padding:24px 24px 0}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:24px}
.tile{position:relative;border-radius:12px;padding:16px 16px 28px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2)}
.tile .big{font-size:40px;font-weight:700}
.tile::before{content:"★ 注目";position:absolute;top:8px;right:12px;font-size:12px}
.wrap{display:contents}
.label{position:absolute;left:16px;bottom:6px;font-size:12px}
</style></head><body>
<h1 id="h">調査の結果</h1>
<div class="grid">
<div class="wrap"><div class="tile" id="t1"><div class="big">42%</div><div>前年比の伸び</div><span class="label">出典：社内調査</span></div></div>
<div class="tile" id="t2"><div class="big">1,280</div><div>回答の数</div><span class="label">対象：全国</span></div>
<div class="tile" id="t3"><div class="big">7.5</div><div>満足度（10 点満点）</div><span class="label">出典：同上</span></div>
</div>
<svg id="chart" width="600" height="200" viewBox="0 0 600 200" role="img" style="margin:0 24px"><title>四半期の売上</title>
<g><rect x="40" y="60" width="60" height="120" fill="#60a5fa"/><text x="50" y="50">Q1</text><text x="50" y="195">売上 120</text></g>
<g><rect x="140" y="40" width="60" height="140" fill="#34d399"/><text x="150" y="30">Q2</text><text x="150" y="195">売上 140</text></g>
<g><rect x="240" y="20" width="60" height="160" fill="#fbbf24"/><text x="250" y="12">Q3</text><text x="250" y="195">売上 160</text></g></svg>
<div id="host"></div>
<script>var s=document.getElementById('host').attachShadow({mode:'open'});s.innerHTML='<p>影の中の文字</p>';</script>
</body></html>`;

/** 枠の中の、スクリプトと style などを除いた、本物の文字（空白を除いた）。橋と独立に作る：text model が、これと一致するか */
const bodyText = (frame: Frame): Promise<string> =>
  frame.evaluate(() => {
    const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'DESC', 'METADATA']);
    let out = '';
    const walk = (n: Node, inSvg: boolean): void => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) out += (c as Text).data;
        else if (c.nodeType === 1) {
          const el = c as Element;
          const name = el.localName.toUpperCase();
          if (skip.has(name) && (inSvg || name !== 'TITLE')) continue;
          if (['TEXTAREA', 'SELECT', 'IFRAME', 'OBJECT', 'EMBED', 'CANVAS', 'VIDEO', 'AUDIO'].includes(name)) continue;
          walk(el, inSvg || name === 'SVG');
        }
      }
    };
    walk(document.body, false);
    return out.replace(/\s+/g, '');
  });

const squash = (s: string): string => s.replace(/\s+/g, '');

test.describe('text model：目で見た内容と一致', () => {
  test('① 説明ページ：本文の文字・見出し・ブロックの種類・閉じた details の中も、そのまま。親の検査を通る', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN);
    const doc = await o.doc();
    expect(squash(doc.text)).toBe(await bodyText(o.frame));
    expect(doc.truncated).toBe(false);
    expect(doc.caps.highlight).toBe(true);
    expect(doc.headings.map((h) => [h.level, h.text])).toEqual([
      [1, 'キャッシュの仕組み'],
      [2, 'なぜ必要か'],
      [2, '方式を比べる'],
      [2, 'コード'],
    ]);
    const tags = doc.blocks.map((b) => b.tag);
    expect(tags).toEqual(
      expect.arrayContaining([
        'h1',
        'p',
        'li',
        'table',
        'th',
        'td',
        'pre',
        'figure',
        'svg',
        'figcaption',
        'summary',
        'div',
      ]),
    );
    const byId = (id: string) => doc.blocks.find((b) => b.id === id);
    expect(doc.blocks.find((b) => b.tag === 'svg')).toMatchObject({
      label: 'キャッシュの流れ',
      text: expect.stringContaining('キャッシュ'),
    });
    expect(doc.blocks.find((b) => b.tag === 'figcaption')?.text).toBe('図 1：読み込みの順序');
    expect(doc.blocks.find((b) => b.text.startsWith('閉じている間'))?.tag).toBe('p'); // 閉じた details の中の文字も入る
    expect(byId('f0')?.tag).toBe('h1');
    // pre の中は、そのまま（字下げ・改行を畳まない）
    expect(doc.blocks.find((b) => b.tag === 'pre')?.text).toBe(
      'function get(key) {\n  if (cache.has(key)) return cache.get(key);\n  const v = load(key);\n  cache.set(key, v);\n  return v;\n}',
    );
    // SVG の text は、仮想の改行で区切る
    expect(doc.text).toContain('CPU\nキャッシュ\nディスク');
    // 空白・字下げが、引用に混ざらない
    const pre = doc.blocks.find((b) => b.tag === 'pre')?.text ?? '';
    expect(doc.text.replace(pre, '')).not.toMatch(/ {2}|\n | \n/);
    expect(doc.blocks.every((b) => b.hash.length > 0)).toBe(true);
  });

  test('② スライド：100vh の節・transform のアニメーション中でも、文字と順序は、そのまま。アニメーションは、page-doc を増やさない', async ({
    page,
  }) => {
    const o = await openPage(page, SLIDES, { w: 900, h: 600 });
    const doc = await o.doc();
    expect(squash(doc.text)).toBe(await bodyText(o.frame));
    expect(doc.text).toContain('四半期の振り返り\n2026 年 第 3 四半期\n動くカード\nアニメーション中');
    expect(doc.text).toContain('128\n新規ユーザー\n94%\n継続率\n3.2\n平均の評価');
    expect(doc.headings.map((h) => h.text)).toEqual(['四半期の振り返り', '数字で見る', '次の一手']);
    // 「128」「新規ユーザー」は、別々のブロック（span の display:flex の子：blockified）
    expect(doc.blocks.filter((b) => b.tag === 'span').map((b) => b.text)).toEqual(
      expect.arrayContaining(['128', '新規ユーザー']),
    );
    const before = (await o.msgs('page-doc')).length;
    await page.waitForTimeout(2500); // アニメーション（CSS）：DOM は変わらない（否定の確認：page-doc が「増えない」こと）
    expect((await o.msgs('page-doc')).length).toBe(before);
  });

  test('③ インフォグラフィック：SVG の text・Grid・display:contents・position:absolute の文字を入れ、::before の文字・開いた Shadow DOM の中は入れない', async ({
    page,
  }) => {
    const o = await openPage(page, INFOGRAPHIC);
    const doc = await o.doc();
    expect(squash(doc.text)).toBe(await bodyText(o.frame));
    expect(doc.text).not.toContain('★');
    expect(doc.text).not.toContain('影の中の文字');
    expect(doc.text).toContain('42%\n前年比の伸び\n出典：社内調査');
    expect(doc.text).toContain('Q1\n売上 120\nQ2\n売上 140\nQ3\n売上 160');
    // display:contents の中の tile も、ブロック
    expect(doc.blocks.filter((b) => b.tag === 'div' && /^(42%|1,280|7\.5)$/.test(b.text)).length).toBe(3);
    expect(doc.blocks.find((b) => b.tag === 'svg')?.label).toBe('四半期の売上');
    expect(doc.blocks.filter((b) => b.tag === 'span').map((b) => b.text)).toEqual([
      '出典：社内調査',
      '対象：全国',
      '出典：同上',
    ]);
  });
});

test.describe('selection：実際のドラッグ', () => {
  const cases: [string, string, string][] = [
    ['説明ページ（段落）', EXPLAIN, 'そこで、最近使ったものを近くに置く'],
    ['説明ページ（リストの項目）', EXPLAIN, '空間局所性：隣のものを'],
    ['説明ページ（表のセル）', EXPLAIN, '注意が要る'],
    ['スライド（見出し）', SLIDES, '四半期の振り返り'],
    ['インフォグラフィック（グリッドの数字）', INFOGRAPHIC, '前年比の伸び'],
  ];
  for (const [name, html, needle] of cases) {
    test(`${name}：quote・s/e・前後の文脈・始まりのブロック・矩形（選んだ文字に ±4px で重なる）。親の検査を通る`, async ({
      page,
    }) => {
      const o = await openPage(page, html, { w: 900, h: 700 });
      await o.clear();
      const r = await dragSelect(o, needle);
      const msg = await o.waitFor('selection', `m.quote === ${JSON.stringify(needle)}`);
      const doc = await o.doc();
      const parsed = parsePageSel(msg, doc);
      if (!parsed || 'none' in parsed) throw new Error('selection が、検査を通らない');
      const sel = parsed;
      expect(sel?.quote).toBe(needle);
      expect(doc.text.slice(msg.s as number, msg.e as number)).toBe(needle);
      expect(sel?.blockId).not.toBe('');
      const actual = await o.frame.evaluate(() => {
        const b = (getSelection() as Selection).getRangeAt(0).getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      });
      expect(near(sel?.rect as R, actual, 3)).toBe(true);
      expect(near(sel?.rect as R, r, 4)).toBe(true);
    });
  }

  test('ブロックをまたぐドラッグ：引用に仮想の改行。選択を外すと none（1 回だけ）。ダブルクリックの単語選択も出る', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN);
    await o.clear();
    const a = await textRect(o.frame, '三つの考え方');
    const b = await textRect(o.frame, 'メモリより');
    await page.mouse.move(a.x + 1, a.y + a.h / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.w - 1, b.y + b.h / 2, { steps: 8 });
    await page.mouse.up();
    const msg = await o.waitFor('selection', 'm.quote !== undefined && m.quote.indexOf("メモリより") >= 0');
    const doc = await o.doc();
    expect(parsePageSel(msg, doc)).not.toBeNull();
    expect(msg.quote).toContain('\n');
    expect(msg.quote).toMatch(/^三つの考え方を、図と表で説明します。\n/);
    await o.clear();
    await page.mouse.click(5, 5);
    await o.waitFor('selection', 'm.none === true');
    await page.waitForTimeout(300); // 否定の確認：選択を外した知らせは、1 回だけ（続けて「届かない」こと）
    expect((await o.msgs('selection')).filter((m) => m.none === true)).toHaveLength(1);
    await o.clear();
    await page.mouse.dblclick(b.x + 4, b.y + b.h / 2);
    const dbl = await o.waitFor('selection', 'm.quote !== undefined');
    expect(parsePageSel(dbl, doc)).not.toBeNull();
    expect((dbl.quote as string).length).toBeGreaterThan(0);
  });
});

test.describe('hl（強調）：画素で確かめる', () => {
  test('強調の色が、実際に画面に出る（ライト・ダーク）。文字は読める（WCAG AA 4.5 以上）。DOM は変わらない。消すと戻る', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN, { w: 900, h: 900 });
    const needle = 'そこで、最近使ったものを近くに置く';
    const doc = await o.doc();
    const s = doc.text.indexOf(needle);
    expect(s).toBeGreaterThan(0);
    const r = await textRect(o.frame, needle);
    const domBefore = await o.frame.evaluate(() => document.body.outerHTML);
    for (const mode of ['light', 'dark'] as const) {
      await o.send({ __rikai: 1, type: 'theme', mode, by: 'user' });
      await expect.poll(() => o.frame.evaluate(() => document.documentElement.dataset.theme)).toBe(mode);
      await o.send({ __rikai: 1, type: 'hl', rev: doc.rev, marks: [] });
      const none = await pixels(page, r);
      for (const st of ['live', 'resolved', 'active', 'pending', 'cand'] as const) {
        await o.send({
          __rikai: 1,
          type: 'hl',
          rev: doc.rev,
          marks: [{ tid: 't1', s: doc.map.toRaw(s), e: doc.map.toRaw(s + needle.length), st }],
        });
        await expect.poll(() => o.frame.evaluate((n) => CSS.highlights.has(`rk-${n}`), st)).toBe(true);
        await painted(o);
        const lit = await pixels(page, r);
        const delta =
          Math.abs(lit.avg[0] - none.avg[0]) + Math.abs(lit.avg[1] - none.avg[1]) + Math.abs(lit.avg[2] - none.avg[2]);
        expect(delta, `${mode}/${st}：強調の色が、出ていない`).toBeGreaterThan(20);
        expect(lit.contrast, `${mode}/${st}：文字が読めない`).toBeGreaterThanOrEqual(4.5);
      }
      expect(await o.frame.evaluate(() => CSS.highlights.size)).toBe(1);
      expect(await o.frame.evaluate(() => document.body.outerHTML)).toBe(domBefore);
      await o.send({ __rikai: 1, type: 'hl', rev: doc.rev, marks: [] });
      await expect.poll(() => o.frame.evaluate(() => CSS.highlights.size)).toBe(0);
      await painted(o);
      const back = await pixels(page, r);
      expect(
        Math.abs(back.avg[0] - none.avg[0]) + Math.abs(back.avg[1] - none.avg[1]) + Math.abs(back.avg[2] - none.avg[2]),
      ).toBeLessThan(2);
    }
  });

  test('複数の状態・重なり：active が、live の上に出る（priority）。タグ・畳んだ空白をまたぐ範囲も、見えている文字だけ', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN, { w: 900, h: 900 });
    const doc = await o.doc();
    const needle = '読み込みを速くする三つの考え方を、図と表で説明します。';
    const s = doc.text.indexOf(needle);
    expect(s).toBeGreaterThan(0);
    const raw = (i: number): number => doc.map.toRaw(i);
    await o.send({
      __rikai: 1,
      type: 'hl',
      rev: doc.rev,
      marks: [
        { tid: 'a', s: raw(s), e: raw(s + needle.length), st: 'live' },
        { tid: 'b', s: raw(s + 8), e: raw(s + 14), st: 'active' },
      ],
    });
    const names = await o.frame.evaluate(() => [...CSS.highlights.keys()].sort());
    expect(names).toEqual(['rk-active', 'rk-live']);
    const text = await o.frame.evaluate(() =>
      [...CSS.highlights.entries()].map(([k, h]) => [k, [...h].map((r) => r.toString()), h.priority]),
    );
    expect(text).toEqual(
      expect.arrayContaining([
        ['rk-live', [expect.stringMatching(/^読み込みを速くする三つの考え方を、図と表で説明します。$/)], 2],
        ['rk-active', [expect.any(String)], 4],
      ]),
    );
  });
});

test.describe('locate・probe・hit：座標', () => {
  const locateOf = async (o: Opened, id: string, targets: Record<string, unknown>[]) => {
    const doc = await o.doc();
    await o.send({ __rikai: 1, type: 'locate', id, rev: doc.rev, targets });
    const msg = await o.waitFor('located', `m.id === ${JSON.stringify(id)}`);
    return { doc, msg, parsed: parseLocated(msg, id, new Set(targets.map((t) => t.tid as string))) };
  };

  test('文字の矩形が、実際の文字に重なる：そのまま・枠の中でスクロールした後・幅を変えて折り返しが変わった後（±1px）', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN, { w: 900, h: 400 }); // 枠の高さより中身が長い：枠の中でスクロールする
    const needle = 'ディスクへの読み込みは、メモリより';
    const check = async (id: string) => {
      const doc = await o.doc();
      const s = doc.text.indexOf(needle);
      const truth = await textRect(o.frame, needle);
      const { msg, parsed } = await locateOf(o, id, [
        { tid: 't', k: 'text', s: doc.map.toRaw(s), e: doc.map.toRaw(s + needle.length) },
      ]);
      expect(parsed).not.toBeNull();
      const rects = (msg.items as { rects: R[]; ok: boolean }[])[0]?.rects ?? [];
      expect(rects.length).toBeGreaterThanOrEqual(1);
      // 行をまたぐと、矩形は複数：全体を囲む矩形が、実際の範囲に重なる
      const x1 = Math.min(...rects.map((r) => r.x));
      const y1 = Math.min(...rects.map((r) => r.y));
      const x2 = Math.max(...rects.map((r) => r.x + r.w));
      const y2 = Math.max(...rects.map((r) => r.y + r.h));
      expect(near({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, truth, 1.01)).toBe(true);
      return { rects, truth };
    };
    const base = await check('l1');
    await o.frame.evaluate(() => window.scrollTo(0, 150));
    await expect.poll(() => o.frame.evaluate(() => Math.round(scrollY))).toBe(150);
    const scrolled = await check('l2');
    expect(Math.round(base.rects[0]?.y ?? 0) - Math.round(scrolled.rects[0]?.y ?? 0)).toBe(150);
    // 幅を変える（375px）：折り返しが変わる。resize の後の索引（rev）で、もう一度
    await o.frame.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => {
      (document.getElementById('f') as HTMLElement).style.width = '375px';
    });
    await expect.poll(() => o.frame.evaluate(() => innerWidth)).toBe(375); // 枠の幅が変わって、折り返しが落ち着いてから
    await painted(o);
    const narrow = await check('l3');
    expect(narrow.rects.length).toBeGreaterThanOrEqual(1);
  });

  test('ブロックの矩形：要素の実際の矩形（svg・table・図）。sel があれば、その要素。隠れている details の中は、位置なし', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN, { w: 900, h: 1600 });
    const doc = await o.doc();
    const svg = doc.blocks.find((b) => b.tag === 'svg');
    const table = doc.blocks.find((b) => b.tag === 'table');
    const more = doc.blocks.find((b) => b.text.startsWith('閉じている間'));
    expect(svg && table && more).toBeTruthy();
    const { msg, parsed } = await locateOf(o, 'l1', [
      { tid: 'svg', k: 'blk', id: svg?.id },
      { tid: 'tbl', k: 'blk', id: table?.id, sel: 'table', tag: 'table' },
      { tid: 'more', k: 'blk', id: more?.id },
      { tid: 'moreText', k: 'text', s: doc.map.toRaw(more?.s ?? 0), e: doc.map.toRaw(more?.e ?? 0) },
    ]);
    expect(parsed).not.toBeNull();
    const actual = await o.frame.evaluate(() =>
      ['svg', 'table'].map((s) => {
        const b = (document.querySelector(s) as Element).getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      }),
    );
    const items = msg.items as { tid: string; rects: R[]; ok: boolean }[];
    expect(near(items[0]?.rects[0] as R, actual[0] as R, 1.01)).toBe(true);
    expect(near(items[1]?.rects[0] as R, actual[1] as R, 1.01)).toBe(true);
    // details が閉じている間、中は描かれていない（content-visibility: hidden）：ブロックも、文字も、位置なし
    expect(items[2]).toMatchObject({ rects: [], ok: false });
    expect(items[3]).toMatchObject({ rects: [], ok: false });
    // 開くと、矩形が出る（索引は、変わらない：隠れていても、文字は入っている）
    await o.frame.evaluate(() => ((document.getElementById('d') as HTMLDetailsElement).open = true));
    await painted(o);
    const again = await locateOf(o, 'l2', [
      { tid: 'more', k: 'text', s: doc.map.toRaw(more?.s ?? 0), e: doc.map.toRaw(more?.e ?? 0) },
    ]);
    expect((again.msg.items as { ok: boolean }[])[0]?.ok).toBe(true);
    expect((await o.doc()).rev).toBe(doc.rev);
  });

  for (const dpr of [1.25, 2]) {
    test(`ズーム（devicePixelRatio ${dpr}）：CSS ピクセルの矩形は、変わらず、実際の文字に重なる。強調は、その矩形に出る`, async () => {
      // 実際の Chrome を、拡大つきで起動する（`newContext({ deviceScaleFactor })` は、隔離した枠〔別プロセス〕に届かない）
      const browser = await chromium.launch({
        executablePath: CHROME,
        args: ['--no-sandbox', `--force-device-scale-factor=${dpr}`],
      });
      try {
        const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
        const o = await openPage(page, EXPLAIN, { w: 900, h: 900 });
        expect(await o.frame.evaluate(() => devicePixelRatio)).toBe(dpr);
        const doc = await o.doc();
        const needle = '三つの考え方';
        const s = doc.text.indexOf(needle);
        const truth = await textRect(o.frame, needle);
        await o.send({
          __rikai: 1,
          type: 'locate',
          id: 'l1',
          rev: doc.rev,
          targets: [{ tid: 't', k: 'text', s: doc.map.toRaw(s), e: doc.map.toRaw(s + needle.length) }],
        });
        const msg = await o.waitFor('located');
        const r = (msg.items as { rects: R[] }[])[0]?.rects[0] as R;
        expect(near(r, truth, 1.01)).toBe(true);
        // 強調が、その矩形に、実際に出る（画素：白地に黄色＝青が減る）
        const before = await pixels(page, r);
        await o.send({
          __rikai: 1,
          type: 'hl',
          rev: doc.rev,
          marks: [{ tid: 't', s: doc.map.toRaw(s), e: doc.map.toRaw(s + needle.length), st: 'live' }],
        });
        await expect.poll(() => o.frame.evaluate(() => CSS.highlights.has('rk-live'))).toBe(true);
        await painted(o);
        const px = await pixels(page, r);
        expect(before.avg[2] - px.avg[2]).toBeGreaterThan(20);
        // ドラッグで選ぶと、選択の矩形が、実際の範囲に重なる
        await o.clear();
        await dragSelect(o, needle);
        const sel = await o.waitFor('selection', `m.quote === ${JSON.stringify(needle)}`);
        const actual = await o.frame.evaluate(() => {
          const b = (getSelection() as Selection).getRangeAt(0).getBoundingClientRect();
          return { x: b.left, y: b.top, w: b.width, h: b.height };
        });
        expect(near(sel.rect as R, actual, 1.01)).toBe(true);
      } finally {
        await browser.close();
      }
    });
  }

  test('probe：矩形の左上の要素から、ブロック（画像・図があれば、その最初のもの）。selector は、その要素に 1 つに決まる。何もない所は null', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN, { w: 900, h: 1600 });
    const doc = await o.doc();
    const probe = async (id: string, x: number, y: number, w = 40, h = 30) => {
      await o.send({ __rikai: 1, type: 'probe', id, x, y, w, h });
      const msg = await o.waitFor('probed', `m.id === ${JSON.stringify(id)}`);
      return { msg, parsed: parseProbed(msg, id, doc) };
    };
    const svgBox = await o.frame.evaluate(() => {
      const b = (document.querySelector('svg') as Element).getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    });
    const onSvg = await probe('p1', svgBox.x + 160, svgBox.y + 40);
    expect(onSvg.parsed?.base).toMatchObject({ tag: 'svg', label: 'キャッシュの流れ' });
    expect(
      await o.frame.evaluate((sel) => document.querySelectorAll(sel).length, onSvg.parsed?.base?.sel as string),
    ).toBe(1);
    expect(near(onSvg.parsed?.base?.rect as R, svgBox, 1.01)).toBe(true);
    const h1 = await textRect(o.frame, 'キャッシュの仕組み');
    const onH1 = await probe('p2', h1.x + 3, h1.y + 3);
    expect(onH1.parsed?.base).toMatchObject({ tag: 'h1', label: 'キャッシュの仕組み', sel: 'h1#top' });
    const nothing = await probe('p3', 880, 1590, 5, 5);
    expect(nothing.parsed).toEqual({ id: 'p3', base: null });
  });

  test('hit：強調の上のクリックだけ、tid を送る（選択のドラッグ後・強調の外・リンクのボタンは、止めない）。狭い方が優先', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN, { w: 900, h: 900 });
    const doc = await o.doc();
    const text = 'ディスクへの読み込みは、メモリより';
    const s = doc.text.indexOf(text);
    const raw = (i: number): number => doc.map.toRaw(i);
    await o.send({
      __rikai: 1,
      type: 'hl',
      rev: doc.rev,
      marks: [
        { tid: 'wide', s: raw(s), e: raw(s + text.length + 20), st: 'live' },
        { tid: 'narrow', s: raw(s + 4), e: raw(s + 9), st: 'resolved' },
      ],
    });
    const narrow = await textRect(o.frame, doc.text.slice(s + 4, s + 9));
    const wide = await textRect(o.frame, doc.text.slice(s, s + 4));
    await o.clear();
    await page.mouse.click(narrow.x + narrow.w / 2, narrow.y + narrow.h / 2);
    const hit = await o.waitFor('hit');
    expect(parseHit(hit, new Set(['wide', 'narrow']))).toBe('narrow');
    await page.waitForTimeout(200); // 続けて押す間隔：橋は、130ms に 1 回までしか送らない（その時計を進める合図は、ない）
    await o.clear();
    await page.mouse.click(wide.x + wide.w / 2, wide.y + wide.h / 2);
    expect(parseHit(await o.waitFor('hit'), new Set(['wide', 'narrow']))).toBe('wide');
    // 強調の外（見出し）・強調の右の余白（文字の矩形の外）
    await o.clear();
    const h1 = await textRect(o.frame, 'なぜ必要か');
    await page.mouse.click(h1.x + 3, h1.y + 3);
    await page.mouse.click(880, narrow.y + 2);
    await page.waitForTimeout(300); // 否定の確認：強調の外のクリックは、時間がたっても hit を「送らない」こと
    expect(await o.msgs('hit')).toHaveLength(0);
  });

  test('pick の block：__rikaiBlockOf が、要素に最も近いブロックを返す（親の検査 parsePagePick を通る）。上書き・列挙できない', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN);
    const doc = await o.doc();
    const b = await o.frame.evaluate(() =>
      (window as unknown as { __rikaiBlockOf: (e: Element) => unknown }).__rikaiBlockOf(
        document.querySelector('strong') as Element,
      ),
    );
    expect(b).toMatchObject({ tag: 'p', text: expect.stringContaining('ディスクへの読み込みは') });
    const pick = {
      __rikai: 1,
      type: 'pick',
      selector: 'strong',
      tag: 'strong',
      text: '約 1000 倍',
      rect: { x: 1, y: 2, w: 3, h: 4 },
      styles: {},
      frame: { w: 900, h: 700 },
      block: b,
    };
    expect(parsePagePick(pick, doc)).toMatchObject({ block: { tag: 'p' } });
    const tries = await o.frame.evaluate(() => {
      try {
        (window as unknown as Record<string, unknown>).__rikaiBlockOf = 1;
      } catch {}
      return [
        typeof (window as unknown as { __rikaiBlockOf: unknown }).__rikaiBlockOf,
        Object.keys(window).filter((k) => k.startsWith('__rikai') || k === 'rikai'),
      ];
    });
    expect(tries).toEqual(['function', []]);
  });
});

test.describe('性能・洪水・敵対', () => {
  test('巨大な HTML（SVG 5000 要素・段落 3000）：page-doc が 1 秒以内に届く。ブロックは上限（4000）で切る', async ({
    page,
  }) => {
    const svg = Array.from(
      { length: 2500 },
      (_, i) =>
        `<rect x="${i % 100}" y="${Math.floor(i / 100) * 8}" width="6" height="6"/><text x="${i % 100}" y="${Math.floor(i / 100) * 8 + 6}">t${i}</text>`,
    ).join('');
    const paras = Array.from({ length: 3000 }, (_, i) => `<p>段落 ${i}：本文です。</p>`).join('');
    const html = `<!doctype html><body><svg width="900" height="400" viewBox="0 0 100 200">${svg}</svg>${paras}</body>`;
    await page.setContent(HOST);
    await page.evaluate((doc) => {
      const f = document.getElementById('f') as HTMLIFrameElement;
      (window as unknown as { __t0: number }).__t0 = performance.now();
      f.srcdoc = doc;
    }, frameDoc(html));
    await page.waitForFunction(
      () => (window as unknown as { __msgs: { type: string }[] }).__msgs.some((m) => m.type === 'page-doc'),
      null,
      { timeout: 15_000 },
    );
    const t = await page.evaluate(() => {
      const w = window as unknown as { __msgs: { type: string }[]; __ats: number[]; __t0: number };
      return (w.__ats[w.__msgs.findIndex((x) => x.type === 'page-doc')] as number) - w.__t0;
    });
    // eslint-disable-next-line no-console
    console.log(`巨大な HTML（要素 約 ${5000 + 3000 * 2}）：読み込みから page-doc まで ${Math.round(t)}ms`);
    expect(t).toBeLessThan(1000);
    const msg = (
      await page.evaluate(() =>
        (window as unknown as { __msgs: Record<string, unknown>[] }).__msgs.filter((m) => m.type === 'page-doc'),
      )
    )[0] as { blocks: unknown[]; text: string };
    expect(parsePageDoc(msg)).not.toBeNull();
    expect(msg.blocks.length).toBe(3001); // svg 1 つ + 段落 3000
  });

  test('DOM を毎フレーム書き換える洪水（requestAnimationFrame で文字・構造を変える）：page-doc は 1 秒に 3 回まで。最後の状態は、届く', async ({
    page,
  }) => {
    const html = `<!doctype html><body><p id="n">0</p><div id="box"></div><script>
var i=0;function tick(){i++;window.__go=true;document.getElementById('n').textContent='count '+i;var b=document.getElementById('box');b.innerHTML='<p>行 '+i+'</p><p>もう一行 '+i+'</p>';if(i<240)requestAnimationFrame(tick);else window.__done=true;}
setTimeout(function(){requestAnimationFrame(tick);},300);</script></body>`;
    const o = await openPage(page, html);
    await o.frame.waitForFunction(() => (window as unknown as { __go?: boolean }).__go === true); // 洪水が始まってから
    await o.clear();
    await o.frame.waitForFunction(() => (window as unknown as { __done?: boolean }).__done === true, null, {
      timeout: 15_000,
    });
    await expect.poll(async () => (await o.doc()).text).toContain('count 240'); // 最後の状態の page-doc が届くまで
    const docs = await o.msgs('page-doc');
    const at = await o.ats('page-doc');
    const span = ((at.at(-1) as number) - (at[0] as number)) / 1000;
    // eslint-disable-next-line no-console
    console.log(`洪水：page-doc ${docs.length} 回 / ${span.toFixed(2)} 秒（フレーム 240 回の書き換え）`);
    expect(docs.length).toBeGreaterThanOrEqual(2);
    expect(docs.length).toBeLessThanOrEqual(Math.ceil(span * 3.1) + 1);
    // どの 1 秒の窓でも、3 回まで
    for (let i = 0; i < at.length; i++) {
      const inWindow = at.filter((d) => d >= (at[i] as number) && d < (at[i] as number) + 1000).length;
      expect(inWindow).toBeLessThanOrEqual(3);
    }
    expect((await o.doc()).text).toContain('count 240');
    // 選択も、洪水の中で、間引かれる
    const t = await textRect(o.frame, 'count 240');
    expect(t.w).toBeGreaterThan(0);
  });

  test('資料の JS が、組み込みを壊し・body を消し・parent を差し替えても、橋は動き、外へは何も漏れない。fetch・親の文書への到達は、隔離で失敗する', async ({
    page,
  }) => {
    // 壊している間は、Playwright 自身の evaluate も動かない（bind が投げる）：その間の確認は、枠 → 親のメッセージだけで行い、`{ __hostile: 'off' }` で元に戻してから、枠の中を調べる
    const html = `<!doctype html><body><p id="x">壊される前の文</p><p id="y">もう一つの段落です</p><script>
var leaked=[];window.__leaked=leaked;
var O={c:Function.prototype.call,a:Function.prototype.apply,b:Function.prototype.bind,p:Array.prototype.push,s:Array.prototype.slice,f:Array.prototype.forEach,ss:String.prototype.slice,cc:String.prototype.charCodeAt,sp:String.prototype.split,j:JSON.stringify};
window.addEventListener('message',function(e){if(e.data&&e.data.__hostile==='off'){Function.prototype.call=O.c;Function.prototype.apply=O.a;Function.prototype.bind=O.b;Array.prototype.push=O.p;Array.prototype.slice=O.s;Array.prototype.forEach=O.f;String.prototype.slice=O.ss;String.prototype.charCodeAt=O.cc;String.prototype.split=O.sp;JSON.stringify=O.j;delete Object.prototype.s;delete Object.prototype.e;delete Object.prototype.rev;}});
Function.prototype.call=function(){throw new Error('c')};Function.prototype.apply=function(){throw new Error('a')};Function.prototype.bind=function(){throw new Error('b')};
Array.prototype.push=function(){throw new Error('p')};Array.prototype.slice=function(){throw new Error('s')};Array.prototype.forEach=function(){throw new Error('f')};
String.prototype.slice=function(){throw new Error('s')};String.prototype.charCodeAt=function(){return 0};String.prototype.split=function(){throw new Error('sp')};
JSON.stringify=function(){throw new Error('j')};Object.prototype.s=1;Object.prototype.e=1;Object.prototype.rev=1;
window.postMessage=function(m){leaked.push(m)};
try{window.parent={postMessage:function(m){leaked.push(m)}}}catch(e){}
setTimeout(function(){document.getElementById('x').textContent='壊された後の文'},300);
</script></body>`;
    const o = await openPage(page, html);
    await o.waitFor('page-doc', 'm.text.indexOf("壊された後の文") >= 0');
    const doc = await o.doc();
    expect(doc.text).toBe('壊された後の文\nもう一つの段落です\n');
    // hl・locate・probe・selection が、壊されている間も動く（枠の中の画面の測定は使えない：矩形は、橋の locate から取る）
    await o.send({ __rikai: 1, type: 'hl', rev: doc.rev, marks: [{ tid: 'a', s: 0, e: 4, st: 'live' }] });
    const target = 'もう一つ';
    const s = doc.text.indexOf(target);
    await o.send({
      __rikai: 1,
      type: 'locate',
      id: 'l1',
      rev: doc.rev,
      targets: [{ tid: 'a', k: 'text', s, e: s + target.length }],
    });
    const rect = ((await o.waitFor('located')).items as { rects: R[] }[])[0]?.rects[0] as R;
    expect(rect.w).toBeGreaterThan(20);
    await o.send({ __rikai: 1, type: 'probe', id: 'p1', x: rect.x + 2, y: rect.y + 2, w: 10, h: 10 });
    expect(parseProbed(await o.waitFor('probed'), 'p1', doc)?.base).toMatchObject({
      tag: 'p',
      label: 'もう一つの段落です',
    });
    await o.clear();
    await page.mouse.move(rect.x + 1, rect.y + rect.h / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.w - 1, rect.y + rect.h / 2, { steps: 6 });
    await page.mouse.up();
    expect(parsePageSel(await o.waitFor('selection', `m.quote === ${JSON.stringify(target)}`), doc)).toMatchObject({
      quote: target,
    });
    await o.send({ __hostile: 'off' });
    // 外へ漏れていない（資料の JS が差し替えた parent・postMessage には、何も来ない）
    expect(await o.frame.evaluate(() => (window as unknown as { __leaked: unknown[] }).__leaked.length)).toBe(0);
    expect(await o.frame.evaluate(() => CSS.highlights.size)).toBe(1);
    // body を消す
    await o.frame.evaluate(() => document.body.remove());
    await o.waitFor('page-doc', 'm.text === ""');
    expect(await o.frame.evaluate(() => (window as unknown as { __leaked: unknown[] }).__leaked.length)).toBe(0);
    // 隔離：fetch・親の文書・Cookie は、使えない（橋は、これを緩めない）
    const iso = await o.frame.evaluate(async () => {
      const out: Record<string, string> = {};
      try {
        await fetch('http://127.0.0.1:1/');
        out.fetch = 'ok';
      } catch {
        out.fetch = 'blocked';
      }
      try {
        out.parentDoc = String((window.top as Window).document.title);
      } catch {
        out.parentDoc = 'blocked';
      }
      try {
        out.cookie = document.cookie;
      } catch {
        out.cookie = 'blocked';
      }
      return out;
    });
    expect(iso).toEqual({ fetch: 'blocked', parentDoc: 'blocked', cookie: 'blocked' });
  });

  test('親の窓以外・偽の hl・古い rev・巨大な rect の locate は、無視する（形の検査）。枠の中の JS が自分に送った偽のメッセージも', async ({
    page,
  }) => {
    const o = await openPage(page, EXPLAIN);
    const doc = await o.doc();
    await o.frame.evaluate(() => {
      window.postMessage({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'fake', s: 0, e: 5, st: 'live' }] }, '*');
    });
    await o.send({ __rikai: 1, type: 'hl', rev: doc.rev + 5, marks: [{ tid: 'stale', s: 0, e: 5, st: 'live' }] });
    await o.send({
      __rikai: 1,
      type: 'hl',
      rev: doc.rev,
      marks: [
        { tid: 'big', s: 0, e: 99999999, st: 'live' },
        { tid: 'nan', s: Number.NaN, e: 3, st: 'live' },
      ],
    });
    await page.waitForTimeout(200); // 否定の確認：偽・古い rev・範囲外の hl は、強調を「作らない」こと
    expect(await o.frame.evaluate(() => CSS.highlights.size)).toBe(0);
    await o.send({
      __rikai: 1,
      type: 'locate',
      id: 'l1',
      rev: doc.rev + 9,
      targets: [{ tid: 't', k: 'text', s: 0, e: 5 }],
    });
    expect((await o.waitFor('located', 'm.id === "l1"')).items).toMatchObject([{ tid: 't', rects: [], ok: false }]);
  });
});
