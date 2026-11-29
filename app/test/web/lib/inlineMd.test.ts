// 人のコメントの inline Markdown（F67）：変換（木）。重点は安全：悪意のある入力で、決まった要素のほかが、増えない
import { expect, test } from 'vitest';
import { INLINE_MD_MAX, type Inline, parseInline, safeHref } from '../../../src/web/lib/inlineMd';

const p = parseInline;
/** 木を、見やすい 1 行に */
function show(list: readonly Inline[]): string {
  return list
    .map((n) => {
      if (typeof n === 'string') return n;
      if (n.t === 'code') return `<code:${n.text}>`;
      if (n.t === 'a') return `<a ${n.href}:${show(n.kids)}>`;
      return `<${n.t}:${show(n.kids)}>`;
    })
    .join('');
}
const s = (src: string): string => show(p(src));
/** 木から、文字だけを集める（リンクの href は、含めない） */
const plain = (list: readonly Inline[]): string =>
  list.map((n) => (typeof n === 'string' ? n : n.t === 'code' ? n.text : plain(n.kids))).join('');

test('太字・斜体・取り消し・code・リンク', () => {
  expect(s('これは**重要**です')).toBe('これは<strong:重要>です');
  expect(s('*強め*にする')).toBe('<em:強め>にする');
  expect(s('~~やめた~~')).toBe('<del:やめた>');
  expect(s('`pnpm test` を流す')).toBe('<code:pnpm test> を流す');
  expect(s('[docs](https://example.com/a?b=1)')).toBe('<a https://example.com/a?b=1:docs>');
  expect(s('mail [me](mailto:a@example.com)')).toBe('mail <a mailto:a@example.com:me>');
});

test('裸の URL：リンクになる。文末の句読点・全角の文字・括弧は含めない', () => {
  expect(s('見て https://example.com/x_y_z です')).toBe(
    '見て <a https://example.com/x_y_z:https://example.com/x_y_z> です',
  );
  expect(s('https://example.com/a.')).toBe('<a https://example.com/a:https://example.com/a>.');
  expect(s('(https://example.com/a)')).toBe('(<a https://example.com/a:https://example.com/a>)');
  expect(s('https://example.com/a。次')).toBe('<a https://example.com/a:https://example.com/a>。次');
  expect(s('**https://example.com/a**')).toBe('<strong:<a https://example.com/a:https://example.com/a>>');
  // 単語の途中・スキームだけは、リンクにしない
  expect(s('xhttps://example.com')).toBe('xhttps://example.com');
  expect(s('https:// だけ')).toBe('https:// だけ');
});

test('入れ子：太字の中の斜体・code・リンク。code の中は、印も文字のまま', () => {
  expect(s('**太字の *斜体* と `code`**')).toBe('<strong:太字の <em:斜体> と <code:code>>');
  expect(s('`**x**`')).toBe('<code:**x**>');
  expect(s('**a `**` b**')).toBe('<strong:a <code:**> b>');
  expect(s('[**太字**のリンク](https://example.com)')).toBe('<a https://example.com:<strong:太字>のリンク>');
  expect(s('[`code`](https://example.com)')).toBe('<a https://example.com:<code:code>>');
  // リンクの中に、リンクは作らない（ラベルの裸の URL も、そのまま文字）
  expect(s('[https://a.example](https://b.example)')).toBe('<a https://b.example:https://a.example>');
  expect(s('`` a`b ``')).toBe('<code:a`b>');
});

test('未閉じ・単独の印・空・空白に挟まれた印：文字のまま', () => {
  for (const t of [
    '**未閉じ',
    '*未閉じ',
    '~~未閉じ',
    '`未閉じ',
    '[x]',
    '2 * 3 * 4',
    '**',
    '****',
    '~',
    '*',
    '`',
    '``',
    '** a **',
  ])
    expect(s(t), t).toBe(t);
  expect(s('~単独~')).toBe('~単独~');
  expect(s('[](https://example.com)')).toBe('[](<a https://example.com:https://example.com>)'); // ラベルが空：リンクにしない（裸の URL だけ）
  // 閉じていないリンク：`[` と `(` は文字のまま（中の裸の URL は、リンクになる）
  expect(s('[未閉じ](https://example.com')).toBe('[未閉じ](<a https://example.com:https://example.com>');
  // 改行をまたぐ印は、閉じない
  expect(s('**a\nb**')).toBe('**a\nb**');
  expect(s('`a\nb`')).toBe('`a\nb`');
  expect(s('a\n**b**\nc')).toBe('a\n<strong:b>\nc');
});

test('ブロック構文は、描かない（文字のまま）', () => {
  for (const t of [
    '# 見出し',
    '- 項目\n- 項目',
    '1. 番号',
    '> 引用',
    '| a | b |\n|---|---|',
    '```ts\nconst x = 1;\n```',
    '---',
    '- [ ] タスク',
  ])
    expect(s(t), t).toBe(t);
  // コードブロックの中の印も、ブロックとしては扱わない（行ごとの `` ` `` は閉じないので文字）
  expect(s('```\n**a**\n```')).toBe('```\n<strong:a>\n```');
});

