// 完全な HTML のページ（`PageInfo.kind` が `html`）の書き出し（F71・F72）：**「ページそのもの」**（iframe なし）。AI が書いた HTML（完全な文書も、断片も）を、**そのまま 1 つの文書**にして、次を足す。
// 資料の JavaScript は、**書き出した文書と同じ文書の中で動く**（隔離した枠〔`iframe`〕には入れない：普通のウェブページとして、全画面・資料自身のレイアウトで開く：`100vh` のスライドなど）。HTML のページの書き出しは、これだけ（F72）。
// 隔離（`sandbox`）が、ない：`<meta>` の CSP では、`sandbox` も `frame-ancestors` も効かない（HTTP ヘッダーだけ）。**だから、通信を止める CSP（`APP_CSP` の、`<meta>` で効く指示すべて）を、文書の最初の子に置く**。
//
// ## 足すもの（`buildStandaloneDocument`）
//   1. **`<head>` の最初の子**：CSP の `<meta http-equiv="Content-Security-Policy">`（`STANDALONE_CSP`＝`metaCsp(APP_CSP)`：サーバーが枠に付けるものと、同じ文字から作る：二重に持たない）。資料より前：ポリシーは、後ろから足された `<meta>` と**交差**する
//      （厳しい側が勝つ：資料は、緩められない）。**消しても、すでに適用された効力は残る**（`document.head.firstChild.remove()`：実測：e2e）。
//   2. 文字コード（`<meta charset>`：2 番目。ファイルの先頭の 1024 バイト以内）。
//   3. **画面の配色への対応を示した資料だけ**（`followsTheme`）：外観のスクリプト（`STANDALONE_HOST_SCRIPT`：3 番目）・**配色の土台**（`BASE_STYLE`：サーバーが枠に差し込むものと同じ定数〔`shared/htmlapp-theme.ts`〕＋ボタンの CSS：4 番目の `<style id="rk-base">`）・
//      右上の外観のボタン（`<body>` の最後の子）。示さない資料（自分で全部書いた：スライドなど）は、いつもライト（画面と同じ）：土台も、スクリプトも、ボタンも入れない。
//   3.5 **スライドのあるページだけ**（`hasDeck`：`parts.deck`）：`<style id="rk-deck">`（`STANDALONE_DECK_STYLE`）と、実行部（`STANDALONE_DECK_SCRIPT`：属性なしの `<script>`）を、外観の組（あれば）の次に置き、操作帯（`#rk-deck-bar`：`<body>` の最後の子の手前〔外観のボタンが最後〕）を足す。
//      現在の 1 枚だけを出し・◀ ▶・段階・縦に並べる・スワイプ・印刷（1 スライド 1 ページ）：**スクリプトが動かなければ、資料のまま**（縦に並ぶ）。スライドのないページの書き出しは、1 バイトも変わらない。
//   4. `<meta name="viewport">`（資料になければ）・`<meta name="generator">`・`<title>`（資料になければ、ページ名）。
//
// ## 除くもの（資料が書いていても、書き出さない）
//   - `<meta http-equiv="refresh">`：資料が、ページを別の場所へ移す（CSP では止められない）。画面では、枠が移れなかった（画面の CSP の `frame-src`）：書き出しも、同じにする。
//   - `<base>`：CSP の `base-uri 'none'` で、無効（残すと、読む人が混乱する）。
//   - `<link>`・`<script src>`：外のスタイル・スクリプト・先読み。CSP が止めるが、書き出した文書は、人に渡る：CSP を守らない環境〔メールの表示・簡易な閲覧ソフト〕で、外へ読みに行かない（外のスクリプトは、後から中身が変わる）。
//   外の画像・`url()`・`@import`・`<iframe src>` などは、取り除かない（CSP が止める。画面で見たとき、すでに止まっていたもの）。
//
// ## 止められないもの（既知の限界：書き出しの説明文に明記する。実際の Chrome 150 で実測：`e2e/html-page-standalone.spec.ts`）
//   - **移動**：`location`・リンク・`window.open`（外の URL へ届く：CSP の対象でない）。**先読み**：`<link rel=prerender>`（HTTP の要求が出る：`prefetch-src` を足しても止まらない）・外の URL のフレーム／フォームの送信（要求は出ないが、TCP の接続が開く）・`dns-prefetch`／`preconnect`。
//   - **`localStorage`**：`file://` では、ほかの書き出し・ほかのローカルの HTML と共有される（読み書きできる）。
//   - WebRTC（`APP_CSP` と同じ既知の限界）。資料の JavaScript は、同じ文書で動く（隔離されない）。
//
// ## 検査（`auditStandaloneExport`）
//   書き出した文字列を、読む側と同じ読み方で、もう一度解釈して、**文書の骨組み**を調べる：CSP が最初の子で定数と完全に一致・文字コードが 2 番目で先頭の 1024 バイト以内・外観のスクリプトが 3 番目で定数と完全に一致して 1 つだけ（土台・ボタンも、定数どおり）・
//   `<base>`・`<link>`・`<script src>`・`<meta http-equiv="refresh">` がない。**資料自身の `<script>`・属性・CSS は、検査しない**（資料のもの：CSP が止める）。説明に、文書の中身を入れない（N6）。
import { APP_CSP } from '../../../shared/htmlapp-csp';
import { BASE_STYLE } from '../../../shared/htmlapp-theme';
import { SLIDE_FX_CSS, SLIDE_H, SLIDE_W } from '../../../shared/slide-fx';
import { isCspMeta, metaCsp, metaTag, THEME_BUTTON_ID, themeButton } from './exportCommon';
import { STANDALONE_DECK_SCRIPT, STANDALONE_HOST_SCRIPT } from './exportStandaloneScript';

