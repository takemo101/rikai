// PowerPoint（.pptx）の組み立て（F75）：**純粋な関数**（DOM・通信・ストアに触れない）。各スライドは、**1920×1080 の PNG 1 枚を全面に貼った**スライド（画像方式：文字は編集できない）・解説は、**発表者ノート**に入る。
// 入口は `buildPptx`（zip のバイト列）。部品の一覧が要るとき（試験）は `pptxEntries`（zip にする前の `{ name, data }`）。
//
// ## 構成（OOXML の最小の、しかし PowerPoint が開ける構成：python-pptx 1.0.2 が作る参照のファイルの XML〔名前空間・必須の要素・関係の型〕に合わせてある）
//   `[Content_Types].xml`・`_rels/.rels`・`docProps/{core,app}.xml`・`ppt/presentation.xml`（`sldMasterIdLst`・`notesMasterIdLst`〔ノートがあるときだけ〕・`sldIdLst`・`sldSz 12192000×6858000`〔16:9〕・`notesSz`・`defaultTextStyle`）＋`_rels`・
//   `ppt/{presProps,viewProps,tableStyles}.xml`・`ppt/theme/theme1.xml`・`ppt/slideMasters/slideMaster1.xml`＋`_rels`・`ppt/slideLayouts/slideLayout1.xml`（空白）＋`_rels`・`ppt/slides/slideN.xml`＋`_rels`・`ppt/media/imageN.png`・
//   （ノートがあるときだけ）`ppt/notesMasters/notesMaster1.xml`＋`_rels`・`ppt/theme/theme2.xml`・`ppt/notesSlides/notesSlideN.xml`＋`_rels`（解説があるスライドだけ）。
//   `[Content_Types].xml` を、zip の先頭に置く。画像は、スライドごとに 1 つ（`image1.png`…：同じ内容でも、共有しない）。
//
// ## 文字を編集できる方式（ハイブリッド：試験的）
//   `PptxSlide.runs` があるスライドは、背景の画像（全面・文字は透明にして撮ってある）の上に、**表示上の 1 行ごとに、テキストボックス**（`p:sp txBox="1"`）を重ねる。画像のみの方式（`runs` なし）の出力は、1 バイトも変えない。
//   EMU：1px＝6350（12192000／1920）・文字の大きさ：1px＝0.5pt（1920px の舞台＝960pt）：`sz`（1/100 pt）＝`fs`×50・字間 `spc`（1/100 pt）＝`ls`×50。
//   箱：左揃えは行の矩形の左端・中央／右揃えは、矩形の幅の箱を `algn` で（書体が入れ替わって幅が変わっても、中央・右端が保たれる）。`wrap="none"`・余白 0・上寄せ・`noAutofit`（`spAutoFit` は付けない）。上端は、`fs`×`TEXT_TOP_EM` だけずらす（Keynote で測った補正）。
//   書体：`ff` があれば、`latin`・`ea`・`cs` ともそれ。なければ（sans）・`monospace`・`serif` は、`TEXT_FONTS` の置き換え（環境差：その書体がない環境では、PowerPoint が別の書体にする）。
//
// ## 文字
//   題・解説・代替テキストは、**XML の文字として安全にして**入れる（`xmlText`：制御文字・対になっていないサロゲートを除き、`& < > " '` を実体参照にする）。属性（`name`・`descr`）は、1 行にする（改行・タブは空白 1 つ）。
//   代替テキスト（`p:pic` の `descr`）：スライドの題と、本文の文字（`altText`：`ALT_MAX`＝300 字まで）。**作成者は入れない**（`docProps/core.xml` に `dc:creator` なし）。作成日時は、呼ぶ側が渡す保存時刻（UTC）。
import type { SlideRun } from '../../../shared/slides';
import { buildZip, type ZipEntry } from './zipStore';

