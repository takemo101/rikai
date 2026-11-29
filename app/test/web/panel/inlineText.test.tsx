// @vitest-environment jsdom
// 人のコメントの inline Markdown（F67）：描かれる要素は、決まった 5 種類だけ。悪意のある入力で、要素・属性が増えない（SPEC N3）
import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { InlineText } from '../../../src/web/panel/InlineText';

function draw(text: string): HTMLElement {
  const { container } = render(
    <div>
      <InlineText text={text} />
    </div>,
  );
  return container.firstElementChild as HTMLElement;
}
const tags = (el: HTMLElement): string[] => [...el.querySelectorAll('*')].map((e) => e.tagName.toLowerCase());

test('太字・斜体・code・取り消し・リンクが、決まった要素になる。リンクは、rel・target つき', () => {
  const el = draw('**太** *斜* `c` ~~消~~ [l](https://example.com/x) https://example.org/y');
  expect(tags(el)).toEqual(['strong', 'em', 'code', 'del', 'a', 'a']);
  expect(el.querySelector('strong')?.textContent).toBe('太');
  expect(el.querySelector('code')?.textContent).toBe('c');
  for (const a of el.querySelectorAll('a')) {
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  }
  expect(el.querySelectorAll('a')[0]?.getAttribute('href')).toBe('https://example.com/x');
  expect(el.querySelectorAll('a')[1]?.getAttribute('href')).toBe('https://example.org/y');
});

test('悪意のある入力：要素は、増えない（script・img・iframe・on*・style・javascript:・data:）', () => {
  const evil = [
    '<script>window.pwned = 1</script>',
    '<img src=x onerror="window.pwned = 2">',
    '<iframe src="https://example.com"></iframe>',
    '<a href="javascript:window.pwned = 3">x</a>',
    '<svg onload="window.pwned = 4"><circle/></svg>',
    '<p style="color:red" onclick="window.pwned = 5">p</p>',
    '[a](javascript:window.pwned=6)',
    '[b](data:text/html,<script>window.pwned=7</script>)',
    '**<img src=x onerror=1>**',
    '`<script>`',
    '[<img src=x onerror=1>](https://example.com)',
  ].join('\n');
  const el = draw(evil);
  expect(tags(el).filter((t) => !['strong', 'code', 'a'].includes(t))).toEqual([]);
  // 許した要素の中にも、属性は増えない（a は、href・target・rel だけ）
  for (const e of el.querySelectorAll('*')) {
    const names = [...e.attributes].map((a) => a.name).sort();
    expect(names, e.tagName).toEqual(e.tagName === 'A' ? ['href', 'rel', 'target'] : []);
  }
  for (const a of el.querySelectorAll('a')) expect(a.getAttribute('href')).toMatch(/^https:\/\/example\.com/);
  // タグは、文字として残る（見える）
  expect(el.textContent).toContain('<script>window.pwned = 1</script>');
  expect(el.textContent).toContain('<img src=x onerror="window.pwned = 2">');
  expect(el.textContent).toContain('[a](javascript:window.pwned=6)');
  expect(Reflect.get(window, 'pwned')).toBeUndefined();
});

test('印のない文・ブロック構文は、要素を作らず、文字のまま（改行も残る）', () => {
  const t = '# 見出し\n- 項目\n> 引用\n| a | b |\n```\ncode\n```';
  const el = draw(t);
  expect(tags(el)).toEqual([]);
  expect(el.textContent).toBe(t);
});
