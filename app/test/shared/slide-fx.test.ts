// スライド表示の動きの CSS（F73・SL4：`SLIDE_FX_CSS`）：**外へ読みに行かない**（N1：`@import`・`url(`・`http`・`expression`・`javascript:` を持たない）・
// 文字の索引を壊さない（`content:` は、`count-up` と `flow` の `::after` だけ：疑似要素は、文字の索引に入らない）・セレクターは、deck の `<html>` に閉じる（通常の表示に、何も効かない）・
// `!important` は、隠す・動きを止める・枠線の強調だけ・カタログの名前と、橋が受ける名前が合う・待ち時間。実際の動きは、実際の Chrome の e2e（`e2e/slide-fx.spec.ts`）。
import { describe, expect, test } from 'vitest';
import { frameDocument } from '../../src/server/appframe-bridge';
import {
  ANIM_NAMES,
  fxWaitMs,
  SLIDE_BASE_CSS,
  SLIDE_ENTER_MS,
  SLIDE_FX_CSS,
  SLIDE_TR_MS,
} from '../../src/shared/slide-fx';

/** 最上位の通常の規則（`@keyframes`・`@property` の中は、読まない） */
const rules = (css: string): { sel: string; body: string }[] => {
  const out: { sel: string; body: string }[] = [];
  let depth = 0;
  let head = '';
  let at = false;
  let body = '';
  for (const ch of css) {
    if (ch === '{') {
      if (depth === 0) {
        head = head.trim();
        at = head.startsWith('@');
        body = '';
      } else if (depth >= 1 && !at) body += ch;
      depth++;
      continue;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) {
        if (!at) out.push({ sel: head, body });
        head = '';
        continue;
      }
      if (!at) body += ch;
      continue;
    }
    if (depth === 0) head += ch;
    else if (!at) body += ch;
  }
  return out;
};

describe('`SLIDE_FX_CSS`：外へ読みに行かない・索引を壊さない', () => {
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
      expect(SLIDE_FX_CSS, bad).not.toContain(bad);
    }
  });

  test('`content:` は、`count-up` と `flow` の `::after` だけ（疑似要素：文字の索引に入らない）', () => {
    const withContent = rules(SLIDE_FX_CSS).filter((r) => /(^|[;\s])content\s*:/.test(r.body));
    expect(withContent.map((r) => r.sel)).toEqual([
      'html[data-rk-deck] [data-rk-in=count-up]::after',
      'html[data-rk-deck] [data-anim=flow]::after',
    ]);
    expect(withContent[0]?.body).toContain('content:counter(rk-n)');
    expect(withContent[1]?.body).toContain("content:''");
  });

  test('セレクターは、すべて `html[data-rk-deck]` から始まる（通常の表示・ほかの枠に、何も効かない）。使う属性は、橋が付ける `data-rk-*` と、AI が書く `data-anim`・`data-no-anim` だけ', () => {
    for (const r of rules(SLIDE_FX_CSS)) {
      for (const sel of r.sel.split(',')) {
        expect(sel.trim().startsWith('html[data-rk-deck]'), sel).toBe(true);
        for (const a of sel.matchAll(/\[(data-[a-z-]+)/g)) {
          expect(
            a[1] === 'data-anim' || a[1] === 'data-no-anim' || (a[1] ?? '').startsWith('data-rk-'),
            `${sel}：${a[1]}`,
          ).toBe(true);
        }
      }
    }
    // `@keyframes` と `@property` は、`rk-` の名前だけ（AI の動き・変数と、ぶつからない）
    for (const m of SLIDE_FX_CSS.matchAll(/@keyframes\s+([\w-]+)/g)) expect(m[1]?.startsWith('rk-'), m[1]).toBe(true);
    for (const m of SLIDE_FX_CSS.matchAll(/@property\s+(--[\w-]+)/g))
      expect(m[1]?.startsWith('--rk-'), m[1]).toBe(true);
  });

  test('`!important` を使うのは、隠す（`opacity`・`visibility`）・動きを止める（`animation`・`transition`）・枠線の強調（`outline`）だけ。`transform` には付けない（AI の動きを、取り上げない）', () => {
    const props = new Set<string>();
    for (const m of SLIDE_FX_CSS.matchAll(/([a-z-]+):[^;{}]*!important/g)) props.add(m[1] as string);
    expect([...props].sort()).toEqual(['animation', 'opacity', 'outline', 'transition', 'visibility']);
    expect(SLIDE_FX_CSS).not.toMatch(/transform[^;}]*!important/);
    expect(SLIDE_FX_CSS).toContain('[data-rk-hide]{opacity:0!important;visibility:hidden!important}');
    // 隠すとき `display` には触れない（レイアウトを保つ：出てきたとき、ほかの部品が動かない）
    expect(rules(SLIDE_FX_CSS).find((r) => r.sel.includes('[data-rk-hide]'))?.body).not.toContain('display');
  });

  test('カタログ：`data-anim` の名前（`ANIM_NAMES`）は、すべて CSS に入場の規則がある。切り替えは 3 種（`fade`・`slide`・`zoom`）＋ `jump`。`calm`・`none` の規則がある', () => {
    expect([...ANIM_NAMES]).toEqual([
      'fade-up',
      'fade-right',
      'fade-left',
      'zoom',
      'blur-in',
      'stagger',
      'count-up',
      'draw',
    ]);
    for (const n of ANIM_NAMES) {
      const key = n === 'stagger' ? '[data-rk-in=stagger]>*' : `[data-rk-in=${n}]`;
      expect(SLIDE_FX_CSS, n).toContain(key);
    }
    for (const k of ['fade', 'slide', 'zoom']) expect(SLIDE_FX_CSS).toContain(`[data-rk-tr-kind=${k}]`);
    expect(SLIDE_FX_CSS).toContain('[data-rk-tr=jump]');
    expect(SLIDE_FX_CSS).toContain('[data-rk-in=calm]');
    expect(SLIDE_FX_CSS).toContain('[data-rk-motion=calm]');
    expect(SLIDE_FX_CSS).toMatch(
      /\[data-rk-motion=none\] \*,[^{]*\{animation:none!important;transition:none!important\}/,
    );
    // `stagger`：子の動きに、順に遅れを付ける（12 まで）
    expect(SLIDE_FX_CSS).toContain('>:nth-child(12){animation-delay:990ms}');
    expect(SLIDE_FX_CSS).not.toContain('>:nth-child(13)');
  });

  test('`count-up`：本物の文字は、そのまま（`color: transparent` ではなく、`-webkit-text-fill-color` で隠し、疑似要素が `currentcolor` で数える）。`flow`：`calm`・`none`・`data-no-anim` では出さない', () => {
    const cu = rules(SLIDE_FX_CSS).find((r) => r.sel === 'html[data-rk-deck] [data-rk-in=count-up]');
    expect(cu?.body).toContain('-webkit-text-fill-color:transparent');
    expect(cu?.body).not.toMatch(/(^|;)color:/);
    const flowOff = rules(SLIDE_FX_CSS).find(
      (r) => r.sel.includes('[data-anim=flow]::after') && r.body.includes('display:none'),
    );
    for (const k of ['[data-rk-motion=calm]', '[data-rk-motion=none]', '[data-no-anim]'])
      expect(flowOff?.sel, k).toContain(k);
  });
});