/** 書き出した文書の最初の子の CSP：サーバーが枠に付ける CSP（`APP_CSP`）から、`<meta>` で効く指示だけ（`sandbox`・`frame-ancestors`・報告先を除く） */
export const STANDALONE_CSP = metaCsp(APP_CSP);

/** 土台のスタイルの `<style>` の `id` */
export const BASE_STYLE_ID = 'rk-base';

/**
 * 外観のボタンの CSS（土台のスタイルの後ろ）。`#rk-theme`（詳細度が高い：資料の `button` の規則に、負けない）＋ `all: initial`（資料の `body > *` などの規則を、受けない）。右上に固定・32px（押す場所は 24px 以上）・ページを覆わない大きさ。
 * 色は、土台のスタイルの変数（`--color-*`：ライト・ダークに追従）。スクリプトが `data-theme` を付けたあと（＝動くとき）だけ出す。太陽・月は、いまの外観を示す（ダークなら月）。印刷では隠す
 */
const BUTTON_CSS = [
  `#${THEME_BUTTON_ID}{all:initial;color-scheme:inherit;box-sizing:border-box;position:fixed;top:12px;right:12px;z-index:2147483000;display:none;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:1px solid var(--color-line);border-radius:var(--radius);background:var(--color-surface);color:var(--color-ink);cursor:pointer}`,
  `:root[data-theme] #${THEME_BUTTON_ID}{display:flex}`,
  `#${THEME_BUTTON_ID}:hover{background:var(--color-line)}`,
  `#${THEME_BUTTON_ID}:focus-visible{outline:2px solid var(--color-accent);outline-offset:2px}`,
  `#${THEME_BUTTON_ID} .rk-moon{display:none}`,
  `:root[data-theme=dark] #${THEME_BUTTON_ID} .rk-sun{display:none}`,
  `:root[data-theme=dark] #${THEME_BUTTON_ID} .rk-moon{display:block}`,
  `@media print{#${THEME_BUTTON_ID}{display:none!important}}`,
].join('');

/** 書き出した文書の `<style id="rk-base">` の中身（土台＋ボタン） */
export const STANDALONE_STYLE = BASE_STYLE + BUTTON_CSS;

export interface StandaloneParts {
  /** `<title>`（資料に `<title>` がないときの題：ページ名。`textContent` で入れる） */
  title: string;
  /** `<meta name="generator">` の中身（`rikai <版>`） */
  generator: string;
  /** 資料が、画面の配色への対応を示している（`followsTheme(source)`）：土台・外観のスクリプト・ボタンを入れる */
  follows: boolean;
  /** スライドのあるページ（`hasDeck(source)`）：スライドの実行部・CSS・操作帯を入れる。省略は、偽（書き出しは、1 バイトも変わらない） */
  deck?: boolean;
}

