// @vitest-environment jsdom
// モーダルの小道具（`lib/modal.ts`）：窓の中で Tab の届く要素・窓の後ろを `inert` に・Tab を窓の中に留める 3 つのやり方（`cycle`・`contain`・`ends`）。
import { afterEach, expect, test, vi } from 'vitest';
import { EMBEDDED_FOCUSABLE, inertSiblings, tabbablesOf, trapTab } from '../../../src/web/lib/modal';

afterEach(() => document.body.replaceChildren());

const html = (s: string): HTMLElement => {
  const el = document.createElement('div');
  el.innerHTML = s;
  document.body.append(el);
  return el;
};
const byId = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

/** Tab（または Shift+Tab）を、`trapTab` に渡す。ブラウザの既定の動き（`preventDefault` されなければ、起きる）を、`prevented` で見る */
function tab(
  root: HTMLElement,
  mode: 'cycle' | 'contain' | 'ends',
  init: { shift?: boolean; key?: string } = {},
  opts = {},
) {
  const preventDefault = vi.fn();
  trapTab({ key: init.key ?? 'Tab', shiftKey: !!init.shift, preventDefault }, root, mode, opts);
  return { prevented: preventDefault.mock.calls.length > 0, at: document.activeElement?.id };
}

const DIALOG =
  '<div id="d"><button id="h" tabindex="-1">題</button><button id="a">A</button><button id="b">B</button><button id="c">C</button></div>';

test('tabbablesOf：DOM の順に、Tab の届くものだけ。使えない・tabindex=-1・隠れている（[hidden]）・窓の後ろ（[inert]）の中のものは、除く', () => {
  const root = html(
    [
      '<button id="a">A</button>',
      '<button id="off" disabled>off</button>',
      '<input id="off2" disabled>',
      '<button id="skip" tabindex="-1">skip</button>',
      '<a id="link" href="#x">link</a>',
      '<div id="tab0" tabindex="0">t</div>',
      '<div hidden><button id="hid">hid</button></div>',
      '<div inert><button id="in">in</button></div>',
      '<textarea id="ta"></textarea>',
    ].join(''),
  );
  expect(tabbablesOf(root).map((e) => e.id)).toEqual(['a', 'link', 'tab0', 'ta']);
});

test('tabbablesOf：枠（iframe）・書ける欄（contenteditable）は、`extra` で足したときだけ', () => {
  const root = html(
    '<button id="a">A</button><iframe id="f"></iframe><div id="ce" contenteditable="true" tabindex="0"></div>',
  );
  expect(tabbablesOf(root).map((e) => e.id)).toEqual(['a', 'ce']);
  expect(tabbablesOf(root, EMBEDDED_FOCUSABLE).map((e) => e.id)).toEqual(['a', 'f', 'ce']);
});

test('inertSiblings：root の兄弟だけを inert に。戻すと、自分が付けたものだけ外す（もとから inert のものは、そのまま）', () => {
  const host = html(
    '<section id="s1"></section><section id="me"></section><section id="s2"></section><section id="pre" inert></section>',
  );
  const undo = inertSiblings(byId('me'));
  expect(byId('me')).not.toHaveAttribute('inert');
  expect(byId('s1')).toHaveAttribute('inert');
  expect(byId('s2')).toHaveAttribute('inert');
  expect(host).not.toHaveAttribute('inert'); // 親・孫は、触らない
  undo();
  expect(byId('s1')).not.toHaveAttribute('inert');
  expect(byId('s2')).not.toHaveAttribute('inert');
  expect(byId('pre')).toHaveAttribute('inert');
});

test('trapTab cycle：いつも自分で回す（DOM の順）。末尾の次は先頭・先頭の前は末尾・窓の外・窓自身からは、先頭（Shift なら末尾）。届くものがなくても、既定の動きは止める', () => {
  const root = html(DIALOG).firstElementChild as HTMLElement;
  byId('a').focus();
  expect(tab(root, 'cycle')).toEqual({ prevented: true, at: 'b' }); // 途中も、自分で動かす
  expect(tab(root, 'cycle')).toEqual({ prevented: true, at: 'c' });
  expect(tab(root, 'cycle')).toEqual({ prevented: true, at: 'a' }); // 末尾 → 先頭
  expect(tab(root, 'cycle', { shift: true })).toEqual({ prevented: true, at: 'c' }); // 先頭 → 末尾
  byId('h').focus(); // 窓の中だが、Tab の届かない要素
  expect(tab(root, 'cycle')).toMatchObject({ at: 'a' });
  root.focus();
  expect(tab(root, 'cycle', { shift: true })).toMatchObject({ at: 'c' });
  const empty = html('<div id="e"></div>').firstElementChild as HTMLElement;
  expect(tab(empty, 'cycle')).toMatchObject({ prevented: true });
});

test('trapTab contain：端と、窓の外・窓自身にいるときだけ、自分で動かす。途中は、ブラウザに任せる。`start`（題）の Shift+Tab は、先頭と同じ', () => {
  const root = html(DIALOG).firstElementChild as HTMLElement;
  const start = byId('h');
  byId('a').focus();
  expect(tab(root, 'contain')).toEqual({ prevented: false, at: 'a' }); // 途中：触らない
  byId('c').focus();
  expect(tab(root, 'contain')).toEqual({ prevented: true, at: 'a' }); // 末尾 → 先頭
  expect(tab(root, 'contain', { shift: true })).toEqual({ prevented: true, at: 'c' }); // 先頭 → 末尾
  start.focus();
  expect(tab(root, 'contain', { shift: true }, { start })).toEqual({ prevented: true, at: 'c' }); // 題 → 末尾
  start.focus();
  expect(tab(root, 'contain', { shift: true })).toEqual({ prevented: false, at: 'h' }); // `start` を渡さなければ、題は端ではない
  const outside = html('<button id="out">外</button>');
  byId('out').focus();
  expect(tab(root, 'contain')).toEqual({ prevented: true, at: 'a' }); // 窓の外 → 先頭
  byId('out').focus();
  expect(tab(root, 'contain', { shift: true })).toEqual({ prevented: true, at: 'c' });
  root.focus();
  expect(tab(root, 'contain')).toMatchObject({ prevented: true, at: 'a' }); // 窓自身 → 先頭
  outside.remove();
});

test('trapTab ends：端だけ、自分で折り返す。途中・窓の外・`start` は、触らない', () => {
  const root = html(DIALOG).firstElementChild as HTMLElement;
  byId('b').focus();
  expect(tab(root, 'ends')).toEqual({ prevented: false, at: 'b' });
  byId('c').focus();
  expect(tab(root, 'ends')).toEqual({ prevented: true, at: 'a' });
  expect(tab(root, 'ends', { shift: true })).toEqual({ prevented: true, at: 'c' });
  byId('h').focus();
  expect(tab(root, 'ends', { shift: true }, { start: byId('h') })).toEqual({ prevented: false, at: 'h' });
  html('<button id="out">外</button>');
  byId('out').focus();
  expect(tab(root, 'ends')).toEqual({ prevented: false, at: 'out' });
  expect(tab(root, 'ends', { shift: true })).toEqual({ prevented: false, at: 'out' });
});

test('trapTab：Tab 以外のキーは、何もしない', () => {
  const root = html(DIALOG).firstElementChild as HTMLElement;
  byId('c').focus();
  for (const mode of ['cycle', 'contain', 'ends'] as const)
    expect(tab(root, mode, { key: 'Enter' })).toEqual({ prevented: false, at: 'c' });
});
