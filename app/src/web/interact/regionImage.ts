// 範囲の画像を作る（`region.ts` の流れが、これを使う）：1 つの画像・図の中に収まる範囲は、元の解像度から切り出す（`cropMedia`）。そうでなければ、表示されている本文を複製して画像にする（`rasterRegion`：
// 見た目〔computed style〕を写し、SVG の `foreignObject` に入れて、canvas に描く）。個別表示（`focus/focusRegion.ts`）も、canvas・読み込み・枠の代用の箱を使う。
// 流れ（基準のブロックと比率を決める・入力欄を開く・添付する）は `region.ts`。**画像にできなかった失敗の知らせは `UserError`**（原因が分かるもの：その文言を、そのまま利用者に見せる）。

import { IMG_MAX_BYTES, IMG_OUT_MAX_SIDE } from '../../shared/image';
import type { Rect } from '../../shared/types';
import { requestFrameSnapshot } from '../htmlapp/frameRegistry';
import type { Box, Size } from '../lib/geom';
import { katexFontCss } from '../lib/katexFonts';
import { overlaps, RASTER_MAX_ELEMENTS, rasterTooBig } from './geometry';

/** 利用者に見せる失敗（原因が分かるもの） */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}

export interface RasterHooks {
  onFrameImages?: () => void;
}

/** 範囲を画像にする倍率：表示の大きさの最大 2 倍。長い辺は `IMG_OUT_MAX_SIDE`（2400px）まで（`w`・`h`＝表示の大きさ） */
export const outScale = (w: number, h: number): number => Math.min(2, IMG_OUT_MAX_SIDE / Math.max(w, h));

/**
 * 画像を読む。`failure` は、読めなかったときの `Error` の文言：どの画面にも出ない（`commentOnRegion` が、`UserError` 以外を一律の文に置き換える）ので、原因の記録・試験のためだけにある
 */
export function loadImage(src: string, failure: string): Promise<HTMLImageElement> {
  const { promise, resolve, reject } = Promise.withResolvers<HTMLImageElement>();
  const im = new Image();
  im.onload = () => resolve(im);
  im.onerror = () => reject(new Error(failure));
  im.src = src;
  return promise;
}

/** 要素の、見えている背景色（親をたどって、最初の不透明でない色。なければ白）。ダークでも、画像の地を、画面の紙の色にする（暗い文字が、暗い地に沈まないように） */
function paperOf(el: Element): string {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
  }
  return '#fff';
}

export function canvas2d(
  w: number,
  h: number,
  paper = '#fff',
): { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, w);
  cv.height = Math.max(1, h);
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('canvas を使えません');
  ctx.fillStyle = paper; // 透明な図は、PNG にしたとき、見えなくならないよう、地を付ける（画像は白地・図は、画面の紙の色）
  ctx.fillRect(0, 0, cv.width, cv.height);
  return { cv, ctx };
}

export async function canvasFile(cv: HTMLCanvasElement): Promise<File | null> {
  const toBlob = (type: string, q?: number) => new Promise<Blob | null>((resolve) => cv.toBlob(resolve, type, q));
  let blob = await toBlob('image/png');
  let name = 'region.png';
  if (blob && blob.size > IMG_MAX_BYTES * 0.98) {
    blob = await toBlob('image/jpeg', 0.88);
    name = 'region.jpg';
  }
  return blob ? new File([blob], name, { type: blob.type }) : null;
}

/**
 * 範囲を、画像にする。画像は、元の解像度から。図（svg）と、ベクターの画像（SVG の img）は、表示の大きさの最大 2 倍で描く。
 * 出力は、長い辺が 2400px まで（写真の元の解像度は、5MB を超えるため）。PNG が大きすぎるときは、JPEG にする。
 * 画像は同じオリジン（/asset/・data:）なので、canvas が汚れない。svg は、外部のものを読まない（data: の画像にする）
 */
