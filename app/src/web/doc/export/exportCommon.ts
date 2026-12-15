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

/** ファイル全体の上限（バイト）。超えたら、保存しない（HTML・PowerPoint の書き出しが、同じ値を使う） */
export const MAX_BYTES = 50 * 1024 * 1024;

/** 利用者に、そのまま見せてよい失敗（文言つき）。それ以外の失敗は、一般の文言にする（`exportFailureMessage`） */
export class ExportError extends Error {}

/** 失敗（`e`）を、トーストの文言にする：`ExportError` はそのまま・それ以外は、`fallback`（一般の文言） */
export const exportFailureMessage = (e: unknown, fallback: string): string =>
  e instanceof ExportError ? e.message : fallback;

/** 保存したファイルの大きさの表示（`12.3 MB`・1 MB 未満は `640 KB`） */
export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** 文字列を UTF-8 にしたときのバイト数（`Blob` の大きさと同じ：対になっていないサロゲートは、U+FFFD の 3 バイト）。上限を見るためだけに、最大 50MB の複製を作らない */
function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** 検査（`problems`：空なら安全）を通り、`MAX_BYTES` を超えない書き出しだけを通す。通らなければ、`ExportError`（保存しない）。どの書き出しも、この検査を通る */
export function assertExportable(html: string, problems: readonly string[]): void {
  if (problems.length) throw new ExportError('書き出した HTML の安全の検査に通らなかったため、保存できませんでした');
  if (utf8Length(html) > MAX_BYTES)
    throw new ExportError(
      `HTML が大きすぎます（${MAX_BYTES / 1024 / 1024} MB の上限）。画像を減らすか、小さくしてください`,
    );
}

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

/** 外観の絵（lucide：sun・moon）。外観のボタン（`themeButton`）と、フローの書き出しの外観の選び（`exportFlowDom.ts`）が、同じ線を使う */
export const SUN_SHAPES: Shape[] = [
  ['circle', { cx: '12', cy: '12', r: '4' }],
  [
    'path',
    {
      d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41',
    },
  ],
];
export const MOON_SHAPES: Shape[] = [['path', { d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' }]];

/** ライト／ダークの切り替えのボタン（右上に固定）。太陽・月（画面の外観のボタンと同じ絵）：どちらを出すかは、CSS が、いまの外観で決める。動作は、ホストのスクリプト（`exportScript.ts`・`exportStandaloneScript.ts`） */
export const themeButton = (doc: Document): HTMLButtonElement =>
  iconButton(
    doc,
    THEME_BUTTON_ID,
    'rk-theme',
    'ライトとダークを切り替える',
    icon(doc, 'rk-sun', SUN_SHAPES),
    icon(doc, 'rk-moon', MOON_SHAPES, 'currentColor'),
  );
