// 「PDF で保存」（F76）が印刷する文書から、**資料の JavaScript を、すべて取り除く**（印刷の枠は `allow-modals` つき：資料の JS を動かすと、子 `iframe` で `alert` を出し続ける・枠の寿命の知らせを偽造する、などができる）。
// スライドは、規約で静的（HTML・CSS・SVG）：印刷に、資料の JS は、要らない。動くのは、**こちらが入れる実行部だけ**（deck の実行部・外観のスクリプト：`exportStandaloneScript.ts`）。
//
// 取り除くもの（`stripActiveContent`）：
//   - 資料由来の **`<script>` すべて**（`type`・`id`・`src` が何でも。HTML の中も、SVG・`foreignObject` の中も）。**こちらの実行部の判定は、内容の完全一致・属性なし・HTML の `<head>` の直下**：資料が、`id="rk-deck"` を名乗っても、内容が違えば、取り除く
//   - **イベントハンドラ属性（`on*`）**・`ping`・フォームの `action`／`formaction`（`<form>` 自体は、見た目のために残す）
//   - **`javascript:`・`vbscript:`・`data:text/html`・`data:application/xhtml+xml` の URL**（`href`・`src`・`xlink:href`・`data` など。空白・タブ・大文字小文字で隠したものも。画像の `data:image/svg+xml` は、スクリプトが動かないので、残す）・`javascript:` を値にする SVG の `<set>`／`<animate*>`
//   - 枠・埋め込み：`iframe`・`frame`・`frameset`・`object`・`embed`・`applet`・`portal`・`fencedframe`、`base`・`link`、**`noscript`**（スクリプトありで解釈し直すと、中身がタグになる：解釈し直しで現れる攻撃の定番）・`template`
// 数える（戻り値）のは、**動かすもの**（スクリプト・`on*`・危ない URL・`javascript:` の SVG の動き）だけ。枠・`noscript` などは、数えない（利用者への知らせ「資料のスクリプトは、印刷では動かしません」の根拠）。
//
// **取り除いたあとの文字列を、もう一度解釈して検査する**（`activeContentProblems`）：シリアライズと再解釈で、構造が変わる（mXSS）ことがあるので、ブラウザが読むのと同じ解釈の結果を見て、1 つでも残っていれば、書き出さない（呼ぶ側が `ExportError`）。
// 説明に、文書の中身を入れない（N6）。
import { STANDALONE_DECK_SCRIPT, STANDALONE_HOST_SCRIPT } from './exportStandaloneScript';

/** こちらが入れる実行部（内容の完全一致で判定する）：deck の実行部・外観のスクリプト */
export const OWN_SCRIPTS: ReadonlySet<string> = new Set([STANDALONE_DECK_SCRIPT, STANDALONE_HOST_SCRIPT]);

const HTML_NS = 'http://www.w3.org/1999/xhtml';
/** 取り除く要素 */
const REMOVED_ELEMENTS = 'iframe,frame,frameset,object,embed,applet,portal,fencedframe,base,link,noscript,template';
/** 値が URL の属性（SVG の `xlink:href` も：属性名は、そのままの文字） */
const URL_ATTRS = [
  'href',
  'xlink:href',
  'src',
  'data',
  'poster',
  'background',
  'cite',
  'codebase',
  'longdesc',
  'manifest',
];
/** 動き（SVG）の、値を持つ属性 */
const ANIMATION_VALUES = ['to', 'from', 'by', 'values', 'href', 'xlink:href'];
const ANIMATIONS = 'set,animate,animateTransform,animateMotion';
/** 必ず取り除く属性（値によらない：外へ要求する・フォームの送り先） */
const ALWAYS = ['ping', 'action', 'formaction'];

/** 空白・制御文字を、すべて落とす（ブラウザは、URL の先頭の制御文字・途中のタブ・改行を無視する） */
const squash = (v: string): string => [...v].filter((c) => c.charCodeAt(0) > 0x20 && c.charCodeAt(0) !== 0x7f).join('');
/** 実行できる（スクリプトが動く）URL か */
export const isActiveUrl = (v: string): boolean =>
  /^(javascript:|vbscript:|data:text\/html|data:application\/xhtml)/i.test(squash(v));
const isHandler = (name: string): boolean => name.toLowerCase().startsWith('on');
const hasActiveAnimation = (e: Element): boolean =>
  ANIMATION_VALUES.some((a) => /javascript:|vbscript:/i.test(squash(e.getAttribute(a) ?? '')));

/** こちらの実行部か：内容が完全一致・属性なし・HTML の `<script>`・`<head>` の直下 */
const isOwn = (s: Element, own: ReadonlySet<string>): boolean =>
  s.namespaceURI === HTML_NS &&
  s.attributes.length === 0 &&
  s.parentElement?.tagName === 'HEAD' &&
  own.has(s.textContent ?? '');

/** `doc` から、資料の JS を、取り除く（上の一覧）。`own`：残す実行部（内容の完全一致）。取り除いた、動かすものの数を返す */
export function stripActiveContent(doc: Document, own: ReadonlySet<string> = OWN_SCRIPTS): number {
  let removed = 0;
  for (const s of [...doc.querySelectorAll('script')]) {
    if (isOwn(s, own)) continue;
    s.remove();
    removed++;
  }
  for (const e of [...doc.querySelectorAll(REMOVED_ELEMENTS)]) e.remove();
  for (const e of [...doc.querySelectorAll(ANIMATIONS)]) {
    if (!hasActiveAnimation(e)) continue;
    e.remove();
    removed++;
  }
  for (const e of doc.querySelectorAll('*')) {
    for (const name of e.getAttributeNames()) {
      const lower = name.toLowerCase();
      if (isHandler(name)) {
        e.removeAttribute(name);
        removed++;
      } else if (ALWAYS.includes(lower)) {
        e.removeAttribute(name);
      } else if (URL_ATTRS.includes(lower) && isActiveUrl(e.getAttribute(name) ?? '')) {
        e.removeAttribute(name);
        removed++;
      }
    }
  }
  return removed;
}

/**
 * 書き出した HTML（文字列）を、ブラウザと同じように解釈し直して、動かせるものが残っていないかを調べる。問題の説明を返す（空なら、安全）。
 * 見るもの：こちらの実行部以外の `<script>`・`on*`・実行できる URL・取り除く要素・`ping`・`action`・`formaction`・`javascript:` の SVG の動き
 */
export function activeContentProblems(html: string, own: ReadonlySet<string> = OWN_SCRIPTS): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const problems = new Set<string>();
  for (const s of doc.querySelectorAll('script')) if (!isOwn(s, own)) problems.add('資料のスクリプトが、残っています');
  if (doc.querySelector(REMOVED_ELEMENTS)) problems.add('枠・埋め込み・noscript などが、残っています');
  for (const e of doc.querySelectorAll('*')) {
    for (const name of e.getAttributeNames()) {
      const lower = name.toLowerCase();
      if (isHandler(name)) problems.add('イベントハンドラの属性が、残っています');
      else if (ALWAYS.includes(lower)) problems.add('外へ送る属性（ping・action・formaction）が、残っています');
      else if (URL_ATTRS.includes(lower) && isActiveUrl(e.getAttribute(name) ?? ''))
        problems.add('実行できる URL が、残っています');
    }
  }
  for (const e of doc.querySelectorAll(ANIMATIONS))
    if (hasActiveAnimation(e)) problems.add('SVG の動きに、実行できる URL が、残っています');
  return [...problems];
}