/** MIME（ダウンロードの `Blob`） */
export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
/** スライドの大きさ（EMU）：16:9（12192000×6858000）。1920×1080 の画像を、ちょうど、全面に貼る（1px＝6350 EMU） */
export const SLIDE_CX = 12192000;
export const SLIDE_CY = 6858000;
/** 画像の寸法（px）：`SLIDE_CX`・`SLIDE_CY` と、6350 EMU/px で一致する */
export const IMAGE_W = 1920;
export const IMAGE_H = 1080;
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
  /** 「文字を編集できる」方式（試験的）：表示上の 1 行ごとの文字（検査済み：`parseSlideRuns`）。画像の上に、テキストボックスとして重ねる。なければ（画像のみの方式）、テキストボックスは作らない */
  runs?: readonly SlideRun[];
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

// ---- 部品の XML ----

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NSES = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;

const CT = {
  presentation: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
  slide: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
  slideMaster: 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
  slideLayout: 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
  notesMaster: 'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml',
  notesSlide: 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml',
  presProps: 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml',
  viewProps: 'application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml',
  tableStyles: 'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
  core: 'application/vnd.openxmlformats-package.core-properties+xml',
  app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
} as const;

const rels = (list: ReadonlyArray<readonly [id: string, type: string, target: string]>): string =>
  `${DECL}<Relationships xmlns="${NS_PKG_REL}">${list
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join('')}</Relationships>`;

/** グループの先頭（すべての図形の木の頭：`p:nvGrpSpPr`・`p:grpSpPr`） */
const GROUP_HEAD =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const TX_FONTS = '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/>';
const TX1 = '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>';

/** 9 段階の段落の書式（`a:lvl1pPr`…`a:lvl9pPr`）。`pPr`：段落の属性・`inner`：`defRPr` の前に置く子・`sz`：文字の大きさ・`font`：`defRPr` に置く字体 */
function levels(
  pPr: (i: number) => string,
  sz: (i: number) => number,
  inner: (i: number) => string = () => '',
  font = TX_FONTS,
): string {
  let out = '';
  for (let i = 1; i <= 9; i++)
    out += `<a:lvl${i}pPr ${pPr(i)}>${inner(i)}<a:defRPr sz="${sz(i)}" kern="1200">${TX1}${font}</a:defRPr></a:lvl${i}pPr>`;
  return out;
}

const PPR_BASE = 'algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"';
const plainLevels = (sz: number): string =>
  levels(
    (i) => `marL="${(i - 1) * 457200}" ${PPR_BASE}`,
    () => sz,
  );

const sp = (
  id: number,
  name: string,
  ph: string,
  geom: string,
  body: string,
  locks = '<a:spLocks noGrp="1"/>',
): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr>${locks}</p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${geom}</p:spPr>${body}</p:sp>`;
const xfrm = (x: number, y: number, cx: number, cy: number): string =>
  `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`;
const BODY_PR = 'vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"';
const FLD_NUM = (id: string): string =>
  `<a:fld id="${id}" type="slidenum"><a:rPr lang="ja-JP"/><a:t>‹#›</a:t></a:fld><a:endParaRPr lang="ja-JP"/>`;
const GREY = '<a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill>';
const footLvl = (algn: string): string =>
  `<a:lstStyle><a:lvl1pPr algn="${algn}"><a:defRPr sz="1200">${GREY}</a:defRPr></a:lvl1pPr></a:lstStyle>`;

const CLR_MAP =
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';

