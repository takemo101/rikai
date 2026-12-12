// HTML の書き出しの、**Markdown の書き出し（`exportHtml.ts`）と、HTML のページそのものの書き出し（`exportStandaloneDoc.ts`）の、両方が使う部品**：
// CSP の `<meta>`（`metaCsp`・`isCspMeta`）・外観のボタン（`themeButton`・`icon`・`iconButton`）・外観の保存先とボタンの `id`・`<meta>` の作成・文書の文字列化（`serialize`）。
// どちらの書き出しも、ここを読む（一方が、他方のファイルに、依存しない）。

/** 外観の保存先（`localStorage` のキー）。どの書き出しでも同じ：1 度選べば、ほかの書き出しにも効く */
export const THEME_KEY = 'rikai-html-theme';
/** 外観のボタンの `id` */
export const THEME_BUTTON_ID = 'rk-theme';

/** 同じオリジンから取る（画像・枠の文書）ときの時間切れ（ms）。どの書き出しも同じ */
export const FETCH_TIMEOUT_MS = 30_000;

/** スライドのあるページの書き出しの寸法（px）：操作帯の高さ・縦に並べるカードの最大の幅。CSS（`exportStandaloneDoc.ts`）と実行部（`exportStandaloneScript.ts`）が、同じ値を読む */
export const DECK_BAR_H = 44;
export const DECK_CARD_MAX = 1100;

/** `<meta>` で効かない指示（`sandbox`・`frame-ancestors`・報告先）を除く */
const META_INEFFECTIVE = /^(?:sandbox|frame-ancestors|report-uri|report-to)\b/i;

/**
 * 枠の応答の CSP（HTTP ヘッダ）から、`<meta>` で効く指示だけを取る。通信を止めていない（`connect-src 'none'` がない）CSP は、拒む（隔離を保てない）
 */
export function metaCsp(header: string): string {
  const directives = header
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d && !META_INEFFECTIVE.test(d));
  if (!directives.some((d) => /^connect-src\s+'none'$/i.test(d)))
    throw new Error('枠の CSP が、通信を止める設定ではありません');
  return directives.join('; ');
}

export const isCspMeta = (m: Element): boolean =>
  m.getAttribute('http-equiv')?.toLowerCase() === 'content-security-policy';

/** 属性だけの `<meta>` */
export function metaTag(doc: Document, attrs: Record<string, string>): HTMLMetaElement {
  const m = doc.createElement('meta');
  for (const [k, v] of Object.entries(attrs)) m.setAttribute(k, v);
  return m;
}

/** 文書を、文字列にする（`<style>` を入れたあとに呼ぶ） */
export const serialize = (doc: Document): string => `<!doctype html>\n${doc.documentElement.outerHTML}\n`;

const SVG_NS = 'http://www.w3.org/2000/svg';
export type Shape = [tag: 'path' | 'circle' | 'rect', attrs: Record<string, string>];

/** 線のアイコン（lucide）。`cls`：CSS が、出す・隠すに使う。`fill`：月だけ、塗る */
export function icon(doc: Document, cls: string, shapes: Shape[], fill = 'none'): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({
    class: cls,
    viewBox: '0 0 24 24',
    width: '18',
    height: '18',
    fill,
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }))
    svg.setAttribute(k, v);
  for (const [tag, attrs] of shapes) {
    const el = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}

/** アイコンだけのボタン（名前は `aria-label`・`title`）。見た目・位置は、CSS（`exportCss.ts`） */
export function iconButton(
  doc: Document,
  id: string,
  cls: string,
  label: string,
  ...icons: SVGSVGElement[]
): HTMLButtonElement {
  const b = doc.createElement('button');
  b.type = 'button';
  b.id = id;
  b.className = cls;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(...icons);
  return b;
}

/** ライト／ダークの切り替えのボタン（右上に固定）。太陽・月（画面の外観のボタンと同じ絵）：どちらを出すかは、CSS が、いまの外観で決める。動作は、ホストのスクリプト（`exportScript.ts`・`exportStandaloneScript.ts`） */
export const themeButton = (doc: Document): HTMLButtonElement =>
  iconButton(
    doc,
    THEME_BUTTON_ID,
    'rk-theme',
    'ライトとダークを切り替える',
    icon(doc, 'rk-sun', [
      ['circle', { cx: '12', cy: '12', r: '4' }],
      [
        'path',
        {
          d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41',
        },
      ],
    ]),
    icon(doc, 'rk-moon', [['path', { d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' }]], 'currentColor'),
  );
