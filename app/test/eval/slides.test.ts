// SKILL.md の eval：スライドのページの採点（eval/slides.ts・score.ts の slides の軸。AI を呼ばない）。
// 良い見本（references/ の例：実際に `new --html` で作り、Chrome で確かめたもの）は通り、悪い見本は、規則ごとに、その理由で落ちること。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'vitest';
import { htmlPageChecks } from '../../eval/html-page';
import { type Applied, type ScoreSpec, scoreRun } from '../../eval/score';
import {
  hasSlideSection,
  isDeck,
  MAX_SLIDE_CHARS,
  readSlides,
  slideChecks,
  slideIdChecks,
  slideIds,
} from '../../eval/slides';
import type { Expect } from '../../eval/types';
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

const GOOD = examples('slides-examples.md')[0] as string; // 8 枚：説明・図解・比較・表・数値・確認問題・まとめ
const failed = (html: string): string[] =>
  slideChecks(html)
    .filter(([ok]) => !ok)
    .map(([, note]) => note);

describe('references/ のスライドの例：規約（slides.md）を、自分で守っている', () => {
  test('slides-examples.md の例は、8 枚で、規約の検査にも、HTML のページの検査にも通る', () => {
    assert.equal(readSlides(GOOD).length, 8);
    assert.deepEqual(failed(GOOD), []);
    assert.deepEqual(
      htmlPageChecks(GOOD).filter(([ok]) => !ok),
      [],
    );
  });

  test('html-page-examples.md のスライドの例も、規約の検査に通る（新しい規約の例に差し替えてある）', () => {
    const slides = examples('html-page-examples.md').filter((h) => /class="slide"/.test(h));
    assert.equal(slides.length, 1);
    assert.deepEqual(failed(slides[0] as string), []);
    assert.ok(!/aspect-ratio|clamp\(/.test(slides[0] as string), '古い書き方（aspect-ratio・clamp）が残っている');
  });

  test('スライドの ID が、全部そろっている（コメントが付く手がかり）', () => {
    assert.deepEqual(slideIds(GOOD), [
      's-cover',
      's-why',
      's-flow',
      's-cases',
      's-options',
      's-expiry',
      's-check',
      's-summary',
    ]);
  });
});

describe('readSlides：HTML の字句から、section.slide を読む', () => {
  const page = (body: string): string => `<!doctype html><html><body><main>${body}</main></body></html>`;

  test('解説は、文字数に入れない。見出しの数・動きと段階表示の属性を、枚ごとに数える', () => {
    const [a] = readSlides(
      page(
        '<section class="slide" data-slide-id="a" data-title="A"><h2>見出し</h2><p data-step="1" data-anim="zoom">本文です</p><aside class="notes">解説の文章は、長くても数えない。</aside></section>',
      ),
    );
    assert.ok(a);
    assert.equal(a.chars, '見出し本文です'.length);
    assert.equal(a.headings, 1);
    assert.deepEqual(a.motion, ['data-step', 'data-anim']);
    assert.deepEqual(a.notes, [{ raw: '解説の文章は、長くても数えない。', direct: true }]);
  });

  test('動きの属性は、大文字・引用符なし・単一引用符でも読む。コメント・template・script の中と、スライドの外は、数えない', () => {
    const slides = readSlides(
      page(
        '<p DATA-STEP="1">外</p><section class="slide" data-slide-id="a"><p DATA-Step=2>一</p><p data-anim=\'zoom\'>二</p><p data-no-anim>三</p><p data-delay="200">四</p><!-- <p data-step="1"></p> --><template><p data-anim="fade-up"></p></template><script>var s = \'<p data-step="1">\';</script></section>',
      ),
    );
    assert.deepEqual(slides[0]?.motion, ['data-step', 'data-anim', 'data-no-anim', 'data-delay']);
  });

  test('template・コメント・script の中の section.slide は、数えない。クラスは、語で見る（slides は別）', () => {
    const html = page(
      '<!-- <section class="slide"></section> --><template><section class="slide"></section></template><script>var s = \'<section class="slide">\';</script><section class="slides"></section><section class="slide big"></section>',
    );
    assert.equal(readSlides(html).length, 1);
    assert.equal(hasSlideSection(html), true);
    assert.equal(hasSlideSection(page('<section class="intro"></section>')), false);
  });

  test('入れ子は、外側だけを 1 枚に数え、nested を立てる。解説が、孫なら direct でない', () => {
    const nested = readSlides(page('<section class="slide"><section class="slide"></section></section>'));
    assert.equal(nested.length, 1);
    assert.equal(nested[0]?.nested, true);
    const deep = readSlides(page('<section class="slide"><div><aside class="notes">x</aside></div></section>'));
    assert.equal(deep[0]?.notes[0]?.direct, false);
  });

  test('SVG の自己閉じタグ・閉じ忘れの li があっても、枚の範囲がずれない', () => {
    const slides = readSlides(
      page(
        '<section class="slide" data-slide-id="a"><svg><path d="M0 0"/><rect width="1" height="1"/></svg><ul><li>一<li>二</ul><aside class="notes">解説</aside></section><section class="slide" data-slide-id="b"><p>つぎ</p></section>',
      ),
    );
    assert.deepEqual(
      slides.map((s) => [s.slideId, s.chars, s.notes.length]),
      [
        ['a', 2, 1],
        ['b', 2, 0],
      ],
    );
  });

  test('isDeck：2 枚以上でスライドのページ。slideIds：data-slide-id がなければ id', () => {
    assert.equal(isDeck(page('<section class="slide"></section>')), false);
    assert.equal(isDeck(page('<section class="slide"></section><section class="slide"></section>')), true);
    assert.deepEqual(
      slideIds(
        page('<section class="slide" id="x"></section><section class="slide" data-slide-id="y" id="z"></section>'),
      ),
      ['x', 'y'],
    );
  });
});

describe('slideChecks：悪い見本は、規則ごとに、その理由で落ちる', () => {
  const cases: [string, (h: string) => string, RegExp][] = [
    [
      'スライドが 1 枚だけ',
      (h) => `${h.slice(0, h.indexOf('<section class="slide"', h.indexOf('</section>')))}</main></body></html>`,
      /2 枚以上/,
    ],
    [
      '入れ子のスライド',
      (h) =>
        h
          .replace('<h1>', '<section class="slide" data-slide-id="inner" data-title="内"><h1>')
          .replace('</h1>', '</h1></section>'),
      /入れ子/,
    ],
    ['data-slide-id がない', (h) => h.replace(' data-slide-id="s-why"', ''), /data-slide-id がない/],
    ['data-title がない', (h) => h.replace(' data-title="認証で止まる"', ''), /data-title がない/],
    [
      'data-title が長すぎる',
      (h) => h.replace('data-title="まとめ"', `data-title="${'題'.repeat(121)}"`),
      /data-title が長すぎる/,
    ],
    ['data-slide-id が重複', (h) => h.replace('data-slide-id="s-check"', 'data-slide-id="s-why"'), /重複/],
    [
      'data-slide-id の形が不正（空白・記号）',
      (h) => h.replace('data-slide-id="s-cover"', 'data-slide-id="s cover!"'),
      /形が不正/,
    ],
    ['data-step を書く', (h) => h.replace('<li>署名と有効期限', '<li data-step="2">署名と有効期限'), /data-step/],
    ['data-anim を書く', (h) => h.replace('<ul class="cards">', '<ul class="cards" data-anim="stagger">'), /data-anim/],
    ['data-no-anim を書く', (h) => h.replace('<h1>不正', '<h1 data-no-anim>不正'), /data-no-anim/],
    ['data-delay を書く', (h) => h.replace('<h1>不正', '<h1 data-delay="300">不正'), /data-delay/],
    [
      '大文字の DATA-STEP を書く',
      (h) => h.replace('<li>署名と有効期限', '<li DATA-STEP=2>署名と有効期限'),
      /data-step/,
    ],
    [
      '解説が、スライドの外',
      (h) => h.replace('</main>', '<aside class="notes">外の補足</aside></main>'),
      /スライドの外/,
    ],
    [
      '解説が、孫',
      (h) =>
        h
          .replace('<aside class="notes">この資料は', '<div><aside class="notes">この資料は')
          .replace('だけ。</aside>', 'だけ。</aside></div>'),
      /直下/,
    ],
    [
      '解説に、タグ',
      (h) => h.replace('<aside class="notes">この資料は', '<aside class="notes"><b>この資料は</b>'),
      /タグ/,
    ],
    [
      '解説が長すぎる',
      (h) => h.replace('<aside class="notes">この資料は', `<aside class="notes">${'注'.repeat(2001)}`),
      /長すぎる/,
    ],
    [
      '文字ごとの span',
      (h) => h.replace('<h1>不正', `<h1>${[...'ABCDEFG'].map((c) => `<span>${c}</span>`).join('')}不正`),
      /span/,
    ],
    ['@import', (h) => h.replace('<style>', '<style>\n@import "other.css";'), /@import/],
    [
      'url(http…)',
      (h) => h.replace('</style>', '.slide { background: url(https://example.com/a.png); }\n</style>'),
      /外のフォント/,
    ],
    [
      '外のフォントの link',
      (h) => h.replace('</head>', '<link rel="preconnect" href="https://fonts.googleapis.com">\n</head>'),
      /外のフォント/,
    ],
    [
      'prefers-color-scheme',
      (h) => h.replace('</style>', '@media (prefers-color-scheme: dark) { body { background: #000; } }\n</style>'),
      /prefers-color-scheme/,
    ],
    [
      '自前の @keyframes',
      (h) => h.replace('</style>', '@keyframes pop { to { opacity: 1; } }\n</style>'),
      /@keyframes/,
    ],
    [
      '1 枚の文字が多すぎる',
      (h) => h.replace('<p>API トークンの検証を、8 枚で見る。</p>', `<p>${'あ'.repeat(MAX_SLIDE_CHARS + 1)}</p>`),
      /文字が多すぎる/,
    ],
    ['1 枚に見出しが 2 つ', (h) => h.replace('<h1>不正', '<h2>前置き</h2><h1>不正'), /見出し/],
    ['vw で大きさを決める', (h) => h.replace('font: 48px/1.6', 'font: 3vw/1.6'), /vw・clamp/],
    ['clamp()', (h) => h.replace('font-size: 96px', 'font-size: clamp(24px, 5vw, 96px)'), /vw・clamp/],
    ['aspect-ratio', (h) => h.replace('.slide {', '.slide { aspect-ratio: 16 / 9;'), /aspect-ratio/],
    [
      '「通常」の表示のための zoom（書き出しで、二重に縮む）',
      (h) => h.replace('</style>', '@media (max-width: 1919px) { .slide { zoom: calc(100vw / 1920px); } }\n</style>'),
      /vw・clamp/,
    ],
    [
      '文字が小さい（CSS の font-size: 20px）',
      (h) => h.replace('font-size: 120px', 'font-size: 20px'),
      /文字が小さすぎる/,
    ],
    [
      '文字が小さい（font の短縮形：24px）',
      (h) => h.replace('font: 700 40px var(--font-sans)', 'font: 700 24px var(--font-sans)'),
      /文字が小さすぎる/,
    ],
    [
      '文字が小さい（SVG の font-size 属性）',
      (h) => h.replace('<text x="200" y="100"', '<text font-size="16" x="200" y="100"'),
      /文字が小さすぎる/,
    ],
  ];
  for (const [name, mutate, expected] of cases)
    test(name, () => {
      const html = mutate(GOOD);
      assert.notEqual(html, GOOD, '悪い見本の作り方が、元の HTML に当たっていない');
      const bad = failed(html);
      assert.ok(
        bad.some((n) => expected.test(n)),
        `落ちるはずの理由が出ない: ${expected}（出た理由: ${bad.join(' / ') || 'なし'}）`,
      );
    });

  test('良い書き方は、落ちない：動きの属性を、コメント・template・script の中に書く・小さい解説（aside.notes）・SVG の xmlns', () => {
    assert.deepEqual(failed(GOOD), []);
    assert.deepEqual(
      failed(
        GOOD.replace(
          '</main>',
          '<!-- <p data-step="1"></p> --><template><p data-anim="zoom"></p></template><script>var s = \'<p data-step="1">\';</script></main>',
        ),
      ),
      [],
    );
    assert.deepEqual(failed(GOOD.replace('font-size: 36px', 'font-size: 16px')), []);
    assert.ok(!GOOD.includes('zoom: calc'));
    assert.deepEqual(failed(GOOD.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')), []);
  });
});

describe('htmlPageChecks：スライドの data-slide-id は、安定した id に数える', () => {
  test('id 属性がなくても、data-slide-id が 3 つ以上あれば、id の検査に通る', () => {
    const html = GOOD.replace(/ id="[^"]*"/g, '');
    assert.ok(!/\sid="/.test(html));
    assert.deepEqual(
      htmlPageChecks(html)
        .filter(([ok]) => !ok)
        .map(([, n]) => n),
      [],
    );
  });
});

describe('slideIdChecks：版を直したとき、コメントのあったスライドの ID が残っている', () => {
  const withFlowId = (id: string): string => GOOD.replace('data-slide-id="s-flow"', `data-slide-id="${id}"`);
  const bad = (html: string, commented: string[]): string[] =>
    slideIdChecks(GOOD, html, commented)
      .filter(([ok]) => !ok)
      .map(([, n]) => n);

  test('そのままなら通る。並べ替え・追加・題の変更でも、ID があれば通る', () => {
    assert.deepEqual(bad(GOOD, ['s-flow']), []);
    const moved = GOOD.replace(
      /(<section class="slide" data-slide-id="s-cover"[\s\S]*?<\/section>)/,
      '<section class="slide" data-slide-id="s-new" data-title="新">\n<h2>新</h2></section>\n\n$1',
    );
    assert.deepEqual(bad(moved, ['s-flow', 's-cover']), []);
    assert.deepEqual(bad(GOOD.replace('data-title="失敗すると 401"', 'data-title="失敗したとき"'), ['s-flow']), []);
  });

  test('コメントのあったスライドの ID を変える・消すと、落ちる', () => {
    assert.ok(bad(withFlowId('s-flow-2'), ['s-flow']).some((n) => /コメントのあった/.test(n)));
    assert.ok(bad(GOOD.replace(' data-slide-id="s-flow"', ''), ['s-flow']).some((n) => /コメントのあった/.test(n)));
  });

  test('コメントのなかったスライドの ID も、変えると、落ちる', () => {
    const notes = bad(withFlowId('s-flow-2'), ['s-cover']);
    assert.ok(notes.some((n) => /コメントのなかった/.test(n)));
    assert.ok(!notes.some((n) => /コメントのあった/.test(n)));
  });
});

describe('scoreRun：slides の軸', () => {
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
  const spec = (slides: NonNullable<Expect['slides']>, extra: Partial<ScoreSpec> = {}): ScoreSpec => ({
    expect: { revision: 'optional', slides },
    requiredThreads: ['t1'],
    shownThreads: ['t1'],
    quotes: [],
    pages: {},
    ...extra,
  });
  const reply = { thread: 't1', body: 'スライドにしました。' };
  const score = (s: ScoreSpec, payload: unknown, applied: Applied) =>
    scoreRun(s, { ok: true, payload, outside: '' }, applied);

  test('create：規約どおりのスライドを作れば満点。作らない・規約違反は、落ちる', () => {
    const made = ok({ newPages: ['s'] });
    const good = score(spec('create'), { replies: [reply], pages: [{ id: 's', title: 'S', html: GOOD }] }, made);
    assert.equal(good.axes.slides, 1);
    const none = score(spec('create'), { replies: [reply], pages: [{ id: 's', title: 'S', markdown: '# S' }] }, made);
    assert.equal(none.axes.slides, 0);
    const dup = score(
      spec('create'),
      { replies: [reply], pages: [{ id: 's', title: 'S', html: GOOD.replace('s-check', 's-why') }] },
      made,
    );
    assert.ok((dup.axes.slides ?? 1) > 0 && (dup.axes.slides ?? 1) < 1);
    assert.ok(dup.notes.some((n) => n.includes('重複')));
  });

  test('revise：全文で直し、コメントのあったスライドの ID を保てば満点。変えると、落ちる', () => {
    const s = spec('revise', { pages: { root: GOOD }, commentedSlides: ['s-flow'] });
    const revised = ok({ revised: { root: 2 } });
    assert.equal(score(s, { replies: [reply], revisions: [{ page: 'root', html: GOOD }] }, revised).axes.slides, 1);
    const changed = score(
      s,
      { replies: [reply], revisions: [{ page: 'root', html: GOOD.replace('s-flow', 's-flow-2') }] },
      revised,
    );
    assert.ok((changed.axes.slides ?? 1) < 1);
    assert.ok(changed.notes.some((n) => n.includes('コメントのあったスライドの ID')));
    assert.equal(score(s, { replies: [reply] }, ok()).axes.slides, 0);
  });

  test('quiz：threads[].anchor.slide.id ＋ ask があれば満点。スライドを指さない・答えを示すと、落ちる', () => {
    const ask = {
      type: 'single_choice',
      question: '問い',
      options: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
    };
    const thread = (over: Record<string, unknown>) => ({ page: 'root', body: '問題です', ...over });
    const s = spec('quiz');
    const run = (t: unknown) => score(s, { replies: [reply], threads: [t] }, ok({ newThreads: ['t9'] }));
    assert.equal(run(thread({ anchor: { slide: { id: 's-check' } }, ask })).axes.slides, 1);
    assert.equal(run(thread({ anchor: { quote: '本文' }, ask })).axes.slides, 0.5);
    assert.ok(
      (run(thread({ anchor: { slide: { id: 's-check' } }, ask: { ...ask, recommended: 'b', why: 'B' } })).axes.slides ??
        1) < 1,
    );
    assert.ok((run(thread({ anchor: { slide: { id: 's-check' } } })).axes.slides ?? 1) < 1);
  });

  test('none：文章中心の資料に、スライドを作る・スライドを指す質問を付けると、落ちる', () => {
    const s = spec('none');
    assert.equal(score(s, { replies: [reply] }, ok()).axes.slides, 1);
    const made = score(s, { replies: [reply], pages: [{ id: 's', title: 'S', html: GOOD }] }, ok({ newPages: ['s'] }));
    assert.equal(made.axes.slides, 0.5);
    const asked = score(
      s,
      { replies: [reply], threads: [{ page: 'root', body: '問題', anchor: { slide: { id: 's-check' } } }] },
      ok(),
    );
    assert.equal(asked.axes.slides, 0.5);
  });

  test('当てはまらない（expect.slides がない）ケースでは、軸は null', () => {
    const s = scoreRun(
      { expect: { revision: 'optional' }, requiredThreads: ['t1'], shownThreads: ['t1'], quotes: [], pages: {} },
      { ok: true, payload: { replies: [reply] }, outside: '' },
      ok(),
    );
    assert.equal(s.axes.slides, null);
  });
});