function slideMasterXml(): string {
  const title = sp(
    2,
    'Title Placeholder 1',
    'type="title"',
    xfrm(838200, 365125, 10515600, 1325563),
    `<p:txBody><a:bodyPr ${BODY_PR} anchor="ctr"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="ja-JP"/><a:t>マスター タイトルの書式設定</a:t></a:r><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const body = sp(
    3,
    'Text Placeholder 2',
    'type="body" idx="1"',
    xfrm(838200, 1825625, 10515600, 4351338),
    `<p:txBody><a:bodyPr ${BODY_PR}><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="ja-JP"/><a:t>マスター テキストの書式設定</a:t></a:r><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const dt = sp(
    4,
    'Date Placeholder 3',
    'type="dt" sz="half" idx="2"',
    xfrm(838200, 6356350, 2743200, 365125),
    `<p:txBody><a:bodyPr ${BODY_PR} anchor="ctr"/>${footLvl('l')}<a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const ftr = sp(
    5,
    'Footer Placeholder 4',
    'type="ftr" sz="quarter" idx="3"',
    xfrm(4038600, 6356350, 4114800, 365125),
    `<p:txBody><a:bodyPr ${BODY_PR} anchor="ctr"/>${footLvl('ctr')}<a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const num = sp(
    6,
    'Slide Number Placeholder 5',
    'type="sldNum" sz="quarter" idx="4"',
    xfrm(8610600, 6356350, 2743200, 365125),
    `<p:txBody><a:bodyPr ${BODY_PR} anchor="ctr"/>${footLvl('r')}<a:p>${FLD_NUM('{C1FF6DA9-008F-8B48-92A6-B652298478BF}')}</a:p></p:txBody>`,
  );
  const titleStyle = `<p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4400" kern="1200">${TX1}<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle>`;
  const bodyStyle = `<p:bodyStyle>${levels(
    (i) => `marL="${i * 228600}" indent="-228600" ${PPR_BASE}`,
    (i) => (i === 1 ? 2800 : i === 2 ? 2400 : i === 3 ? 2000 : 1800),
    () =>
      '<a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/>',
  )}</p:bodyStyle>`;
  const otherStyle = `<p:otherStyle><a:defPPr><a:defRPr lang="ja-JP"/></a:defPPr>${plainLevels(1800)}</p:otherStyle>`;
  return `${DECL}<p:sldMaster ${NSES}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP_HEAD}${title}${body}${dt}${ftr}${num}</p:spTree></p:cSld>${CLR_MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles>${titleStyle}${bodyStyle}${otherStyle}</p:txStyles></p:sldMaster>`;
}

/** 空白のレイアウト（`type="blank"`）：日付・フッター・番号の置き場だけ（スライドの画像は、全面に貼るので、使わない） */
function slideLayoutXml(): string {
  const dt = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Date Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="dt" sz="half" idx="10"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody></p:sp>`;
  const ftr = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Footer Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="ftr" sz="quarter" idx="11"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody></p:sp>`;
  const num = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${FLD_NUM('{C1FF6DA9-008F-8B48-92A6-B652298478BF}')}</a:p></p:txBody></p:sp>`;
  return `${DECL}<p:sldLayout ${NSES} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP_HEAD}${dt}${ftr}${num}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}

/** テーマ（Office の書式の最小：色 12・字体〔游ゴシック〕・塗り／線／効果／背景の各 3 つ）。2 つ（スライド・ノート）で、同じ中身 */
function themeXml(): string {
  const clr = (n: string, v: string): string => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  const sys = (n: string, v: string, last: string): string =>
    `<a:${n}><a:sysClr val="${v}" lastClr="${last}"/></a:${n}>`;
  const font = (n: string): string =>
    `<a:${n}><a:latin typeface="Calibri"/><a:ea typeface="游ゴシック"/><a:cs typeface=""/></a:${n}>`;
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w: number): string =>
    `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${solid}<a:prstDash val="solid"/></a:ln>`;
  return `${DECL}<a:theme xmlns:a="${NS_A}" name="Office Theme"><a:themeElements><a:clrScheme name="Office">${sys('dk1', 'windowText', '000000')}${sys('lt1', 'window', 'FFFFFF')}${clr('dk2', '44546A')}${clr('lt2', 'E7E6E6')}${clr('accent1', '4472C4')}${clr('accent2', 'ED7D31')}${clr('accent3', 'A5A5A5')}${clr('accent4', 'FFC000')}${clr('accent5', '5B9BD5')}${clr('accent6', '70AD47')}${clr('hlink', '0563C1')}${clr('folHlink', '954F72')}</a:clrScheme><a:fontScheme name="Office">${font('majorFont')}${font('minorFont')}</a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>${solid}${solid}${solid}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>${solid}${solid}${solid}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

function presentationXml(slideCount: number, hasNotes: boolean): string {
  const ids = Array.from({ length: slideCount }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${7 + i}"/>`).join('');
  const notesIds = hasNotes ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId6"/></p:notesMasterIdLst>' : '';
  return `${DECL}<p:presentation ${NSES} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${notesIds}<p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${SLIDE_CX}" cy="${SLIDE_CY}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="ja-JP"/></a:defPPr>${plainLevels(1800)}</p:defaultTextStyle></p:presentation>`;
}