/** スライドの CSS の `<style>` の `id`・操作帯の `id`（実行部が、`getElementById` で探す） */
export const DECK_STYLE_ID = 'rk-deck';
export const DECK_BAR_ID = 'rk-deck-bar';

const DECK_K = 'var(--rk-k,1)';
const DECK_H = 'var(--rk-h,100vh)';
const SANS = 'system-ui,-apple-system,"Hiragino Sans","Yu Gothic",sans-serif';
const BAR_FONT = `font:600 13px/1 ${SANS}`;
const BTN_LOOK = `all:initial;color-scheme:inherit;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-width:32px;height:32px;padding:0 12px;cursor:pointer;${BAR_FONT};color:var(--color-ink,#18181b);background:var(--color-surface,#fafafa);border:1px solid var(--color-line,#d4d4d8);border-radius:var(--radius,6px)`;

// 縦に並べる（読み物）の寸法：カードは、`zoom`（`--rk-kw`＝カードの幅 ÷ 1920）で縮めた、スライド自身。枠線・角丸・影の寸法は、縮小率で割って、画面では、狙いの太さになる
const CARD_K = 'var(--rk-kw,1)';
const card = (px: number): string => `calc(${px}px/${CARD_K})`;
const CARD_W = 'var(--rk-cw,1100px)';
const INK_MIX = (pct: number): string => `color-mix(in srgb,currentcolor ${pct}%,transparent)`;
const NOTES = 'html[data-rk-all] aside.notes[data-rk-note]';
const HEAD = 'html[data-rk-all] [data-rk-head]';

/**
 * スライドの `<style id="rk-deck">`（定数）：画面の舞台（`SLIDE_BASE_CSS`）と同じ規則を、**書き出し用**に（`min(幅比, 高さ比)` の縮小率は、実行部が `--rk-k` に入れる）＋動き（`SLIDE_FX_CSS`）＋操作帯＋縦に並べる（読み物）＋印刷。
 * すべて、実行部が `<html data-rk-deck>` を付けたあとだけ効く（付かなければ、資料のまま）。動きは、`prefers-reduced-motion: reduce` で止める（読む人の OS の設定。画面の `ui.motion` は、持ち込まない）。
 * 1 枚表示：資料自身の `zoom`（`@media (max-width:1919px){.slide{zoom:…}}` のような、窓に合わせた縮め方）が、`transform: scale` と重なって、二重に縮まないよう、`zoom:1`。
 * 縦に並べる（読み物）：スライド自身が「カード」（幅 `--rk-cw`〔最大 1100px〕・16:9・枠・角丸・影・`overflow:hidden`：中身は、隣に漏れない）。実行部が、カードの直前に見出し行（`[data-rk-head]`）・直後に解説（`aside.notes[data-rk-note]`：独立した「解説（AI の補足）」の枠）を置く。
 * 印刷：1920×1080 を 1 ページに（`@page`）・すべての段階が見える・操作帯・外観ボタン・見出し行・解説は出さない。外部の読み込み（`@import`・`url(`）は、持たない（N1）。
 */
