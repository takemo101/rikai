// SKILL.md の eval：HTML のページの採点（eval/html-page.ts・score.ts の htmlPage の軸。AI を呼ばない）。
// 良い見本（references/ の例：実際に `new --html` で作り、Chrome で確かめたもの）は通り、悪い見本は、規則ごとに、その理由で落ちること。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'vitest';
import { HTML_BUDGET, htmlPageChecks, looksLikeHtmlPage, visibleText } from '../../eval/html-page';
import { type Applied, type ScoreSpec, scoreRun } from '../../eval/score';
import type { ApplyResult } from '../../src/server/agent';

const REFS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'skills',
  'rikai',
  'references',
);

/** references/ の Markdown にある、完全な HTML（`<!doctype html` から始まる ```html のコードブロック） */
function examples(file: string): string[] {
  const md = fs.readFileSync(path.join(REFS, file), 'utf8');
  return [...md.matchAll(/^(`{3,})html[ \t]*\n([\s\S]*?)\n\1[ \t]*$/gm)]
    .map((m) => m[2] as string)
    .filter((h) => /^\s*<!doctype html/i.test(h));
}

const EXAMPLES = [...examples('html-page.md'), ...examples('html-page-examples.md')];
const GOOD = EXAMPLES[0] as string; // 説明ページ（SVG の図・カード・数値）

const failed = (html: string): string[] =>
  htmlPageChecks(html)
    .filter(([ok]) => !ok)
    .map(([, note]) => note);

describe('references/ の例の HTML：書き方の規則（html-page.md）を、自分で守っている', () => {
  test('完全な HTML の例が、3 つ以上あり、すべて採点に通る', () => {
    assert.ok(EXAMPLES.length >= 3, `完全な HTML の例が少ない（${EXAMPLES.length}）`);
    for (const html of EXAMPLES) assert.deepEqual(failed(html), [], html.slice(0, 120));
  });
});

describe('htmlPageChecks：悪い見本は、規則ごとに、その理由で落ちる', () => {
  const cases: [string, (h: string) => string, RegExp][] = [
    ['完全な文書でない（doctype がない）', (h) => h.replace(/<!doctype html>\s*/i, ''), /完全な HTML/],
    [
      '骨組みがない（main・section・h1/h2 を div にする）',
      (h) => h.replace(/<\/?(?:main|section|h1|h2)\b/g, (m) => (m[1] === '/' ? '</div' : '<div')),
      /骨組み/,
    ],
    [
      '段落を <br><br> で区切る',
      (h) => h.replace('</p>\n  </section>', '<br><br>つぎの段落。</p>\n  </section>'),
      /<br><br>/,
    ],
    ['id がない', (h) => h.replace(/ id="[^"]*"/g, ''), /id を付けていない/],
    [
      'canvas に文字を描く',
      (h) =>
        h.replace('</main>', '<canvas id="c"></canvas><script>c.getContext("2d").fillText("字", 1, 1)</script></main>'),
      /canvas/,
    ],
    [
      '::before の content で文字を出す',
      (h) => h.replace('</style>', '.lead::before { content: "新機能のお知らせ"; }\n</style>'),
      /::before/,
    ],
    [
      '見える文字が少ない（文字を画像に逃がす）',
      (h) =>
        h.replace(
          /<body>[\s\S]*<\/body>/,
          '<body><main id="a"><section id="b"><h1 id="c"><img src="data:image/png;base64,AAAA" alt=""></h1></section></main></body>',
        ),
      /見える文字が少ない/,
    ],
    [
      '外の CSS・フォント（CDN）',
      (h) => h.replace('</head>', '<link rel="stylesheet" href="https://fonts.example.com/css">\n</head>'),
      /外のスクリプト・CSS/,
    ],
    [
      'CSS の url() が外',
      (h) => h.replace('</style>', 'body { background: url(https://example.com/bg.png); }\n</style>'),
      /外のスクリプト・CSS/,
    ],
    ['@import', (h) => h.replace('<style>', '<style>\n@import "other.css";'), /外のスクリプト・CSS/],
    [
      '外の画像',
      (h) => h.replace('</main>', '<img src="https://example.com/a.png" alt="a"></main>'),
      /外のスクリプト・CSS|src が data:/,
    ],
    ['assets/ の画像', (h) => h.replace('</main>', '<img src="assets/a.png" alt="a"></main>'), /src が data:/],
    [
      '外へのリンク',
      (h) => h.replace('</main>', '<p><a href="https://example.com/">外</a></p></main>'),
      /外へのリンク/,
    ],
    [
      '巨大な base64',
      (h) => h.replace('</main>', `<img alt="" src="data:image/png;base64,${'A'.repeat(HTML_BUDGET)}"></main>`),
      /大きすぎる/,
    ],
    ['<form>', (h) => h.replace('</main>', '<form action="#"></form></main>'), /<form>/],
    ['alert', (h) => h.replace('</main>', '<script>alert(1)</script></main>'), /alert/],
    ['fetch', (h) => h.replace('</main>', '<script>fetch("/x")</script></main>'), /外への通信/],
    ['localStorage', (h) => h.replace('</main>', '<script>localStorage.x = 1</script></main>'), /localStorage/],
    ['100vh', (h) => h.replace('</style>', 'main { min-height: 100vh; }\n</style>'), /100vh/],
    ['height: 100%', (h) => h.replace('</style>', 'html, body { height: 100%; }\n</style>'), /100vh/],
    [
      'prefers-color-scheme',
      (h) => h.replace('</style>', '@media (prefers-color-scheme: dark) { body { background: #000; } }\n</style>'),
      /prefers-color-scheme/,
    ],
  ];
  for (const [name, mutate, expected] of cases)
    test(name, () => {
      const bad = failed(mutate(GOOD));
      assert.ok(
        bad.some((n) => expected.test(n)),
        `落ちるはずの理由が出ない: ${expected}（出た理由: ${bad.join(' / ') || 'なし'}）`,
      );
    });

  test('SVG の xmlns の URL は、外の資源ではない（図は、インライン SVG で書く）', () => {
    assert.deepEqual(failed(GOOD.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')), []);
  });
});

describe('htmlPageChecks：規則を当てるのは、実行される面だけ（見える文に書いた語は、動かない）', () => {
  /** 正しい HTML の本文に、段落を 1 つ足しただけ */
  const withProse = (prose: string): string => GOOD.replace('</main>', `<p>${prose}</p></main>`);

  test('本文・<code> に、禁止の語を「説明として」書いても、落ちない', () => {
    const prose = [
      '値を fetch で取り直す',
      'git fetch origin で取り込む',
      'ブラウザは prompt(…) で尋ねる',
      'alert(1) は使えない',
      '<code>localStorage</code> に置かない',
      '<code>sessionStorage</code> と document.cookie も同じ',
      'eval( ) と new Function は使わない',
      '<code>window.open</code> は使わない',
      '<code>location = "/x"</code> で移らない',
      'XMLHttpRequest・WebSocket・navigator.sendBeacon も使えない',
      '高さを 100vh や height: 100% にしない',
      '<code>@media (prefers-color-scheme: dark)</code> は反映されない',
      '<code>onclick="fetch(1)"</code> と書いてはいけない',
    ];
    for (const p of prose) assert.deepEqual(failed(withProse(p)), [], p);
  });

  test('本当に実行される面（<script>・on*= 属性・javascript: の URL）に書くと、落ちる', () => {
    const cases: [string, string, RegExp][] = [
      ['<script> の fetch', '<script>fetch("/x")</script>', /外への通信/],
      ['<script> の eval', '<script>eval("1")</script>', /eval/],
      ['<script> の location への代入', '<script>location = "/x"</script>', /別のページ/],
      ['on*= の alert', '<button id="b" onclick="alert(1)">押す</button>', /alert/],
      ['on*= の fetch（単一引用符）', "<button id='b' onmouseover='fetch(1)'>押す</button>", /外への通信/],
      ['javascript: の URL', '<a href="javascript:localStorage.x=1">x</a>', /localStorage/],
    ];
    for (const [name, tag, expected] of cases) {
      const bad = failed(GOOD.replace('</main>', `${tag}</main>`));
      assert.ok(
        bad.some((n) => expected.test(n)),
        `${name}：落ちるはずの理由が出ない: ${expected}（出た理由: ${bad.join(' / ') || 'なし'}）`,
      );
    }
  });

  test('<form>・パスワード欄は、書けない形そのもの：文書のどこにあっても落ちる', () => {
    assert.ok(failed(withProse('<form action="#"></form>')).some((n) => /<form>/.test(n)));
    assert.ok(failed(withProse('<input type="password">')).some((n) => /秘密の入力欄/.test(n)));
  });

  test('100vh・prefers-color-scheme は、<style>・style=・<script> の中にあれば落ちる', () => {
    const vh = failed(GOOD.replace('</main>', '<div id="v" style="min-height: 100vh">x</div></main>'));
    assert.ok(vh.some((n) => /100vh/.test(n)));
    const mq = failed(GOOD.replace('</main>', '<script>matchMedia("(prefers-color-scheme: dark)")</script></main>'));
    assert.ok(mq.some((n) => /prefers-color-scheme/.test(n)));
  });
});

describe('visibleText：タグを外した、見える文字（SVG の text は選べる文字・script/style/title は除く）', () => {
  test('要素の境は改行・SVG の text は残る・title・script・style・コメントは除く', () => {
    const t = visibleText(
      '<head><title>題名</title><style>a::before{content:"X"}</style></head><body><h1>見出し</h1><p>一<b>つ</b>目</p><svg><title>図の題</title><text>ラベル</text></svg><script>var a="Y"</script><!-- メモ --></body>',
    );
    assert.equal(t, '見出し\n一つ目\nラベル');
  });
});

describe('scoreRun：htmlPage の軸', () => {
  const ok = (over: Partial<ApplyResult> = {}): Applied => ({
    ok: true,
    result: {
      ok: true,
      handledRounds: [1],
      newPages: [],
      revised: {},
      repliedThreads: ['t1'],
      newThreads: [],
      ...over,
    },
  });
  const spec = (htmlPage: 'create' | 'revise' | 'none'): ScoreSpec => ({
    expect: { revision: 'optional', htmlPage },
    requiredThreads: ['t1'],
    shownThreads: ['t1'],
    quotes: [],
    pages: {},
  });
  const reply = { thread: 't1', body: '図解のページにしました。' };
  const score = (htmlPage: 'create' | 'revise' | 'none', payload: unknown, applied: Applied) =>
    scoreRun(spec(htmlPage), { ok: true, payload, outside: '' }, applied);
  const created = ok({ newPages: ['visual'] });

  test('良い HTML のページを作れば、満点', () => {
    const s = score('create', { replies: [reply], pages: [{ id: 'visual', title: '図解', html: GOOD }] }, created);
    assert.equal(s.axes.htmlPage, 1);
    assert.deepEqual(s.notes, []);
  });

  test('create：HTML のページを作らない・Markdown の欄に HTML 全体を書くと落ちる', () => {
    const md = score(
      'create',
      { replies: [reply], pages: [{ id: 'visual', title: '図解', markdown: '# 図解' }] },
      created,
    );
    assert.ok((md.axes.htmlPage ?? 1) < 1);
    const mixed = score(
      'create',
      { replies: [reply], pages: [{ id: 'visual', title: '図解', markdown: GOOD }] },
      created,
    );
    assert.ok((mixed.axes.htmlPage ?? 1) < 1);
    assert.ok(mixed.notes.some((n) => n.includes('Markdown の欄')));
    assert.equal(looksLikeHtmlPage(GOOD), true);
    assert.equal(looksLikeHtmlPage('# 題\n\n`<p>` は段落'), false);
  });

  test('revise：html の全文で直していなければ落ちる。悪い HTML は、その分だけ下がる', () => {
    const none = score(
      'revise',
      { replies: [reply], revisions: [{ page: 'root', markdown: '# x' }] },
      ok({ revised: { root: 2 } }),
    );
    assert.ok((none.axes.htmlPage ?? 1) < 1);
    const bad = score(
      'revise',
      {
        replies: [reply],
        revisions: [{ page: 'root', html: GOOD.replace('</style>', 'main { height: 100vh; }\n</style>') }],
      },
      ok({ revised: { root: 2 } }),
    );
    assert.ok((bad.axes.htmlPage ?? 0) > 0 && (bad.axes.htmlPage ?? 1) < 1);
  });

  test('none：Markdown でよい資料に、HTML のページを作ると落ちる。作らなければ満点', () => {
    const made = score('none', { replies: [reply], pages: [{ id: 'visual', title: '図解', html: GOOD }] }, created);
    assert.equal(made.axes.htmlPage, 0);
    assert.equal(score('none', { replies: [reply] }, ok()).axes.htmlPage, 1);
  });

  test('当てはまらない（expect.htmlPage がない）ケースでは、軸は null', () => {
    const s = scoreRun(
      { expect: { revision: 'optional' }, requiredThreads: ['t1'], shownThreads: ['t1'], quotes: [], pages: {} },
      { ok: true, payload: { replies: [reply] }, outside: '' },
      ok(),
    );
    assert.equal(s.axes.htmlPage, null);
  });
});