const presPropsXml = (): string => `${DECL}<p:presentationPr ${NSES}/>`;
const viewPropsXml = (): string =>
  `${DECL}<p:viewPr ${NSES}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr snapToGrid="0"><p:cViewPr varScale="1"><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr><p:guideLst/></p:cSldViewPr></p:slideViewPr><p:notesTextViewPr><p:cViewPr><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:notesTextViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`;
const tableStylesXml = (): string =>
  `${DECL}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;

/** 1px の EMU（12192000／1920）・文字の大きさ（`sz`：1/100 pt）の、1px あたり（1px＝0.5pt） */
export const PX_EMU = 6350;
const PX_SZ = 50;
/** 上端の補正（`fs` の何倍だけ下げるか）：ブラウザの行の矩形（内容の領域）と、PowerPoint・Keynote の行の上端の差。Keynote で測った値 */
export const TEXT_TOP_EM = 0.09;
/** 書体の置き換え（`ff` が、空〔sans〕・`monospace`・`serif` のとき）：[latin, ea, cs]。環境差がある（Windows・macOS の標準の書体から選んだ） */
export const TEXT_FONTS = {
  sans: ['Arial', 'Yu Gothic', 'Arial'],
  monospace: ['Courier New', 'MS Gothic', 'Courier New'],
  serif: ['Times New Roman', 'Yu Mincho', 'Times New Roman'],
} as const;

const emu = (px: number): number => Math.round(px * PX_EMU);

/** 書体の 3 つ（latin・ea・cs） */
function faces(ff: string): readonly [string, string, string] {
  if (ff === '') return TEXT_FONTS.sans;
  if (ff === 'monospace') return TEXT_FONTS.monospace;
  if (ff === 'serif') return TEXT_FONTS.serif;
  return [ff, ff, ff];
}

/** 1 行のテキストボックス（`p:sp txBox="1"`）。`id`：図形の id・`k`：何番目か（名前） */
function textBoxXml(id: number, k: number, r: SlideRun): string {
  const [latin, ea, cs] = faces(r.ff);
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
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="テキスト ${k}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(r.x)}" y="${emu(r.y + r.fs * TEXT_TOP_EM)}"/><a:ext cx="${emu(r.w)}" cy="${emu(r.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="${algn}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr><a:r><a:rPr ${attrs}><a:solidFill><a:srgbClr val="${r.c.slice(1).toUpperCase()}"/></a:solidFill>${fonts}</a:rPr><a:t>${xmlText(r.t)}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

/** スライド 1 枚：画像（`p:pic`）が、全面（0,0 〜 `SLIDE_CX`×`SLIDE_CY`）。`name`：スライドの名前（「n. 題」）・`alt`：代替テキスト。`runs`：文字を編集できる方式の、1 行ごとのテキストボックス（画像の上。id は 3 から） */
function slideXml(n: number, name: string, alt: string, runs: readonly SlideRun[] = []): string {
  const texts = runs.map((r, i) => textBoxXml(3 + i, i + 1, r)).join('');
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

function notesMasterXml(): string {
  const hdr = sp(
    2,
    'Header Placeholder 1',
    'type="hdr" sz="quarter"',
    xfrm(0, 0, 2971800, 458788),
    `<p:txBody><a:bodyPr ${BODY_PR}/><a:lstStyle><a:lvl1pPr algn="l"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const dt = sp(
    3,
    'Date Placeholder 2',
    'type="dt" idx="1"',
    xfrm(3884613, 0, 2971800, 458788),
    `<p:txBody><a:bodyPr ${BODY_PR}/><a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const img = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Image Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(685800, 1143000, 5486400, 3086100)}<a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr><p:txBody><a:bodyPr ${BODY_PR} anchor="ctr"/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody></p:sp>`;
  const body = sp(
    5,
    'Notes Placeholder 4',
    'type="body" sz="quarter" idx="3"',
    xfrm(685800, 4400550, 5486400, 3600450),
    `<p:txBody><a:bodyPr ${BODY_PR}/><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="ja-JP"/><a:t>マスター テキストの書式設定</a:t></a:r><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const ftr = sp(
    6,
    'Footer Placeholder 5',
    'type="ftr" sz="quarter" idx="4"',
    xfrm(0, 8685213, 2971800, 458787),
    `<p:txBody><a:bodyPr ${BODY_PR} anchor="b"/><a:lstStyle><a:lvl1pPr algn="l"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody>`,
  );
  const num = sp(
    7,
    'Slide Number Placeholder 6',
    'type="sldNum" sz="quarter" idx="5"',
    xfrm(3884613, 8685213, 2971800, 458787),
    `<p:txBody><a:bodyPr ${BODY_PR} anchor="b"/><a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle><a:p>${FLD_NUM('{BB5E49A5-4136-284D-997B-48E1D791AD67}')}</a:p></p:txBody>`,
  );
  const notesStyle = `<p:notesStyle>${levels(
    (i) => `marL="${(i - 1) * 457200}" ${PPR_BASE}`,
    () => 1200,
  )}</p:notesStyle>`;
  return `${DECL}<p:notesMaster ${NSES}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP_HEAD}${hdr}${dt}${img}${body}${ftr}${num}</p:spTree></p:cSld>${CLR_MAP}${notesStyle}</p:notesMaster>`;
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

/** スライドの上限（`SLIDES_MAX` と同じ：200）。`sldId` の番号・部品の名前が、ここで決まる */
export const PPTX_SLIDES_MAX = 200;

/**
 * zip にする前の部品の並び（`[Content_Types].xml` が先頭）。**スライドが 1 枚もない・上限〔200〕を超える・画像が 1920×1080 の PNG でない**ときは、投げる（部分的なファイルを作らない）。
 * スライド番号 n（1 始まり）の部品：`slides/slide<n>.xml`・`media/image<n>.png`・（ノートがあれば）`notesSlides/notesSlide<n>.xml`
 */
export function pptxEntries(meta: PptxMeta, slides: readonly PptxSlide[]): ZipEntry[] {
  if (slides.length === 0) throw new RangeError('スライドが 1 枚もありません');
  if (slides.length > PPTX_SLIDES_MAX) throw new RangeError(`スライドが多すぎます（${PPTX_SLIDES_MAX} 枚まで）`);
  slides.forEach((s, i) => {
    const size = pngSize(s.png);
    if (!size || size.w !== IMAGE_W || size.h !== IMAGE_H)
      throw new RangeError(`スライド ${i + 1} の画像が、${IMAGE_W}×${IMAGE_H} の PNG ではありません`);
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
      text(`ppt/slides/slide${k}.xml`, slideXml(k, `${k}. ${title}`, altText(k, title, s.body), s.runs)),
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
export const buildPptx = (meta: PptxMeta, slides: readonly PptxSlide[]): Uint8Array<ArrayBuffer> =>
  buildZip(pptxEntries(meta, slides));