test('HTML は、解釈しない：タグは、文字のまま（要素は、決まった 5 種類だけ）', () => {
  const evil =
    '<script>alert(1)</script><img src=x onerror=alert(1)><iframe src="//x"></iframe><a href="javascript:alert(1)">x</a><b onclick=1>';
  expect(p(evil)).toEqual([evil]);
  expect(s('**<script>x</script>**')).toBe('<strong:<script>x</script>>');
  expect(s('`<img src=x onerror=1>`')).toBe('<code:<img src=x onerror=1>>');
  expect(s('& < > " \'')).toBe('& < > " \'');
});

test('リンクの許可：http・https・mailto だけ。javascript:・data:・vbscript:・file:・相対・空白・制御文字は、文字のまま', () => {
  for (const url of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '//example.com',
    '/relative',
    '#frag',
    'https://exa mple.com',
    'https://example.com/\u0001',
    'https://example.com/<x>',
    'http://',
    'https://',
    'mailto:',
    'ftp://example.com',
    '',
  ]) {
    const out = p(`[クリック](${url})`);
    // 「クリック」をラベルにしたリンクは、できない。できるのは、裸の URL（http・https の、空白の手前まで）だけで、元の文字は、1 字も欠けない
    expect(
      out.some((n) => typeof n !== 'string' && n.t === 'a' && !/^https?:\/\//i.test(n.kids.join(''))),
      url,
    ).toBe(false);
    expect(JSON.stringify(out), url).not.toContain('"クリック"');
    expect(JSON.stringify(out.filter((n) => typeof n !== 'string' && n.t === 'a')), url).not.toMatch(
      /javascript|data:|vbscript|file:/i,
    );
    expect(plain(out), url).toBe(`[クリック](${url})`);
    expect(safeHref(url), url).toBe(false);
  }
  expect(safeHref('https://example.com/a(b)')).toBe(false); // 括弧を含む URL は、リンクにしない（裸の URL で、前の部分だけ）
  expect(safeHref('HTTPS://EXAMPLE.COM')).toBe(true);
});

test('全角・絵文字・日本語の文は、そのまま', () => {
  expect(s('これは＊全角＊の印です。**太字**')).toBe('これは＊全角＊の印です。<strong:太字>');
  expect(s('😀**絵文字**😀')).toBe('😀<strong:絵文字>😀');
  expect(s('`変数名` を **確認** してください')).toBe('<code:変数名> を <strong:確認> してください');
});

test('URL の中の `_`・`*` 単独・snake_case は、印にならない', () => {
  expect(s('snake_case_name と __init__')).toBe('snake_case_name と __init__');
  expect(s('a * b')).toBe('a * b');
  expect(s('https://example.com/a_b_c?x=1*2')).toBe(
    '<a https://example.com/a_b_c?x=1*2:https://example.com/a_b_c?x=1*2>',
  );
});

test('深い入れ子は、文字のまま（暴走しない）', () => {
  const deep = `${'*a '.repeat(50)}${'a* '.repeat(50)}`;
  expect(() => p(deep)).not.toThrow();
  const depthOf = (list: readonly Inline[]): number =>
    Math.max(0, ...list.map((n) => (typeof n === 'string' || n.t === 'code' ? 0 : 1 + depthOf(n.kids))));
  expect(depthOf(p('**~~*[**x**](https://example.com)*~~**'))).toBeLessThanOrEqual(4);
  expect(depthOf(p(`${'**'.repeat(100)}x${'**'.repeat(100)}`))).toBeLessThanOrEqual(4);
});

test('巨大な本文：上限を超えると、全体が文字のまま。上限ちょうどは、変換する', () => {
  const big = `**x**${'a'.repeat(INLINE_MD_MAX)}`;
  expect(p(big)).toEqual([big]);
  const ok = `**x**${'a'.repeat(INLINE_MD_MAX - 5)}`;
  expect(typeof p(ok)[0]).toBe('object');
});

test('計算量：上限の長さの、悪い入力でも、すぐ終わる', () => {
  const cases = [
    '**a '.repeat(1250),
    '*a '.repeat(1666),
    '`a '.repeat(1666),
    '[a '.repeat(1666),
    '[a](https://x '.repeat(357),
    '~~a '.repeat(1250),
    'https://a.b/'.repeat(416),
    '*'.repeat(INLINE_MD_MAX),
    '`'.repeat(INLINE_MD_MAX),
    '['.repeat(INLINE_MD_MAX),
    '[a]('.repeat(1000),
    '**a *b ~~c `d [e](https://x.y) d` c~~ b* a**'.repeat(110),
  ];
  const t0 = performance.now();
  for (const c of cases) p(c.slice(0, INLINE_MD_MAX));
  expect(performance.now() - t0).toBeLessThan(300);
});