export const STANDALONE_DECK_STYLE = [
  '@media screen{',
  `html[data-rk-deck]:not([data-rk-all]){overflow:hidden!important}`,
  `html[data-rk-deck]:not([data-rk-all]) body{margin:0!important;padding:0!important;overflow:hidden!important}`,
  `html[data-rk-deck]:not([data-rk-all]) section.slide:not([data-rk-cur]){display:none!important}`,
  `html[data-rk-deck]:not([data-rk-all]) section.slide[data-rk-cur]{position:fixed!important;left:calc((100vw - ${SLIDE_W}px*${DECK_K})/2)!important;top:calc((${DECK_H} - ${SLIDE_H}px*${DECK_K})/2)!important;width:${SLIDE_W}px!important;height:${SLIDE_H}px!important;margin:0!important;max-width:none!important;max-height:none!important;aspect-ratio:auto!important;box-sizing:border-box!important;overflow:hidden!important;zoom:1!important;transform:scale(${DECK_K});transform-origin:0 0}`,
  `html[data-rk-deck]:not([data-rk-all]) aside.notes{display:none!important}`,
  `html[data-rk-all]{overflow-x:hidden!important;overflow-y:scroll!important;height:auto!important;scroll-behavior:auto!important}`,
  `html[data-rk-all] body{margin:0!important;padding:16px 0 72px!important;width:auto!important;min-width:0!important;max-width:none!important;height:auto!important;min-height:0!important;overflow:visible!important;background-image:linear-gradient(${INK_MIX(5)},${INK_MIX(5)})}`,
  `html[data-rk-all] section.slide{position:relative!important;left:auto!important;top:auto!important;transform:none!important;zoom:var(--rk-kw,1)!important;width:${SLIDE_W}px!important;height:${SLIDE_H}px!important;min-height:0!important;max-width:none!important;max-height:none!important;aspect-ratio:auto!important;margin:0 auto!important;box-sizing:border-box!important;overflow:hidden!important;border:${card(1)} solid ${INK_MIX(28)}!important;border-radius:${card(10)}!important;box-shadow:0 ${card(4)} ${card(28)} ${INK_MIX(14)}!important}`,
  `html[data-rk-all] section.slide aside.notes{display:none!important}`,
  `${HEAD}{all:initial;color:inherit;display:flex;align-items:center;gap:10px;box-sizing:border-box;width:${CARD_W};margin:36px auto 10px;font:600 15px/1.4 ${SANS};cursor:pointer}`,
  `${HEAD} b{all:initial;flex:none;font:700 12px/1 ${SANS};font-variant-numeric:tabular-nums;color:inherit;padding:5px 10px;border:1px solid ${INK_MIX(40)};border-radius:999px;white-space:nowrap}`,
  `${HEAD} span{all:initial;display:block;flex:1;min-width:0;font:inherit;color:inherit;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`,
  `${HEAD} button{${BTN_LOOK};flex:none;height:28px;min-width:28px;padding:0 12px;font-size:12px;white-space:nowrap}`,
  `${HEAD} button:hover{background:var(--color-line,#e4e4e7)}`,
  `${HEAD} button:focus-visible{outline:2px solid var(--color-accent,#2563eb);outline-offset:2px}`,
  `${NOTES}{all:initial;color-scheme:inherit;display:block!important;box-sizing:border-box;width:${CARD_W};margin:14px auto 0;padding:18px max(24px,calc(${CARD_W} - 72ch - 24px)) 20px 24px;background:var(--color-surface,#f4f4f5);color:var(--color-ink-2,#3f3f46);border:1px solid var(--color-line,#e4e4e7);border-radius:10px;font:400 16px/1.8 var(--font-sans,${SANS})}`,
  `${NOTES}::before{content:"解説（AI の補足）";display:block;margin:0 0 10px;font:700 12px/1.2 ${SANS};letter-spacing:.06em;color:var(--color-accent-ink,#1d4ed8)}`,
  `${NOTES} :is(p,ul,ol,li,div,span,blockquote){font-size:inherit!important;line-height:inherit!important;color:inherit!important}`,
  `${NOTES} :is(p,ul,ol,blockquote){margin:0 0 .9em!important;max-width:72ch}`,
  `${NOTES} :is(p,ul,ol,blockquote):last-child{margin-bottom:0!important}`,
  `${NOTES} :is(ul,ol){padding-left:1.4em}`,
  `${NOTES} strong{font-weight:700}`,
  `${NOTES} code{font-family:var(--font-mono,ui-monospace,Menlo,monospace);font-size:.9em;padding:.1em .35em;border-radius:4px;background:${INK_MIX(8)}}`,
  '}',
  SLIDE_FX_CSS,
  `#${DECK_BAR_ID}{all:initial;color-scheme:inherit;display:none;box-sizing:border-box;position:fixed;left:0;right:0;bottom:0;z-index:2147483000;height:44px;padding:0 12px;align-items:center;justify-content:center;gap:10px;${BAR_FONT};color:var(--color-ink-2,#3f3f46);background:var(--color-bg,#fff);border-top:1px solid var(--color-line,#d4d4d8)}`,
  `html[data-rk-deck] #${DECK_BAR_ID}{display:flex}`,
  `#${DECK_BAR_ID} button{${BTN_LOOK};white-space:nowrap}`,
  `#${DECK_BAR_ID} button:hover:not(:disabled){background:var(--color-line,#e4e4e7)}`,
  `#${DECK_BAR_ID} button:disabled{opacity:.45;cursor:default}`,
  `#${DECK_BAR_ID} button[aria-pressed=true]{border-color:var(--color-accent,#2563eb);color:var(--color-accent,#2563eb)}`,
  `#${DECK_BAR_ID} button:focus-visible{outline:2px solid var(--color-accent,#2563eb);outline-offset:2px}`,
  `#${DECK_BAR_ID} #rk-deck-count{all:unset;min-width:96px;text-align:center;font-variant-numeric:tabular-nums;color:var(--color-ink,#18181b);${BAR_FONT}}`,
  `@media (max-width:480px){#${DECK_BAR_ID}{gap:6px;padding:0 6px}#${DECK_BAR_ID} button{padding:0 8px}#${DECK_BAR_ID} #rk-deck-count{min-width:60px}}`,
  '@media (prefers-reduced-motion:reduce){html[data-rk-deck] *,html[data-rk-deck] *::before,html[data-rk-deck] *::after{animation:none!important;transition:none!important}}',
  `@media print{@page{size:${SLIDE_W}px ${SLIDE_H}px;margin:0}`,
  `html[data-rk-deck]{overflow:visible!important}`,
  `html[data-rk-deck] body{margin:0!important;padding:0!important;overflow:visible!important}`,
  `html[data-rk-deck] section.slide{display:block!important;position:relative!important;left:auto!important;top:auto!important;transform:none!important;zoom:1!important;width:${SLIDE_W}px!important;height:${SLIDE_H}px!important;margin:0!important;max-width:none!important;max-height:none!important;aspect-ratio:auto!important;box-sizing:border-box!important;overflow:hidden!important;break-after:page;page-break-after:always}`,
  `html[data-rk-deck] section.slide:last-of-type{break-after:auto;page-break-after:auto}`,
  `html[data-rk-deck] [data-rk-hide]{opacity:1!important;visibility:visible!important}`,
  `html[data-rk-deck] *,html[data-rk-deck] *::before,html[data-rk-deck] *::after{animation:none!important;transition:none!important}`,
  `#${DECK_BAR_ID},#${THEME_BUTTON_ID},html[data-rk-deck] aside.notes{display:none!important}`,
  `html[data-rk-deck] [data-rk-head]{display:none!important}`,
  '}',
].join('');

