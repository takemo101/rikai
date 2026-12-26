// 「ボードの HTML を保存」（F80）の、文書の決まりごと：CSP・`<style>` の中身（定数）・`<style>` の `id`・画像の `<style>` の作り（`imagesCss`）と読み（`parseImagesCss`）。
// **書き出し（`exportBoard.ts`）と、検査（`auditBoardExport.ts`）が、同じ定数を読む**（検査は、スクリプト・定数の `<style>` が、定数と完全に一致することを求める）。
//
// ## 見た目：画面（`board/board.css`）と、同じ元から作る
//   画面のボードの CSS（`board/board.css`：グリッド・カード・舞台・操作帯・フィルムの帯・左のフレーム一覧）を、**そのまま**（`?raw`）、書き出した文書の `<style id="rk-board-style">` に入れる（定数）。画面のカードの色・形・折り返し・選びの印を直せば、書き出しにも、そのまま効く（手で写さない）。
//   画面の CSS には、**アニメーション・`transition` がない**（そのように、BD1 が決めた）：書き出しとの、見え方・動きの差を、作らない。
//   色・書体の変数（トークン）・アプリの共通の部品（ボタン `iconbtn`・左の一覧 `#side`・`.toc-*`・`.side-h`・本文の枠 `#docscroll`・`#article`）は、書き出しのときに、画面に読み込んだ CSS から、**文書の要素に当たる規則だけ**を取る（`exportCss.ts` の `pruneCss`。Markdown・フローの書き出しと同じ）：もう 1 つの `<style id="rk-board-screen">`。
//   この文書に固有の規則（全画面の枠・上のバー・左の一覧の開閉・外観の選び・画像の出し方・印刷・スクリプトなしのとき）だけ、ここ（`BOARD_DOC_CSS`）に、手で書く。外観は、`<html data-theme>`（ライト／ダーク：上のバーの選びが付ける）があればそれ・なければ（自動）`prefers-color-scheme`（OS の設定）に従う。
//
// ## 画像：`<style id="rk-board-images">`（書き出すときに作る）
//   各フレームの画像は、**この `<style>` の中に、1 回だけ**（`.rk-im-<番号>{background-image:url(data:image/…;base64,…)}`）。要素（グリッドのカード・縮小図・舞台）は、`role="img"`＋`aria-label` の `span` に、そのクラスを付ける：同じ画像を 2 回以上使っても（グリッド・フィルムの帯・舞台・左の一覧）、データは 1 つ。
//   設計書の案（CSS の変数 `--bd-img-<n>` に入れて、`var()` で使う）から、**変数を使わず、クラスの規則に、直接置く**ことにした：`var()` は、使う要素ごとに、巨大な値を、展開しうる（画像 1 枚が数 MB〜10MB）。クラスの規則なら、ブラウザは、URL ごとに 1 度だけデコードする。
// **外への読み込みなし**：`url(`〔`data:`・`#` 以外〕・`@import`・外のフォント・画像を持たない。`data:` は、画像の `<style>` の、`background-image` の中だけ。
import type { Board } from '../../../shared/board';
import { isVideoBoard } from '../../../shared/boardMedia';
import { sniffImage } from '../../../shared/image';
import boardScreenCss from '../../board/board.css?raw';
import { BOARD_IDS, BOARD_SCRIPT_SHA256 } from './exportBoardScript';
import { docCsp, SHELL_CSS } from './exportShellCss';

/**
 * 書き出した文書の最初の子の CSP：すべてを止め、**スクリプトは、定数のスクリプトの SHA-256 だけ**（`script-src 'sha256-…'`：ほかのスクリプト・イベント属性は、動かない）・`style-src` は `<style>` と `style` 属性（`transform` など）・
 * 画像（CSS の `background-image` を含む）・フォントは `data:` だけ。通信（`connect-src`）・フレーム・フォーム・`<base>`・`<object>` は、すべて止まる。外への要求は、0
 */
export const BOARD_CSP = docCsp(BOARD_SCRIPT_SHA256);

/** `<style>` の `id`：画面から取った規則（トークン・本文の枠・共通の部品。書き出すときに作る）／定数（画面のボードの CSS＋この文書の規則）／画像（書き出すときに作る） */
export const BOARD_SCREEN_STYLE_ID = 'rk-board-screen';
export const BOARD_STYLE_ID = 'rk-board-style';
export const BOARD_IMAGES_STYLE_ID = 'rk-board-images';

const ID = (k: keyof typeof BOARD_IDS): string => `#${BOARD_IDS[k]}`;

