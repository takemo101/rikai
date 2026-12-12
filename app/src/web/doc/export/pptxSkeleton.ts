// PowerPoint（.pptx）の**骨組み**の XML（`pptx.ts` が組み立てる部品のうち、スライドの内容に依存しないもの）：マスター・レイアウト・テーマ・ノートマスター・`presProps`・`viewProps`・`tableStyles`。
// 文字の配置（Keynote の実測で動く値）・スライドごとの部品・部品の並びは `pptx.ts`。ここは、PowerPoint が開ける最小の構成（python-pptx 1.0.2 が作る参照のファイルの XML に合わせてある）の、定型の文字列だけ。

// ---- 部品の XML ----

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const NSES = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;

export const CT = {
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

export const rels = (list: ReadonlyArray<readonly [id: string, type: string, target: string]>): string =>
  `${DECL}<Relationships xmlns="${NS_PKG_REL}">${list
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join('')}</Relationships>`;

/** グループの先頭（すべての図形の木の頭：`p:nvGrpSpPr`・`p:grpSpPr`） */
export const GROUP_HEAD =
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
export const plainLevels = (sz: number): string =>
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

export function slideMasterXml(): string {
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
export function slideLayoutXml(): string {
  const dt = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Date Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="dt" sz="half" idx="10"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody></p:sp>`;
  const ftr = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Footer Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="ftr" sz="quarter" idx="11"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p></p:txBody></p:sp>`;
  const num = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${FLD_NUM('{C1FF6DA9-008F-8B48-92A6-B652298478BF}')}</a:p></p:txBody></p:sp>`;
  return `${DECL}<p:sldLayout ${NSES} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP_HEAD}${dt}${ftr}${num}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}

/** テーマ（Office の書式の最小：色 12・字体〔游ゴシック〕・塗り／線／効果／背景の各 3 つ）。2 つ（スライド・ノート）で、同じ中身 */
export function themeXml(): string {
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

export const presPropsXml = (): string => `${DECL}<p:presentationPr ${NSES}/>`;
export const viewPropsXml = (): string =>
  `${DECL}<p:viewPr ${NSES}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr snapToGrid="0"><p:cViewPr varScale="1"><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr><p:guideLst/></p:cSldViewPr></p:slideViewPr><p:notesTextViewPr><p:cViewPr><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:notesTextViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`;
export const tableStylesXml = (): string =>
  `${DECL}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;

export function notesMasterXml(): string {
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
