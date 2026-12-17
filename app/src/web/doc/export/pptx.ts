// PowerPoint（.pptx）の組み立て（F75）：**純粋な関数**（DOM・通信・ストアに触れない）。各スライドは、**1920×1080 の PNG 1 枚を全面に貼った**スライド（図・枠・色・画像。文字は透明にして撮ってある）の上に、**文字を、テキストボックスで重ねる**（文字は編集できる）・解説は、**発表者ノート**に入る。
// 入口は `buildPptx`（zip のバイト列）。部品の一覧が要るとき（試験）は `pptxEntries`（zip にする前の `{ name, data }`）。スライドの内容に依存しない骨組み（マスター・レイアウト・テーマ・ノートマスターほか）の XML は `pptxSkeleton.ts`。
//
// ## 構成（OOXML の最小の、しかし PowerPoint が開ける構成：python-pptx 1.0.2 が作る参照のファイルの XML〔名前空間・必須の要素・関係の型〕に合わせてある）
//   `[Content_Types].xml`・`_rels/.rels`・`docProps/{core,app}.xml`・`ppt/presentation.xml`（`sldMasterIdLst`・`notesMasterIdLst`〔ノートがあるときだけ〕・`sldIdLst`・`sldSz 12192000×6858000`〔16:9〕・`notesSz`・`defaultTextStyle`）＋`_rels`・
//   `ppt/{presProps,viewProps,tableStyles}.xml`・`ppt/theme/theme1.xml`・`ppt/slideMasters/slideMaster1.xml`＋`_rels`・`ppt/slideLayouts/slideLayout1.xml`（空白）＋`_rels`・`ppt/slides/slideN.xml`＋`_rels`・`ppt/media/imageN.png`・
//   （ノートがあるときだけ）`ppt/notesMasters/notesMaster1.xml`＋`_rels`・`ppt/theme/theme2.xml`・`ppt/notesSlides/notesSlideN.xml`＋`_rels`（解説があるスライドだけ）。
//   `[Content_Types].xml` を、zip の先頭に置く。画像は、スライドごとに 1 つ（`image1.png`…：同じ内容でも、共有しない）。
//
// ## 文字（ハイブリッド）
//   各スライドは、背景の画像（全面・文字は透明にして撮ってある）の上に、**表示上の 1 行ごとに、テキストボックス**（`p:sp txBox="1"`）を重ねる。
//   EMU：1px＝6350（12192000／1920）・文字の大きさ：1px＝0.5pt（1920px の舞台＝960pt）：`sz`（1/100 pt）＝`fs`×50・字間 `spc`（1/100 pt）＝`ls`×50。
//   箱：行の矩形（`x`・`w`）に、**余裕（`slackBox`）を、揃えの反対側に足す**（左揃えは右へ・右揃えは左へ・中央は両側に等しく：文字の基準〔左端・右端・中心〕は動かない）。書体の選びとは関係なく、**いつも足す**。`algn` は、`l`｜`ctr`｜`r`。`wrap="none"`・余白 0・上寄せ・`noAutofit`（`spAutoFit` は付けない）。上端は、`fs`×`TEXT_TOP_EM` だけずらす（Keynote で測った補正）。
//   書体：`ff` があれば、`latin`・`ea`・`cs` ともそれ。なければ（sans）・`monospace`・`serif` は、`TEXT_FONTS` の置き換え（環境差：その書体がない環境では、PowerPoint が別の書体にする）。
//   **`Google スライド向け`（`PptxBuildOptions.font = 'google'`）**：書体だけが違う。`ff` が何でも `GOOGLE_FONTS`（Noto Sans JP・等幅は Roboto Mono・明朝は Noto Serif JP。名前を書くだけで、フォントのファイルは入れない）。
//   **箱の余裕（ADR-0103）**：Google スライドは `wrap="none"` を守らず、箱の幅で折り返すことがある（open-slide #541 の報告。Google の確認ではない）。箱が行の幅ぴったりだと、丸め・字詰めの差だけで、最後の字が次の行へ落ちる。PowerPoint・Keynote では、箱は透明で、余裕は見えない。
//   余裕は `fs`×`SLACK_EM`＋行の幅×`SLACK_RATIO`。スライドの外（0〜`SLIDE_W`）と、**同じ行の隣の箱の手前**で止める（`slackBoxes`）。`ページのまま`の出力も、箱の幅だけが、0.5.4 までと違う。
//
// ## 文字
//   題・解説・代替テキストは、**XML の文字として安全にして**入れる（`xmlText`：制御文字・対になっていないサロゲートを除き、`& < > " '` を実体参照にする）。属性（`name`・`descr`）は、1 行にする（改行・タブは空白 1 つ）。
//   代替テキスト（`p:pic` の `descr`）：スライドの題と、本文の文字（`altText`：`ALT_MAX`＝300 字まで）。**作成者は入れない**（`docProps/core.xml` に `dc:creator` なし）。作成日時は、呼ぶ側が渡す保存時刻（UTC）。
import { SLIDE_H, SLIDE_W } from '../../../shared/slide-stage';
import { SLIDES_MAX, type SlideRun } from '../../../shared/slides';
import { DEFAULT_PPTX_FONT, type PptxFont } from '../../lib/pptxFont';
import {
  CT,
  DECL,
  GROUP_HEAD,
  NSES,
  notesMasterXml,
  plainLevels,
  presPropsXml,
  REL,
  rels,
  slideLayoutXml,
  slideMasterXml,
  tableStylesXml,
  themeXml,
  viewPropsXml,
} from './pptxSkeleton';
import { buildZip, type ZipEntry } from './zipStore';