/**
 * この文書の規則（画面のボードの CSS のあとに置く：同じ強さなら、こちらが勝つ）。フローの書き出しと一語まで同じ規則（全画面の枠・上のバー・外観の切り替え・左の一覧の幅と開閉・狭い窓の詰め）は、`SHELL_CSS`（`exportShellCss.ts`）。以下は、その説明を含む：
 *  - 全画面：スクリプトが動くとき（`html.rk-js`）は、窓いっぱいに、上のバー（44px：画面の `#top`）＋左の一覧・本文の列（画面の `#docscroll`・`#article.board`：画面の CSS が、そのまま当たる）。動かないときは、ふつうの縦の並び（グリッドだけが出る）。
 *  - 左の一覧（`#side`：画面と同じ id・同じ CSS）：広い窓（`SIDE_WIDE_MIN` 以上）は、本文の横に並べる（既定は開く・☰ で閉じる）・狭い窓は、本文に重ねて出す（ドロワー：既定は閉じる・☰・Esc・選ぶと閉じる）。
 *  - 外観の切り替え（`#rk-theme`：上のバーの右端のアイコン 1 つ：太陽・月。画面の上のバーの外観のボタンと同じ `button.iconbtn`）・文書の `color-scheme`：`html[data-theme]`（なければ OS の設定）に従う。印刷は、いつもライト。
 *  - 画像：画像の `<style>` の `.rk-im-<番号>` が、背景に画像を置く。ここは、置き方（全体が入るように・中央・繰り返さない）だけ。画面の `<img>`（`object-fit: contain`）と、同じ見え方。
 *  - 印刷：グリッドだけを、全部並べて出す（view に関わらず：ブラウザの印刷で、コンタクトシートの PDF になる）。
 */
const BOARD_DOC_CSS = [
  ...SHELL_CSS,
  // 左の一覧と、本文の列
  '.rk-cols>.rk-main{flex:1 1 0;min-width:0;min-height:0;display:flex;flex-direction:column}',
  `${ID('docscroll')}{min-height:0}`,
  // 画像：画像の `<style>` が、`.rk-im-<番号>` に、背景の画像を置く。置き方は、画面の `<img>`（`object-fit: contain`）と同じ
  '.rk-im{background-position:center;background-repeat:no-repeat;background-size:contain}',
  // カードの右下の包み（画面の `boardComments.css` と同じ規則：中の `.bd-quick` は、包みの中の位置）
  '.bd-qrow{position:absolute;right:8px;bottom:8px;z-index:3;display:flex;flex-direction:row-reverse;gap:4px}',
  '.bd-qrow>.bd-quick{position:static}',
  // スクリプトが動かないとき：グリッドだけが、ふつうの縦の並びで出る（選ぶ・開く操作の部品・左の一覧・view の切り替えは、出さない）
  'html:not(.rk-js) :is(.rk-cols,.rk-main){display:block;flex:none}',
  `html:not(.rk-js) ${ID('docscroll')}:has(> ${ID('article')}.board){display:block;overflow:visible}`,
  `html:not(.rk-js) ${ID('article')}.board{display:block}`,
  'html:not(.rk-js) .bd-scroll{overflow:visible}',
  `html:not(.rk-js) :is(${ID('side')},.rk-bar>button,.bd-seg,.bd-quick,.bd-hint){display:none}`,
  // 印刷：ライトの配色（外観の選びに関わらず：画面の CSS は、`light-dark()` を、`:root` の変数の切り替え〔`--lightningcss-light`・`--lightningcss-dark`〕に変えているので、`color-scheme` に加えて、その切り替えも、ライトに戻す）・色（画像・縁）を落とさない・
  // 操作の部品・左の一覧は出さない・**グリッドだけを、全部並べる**（view に関わらず：舞台は出さない）
  `@media print{:root,:root[data-theme]{color-scheme:light;--lightningcss-light:initial;--lightningcss-dark: }*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.rk-bar>button,${ID('side')},.bd-top,.bd-quick,${ID('stage')}{display:none!important}html.rk-js body{overflow:visible}html.rk-js body>.rk-app{position:static}.rk-cols,.rk-main,${ID('docscroll')}:has(> ${ID('article')}.board),${ID('article')}.board,.bd-scroll{display:block;overflow:visible}${ID('grid')}[hidden]{display:block!important}.bd-card{content-visibility:visible;break-inside:avoid}}`,
].join('\n');

