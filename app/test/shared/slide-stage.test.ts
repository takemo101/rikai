// スライド表示の土台の CSS（F73：`SLIDE_BASE_CSS`）：**外へ読みに行かない**（N1：`@import`・`url(`・`http`・`expression`・`javascript:` を持たない）・
// **静止した 1 枚の絵**（`@keyframes`・`animation`・`transition` を持たない）・文字の索引を壊さない（`content:` を持たない）・
// `!important` は幾何（位置・大きさ・表示）にだけ・セレクターは deck の `<html>` に閉じる（通常の表示に、何も効かない）。
// `frameDocument` が deck のとき、土台の `<style>` を AI の中身より前に 1 回だけ差し込む。実際のレイアウトは、実際の Chrome の e2e（`e2e/slides.spec.ts`）。
import { describe, expect, test } from 'vitest';
import { frameDocument } from '../../src/server/appframe-bridge';
import { SLIDE_BASE_CSS, SLIDE_H, SLIDE_W } from '../../src/shared/slide-stage';

/** 最上位の通常の規則（`@` で始まる規則は、読まない：土台は、持たない） */
const rules = (css: string): { sel: string; body: string }[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: (m[1] ?? '').trim(), body: m[2] ?? '' }));

describe('`SLIDE_BASE_CSS`：外へ読みに行かない・動かない・索引を壊さない', () => {
  test('`@import`・`url(`・`http`・`expression`・`javascript:`・`behavior`・`-moz-binding`・`</style` を含まない（N1）', () => {
    for (const bad of [
      '@import',
      'url(',
      'http',
      '//',
      'expression',
      'javascript:',
      'behavior',
      '-moz-binding',
      '</style',
      '<script',
      '@font-face',
      'src:',
    ]) {
      expect(SLIDE_BASE_CSS, bad).not.toContain(bad);
    }
  });

  test('スライドは静止した 1 枚の絵：`@keyframes`・`animation`・`transition`・`@property` を持たない', () => {
    for (const bad of ['@keyframes', '@property', 'animation', 'transition', 'rk-fade', 'data-rk-in', 'data-rk-hide'])
      expect(SLIDE_BASE_CSS, bad).not.toContain(bad);
    expect(SLIDE_BASE_CSS).not.toMatch(/(^|[^a-z-])@/); // `@` の規則は、1 つもない
  });

  test('`content:` を持たない（疑似要素の文字を足さない：文字の索引に、関わらない）', () => {
    expect(SLIDE_BASE_CSS).not.toMatch(/(^|[;\s{])content\s*:/);
  });

  test('セレクターは、すべて `html[data-rk-deck]` から始まる（通常の表示・ほかの枠に、何も効かない）。使う属性は、`data-rk-deck`・`data-rk-cur` だけ', () => {
    const rs = rules(SLIDE_BASE_CSS);
    expect(rs.length).toBeGreaterThan(0);
    for (const r of rs) {
      for (const sel of r.sel.split(',')) {
        expect(sel.trim().startsWith('html[data-rk-deck]'), sel).toBe(true);
        for (const a of sel.matchAll(/\[(data-[a-z-]+)/g)) expect(['data-rk-deck', 'data-rk-cur'], sel).toContain(a[1]);
      }
    }
  });

  test('`!important` は、幾何（位置・大きさ・表示・はみ出し）だけ。色・文字・`transform`・`opacity` には付けない（AI の見た目を、取り上げない）', () => {
    const props = new Set<string>();
    for (const m of SLIDE_BASE_CSS.matchAll(/([a-z-]+):[^;{}]*!important/g)) props.add(m[1] as string);
    const geometry = new Set([
      'overflow',
      'margin',
      'padding',
      'width',
      'height',
      'display',
      'position',
      'left',
      'top',
      'max-width',
      'max-height',
      'aspect-ratio',
      'box-sizing',
    ]);
    for (const p of props) expect(geometry.has(p), p).toBe(true);
    for (const bad of ['color', 'background', 'font', 'transform', 'opacity', 'visibility', 'outline'])
      expect(props.has(bad), bad).toBe(false);
    // 規則の中の宣言は、すべて `!important`（幾何は、AI の CSS に負けない）
    for (const r of rules(SLIDE_BASE_CSS))
      for (const d of r.body.split(';').filter((x) => x.trim() !== '')) expect(d, d).toContain('!important');
  });

  test('舞台は 1920×1080 に固定：現在のスライドだけ出し、ほかは `display:none`・解説（`aside.notes`）は出さない', () => {
    expect(SLIDE_W).toBe(1920);
    expect(SLIDE_H).toBe(1080);
    expect(SLIDE_BASE_CSS).toContain(`width:${SLIDE_W}px!important;height:${SLIDE_H}px!important`);
    expect(SLIDE_BASE_CSS).toContain('section.slide:not([data-rk-cur]){display:none!important}');
    expect(SLIDE_BASE_CSS).toContain('aside.notes{display:none!important}');
  });
});

describe('枠の文書：土台の CSS の差し込み', () => {
  test('deck の枠の文書：土台の `<style>` は 1 つだけ・橋・AI の中身より前。ほかの `<style>`（動きの CSS）は、ない', () => {
    const content = '<section class="slide"><h1>一</h1></section>';
    for (const c of [content, `<style>body{color:var(--color-ink)}</style>${content}`]) {
      const doc = frameDocument(c, 'light', { page: true, deck: true });
      expect(doc).toContain(`<style>${SLIDE_BASE_CSS}</style>`);
      expect(doc.split(SLIDE_BASE_CSS)).toHaveLength(2); // 1 回だけ
      expect(doc.indexOf(SLIDE_BASE_CSS)).toBeLessThan(doc.indexOf('<script>'));
      expect(doc.indexOf(SLIDE_BASE_CSS)).toBeLessThan(doc.lastIndexOf(c));
      expect(doc).not.toContain('@keyframes');
      expect(doc).not.toContain('rk-fade-up');
    }
  });

  test('deck でない文書には、入らない', () => {
    const c = '<section class="slide"><h1>一</h1></section>';
    for (const doc of [
      frameDocument(c, 'light', { page: true }),
      frameDocument(c, 'light'),
      frameDocument(c, 'light', { page: true, deck: false }),
    ]) {
      expect(doc).not.toContain(SLIDE_BASE_CSS);
      expect(doc).not.toContain('data-rk-deck');
    }
  });
});