/** MIME（ダウンロードの `Blob`） */
export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
/** スライドの大きさ（EMU）：16:9（12192000×6858000）。舞台の画像（`SLIDE_W`×`SLIDE_H`＝1920×1080）を、ちょうど、全面に貼る（1px＝6350 EMU） */
export const SLIDE_CX = 12192000;
export const SLIDE_CY = 6858000;
/** 代替テキストの上限（文字数）・スライドの名前（`p:cSld` の `name`）に使う題の上限 */
export const ALT_MAX = 300;
export const NAME_MAX = 120;

export interface PptxSlide {
  /** スライドの題（空なら「スライド n」） */
  title: string;
  /** 解説（発表者ノートの本文：改行は段落になる）。なければ空（ノートを作らない） */
  note: string;
  /** スライドの本文の文字（代替テキストに使う。長いときは `ALT_MAX` で切る） */
  body: string;
  /** 1920×1080 の PNG のバイト列。「文字を編集できる」方式では、文字を透明にして撮った背景（図・枠・色・画像） */
  png: Uint8Array;
  /** 表示上の 1 行ごとの文字（検査済み：`parseSlideRuns`）。画像の上に、テキストボックスとして重ねる（空なら、画像だけ） */
  runs: readonly SlideRun[];
}

export interface PptxBuildOptions {
  /** 書体の選び（既定：`ページのまま`）。`google`：Google スライド向け（書体の名前だけが違う。箱の余裕は、どちらも同じ） */
  font?: PptxFont;
}