/**
 * スライドの操作帯（`<div id="rk-deck-bar">`）：◀ 戻る・「n / N」・次へ ▶・全部を縦に並べる（縦に並べている間は「1 枚ずつ見る」：実行部が、文言・`aria-label`・`aria-pressed` を変える）。ボタンは、文字で名前を持つ（`aria-label`）。動作は、実行部（`STANDALONE_DECK_SCRIPT`）。
 * 実行部が動くまで、見えない（CSS：`html[data-rk-deck]` が付くまで `display:none`）。**文書の骨組み（`auditStandaloneExport`）が、この形と完全に一致することを求める**
 */
export function deckBar(doc: Document): HTMLElement {
  const bar = doc.createElement('div');
  bar.id = DECK_BAR_ID;
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'スライドの操作');
  const btn = (id: string, label: string, text: string): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.id = id;
    b.setAttribute('aria-label', label);
    b.textContent = text;
    return b;
  };
  const count = doc.createElement('span');
  count.id = 'rk-deck-count';
  count.setAttribute('aria-live', 'polite');
  bar.append(
    btn('rk-deck-prev', '前へ戻る', '◀ 戻る'),
    count,
    btn('rk-deck-next', '次へ進む', '次へ ▶'),
    btn('rk-deck-all', '全部のスライドを縦に並べる', '全部を縦に並べる'),
  );
  return bar;
}

/** 資料が書いていても、書き出さないもの（上の「除くもの」）。`<noscript>` の中も、DOM では要素（スクリプトなしの解釈）：読み込まれたときの移動も、除く */
const DROPPED = 'base, link, script[src], meta[http-equiv="refresh" i]';