export async function cropMedia(media: Element, rect: Rect, size?: Size): Promise<File | null> {
  const isImg = media instanceof HTMLImageElement;
  // 図・ベクターの画像の、画像にする大きさの基準：表示の大きさ（本文）。個別表示（F43）では、ズームで変わらないよう、自然な大きさ（`size`）を渡す
  const b = size ? { width: size.w, height: size.h } : media.getBoundingClientRect();
  const vectorScale = outScale(b.width, b.height);
  const vector = isImg && /^data:image\/svg|\.svg(?:[?#]|$)/i.test(media.currentSrc || media.src);
  let src: CanvasImageSource;
  let sw: number;
  let sh: number; // 描く元と、それを画像にしたときの大きさ（切り出しの座標は、この大きさで測る）
  let fit: { w: number; h: number; x: number; y: number } | null = null; // ベクターの img は、箱の中に、縦横比を保って収まる（表示と同じに、中央にそろえる）
  if (isImg && !vector) {
    src = media;
    sw = media.naturalWidth;
    sh = media.naturalHeight;
  } else if (isImg) {
    src = media;
    sw = Math.round(b.width * vectorScale);
    sh = Math.round(b.height * vectorScale);
    const nw = media.naturalWidth;
    const nh = media.naturalHeight;
    if (nw && nh) {
      const s = Math.min(sw / nw, sh / nh);
      fit = { w: nw * s, h: nh * s, x: (sw - nw * s) / 2, y: (sh - nh * s) / 2 };
    }
  } else if (media.classList.contains('katex')) {
    // 描いた数式（HTML）：SVG の foreignObject に入れて、画像にする（フォントは、data: で入れる）
    sw = Math.round(b.width * vectorScale);
    sh = Math.round(b.height * vectorScale);
    src = await mathImage(media as HTMLElement, b, sw, sh);
  } else {
    sw = Math.round(b.width * vectorScale);
    sh = Math.round(b.height * vectorScale);
    const clone = media.cloneNode(true) as Element;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`);
    clone.setAttribute('width', String(sw));
    clone.setAttribute('height', String(sh));
    src = await loadImage(svgUrl(new XMLSerializer().serializeToString(clone)), 'svg を読めません');
  }
  const sx = Math.round(rect.x * sw);
  const sy = Math.round(rect.y * sh);
  const cw = Math.max(1, Math.min(sw - sx, Math.round(rect.w * sw)));
  const ch = Math.max(1, Math.min(sh - sy, Math.round(rect.h * sh)));
  const k = Math.min(1, IMG_OUT_MAX_SIDE / Math.max(cw, ch)); // 出力の縮小
  const { cv, ctx } = canvas2d(Math.round(cw * k), Math.round(ch * k), isImg ? '#fff' : paperOf(media));
  const f = fit ?? { x: 0, y: 0, w: sw, h: sh };
  ctx.drawImage(src, (f.x - sx) * k, (f.y - sy) * k, f.w * k, f.h * k); // 全体を、ずらして描く（はみ出す所は、切れる）。k が 1 なら、切り出しと同じ
  return canvasFile(cv);
}

/** 要素の、見えているスタイル（computed style）を、`style` 属性の文字にする（`for (const p of cs)` の順・値のまま：`!important` の位置は、呼ぶ側が、あとに足す） */
function styleText(el: Element): string {
  const cs = getComputedStyle(el);
  let css = '';
  for (const p of cs) css += `${p}:${cs.getPropertyValue(p)};`;
  return css;
}

/**
 * 要素と子孫の、見えているスタイル（computed style）を、複製の `style` 属性に写す（`foreignObject` の中は、ページの CSS を持たない）。`extra`：各要素の値のあとに足す文字（`!important` の位置を、呼ぶ側が決める）。
 * 元と複製の組（`querySelectorAll('*')` の順）を返す
 */
function copyStyles(src: Element, dst: Element, extra?: (s: Element) => string): [Element, Element][] {
  const from = [src, ...src.querySelectorAll('*')];
  const to = [dst, ...dst.querySelectorAll('*')];
  const pairs: [Element, Element][] = [];
  for (let i = 0; i < from.length; i++) {
    const s = from[i];
    const d = to[i];
    if (!s || !d) continue;
    d.setAttribute('style', styleText(s) + (extra?.(s) ?? ''));
    pairs.push([s, d]);
  }
  return pairs;
}

/** XML として不正な文字（制御文字・対になっていないサロゲート）は、除く（画像として読めなくなるため） */
const xmlSafe = (xml: string): string =>
  xml.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: 制御文字を除くのが目的
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    '',
  );

const svgUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** `foreignObject` に XHTML を入れた SVG を、画像として読む：`w`×`h` が中の座標（viewBox）・`outW`×`outH` が画像の大きさ */
function svgImage(
  xml: string,
  d: { w: number; h: number; outW: number; outH: number },
  failure: string,
): Promise<HTMLImageElement> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${d.outW}" height="${d.outH}" viewBox="0 0 ${d.w} ${d.h}"><foreignObject x="0" y="0" width="${d.w}" height="${d.h}">${xml}</foreignObject></svg>`;
  return loadImage(svgUrl(svg), failure);
}

/** `foreignObject` の中に置く、`w`×`h` の XHTML の根（はみ出しは切る・地は `paper`） */
function xhtmlRoot(w: number, h: number, paper: string): HTMLDivElement {
  const root = document.createElement('div');
  root.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  root.style.cssText = `position:relative;width:${w}px;height:${h}px;overflow:hidden;background:${paper}`;
  return root;
}

/**
 * 描いた数式（`.katex`。HTML）を、画像にする：複製に、スタイルを写し、使うフォントを `data:` で入れ（`katexFonts.ts`）、SVG の `foreignObject` に入れて、画像として読む。
 * `b`：式の箱（自然な大きさ。個別表示では、ズームで変わらない大きさ）・`sw`・`sh`：画像の大きさ。複製は、スクリプトを持たない（無害化した DOM のコピー。画像として読むだけで、動かない）
 */
async function mathImage(
  el: HTMLElement,
  b: { width: number; height: number },
  sw: number,
  sh: number,
): Promise<HTMLImageElement> {
  const W = Math.max(1, Math.round(b.width));
  const H = Math.max(1, Math.round(b.height));
  const c = el.cloneNode(true) as HTMLElement;
  copyStyles(el, c);
  for (const [name, value] of Object.entries({
    position: 'absolute',
    left: '0',
    top: '0',
    margin: '0',
    width: `${b.width}px`,
    height: `${b.height}px`,
  }))
    c.style.setProperty(name, value, 'important');
  const root = xhtmlRoot(W, H, paperOf(el));
  const fonts = await katexFontCss([el]);
  if (fonts) {
    const st = document.createElement('style');
    st.textContent = fonts;
    root.append(st);
  }
  root.append(c);
  const xml = xmlSafe(new XMLSerializer().serializeToString(root));
  return svgImage(xml, { w: W, h: H, outW: sw, outH: sh }, '数式を画像にできません');
}

/** 画像にする XHTML の文字数の上限（約 40MB：data URL にして読むので、これを超えると読めない・遅い） */
const SVG_MAX_CHARS = 40e6;

/**
 * 本文の、任意の範囲（vr。画面の座標）を、画像にする。表示されている本文のブロックを、見た目（computed style）を写して複製し、SVG の foreignObject に入れて画像にし、canvas に描く。
 * 複製は、画像として読むだけで、スクリプトは動かない（無害化した本文を、そのまま写す）。img は、先に data: にする（同じオリジンのものだけ。canvas は汚れない）。
 * 番号・枠・強調の層は、入らない（本文だけ）。::before などの疑似要素は、写らない
 * **html-app の枠（iframe）は、別オリジンの隔離した文書で、複製の中では読み込まれず、空になる**（地の色だけが写って、真っ黒・真っ白になる）。複製からは外し、
 * 画面で見えているとおりの位置・大きさに、「実行できる枠（画像にできません）」の箱を重ねる（`framePlaceholder`）
 */
export async function rasterRegion(vr: Box, art: HTMLElement, hooks: RasterHooks = {}): Promise<File | null> {
  const W = Math.max(1, Math.round(vr.width));
  const H = Math.max(1, Math.round(vr.height));
  const k = outScale(W, H);
  const paper = paperOf(art);
  const root = xhtmlRoot(W, H, paper);
  const imgs: [HTMLImageElement, HTMLImageElement][] = [];
  const boxes: FramePlaceholder[] = []; // html-app の枠の代わりの箱（複製のあと、重ねる。枠自身が作った画像が届けば、その画像に入れ替える）
  const targets = [...art.children].filter((el) => overlaps(el.getBoundingClientRect(), vr));
  let count = 0;
  for (const el of targets) count += 1 + el.querySelectorAll('*').length;
  if (rasterTooBig(count))
    throw new UserError(
      `範囲に重なるブロック（表・リストなど）が大きすぎて、画像にできません（要素の合計が ${RASTER_MAX_ELEMENTS} を超えています）。位置だけで、コメントできます`,
    );
  // 入力中の強調（アクセントの破線）は、画像に写さない：スタイルを写す間だけ、外す（同期のうちに戻す）
  const pend = [...art.querySelectorAll('.pending, .blk-pending')].map(
    (e) => [e, ['pending', 'blk-pending'].filter((c) => e.classList.contains(c))] as const,
  );
  for (const [e, cl] of pend) e.classList.remove(...cl);
  const pendingMarks = new Set(pend.map(([e]) => e).filter((e) => e.tagName === 'MARK')); // 入力中の文の強調は、背景も、写さない
  try {
    for (const el of targets) {
      const r = el.getBoundingClientRect();
      const c = el.cloneNode(true) as Element;
      // 選んでいるコメントの枠線（outline）・入力中の文の強調は、画像に入れない
      for (const [s, d] of copyStyles(el, c, (s) => `outline:none;${pendingMarks.has(s) ? 'background:none;' : ''}`)) {
        if (s instanceof HTMLImageElement && d instanceof HTMLImageElement) imgs.push([s, d]);
        if (s instanceof HTMLIFrameElement) {
          const ph = framePlaceholder(s, art, vr, paper);
          if (ph) boxes.push(ph);
          d.remove(); // 複製の中の iframe は、空（読み込まれない）。祖先の transform・overflow の複製に、位置を左右されないよう、箱は、root に直接置く
        }
      }
      // 位置は、!important で決める（写した computed style の、論理プロパティ〔inset-inline-start など〕に、負けないように）
      const place: Record<string, string> = {
        position: 'absolute',
        margin: '0',
        'box-sizing': 'border-box',
        // 大きさは、上の width・height だけで決める：写した `max-width: 100%`（ブロックの svg・画像の規則）は、範囲の大きさの箱（root）に対する 100% になり、小さな範囲で、図を縮めて、空にする
        'max-width': 'none',
        'max-height': 'none',
        left: `${r.left - vr.left}px`,
        top: `${r.top - vr.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      };
      if (c instanceof HTMLElement || c instanceof SVGElement)
        // ブロックそのものが `<svg>` のときも（置かないと、範囲の位置に関係なく、図の左上が写る）
        for (const [name, value] of Object.entries(place)) c.style.setProperty(name, value, 'important');
      root.append(c);
    }
    root.append(...boxes.map((b) => b.box));
  } finally {
    for (const [e, cl] of pend) e.classList.add(...cl);
  }
  // 枠自身に、自分の見た目を画像にさせる（スタイルを写し終えたあと・並行して）。届いた画像は、箱の代わりに使う。応答しない・不正なときは、箱のまま
  const snaps = boxes.map((b) => requestFrameSnapshot(b.iframe));
  await Promise.all(imgs.map(([a, b]) => inlineImage(a, b))); // 画像は、あとで（スタイルを写し終えてから）data: にする
  const pngs = await Promise.all(snaps);
  let framed = 0;
  for (const [i, ph] of boxes.entries()) {
    const png = pngs[i];
    if (png) {
      ph.box.replaceWith(frameImageBox(ph, png));
      framed++;
    }
  }
  if (framed) hooks.onFrameImages?.();
  // 数式（KaTeX）を含むときは、使うフォントを、data: で入れる（複製の中は、外のフォントを読めない）
  if (root.querySelector('.katex')) {
    const fonts = await katexFontCss(targets);
    if (fonts) {
      const st = document.createElement('style');
      st.textContent = fonts;
      root.prepend(st);
    }
  }
  const xml = xmlSafe(new XMLSerializer().serializeToString(root));
  if (xml.length > SVG_MAX_CHARS)
    throw new UserError('範囲が大きすぎて、画像にできません。小さい範囲を選んでください。位置だけで、コメントできます');
  const im = await svgImage(
    xml,
    { w: W, h: H, outW: Math.round(W * k), outH: Math.round(H * k) },
    '範囲を画像にできません',
  );
  const { cv, ctx } = canvas2d(Math.round(W * k), Math.round(H * k), paper);
  ctx.drawImage(im, 0, 0, cv.width, cv.height);
  return canvasFile(cv);
}

/** 画像にできない枠（html-app の iframe）の箱の文字 */
export const FRAME_PLACEHOLDER_TEXT = '実行できる枠（画像にできません）';

/** 「rgb(r, g, b)」「rgba(…)」の明るさ（0〜1）。読めなければ、明るい（1）とみなす */
function lightnessOf(color: string): number {
  const m = /rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/.exec(color);
  if (!m) return 1;
  return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
}

/** 枠の代用（画像にできない枠の箱）の色：地（paper）の明るさで決める（ライト・ダークの両方で読める）。本文側（`framePlaceholder`）・個別表示側（`focus/focusRegion.ts` の canvas）で共通 */
export function placeholderColors(paper: string): { fill: string; line: string; ink: string } {
  const light = lightnessOf(paper) > 0.5;
  return light
    ? { fill: 'rgba(0,0,0,0.07)', line: '#71717a', ink: '#3f3f46' }
    : { fill: 'rgba(255,255,255,0.12)', line: '#a1a1aa', ink: '#e4e4e7' };
}

/** html-app の枠の代わりの箱と、その位置（範囲の左上が原点）：`view`＝見えている分（祖先の切れを引いた）・`full`＝枠の見た目の全体（縮小後） */
export interface FramePlaceholder {
  box: HTMLElement;
  iframe: HTMLIFrameElement;
  view: { x: number; y: number; w: number; h: number };
  full: { x: number; y: number; w: number; h: number };
  /** 枠の地の色（枠の中の文書が、地を描かない所に、見える色：従来の資料は、白・ダークは黒） */
  paper: string;
}

/**
 * html-app の枠の代わりの箱：画面で見えている位置・大きさ（`getBoundingClientRect`。縮小表示の transform・横スクロールの切れ目も、その値に入っている）に、
 * 点線の枠・地と区別できる背景・中央の文字。文字・枠の色は、画像の地（paper）の明るさで決める（ライト・ダークの両方で、読める）。
 * 祖先に overflow の切れ（`.appscale`・横スクロールする `.appview`）があれば、見えている分だけ。範囲（vr）の外は、root の overflow:hidden が切る。見える所がなければ null
 */
export function framePlaceholder(
  iframe: HTMLIFrameElement,
  art: HTMLElement,
  vr: Box,
  paper: string,
): FramePlaceholder | null {
  const r = iframe.getBoundingClientRect();
  let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
  for (let e = iframe.parentElement; e && e !== art; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const b = e.getBoundingClientRect();
    left = Math.max(left, b.left);
    top = Math.max(top, b.top);
    right = Math.min(right, b.right);
    bottom = Math.min(bottom, b.bottom);
  }
  if (right - left < 1 || bottom - top < 1) return null;
  const { fill, line, ink } = placeholderColors(paper);
  const box = document.createElement('div');
  box.textContent = FRAME_PLACEHOLDER_TEXT;
  box.setAttribute('data-frame-placeholder', '');
  box.setAttribute(
    'style',
    [
      'position:absolute',
      'box-sizing:border-box',
      `left:${left - vr.left}px`,
      `top:${top - vr.top}px`,
      `width:${right - left}px`,
      `height:${bottom - top}px`,
      `border:2px dashed ${line}`,
      'border-radius:6px',
      `background:${fill}`,
      `color:${ink}`,
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'text-align:center',
      'padding:4px',
      'overflow:hidden',
      'font:600 14px/1.4 -apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP","Segoe UI",sans-serif',
    ].join(';'),
  );
  return {
    box,
    iframe,
    view: { x: left - vr.left, y: top - vr.top, w: right - left, h: bottom - top },
    full: { x: r.left - vr.left, y: r.top - vr.top, w: r.width, h: r.height },
    paper: getComputedStyle(iframe).backgroundColor,
  };
}

/**
 * 枠自身が作った画像（検査・読み込み済みの PNG の data URL）の箱：見えている分（view）で切り、枠の見た目の全体（full）の大きさに、画像を置く
 * （縮小表示・横スクロールで一部が隠れていても、位置が合う）。画像が透明な所は、枠の地の色
 */
function frameImageBox(ph: FramePlaceholder, png: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.setAttribute('data-frame-image', '');
  wrap.setAttribute(
    'style',
    `position:absolute;overflow:hidden;box-sizing:border-box;left:${ph.view.x}px;top:${ph.view.y}px;width:${ph.view.w}px;height:${ph.view.h}px;background:${ph.paper}`,
  );
  const img = document.createElement('img');
  img.setAttribute('src', png); // data URL（検査済み）。属性としてだけ入れる
  img.setAttribute(
    'style',
    `position:absolute;display:block;max-width:none;left:${ph.full.x - ph.view.x}px;top:${ph.full.y - ph.view.y}px;width:${ph.full.w}px;height:${ph.full.h}px`,
  );
  wrap.append(img);
  return wrap;
}

/** 複製の img に、元の画像を、data: として入れる（SVG の中の画像は、外のファイルを読めないため）。表示の大きさの 2 倍まで */
function inlineImage(img: HTMLImageElement, copy: HTMLImageElement): void {
  copy.removeAttribute('srcset');
  try {
    const rc = img.getBoundingClientRect();
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    const cw = Math.max(1, Math.round(nw ? Math.min(nw, rc.width * 2) : rc.width * 2));
    const ch = Math.max(1, Math.round(nw ? (cw * nh) / nw : rc.height * 2));
    const cv = document.createElement('canvas');
    cv.width = cw;
    cv.height = ch;
    cv.getContext('2d')?.drawImage(img, 0, 0, cw, ch);
    copy.setAttribute('src', cv.toDataURL('image/png'));
  } catch {
    copy.removeAttribute('src'); // 壊れた画像（読み込めない）は、画像なしで写す（範囲全体の画像を、失敗させない）
  }
}