export interface PptxMeta {
  /** 資料の題（`docProps/core.xml` の `dc:title`） */
  title: string;
  /** 保存時刻（作成日時・更新日時：UTC の秒まで） */
  now: Date;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** PNG の寸法（IHDR）。PNG でなければ null */
export function pngSize(png: Uint8Array): { w: number; h: number } | null {
  if (png.length < 24 || PNG_SIGNATURE.some((b, i) => png[i] !== b)) return null;
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (v.getUint32(8) !== 13 || v.getUint32(12) !== 0x49484452) return null; // IHDR（長さ 13）が最初
  return { w: v.getUint32(16), h: v.getUint32(20) };
}

// ---- 文字 ----

/** XML 1.0 で使えない文字（制御文字〔タブ・改行を除く〕・U+FFFE・U+FFFF）と、対になっていないサロゲート */
const XML_BAD =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: XML に入れられない制御文字を除くのが目的
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

/** XML の文字（要素の中・属性の値）として、安全にする：使えない文字を除き、`& < > " '` を実体参照にする */
export function xmlText(s: string): string {
  return s.replace(XML_BAD, '').replace(/[&<>"']/g, (c) => ESC[c] as string);
}

/** 属性の値：1 行にして（空白の連続・改行・タブは、空白 1 つ・前後は除く）、`xmlText` を通す */
export const xmlAttr = (s: string): string => xmlText(s.replace(/\s+/g, ' ').trim());

/** `s` を、`max` 文字（UTF-16 の単位）以内に切る。サロゲートペアを割らない（途中で切れた高位サロゲートは、落とす） */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/**
 * 代替テキスト：「題：本文の文字」（`ALT_MAX` まで。題が句読点・コロンで終わるときは、空白 1 つでつなぐ）。本文が題で始まるときは、題を重ねない。どちらも空なら、「スライド n」。
 * 切ったときは、末尾に `…` を付ける（全体が `ALT_MAX` 以内）
 */
export function altText(n: number, title: string, body: string): string {
  const t = title.replace(/\s+/g, ' ').trim();
  let b = body.replace(/\s+/g, ' ').trim();
  if (t && b.startsWith(t)) b = b.slice(t.length).trim();
  const whole = t && b ? `${t}${/[：:。.、,!?！？]$/.test(t) ? ' ' : '：'}${b}` : t || b || `スライド ${n}`;
  return whole.length <= ALT_MAX ? whole : `${clip(whole, ALT_MAX - 1)}…`;
}

function presentationXml(slideCount: number, hasNotes: boolean): string {
  const ids = Array.from({ length: slideCount }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${7 + i}"/>`).join('');
  const notesIds = hasNotes ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId6"/></p:notesMasterIdLst>' : '';
  return `${DECL}<p:presentation ${NSES} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${notesIds}<p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${SLIDE_CX}" cy="${SLIDE_CY}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="ja-JP"/></a:defPPr>${plainLevels(1800)}</p:defaultTextStyle></p:presentation>`;
}

/** 1px の EMU（12192000／1920）・文字の大きさ（`sz`：1/100 pt）の、1px あたり（1px＝0.5pt） */
const PX_EMU = 6350;
const PX_SZ = 50;
/** 上端の補正（`fs` の何倍だけ下げるか）：ブラウザの行の矩形（内容の領域）と、PowerPoint・Keynote の行の上端の差。Keynote で測った値 */
export const TEXT_TOP_EM = 0.09;
/** 書体の置き換え（`ff` が、空〔sans〕・`monospace`・`serif` のとき）：[latin, ea, cs]。環境差がある（Windows・macOS の標準の書体から選んだ） */
export const TEXT_FONTS = {
  sans: ['Arial', 'Yu Gothic', 'Arial'],
  monospace: ['Courier New', 'MS Gothic', 'Courier New'],
  serif: ['Times New Roman', 'Yu Mincho', 'Times New Roman'],
} as const;

/**
 * `Google スライド向け`の書体（`ff` の種類ごと）：[latin, ea, cs]。Google スライドにある書体の名前だけを使う（Noto Sans JP・Noto Serif JP・Roboto Mono）。
 * 等幅の和文は、Roboto Mono に日本語がないので、ea は Noto Sans JP。名前を書くだけ：フォントのファイルは、同梱も取得もしない
 */
export const GOOGLE_FONTS = {
  sans: ['Noto Sans JP', 'Noto Sans JP', 'Noto Sans JP'],
  monospace: ['Roboto Mono', 'Noto Sans JP', 'Roboto Mono'],
  serif: ['Noto Serif JP', 'Noto Serif JP', 'Noto Serif JP'],
} as const;

/**
 * 箱の余裕（px）＝ `fs`×`SLACK_EM` ＋ 行の幅×`SLACK_RATIO`。**書体の選びとは関係なく、いつも足す**（ADR-0103）。
 * 理由：Google スライドは、`wrap="none"` があっても、箱の幅で折り返す（open-slide #541：同じ症状・Google の確認ではない）。行の幅ぴったりの箱は、丸め・字詰め・書体の置き換えの差だけで、最後の字が落ちる。
 * 測った値（デモの 12 枚・242 行・Chrome の canvas。`Hiragino Sans` の行に対する、置き換えた書体の幅の比）：全角だけの行は、ページの幅が 1em×字数より最大 1.7% 狭い（字詰め・約物の詰め）。`Arial` に置き換えると、最大 1.017 倍。
 * さらに幅の広い `Verdana` を、わざと当てても、最大 1.32 倍（`%` 1 字）・差は最大 0.31em。**率 0.35 ＋ 2em は、その最悪の場合も覆う**。Noto Sans JP そのものは、この環境にないので、測っていない
 */
export const SLACK_EM = 2;
export const SLACK_RATIO = 0.35;
/** 隣へ食い込んでも足す、最小の余裕（`fs`×`SLACK_MIN_EM` ＋ 行の幅×`SLACK_MIN_RATIO`）：すき間のない隣（同じ行のインライン要素。接している）の箱にも、これだけは足す（デモの 12 枚では、28 行。これがないと、箱ちょうどのまま） */
export const SLACK_MIN_EM = 0.5;
export const SLACK_MIN_RATIO = 0.1;
/** 「同じ行」と数える、縦の重なり（低いほうの箱の高さに対する割合） */
const SAME_ROW = 0.5;

const emu = (px: number): number => Math.round(px * PX_EMU);

type SlackRun = Pick<SlideRun, 'x' | 'w' | 'fs' | 'al'>;

/** 片側（または、中央の 1 辺）に足す量：`want` を、`room`（隣の手前まで）に収める。ただし最小の `floor` までは、隣に食い込んでも足す。スライドの外（`edge`）へは出ない */
const grow = (want: number, room: number, edge: number, floor: number): number =>
  Math.min(edge, Math.max(Math.min(want, room), floor));

/**
 * 余裕を足した箱（x と幅。px）：**揃えの反対側に**足す（左揃えは右へ・右揃えは左へ・中央は両側に等しく）ので、文字の位置（揃えの基準）は動かない。
 * 足せる範囲は `lo`〜`hi`（x の座標：既定はスライドの全幅 0〜`SLIDE_W`。`slackBoxes` は、隣の箱の手前にする）。余白が足りなければ、ある分だけ（中央は、狭いほうの側に合わせて、左右を等しく）。
 * ただし、最小の余裕（`SLACK_MIN_EM`・`SLACK_MIN_RATIO`）までは、`lo`〜`hi` の外へも足す（スライドの外〔0〜`SLIDE_W`〕は別：そこへは出ない）。もともとスライドの外にある箱は、そのまま
 */
export function slackBox(r: SlackRun, lo = 0, hi = SLIDE_W): { x: number; w: number } {
  const extra = r.fs * SLACK_EM + r.w * SLACK_RATIO;
  const floor = Math.min(extra, r.fs * SLACK_MIN_EM + r.w * SLACK_MIN_RATIO);
  const roomL = Math.max(0, r.x - lo);
  const roomR = Math.max(0, hi - (r.x + r.w));
  const edgeL = Math.max(0, r.x);
  const edgeR = Math.max(0, SLIDE_W - (r.x + r.w));
  if (r.al === 'l') return { x: r.x, w: r.w + grow(extra, roomR, edgeR, floor) };
  if (r.al === 'r') {
    const pad = grow(extra, roomL, edgeL, floor);
    return { x: r.x - pad, w: r.w + pad };
  }
  const pad = grow(extra / 2, Math.min(roomL, roomR), Math.min(edgeL, edgeR), floor / 2);
  return { x: r.x - pad, w: r.w + 2 * pad };
}

/**
 * 1 枚の全部の行の箱：`slackBox` を、**同じ行〔縦に半分以上重なる〕の隣の箱の手前**までに限る（重なると、PowerPoint で選びにくい）。ただし、最小の余裕までは、接した隣にも食い込む（`slackBox`）。
 * 隣が、こちらへ向かって広がるとき（相手の揃えが、こちらの側へ足す揃え）は、すき間の真ん中で止める（広げた箱どうしも重ならない）。重なっている隣は、余地 0
 */
export function slackBoxes(runs: readonly (SlackRun & Pick<SlideRun, 'y' | 'h'>)[]): { x: number; w: number }[] {
  return runs.map((r, i) => {
    const right = r.x + r.w;
    const c = r.x + r.w / 2;
    let lo = 0;
    let hi = SLIDE_W;
    runs.forEach((o, j) => {
      if (i === j || Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y) <= SAME_ROW * Math.min(r.h, o.h)) return;
      const oc = o.x + o.w / 2;
      if (oc >= c) hi = Math.min(hi, o.x <= right ? right : o.al === 'l' ? o.x : (right + o.x) / 2);
      const oRight = o.x + o.w;
      if (oc <= c) lo = Math.max(lo, oRight >= r.x ? r.x : o.al === 'r' ? oRight : (oRight + r.x) / 2);
    });
    return slackBox(r, lo, hi);
  });
}

/** 書体の 3 つ（latin・ea・cs）。`google`：`ff` が何でも、Google スライドにある書体（等幅・明朝の目印だけ、種類を保つ） */
function faces(ff: string, font: PptxFont): readonly [string, string, string] {
  if (font === 'google') {
    if (ff === 'monospace') return GOOGLE_FONTS.monospace;
    return ff === 'serif' ? GOOGLE_FONTS.serif : GOOGLE_FONTS.sans;
  }
  if (ff === '') return TEXT_FONTS.sans;
  if (ff === 'monospace') return TEXT_FONTS.monospace;
  if (ff === 'serif') return TEXT_FONTS.serif;
  return [ff, ff, ff];
}

/** 1 行のテキストボックス（`p:sp txBox="1"`）。`id`：図形の id・`k`：何番目か（名前）・`box`：余裕を足した箱（`slackBoxes`） */
function textBoxXml(id: number, k: number, r: SlideRun, box: { x: number; w: number }, font: PptxFont): string {
  const [latin, ea, cs] = faces(r.ff, font);
  const attrs = [
    'lang="ja-JP"',
    `sz="${Math.max(100, Math.round(r.fs * PX_SZ))}"`,
    r.fw >= 600 ? 'b="1"' : '',
    r.it ? 'i="1"' : '',
    r.ul ? 'u="sng"' : '',
    r.ls ? `spc="${Math.round(r.ls * PX_SZ)}"` : '',
    'dirty="0"',
  ]
    .filter(Boolean)
    .join(' ');
  const algn = r.al === 'c' ? 'ctr' : r.al;
  const fonts = `<a:latin typeface="${xmlAttr(latin)}"/><a:ea typeface="${xmlAttr(ea)}"/><a:cs typeface="${xmlAttr(cs)}"/>`;
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="テキスト ${k}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(box.x)}" y="${emu(r.y + r.fs * TEXT_TOP_EM)}"/><a:ext cx="${emu(box.w)}" cy="${emu(r.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="${algn}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr><a:r><a:rPr ${attrs}><a:solidFill><a:srgbClr val="${r.c.slice(1).toUpperCase()}"/></a:solidFill>${fonts}</a:rPr><a:t>${xmlText(r.t)}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

/** スライド 1 枚：画像（`p:pic`）が、全面（0,0 〜 `SLIDE_CX`×`SLIDE_CY`）。`name`：スライドの名前（「n. 題」）・`alt`：代替テキスト。`runs`：文字を編集できる方式の、1 行ごとのテキストボックス（画像の上。id は 3 から） */
function slideXml(n: number, name: string, alt: string, runs: readonly SlideRun[], font: PptxFont): string {
  const boxes = slackBoxes(runs);
  const texts = runs.map((r, i) => textBoxXml(3 + i, i + 1, r, boxes[i] as { x: number; w: number }, font)).join('');
  return `${DECL}<p:sld ${NSES}><p:cSld name="${xmlAttr(name)}"><p:spTree>${GROUP_HEAD}<p:pic><p:nvPicPr><p:cNvPr id="2" name="スライド ${n}" descr="${xmlAttr(alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${SLIDE_CX}" cy="${SLIDE_CY}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>${texts}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

/** ノートの本文：改行ごとに、段落 1 つ（空行は、空の段落） */
function noteParagraphs(note: string): string {
  return note
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const t = xmlText(line);
      return t
        ? `<a:p><a:r><a:rPr lang="ja-JP" dirty="0"/><a:t>${t}</a:t></a:r></a:p>`
        : '<a:p><a:endParaRPr lang="ja-JP"/></a:p>';
    })
    .join('');
}

function notesSlideXml(note: string): string {
  return `${DECL}<p:notes ${NSES}><p:cSld><p:spTree>${GROUP_HEAD}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${noteParagraphs(note)}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

/** 日時を、W3CDTF の UTC・秒まで（`2026-12-12T01:02:03Z`） */
const w3cdtf = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

function coreXml(meta: PptxMeta): string {
  const t = w3cdtf(meta.now);
  return `${DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(meta.title.replace(/\s+/g, ' ').trim())}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${t}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${t}</dcterms:modified></cp:coreProperties>`;
}

function appXml(slides: number, notes: number): string {
  return `${DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><TotalTime>0</TotalTime><Application>rikai</Application><PresentationFormat>On-screen Show (16:9)</PresentationFormat><Slides>${slides}</Slides><Notes>${notes}</Notes><HiddenSlides>0</HiddenSlides><ScaleCrop>false</ScaleCrop><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0000</AppVersion></Properties>`;
}

function contentTypesXml(slideCount: number, noteSlides: readonly number[], hasNotes: boolean): string {
  const over = (part: string, type: string): string => `<Override PartName="${part}" ContentType="${type}"/>`;
  const parts = [
    over('/docProps/app.xml', CT.app),
    over('/docProps/core.xml', CT.core),
    over('/ppt/presentation.xml', CT.presentation),
    over('/ppt/presProps.xml', CT.presProps),
    over('/ppt/viewProps.xml', CT.viewProps),
    over('/ppt/tableStyles.xml', CT.tableStyles),
    over('/ppt/theme/theme1.xml', CT.theme),
    over('/ppt/slideMasters/slideMaster1.xml', CT.slideMaster),
    over('/ppt/slideLayouts/slideLayout1.xml', CT.slideLayout),
    ...Array.from({ length: slideCount }, (_, i) => over(`/ppt/slides/slide${i + 1}.xml`, CT.slide)),
    ...(hasNotes
      ? [
          over('/ppt/theme/theme2.xml', CT.theme),
          over('/ppt/notesMasters/notesMaster1.xml', CT.notesMaster),
          ...noteSlides.map((n) => over(`/ppt/notesSlides/notesSlide${n}.xml`, CT.notesSlide)),
        ]
      : []),
  ];
  return `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.join('')}</Types>`;
}

// ---- 組み立て ----

const enc = new TextEncoder();
const text = (name: string, xml: string): ZipEntry => ({ name, data: enc.encode(xml) });

/**
 * zip にする前の部品の並び（`[Content_Types].xml` が先頭）。**スライドが 1 枚もない・上限〔`SLIDES_MAX`〕を超える・画像が 1920×1080 の PNG でない**ときは、投げる（部分的なファイルを作らない）。
 * スライド番号 n（1 始まり）の部品：`slides/slide<n>.xml`・`media/image<n>.png`・（ノートがあれば）`notesSlides/notesSlide<n>.xml`
 */
export function pptxEntries(
  meta: PptxMeta,
  slides: readonly PptxSlide[],
  { font = DEFAULT_PPTX_FONT }: PptxBuildOptions = {},
): ZipEntry[] {
  if (slides.length === 0) throw new RangeError('スライドが 1 枚もありません');
  if (slides.length > SLIDES_MAX) throw new RangeError(`スライドが多すぎます（${SLIDES_MAX} 枚まで）`);
  slides.forEach((s, i) => {
    const size = pngSize(s.png);
    if (!size || size.w !== SLIDE_W || size.h !== SLIDE_H)
      throw new RangeError(`スライド ${i + 1} の画像が、${SLIDE_W}×${SLIDE_H} の PNG ではありません`);
  });
  const withNote = slides.flatMap((s, i) => (s.note.trim() ? [i + 1] : []));
  const hasNotes = withNote.length > 0;
  const n = slides.length;
  const out: ZipEntry[] = [
    text('[Content_Types].xml', contentTypesXml(n, withNote, hasNotes)),
    text(
      '_rels/.rels',
      rels([
        ['rId1', `${REL}/officeDocument`, 'ppt/presentation.xml'],
        [
          'rId2',
          'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
          'docProps/core.xml',
        ],
        ['rId3', `${REL}/extended-properties`, 'docProps/app.xml'],
      ]),
    ),
    text('docProps/core.xml', coreXml(meta)),
    text('docProps/app.xml', appXml(n, withNote.length)),
    text('ppt/presentation.xml', presentationXml(n, hasNotes)),
    text(
      'ppt/_rels/presentation.xml.rels',
      rels([
        ['rId1', `${REL}/slideMaster`, 'slideMasters/slideMaster1.xml'],
        ['rId2', `${REL}/presProps`, 'presProps.xml'],
        ['rId3', `${REL}/viewProps`, 'viewProps.xml'],
        ['rId4', `${REL}/theme`, 'theme/theme1.xml'],
        ['rId5', `${REL}/tableStyles`, 'tableStyles.xml'],
        ...(hasNotes ? ([['rId6', `${REL}/notesMaster`, 'notesMasters/notesMaster1.xml']] as const) : []),
        ...slides.map((_, i) => [`rId${7 + i}`, `${REL}/slide`, `slides/slide${i + 1}.xml`] as const),
      ]),
    ),
    text('ppt/presProps.xml', presPropsXml()),
    text('ppt/viewProps.xml', viewPropsXml()),
    text('ppt/tableStyles.xml', tableStylesXml()),
    text('ppt/theme/theme1.xml', themeXml()),
    text('ppt/slideMasters/slideMaster1.xml', slideMasterXml()),
    text(
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      rels([
        ['rId1', `${REL}/slideLayout`, '../slideLayouts/slideLayout1.xml'],
        ['rId2', `${REL}/theme`, '../theme/theme1.xml'],
      ]),
    ),
    text('ppt/slideLayouts/slideLayout1.xml', slideLayoutXml()),
    text(
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      rels([['rId1', `${REL}/slideMaster`, '../slideMasters/slideMaster1.xml']]),
    ),
  ];
  if (hasNotes) {
    out.push(
      text('ppt/theme/theme2.xml', themeXml()),
      text('ppt/notesMasters/notesMaster1.xml', notesMasterXml()),
      text('ppt/notesMasters/_rels/notesMaster1.xml.rels', rels([['rId1', `${REL}/theme`, '../theme/theme2.xml']])),
    );
  }
  slides.forEach((s, i) => {
    const k = i + 1;
    const title = clip(s.title.replace(/\s+/g, ' ').trim(), NAME_MAX) || `スライド ${k}`;
    const hasNote = withNote.includes(k);
    out.push(
      text(`ppt/slides/slide${k}.xml`, slideXml(k, `${k}. ${title}`, altText(k, title, s.body), s.runs, font)),
      text(
        `ppt/slides/_rels/slide${k}.xml.rels`,
        rels([
          ['rId1', `${REL}/slideLayout`, '../slideLayouts/slideLayout1.xml'],
          ['rId2', `${REL}/image`, `../media/image${k}.png`],
          ...(hasNote ? ([['rId3', `${REL}/notesSlide`, `../notesSlides/notesSlide${k}.xml`]] as const) : []),
        ]),
      ),
    );
    if (hasNote) {
      out.push(
        text(`ppt/notesSlides/notesSlide${k}.xml`, notesSlideXml(s.note)),
        text(
          `ppt/notesSlides/_rels/notesSlide${k}.xml.rels`,
          rels([
            ['rId1', `${REL}/notesMaster`, '../notesMasters/notesMaster1.xml'],
            ['rId2', `${REL}/slide`, `../slides/slide${k}.xml`],
          ]),
        ),
      );
    }
  });
  for (const [i, s] of slides.entries()) out.push({ name: `ppt/media/image${i + 1}.png`, data: s.png });
  return out;
}

/** PowerPoint のファイル（zip のバイト列）にする。条件は `pptxEntries` */
export const buildPptx = (
  meta: PptxMeta,
  slides: readonly PptxSlide[],
  opts: PptxBuildOptions = {},
): Uint8Array<ArrayBuffer> => buildZip(pptxEntries(meta, slides, opts));