/**
 * 書き出す文書（`Document`）を作る：資料（`source`：`vN.html` と同じ文字列）を HTML として解釈して（実行されない：`DOMParser`）、除くものを除き、`<head>` の先頭に、CSP・文字コード・（対応を示す資料は）外観のスクリプトと土台・viewport・generator を置き、
 * 外観のボタンを `<body>` の最後に足す。資料の `<head>`・`<body>` の中身は、そのまま。`<!doctype html>`（標準モード：画面の枠と同じ）は、文字列にするとき（`serialize`）に付く。
 */
export function buildStandaloneDocument(source: string, parts: StandaloneParts): Document {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  for (const el of doc.querySelectorAll(DROPPED)) el.remove();
  const front: Element[] = [
    metaTag(doc, { 'http-equiv': 'Content-Security-Policy', content: STANDALONE_CSP }),
    metaTag(doc, { charset: 'utf-8' }),
  ];
  if (parts.follows) {
    const script = doc.createElement('script');
    script.textContent = STANDALONE_HOST_SCRIPT;
    const style = doc.createElement('style');
    style.id = BASE_STYLE_ID;
    style.textContent = STANDALONE_STYLE;
    front.push(script, style);
  }
  if (parts.deck) {
    const deckStyle = doc.createElement('style');
    deckStyle.id = DECK_STYLE_ID;
    deckStyle.textContent = STANDALONE_DECK_STYLE;
    const deckScript = doc.createElement('script');
    deckScript.textContent = STANDALONE_DECK_SCRIPT;
    front.push(deckStyle, deckScript);
  }
  if (!doc.querySelector('meta[name="viewport" i]'))
    front.push(metaTag(doc, { name: 'viewport', content: 'width=device-width, initial-scale=1' }));
  front.push(metaTag(doc, { name: 'generator', content: parts.generator }));
  doc.head.prepend(...front);
  if (!doc.title.trim()) doc.title = parts.title;
  if (parts.deck) doc.body.append(deckBar(doc)); // 外観のボタンが、いつも `<body>` の最後の子（既存の検査）：操作帯は、その手前
  if (parts.follows) doc.body.append(themeButton(doc));
  return doc;
}

/** ファイルの先頭から、文字コードの `<meta>` までの上限（バイト）。これを超えると、ブラウザが、文字コードを見つけられない（HTML の仕様：先頭の 1024 バイト） */
const CHARSET_WINDOW = 1024;
/** 書き出した文字列の中の、`<head>` の最初の 2 つの子（CSP・文字コード）の、シリアライズした形：この終わりが、ファイルの先頭の 1024 バイト以内にあること（資料の `<html>` の属性が、先頭を押し下げていない） */
const HEAD_START = `<head><meta http-equiv="Content-Security-Policy" content="${STANDALONE_CSP}"><meta charset="utf-8">`;

/**
 * 書き出した HTML（文字列）の検査。問題の説明を返す（空なら、安全）。**説明に、文書の中身を入れない**（N6）。見るもの（資料自身の `<script>`・属性・CSS は、見ない）：
 *   - `<head>` の最初の子が、CSP の `<meta>`（`STANDALONE_CSP` と完全に一致・属性は `http-equiv` と `content` だけ）・2 番目が、文字コード（`utf-8`）で、ファイルの先頭の 1024 バイト以内
 *   - `follows`（資料が、配色への対応を示す）：3 番目が、外観のスクリプト（属性なし・`STANDALONE_HOST_SCRIPT` と完全に一致）・4 番目が、土台の `<style>`（`id` だけ・`STANDALONE_STYLE` と完全に一致）・
 *     `<body>` の最後の子が、外観のボタン（`themeButton` と同じ形）・ボタンの `id` が 1 つだけ
 *   - 外観のスクリプトと同じ文字の `<script>` が、`follows` なら 1 つだけ・でなければ 0 個
 *   - `deck`（スライドのあるページ）：外観の組（あれば）の次の子が、`<style id="rk-deck">`（`STANDALONE_DECK_STYLE` と完全に一致）・その次が、属性なしの `<script>`（`STANDALONE_DECK_SCRIPT` と完全に一致・定数と同じ文字の `<script>` はちょうど 1 つ）・
 *     操作帯（`#rk-deck-bar`）が、`deckBar` と同じ形で 1 つだけ・`<body>` の最後（外観のボタンがあれば、その手前）の子。`deck` でないとき：これらが、1 つもない
 *   - `<base>`・`<link>`・`<script src>`・`<meta http-equiv="refresh">` が、ない
 */
