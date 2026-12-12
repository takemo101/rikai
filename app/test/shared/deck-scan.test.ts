// 規約の検出（`shared/deck-scan.ts`）：ソースの字句の検査（`scanDeck`・`hasDeck`）。スライドの数え方の規則（`SLIDES_MAX`）は `shared/slides.ts`。
import { describe, expect, test } from 'vitest';
import { hasDeck, RAW_TEXT_ELEMENTS, scanDeck } from '../../src/shared/deck-scan';
import { indexHtml } from '../../src/shared/html-index';
import { SLIDES_MAX } from '../../src/shared/slides';

describe('hasDeck：規約の検出（ソースの字句）', () => {
  const sl = (attrs = 'class="slide"', body = 'x') => `<section ${attrs}>${body}</section>`;
  test('2 枚以上で、スライドのあるページ・1 枚だけ・0 枚は、そうでない', () => {
    expect(hasDeck(sl() + sl())).toBe(true);
    expect(hasDeck(sl())).toBe(false);
    expect(hasDeck('<main><h1>t</h1></main>')).toBe(false);
    expect(hasDeck('')).toBe(false);
  });
  test('class の語・属性の順・大文字のタグ・引用符の種類・引用符なし', () => {
    expect(hasDeck(`${sl('id="a" class="foo slide bar"')}${sl("class='slide' data-title='x'")}`)).toBe(true);
    expect(hasDeck(`<SECTION CLASS="slide">a</SECTION><Section class=slide>b</Section>`)).toBe(true);
    expect(hasDeck(`${sl('class="  slide\n\tbig "')}${sl('class="slide"')}`)).toBe(true);
  });
  test('class の語が違うもの（slides・my-slide・SLIDE）・section 以外は、数えない', () => {
    expect(hasDeck(sl('class="slides"') + sl('class="my-slide"') + sl('class="SLIDE"'))).toBe(false);
    expect(scanDeck(sl('class="slides"') + sl('class="slide-x"') + sl('class="slider"')).slides).toBe(0);
    expect(hasDeck(`${sl()}<div class="slide">b</div>`)).toBe(false); // div.slide は、数えない
    expect(hasDeck('<div class="slide">a</div><div class="slide">b</div>')).toBe(false);
    expect(hasDeck('<sectionx class="slide">a</sectionx><section-y class="slide">b</section-y>')).toBe(false);
    expect(hasDeck(sl('data-class="slide"') + sl('title="class=slide"'))).toBe(false);
  });
  test('入れ子の section.slide は、外側だけを数える', () => {
    expect(hasDeck(sl('class="slide"', sl() + sl() + sl()))).toBe(false); // 外側 1 枚
    expect(scanDeck(sl('class="slide"', sl() + sl()) + sl()).slides).toBe(2);
    // 外側が section.slide でなければ、中の slide は数える
    expect(hasDeck(`<section class="deck">${sl()}${sl()}</section>`)).toBe(true);
  });
  test('コメント・script・style・textarea・title・template の中は、数えない（実行時に作るものも数えない）', () => {
    expect(hasDeck(`<!-- ${sl()}${sl()} -->`)).toBe(false);
    expect(scanDeck(`<!-- a > b ${sl()}${sl()}${sl()} -->${sl()}`).slides).toBe(1); // コメントの中の > で、終わらない
    expect(hasDeck(`<script>const a = '${sl()}${sl()}';</script>`)).toBe(false);
    expect(hasDeck(`<script>document.body.innerHTML = '<section class="slide"></section>'.repeat(3)</script>`)).toBe(
      false,
    );
    expect(hasDeck(`<style>/* ${sl()}${sl()} */</style>`)).toBe(false);
    expect(hasDeck(`<textarea>${sl()}${sl()}</textarea>`)).toBe(false);
    expect(hasDeck(`<title>${sl()}${sl()}</title>`)).toBe(false);
    expect(hasDeck(`<template>${sl()}${sl()}</template>`)).toBe(false);
    expect(hasDeck(`<template><template>${sl()}</template>${sl()}</template>${sl()}`)).toBe(false);
    expect(hasDeck(`<template>${sl()}</template>${sl()}${sl()}`)).toBe(true);
    expect(hasDeck(`<script>1</script>${sl()}<!-- c -->${sl()}`)).toBe(true);
  });
  // 枠の橋は、スクリプトありの文書で `querySelectorAll('section.slide')` を数える。この 5 要素の中身は、文字として扱われ、要素にならない（`where-html.ts` の `indexHtml` も飛ばす）
  test.each(['noscript', 'iframe', 'xmp', 'noembed', 'noframes'])('%s の中の section.slide は、数えない', (tag) => {
    expect(scanDeck(`<${tag}>${sl()}${sl()}</${tag}>`).slides).toBe(0);
    expect(hasDeck(`<${tag}>${sl()}${sl()}</${tag}>`)).toBe(false);
    expect(hasDeck(`<${tag}>${sl()}</${tag}>${sl()}${sl()}`)).toBe(true); // 終了タグのあとは、数える
    expect(hasDeck(`${sl()}<${tag}>x ${sl()}`)).toBe(false); // 閉じていない：以降は、数えない（script と同じ）
    expect(hasDeck(`<${tag.toUpperCase()}>${sl()}${sl()}</${tag.toUpperCase()}>`)).toBe(false);
  });
  test('script の終わりは、大文字・小文字を区別しない・閉じていない script 以降は、数えない', () => {
    expect(hasDeck(`<SCRIPT>x</SCRIPT>${sl()}${sl()}`)).toBe(true);
    expect(hasDeck(`${sl()}<script>x ${sl()}${sl()}`)).toBe(false);
    expect(hasDeck(`${sl()}<!-- 閉じていないコメント ${sl()}`)).toBe(false);
  });
  test('hidden・display:none のスライドも数える（橋の querySelectorAll と同じ）', () => {
    expect(hasDeck(sl('class="slide" hidden') + sl('class="slide" style="display:none"'))).toBe(true);
  });
  test('data-no-deck（body・html）は、スライドとして扱わない・ほかの要素のものは、無関係', () => {
    expect(hasDeck(`<body data-no-deck>${sl()}${sl()}</body>`)).toBe(false);
    expect(hasDeck(`<HTML DATA-NO-DECK><body>${sl()}${sl()}</body></HTML>`)).toBe(false);
    expect(hasDeck(`<html lang="ja" data-no-deck=""><body>${sl()}${sl()}`)).toBe(false);
    expect(hasDeck(`<body>${sl('class="slide" data-no-deck')}${sl()}</body>`)).toBe(true);
    expect(hasDeck(`<body title="data-no-deck">${sl()}${sl()}</body>`)).toBe(true);
    expect(hasDeck(`<body><div data-no-deck>${sl()}${sl()}</div></body>`)).toBe(true);
  });
  test('200 枚で数えるのをやめる', () => {
    const many = sl().repeat(SLIDES_MAX + 50);
    expect(scanDeck(many).slides).toBe(SLIDES_MAX);
  });
  test('敵意のある入力（閉じていないタグ・壊れた属性・<> だけ・巨大）で、止まらず、例外もない', () => {
    for (const src of [
      '<',
      '<<<<',
      '<section',
      '<section class="slide',
      '<section class=',
      '<!--',
      '<!',
      '<?',
      '</',
      '</section',
      '<a b="',
      "<a b='c",
      '< section class="slide">',
      '<section\nclass="slide"\n>',
      '\u0000<section class="slide">',
    ])
      expect(() => hasDeck(src)).not.toThrow();
    expect(hasDeck('<section\nclass="slide"\n>a</section><section\nclass="slide"\n>b</section>')).toBe(true);
    expect(hasDeck('< section class="slide">a</section>< section class="slide">b</section>')).toBe(false);
    const big = `${'<'.repeat(200_000)}${'<a '.repeat(100_000)}`;
    const t = Date.now();
    hasDeck(big);
    expect(Date.now() - t).toBeLessThan(2000);
  });
  test('閉じタグが足りなくても、外側の slide の中は数えない（入れ子の数え方が、後ろへ漏れない）', () => {
    expect(scanDeck(`<section class="slide">${sl()}</section>${sl()}`).slides).toBe(2);
  });
});

describe('RAW_TEXT_ELEMENTS：読み取り器（html-index）と同じ集合', () => {
  test.each([...RAW_TEXT_ELEMENTS])('%s の中身は、hasDeck も indexHtml も、要素として数えない', (tag) => {
    const sl = '<section class="slide">x</section>';
    expect(hasDeck(`<${tag}>${sl}${sl}</${tag}>`)).toBe(false);
    expect(indexHtml(`<body><${tag}>${sl}</${tag}></body>`)?.byTag.get('section')).toBeUndefined();
    expect(indexHtml(`<body><${tag}>x</${tag}>${sl}</body>`)?.byTag.get('section')).toHaveLength(1);
  });
});
