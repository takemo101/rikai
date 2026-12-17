// @vitest-environment jsdom
// 「HTML を保存」の CSS（F71）：画面の CSS から、書き出す文書の要素に当たる規則だけを取る（画面にだけ要る規則・印刷・カーソルは、取らない）。
import { afterEach, expect, test } from 'vitest';
import { BOARD_IDS } from '../../../src/web/doc/export/exportBoardScript';
import { EXPORT_CSS, pageRules, pruneCss } from '../../../src/web/doc/export/exportCss';
import { FLOW_IDS } from '../../../src/web/doc/export/exportFlowScript';
import { SHELL_CSS } from '../../../src/web/doc/export/exportShellCss';

afterEach(() => {
  document.head.replaceChildren();
});

/** CSS を、画面に読み込んだ状態にして、その規則を返す */
function rulesOf(css: string): CSSRule[] {
  const s = document.createElement('style');
  s.textContent = css;
  document.head.append(s);
  return pageRules();
}
const docWith = (body: string): Document => {
  const d = document.implementation.createHTMLDocument('');
  d.body.innerHTML = body;
  return d;
};

test('書き出す文書の要素に当たる規則だけを取る。当たらない規則（コメントの強調・上のバーなど）は、外れる', () => {
  const css = `
    :root { --ink: #111; }
    .md p { margin: 1px; }
    mark.hl { background: yellow; }
    #top { height: 44px; }
    .md .gone { color: red; }
  `;
  const out = pruneCss(rulesOf(css), docWith('<article class="md"><p>x</p></article>'));
  expect(out).toContain('.md p{');
  expect(out).toContain(':root{');
  expect(out).not.toContain('mark.hl');
  expect(out).not.toContain('#top');
  expect(out).not.toContain('.gone');
});

test('セレクタの並びは、当たるものだけ残す。:is() の中のカンマで、割らない', () => {
  const css = ':is(#article, .cmpcell.md, .msg .body.md) > svg, .absent svg { max-width: 100%; }';
  const out = pruneCss(rulesOf(css), docWith('<article id="article"><svg></svg></article>'));
  expect(out).toContain(':is(#article, .cmpcell.md, .msg .body.md) > svg{');
  expect(out).not.toContain('.absent');
});

test('疑似要素・操作の状態（:hover など）は、要素に当たるかで判定して、そのまま取る', () => {
  const css =
    '.md a:hover { text-decoration: underline; } .md blockquote::before { content: ""; } .md li::marker { color: red; }';
  const out = pruneCss(
    rulesOf(css),
    docWith('<article class="md"><a href="#">a</a><blockquote>q</blockquote></article>'),
  );
  expect(out).toContain('.md a:hover{');
  expect(out).toContain('.md blockquote::before{');
  expect(out).not.toContain('li::marker'); // li がない
});

test('@media の中は、当たる規則が残れば、条件ごと取る。@media print・@font-face は、取らない', () => {
  const css = `
    @media (max-width: 760px) { .md p { font-size: 14px; } #top { padding: 0; } }
    @media (max-width: 600px) { #top { gap: 2px; } }
    @media print { .md p { color: black; } }
    @font-face { font-family: "X"; src: url(x.woff2); }
  `;
  const out = pruneCss(rulesOf(css), docWith('<article class="md"><p>x</p></article>'));
  expect(out).toContain('@media (max-width: 760px){.md p{font-size: 14px');
  expect(out).not.toContain('#top');
  expect(out).not.toContain('print');
  expect(out).not.toContain('@font-face');
});

test('cursor は取らない（押しても何も起きない：zoom-in を出さない）。ほかの宣言と、url("data:…;…") の中の ; は、そのまま', () => {
  const css = '.md img { cursor: zoom-in; max-width: 100%; background: url("data:image/svg+xml;utf8,<svg/>"); }';
  const out = pruneCss(rulesOf(css), docWith('<article class="md"><img src="a"></article>'));
  expect(out).not.toContain('cursor');
  expect(out).toContain('max-width: 100%');
  expect(out).toContain('data:image/svg+xml;utf8,<svg/>');
});

test('[data-theme] の規則は、いまは属性がなくても、取る（書き出した文書のボタンが、あとから付ける）。ほかの data-* は、当たらなければ外れる', () => {
  const css = `
    :root[data-theme="dark"] { color-scheme: dark; }
    :root[data-theme="light"] { color-scheme: light; }
    :root[data-view-size="small"] #article { --fz: 0.9; }
    :root[data-theme="dark"] .absent { color: red; }
  `;
  const out = pruneCss(rulesOf(css), docWith('<article id="article"></article>'));
  expect(out).toContain(':root[data-theme="dark"]{color-scheme: dark');
  expect(out).toContain(':root[data-theme="light"]{color-scheme: light');
  expect(out).not.toContain('data-view-size'); // 表示の設定（F66）は、反映しない
  expect(out).not.toContain('.absent');
});

test('書き出し専用の CSS：本文の幅（720px）。図・太陽／月は、data-theme の有効な値で切り替える（OS がダークでライトを選んだときも正しい）。ボタンは、印刷で隠す', () => {
  expect(EXPORT_CSS).toContain('#article{max-width:720px');
  // 既定（OS の設定）：ダークで、ライトを選んでいない（data-theme が light でない）ときだけ、ダーク用
  expect(EXPORT_CSS).toContain(
    '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-light,:root:not([data-theme=light]) .rk-sun{display:none}',
  );
  // 利用者が選んだ値：OS の設定より優先
  expect(EXPORT_CSS).toContain(':root[data-theme=dark] .rk-light,:root[data-theme=dark] .rk-sun{display:none}');
  expect(EXPORT_CSS).toContain(':root[data-theme=dark] .rk-dark,:root[data-theme=dark] .rk-moon{display:block}');
  expect(EXPORT_CSS).toMatch(/\.rk-theme\{position:fixed;[^}]*width:36px;height:36px/);
  expect(EXPORT_CSS).toContain('.rk-theme:focus-visible{outline:2px solid var(--accent)');
  expect(EXPORT_CSS.match(/@media print/g)).toHaveLength(1);
  expect(EXPORT_CSS).toContain('@media print{.rk-theme,.rk-mdbtn{display:none!important}}');
});

test('フロー・ボードの共通の規則（SHELL_CSS）が当てる一覧の id は、両方の実行部の id と同じ（片方だけ変えると、一覧の幅・開閉が効かなくなる）', () => {
  expect(FLOW_IDS.side).toBe('side');
  expect(BOARD_IDS.side).toBe('side');
  expect(SHELL_CSS.some((r) => r.startsWith('#side{'))).toBe(true);
});