describe('枠の文書と待ち時間', () => {
  test('deck の枠の文書：動きの CSS は、土台の CSS のあと・橋・AI の中身より前。deck でない文書には、入らない', () => {
    const content = '<section class="slide"><h1>一</h1></section>';
    for (const [c, deck] of [
      [content, true],
      [`<style>body{color:var(--color-ink)}</style>${content}`, true],
    ] as const) {
      const doc = frameDocument(c, 'light', { page: true, deck });
      expect(doc).toContain(`<style>${SLIDE_FX_CSS}</style>`);
      expect(doc.indexOf(SLIDE_BASE_CSS)).toBeLessThan(doc.indexOf(SLIDE_FX_CSS));
      expect(doc.indexOf(SLIDE_FX_CSS)).toBeLessThan(doc.indexOf('<script>'));
      expect(doc.indexOf(SLIDE_FX_CSS)).toBeLessThan(doc.lastIndexOf(c));
      expect(doc.split(SLIDE_FX_CSS)).toHaveLength(2); // 1 回だけ
      expect(frameDocument(c, 'light', { page: true })).not.toContain('rk-fade-up');
      expect(frameDocument(c, 'light')).not.toContain('rk-fade-up');
    }
  });

  test('`fxWaitMs`：`none` は 0・切り替えなしの切り替えは 0・`calm` は短い・標準は、動きの長さ（CSS の長さ以上）', () => {
    expect(fxWaitMs('none', 'slide', 'transition')).toBe(0);
    expect(fxWaitMs('none', 'slide', 'enter')).toBe(0);
    expect(fxWaitMs('full', 'none', 'transition')).toBe(0);
    expect(fxWaitMs('full', 'none', 'enter')).toBe(SLIDE_ENTER_MS); // 入場は、切り替えの種類に関係しない
    expect(fxWaitMs('calm', 'slide', 'transition')).toBe(350);
    expect(fxWaitMs('full', 'slide', 'transition')).toBe(SLIDE_TR_MS);
    // CSS の最長の動きより長い（親が、これだけ待てば、動きは終わっている）
    const secs = [...SLIDE_FX_CSS.matchAll(/animation:rk-tr-(?:next|prev|zoom|fade) (\d*\.?\d+)s/g)].map(
      (m) => Number(m[1]) * 1000,
    );
    expect(secs.length).toBeGreaterThan(0);
    for (const ms of secs) expect(SLIDE_TR_MS).toBeGreaterThanOrEqual(ms);
    const ins = rules(SLIDE_FX_CSS)
      .filter((r) => r.sel.includes('[data-rk-in=') && !r.sel.includes('count-up'))
      .map((r) => Number(/animation:rk-[\w-]+ (\d*\.?\d+)s/.exec(r.body)?.[1] ?? Number.NaN) * 1000)
      .filter((ms) => !Number.isNaN(ms));
    expect(ins.length).toBeGreaterThanOrEqual(7); // fade-up・stagger・fade-right・fade-left・zoom・blur-in・calm・draw
    for (const ms of ins) expect(SLIDE_ENTER_MS).toBeGreaterThanOrEqual(ms);
  });
});
