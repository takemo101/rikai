// 完全な HTML のページ（`PageInfo.kind` が `html`）の書き出し（F71・F72）：**「ページそのもの」**（iframe なし）。AI が書いた HTML（完全な文書も、断片も）を、**そのまま 1 つの文書**にして、次を足す。
// 隔離した枠の書き出し（`exportPageDoc.ts`：F71・既定の安全側）は、残る。違い：こちらは、資料の JavaScript が、**書き出した文書と同じ文書の中で動く**（普通のウェブページとして、全画面・資料自身のレイアウトで開く：`100vh` のスライドなど）。
// 隔離（`sandbox`）が、ない：`<meta>` の CSP では、`sandbox` も `frame-ancestors` も効かない（HTTP ヘッダーだけ）。**だから、通信を止める CSP（`APP_CSP` の、`<meta>` で効く指示すべて）を、文書の最初の子に置く**。
//
// ## 足すもの（`buildStandaloneDocument`）
//   1. **`<head>` の最初の子**：CSP の `<meta http-equiv="Content-Security-Policy">`（`STANDALONE_CSP`＝`metaCsp(APP_CSP)`：サーバーが枠に付けるものと、同じ文字から作る：二重に持たない）。資料より前：ポリシーは、後ろから足された `<meta>` と**交差**する
//      （厳しい側が勝つ：資料は、緩められない）。**消しても、すでに適用された効力は残る**（`document.head.firstChild.remove()`：実測：e2e）。
//   2. 文字コード（`<meta charset>`：2 番目。ファイルの先頭の 1024 バイト以内）。
//   3. **画面の配色への対応を示した資料だけ**（`followsTheme`）：外観のスクリプト（`STANDALONE_HOST_SCRIPT`：3 番目）・**配色の土台**（`BASE_STYLE`：サーバーが枠に差し込むものと同じ定数〔`shared/htmlapp-theme.ts`〕＋ボタンの CSS：4 番目の `<style id="rk-base">`）・
//      右上の外観のボタン（`<body>` の最後の子）。示さない資料（自分で全部書いた：スライドなど）は、いつもライト（枠の書き出し・画面と同じ）：土台も、スクリプトも、ボタンも入れない。
//   4. `<meta name="viewport">`（資料になければ）・`<meta name="generator">`・`<title>`（資料になければ、ページ名）。
//
// ## 除くもの（資料が書いていても、書き出さない）
//   - `<meta http-equiv="refresh">`：資料が、ページを別の場所へ移す（CSP では止められない）。画面では、枠が移れなかった（画面の CSP の `frame-src`）：書き出しも、同じにする。
//   - `<base>`：CSP の `base-uri 'none'` で、無効（残すと、読む人が混乱する）。
//   - `<link>`・`<script src>`：外のスタイル・スクリプト・先読み。CSP が止めるが、書き出した文書は、人に渡る：CSP を守らない環境〔メールの表示・簡易な閲覧ソフト〕で、外へ読みに行かない（外のスクリプトは、後から中身が変わる）。
//   外の画像・`url()`・`@import`・`<iframe src>` などは、取り除かない（CSP が止める：隔離した枠の書き出しと同じ。画面で見たとき、すでに止まっていたもの）。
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
import { metaCsp } from './exportFrames';
import { isCspMeta, themeButton } from './exportHtml';
import { THEME_BUTTON_ID } from './exportScript';
import { STANDALONE_HOST_SCRIPT } from './exportStandaloneScript';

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
  const meta = (attrs: Record<string, string>): HTMLMetaElement => {
    const m = doc.createElement('meta');
    for (const [k, v] of Object.entries(attrs)) m.setAttribute(k, v);
    return m;
  };
  const front: Element[] = [
    meta({ 'http-equiv': 'Content-Security-Policy', content: STANDALONE_CSP }),
    meta({ charset: 'utf-8' }),
  ];
  if (parts.follows) {
    const script = doc.createElement('script');
    script.textContent = STANDALONE_HOST_SCRIPT;
    const style = doc.createElement('style');
    style.id = BASE_STYLE_ID;
    style.textContent = STANDALONE_STYLE;
    front.push(script, style);
  }
  if (!doc.querySelector('meta[name="viewport" i]'))
    front.push(meta({ name: 'viewport', content: 'width=device-width, initial-scale=1' }));
  front.push(meta({ name: 'generator', content: parts.generator }));
  doc.head.prepend(...front);
  if (!doc.title.trim()) doc.title = parts.title;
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
 *   - `<base>`・`<link>`・`<script src>`・`<meta http-equiv="refresh">` が、ない
 */
export function auditStandaloneExport(html: string, follows: boolean): string[] {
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
  if (doc.querySelector('base, link, script[src]')) problems.add('<base>・<link>・<script src> があります');
  if (doc.querySelector('meta[http-equiv="refresh" i]')) problems.add('<meta http-equiv="refresh"> があります');
  return [...problems];
}