export function auditStandaloneExport(html: string, follows: boolean, deck = false): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const problems = new Set<string>();
  const kids = [...doc.head.children];
  const csp = kids[0];
  if (
    doc.head.firstChild !== csp ||
    !csp ||
    csp.tagName !== 'META' ||
    !isCspMeta(csp) ||
    csp.getAttribute('content') !== STANDALONE_CSP ||
    csp.getAttributeNames().sort().join() !== 'content,http-equiv'
  )
    problems.add('CSP の <meta> が、<head> の最初の子ではないか、定数と一致しません');
  const charset = kids[1];
  if (charset?.tagName !== 'META' || charset.getAttribute('charset') !== 'utf-8' || charset.attributes.length !== 1)
    problems.add('文字コードの <meta> が、2 番目の子ではありません');
  const start = html.indexOf(HEAD_START);
  if (start < 0 || new TextEncoder().encode(html.slice(0, start + HEAD_START.length)).length > CHARSET_WINDOW)
    problems.add('文字コードの <meta> が、ファイルの先頭の 1024 バイト以内にありません');
  const hosts = [...doc.querySelectorAll('script')].filter((s) => s.textContent === STANDALONE_HOST_SCRIPT);
  if (hosts.length !== (follows ? 1 : 0)) problems.add('外観のスクリプトの数が、想定と違います');
  if (follows) {
    const [, , script, style] = kids;
    if (script?.tagName !== 'SCRIPT' || script.attributes.length || script.textContent !== STANDALONE_HOST_SCRIPT)
      problems.add('外観のスクリプトが、3 番目の子ではないか、定数と一致しません');
    if (
      style?.tagName !== 'STYLE' ||
      style.getAttributeNames().join() !== 'id' ||
      style.id !== BASE_STYLE_ID ||
      style.textContent !== STANDALONE_STYLE
    )
      problems.add('土台の <style> が、4 番目の子ではないか、定数と一致しません');
    const button = doc.body?.lastElementChild;
    if (
      !button ||
      button.outerHTML !== themeButton(doc).outerHTML ||
      doc.querySelectorAll(`#${THEME_BUTTON_ID}`).length !== 1
    )
      problems.add('外観のボタンが、<body> の最後の子ではないか、想定と違います');
  }
  const decks = [...doc.querySelectorAll('script')].filter((x) => x.textContent === STANDALONE_DECK_SCRIPT);
  if (decks.length !== (deck ? 1 : 0)) problems.add('スライドの実行部の数が、想定と違います');
  if (deck) {
    const at = follows ? 4 : 2;
    const style = kids[at];
    const script = kids[at + 1];
    if (
      style?.tagName !== 'STYLE' ||
      style.getAttributeNames().join() !== 'id' ||
      style.id !== DECK_STYLE_ID ||
      style.textContent !== STANDALONE_DECK_STYLE
    )
      problems.add('スライドの <style> が、想定の位置にないか、定数と一致しません');
    if (script?.tagName !== 'SCRIPT' || script.attributes.length || script.textContent !== STANDALONE_DECK_SCRIPT)
      problems.add('スライドの実行部が、想定の位置にないか、定数と一致しません');
    const bars = doc.querySelectorAll(`#${DECK_BAR_ID}`);
    const last = doc.body?.lastElementChild;
    const bar = follows ? last?.previousElementSibling : last;
    if (bars.length !== 1 || !bar || bar.outerHTML !== deckBar(doc).outerHTML)
      problems.add('スライドの操作帯が、<body> の最後（外観のボタンの手前）にないか、想定と違います');
  } else if (doc.querySelector(`#${DECK_BAR_ID}, style#${DECK_STYLE_ID}`))
    problems.add('スライドの部品が、あってはならない所にあります');
  if (doc.querySelector('base, link, script[src]')) problems.add('<base>・<link>・<script src> があります');
  if (doc.querySelector('meta[http-equiv="refresh" i]')) problems.add('<meta http-equiv="refresh"> があります');
  return [...problems];
}