/** 書き出した文書の `<style id="rk-board-style">`（定数）：画面のボードの CSS ＋ この文書の規則 */
export const BOARD_STYLE = `${boardScreenCss}\n${BOARD_DOC_CSS}`;

/** 動画ボード（F88）の注記の規則：動画のないボードの `<style>` は、変わらない */
const BOARD_VIDEO_CSS = [
  '.bd-xmusic{flex:none;margin:0;padding:4px 12px;border-bottom:1px solid var(--line);background:var(--paper);font-size:var(--fs-s);color:var(--muted)}',
  '.bd-xv{font-size:11px;line-height:1.5;color:var(--muted)}',
  '.bd-cap p.bd-xv{color:var(--muted)}',
].join('\n');

/** そのボードの定数の `<style>`（書き出しと検査が、同じものを読む） */
export const boardStyleOf = (board: Board): string =>
  isVideoBoard(board) ? `${BOARD_STYLE}\n${BOARD_VIDEO_CSS}` : BOARD_STYLE;

/** 画像の形式（先頭のバイトで決める：`sniffImageKind`）→ MIME の部分 */
const IMAGE_KINDS = ['png', 'jpeg', 'gif', 'webp'] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

/** 入れる画像 1 つ：`k`＝番号（1 から：クラス名 `rk-im-<k>`）・`kind`・`b64`＝中身（base64） */
export interface EmbeddedImage {
  k: number;
  kind: ImageKind;
  b64: string;
}

/** 画像の `<style>` の 1 行：`.rk-im-<k>{background-image:url(data:image/<kind>;base64,<b64>)}` */
const IMAGE_RULE_HEAD = /^\.rk-im-(\d+)\{background-image:url\(data:image\/(png|jpeg|gif|webp);base64,/;
const IMAGE_RULE_TAIL = ')}';
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** 画像の `<style>` の中身：規則を、番号の順に、1 行ずつ */
export const imagesCss = (images: readonly EmbeddedImage[]): string =>
  images.map((m) => `.rk-im-${m.k}{background-image:url(data:image/${m.kind};base64,${m.b64})}`).join('\n');

/**
 * 先頭のバイト（base64 の先頭 16 字 ＝ 12 バイト）から、画像の形式を決める：PNG・JPEG・GIF・WebP だけ。**SVG・そのほかは null**（スクリプトを持てる形式・不明な形式を、入れない）。
 * 形の決め方は `shared/image.ts` の `sniffImage`（サーバーと同じ 1 つ）で、ここは MIME の綴り（`jpg` → `jpeg`）に直すだけ。書き出すとき（読んだ画像の確かめ）と、検査（書いた `data:` の確かめ）が、この関数を使う
 */
export function sniffImageKind(head: Uint8Array): ImageKind | null {
  const ext = sniffImage(head);
  return ext === 'jpg' ? 'jpeg' : ext;
}

/**
 * 画像の `<style>` の中身（`text`）を読む：1 行 1 規則・番号は 1 から順・`data:image/(png|jpeg|gif|webp);base64,` の本体は base64（4 の倍数）で、先頭のバイトが、宣言した形式と一致する。
 * 決まりに合わない行があれば、`error`（文書の中身は入れない）。合えば、入れた画像の番号と形式の一覧
 */
export function parseImagesCss(text: string): { images: Array<{ k: number; kind: ImageKind }>; error: string | null } {
  const images: Array<{ k: number; kind: ImageKind }> = [];
  if (!text) return { images, error: null };
  for (const line of text.split('\n')) {
    const head = IMAGE_RULE_HEAD.exec(line);
    if (!head || !line.endsWith(IMAGE_RULE_TAIL))
      return { images, error: '画像の <style> に、決まりに合わない行があります' };
    const body = line.slice(head[0].length, line.length - IMAGE_RULE_TAIL.length);
    const k = Number(head[1]);
    const kind = head[2] as ImageKind;
    if (k !== images.length + 1) return { images, error: '画像の <style> の番号が、1 から順ではありません' };
    if (!BASE64.test(body) || body.length % 4 !== 0)
      return { images, error: '画像の <style> の中身が、base64 ではありません' };
    let sniffed: ImageKind | null = null;
    try {
      sniffed = sniffImageKind(Uint8Array.from(atob(body.slice(0, 16)), (c) => c.charCodeAt(0)));
    } catch {
      sniffed = null;
    }
    if (sniffed !== kind) return { images, error: '画像の形式が、中身の先頭のバイトと一致しません' };
    images.push({ k, kind });
  }
  return { images, error: null };
}
