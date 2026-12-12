// スライド表示（F73：`?deck=1` で作った枠）のときだけ、ページ用の橋（`appframe-page-bridge.ts` の `pageBridgeSource(true)`）に差し込む**文字列の断片**。
// 別のスクリプトにしない理由：`cur`（文字の索引）・`blockEl`・`later`・退避した組み込みを使う（別にすると、同じ退避を二重に持つか、内部を公開する：`window.rikai` を出さない規則に反する）。
// `deck: false` の出力は、断片を**1 文字も**足さない（`PAGE_BRIDGE_SOURCE` とバイト一致：`test/server/page-bridge-freeze.test.ts`）。
//
// 役目（契約は `shared/htmlpage-bridge.ts`・`shared/slides.ts`）：
//   ・スライドの検出（`SLIDE_RULE`：`section.slide`・入れ子は外側だけ・200 枚まで。`template` の中は、そもそも走査しない）。各ブロックに `slide`（0 始まり。スライドの外・201 枚目以降は −1）。
//     `hidden`・`display: none` のスライドも数える（親の `hasDeck` と同じ）。題・安定した ID・解説・内容の目印を、スライドごとに作る。**段階表示・動きはない**（`data-step`・`data-anim` は、資料にあっても、ただの属性：無視される。スライドは、静止した 1 枚の絵）。
//   ・`slides`（一覧）は、`page-doc` と同じ契機で送る（同じ `rev`）。`slide-state`（現在の位置：スライドの番号だけ）は、変わったときだけ・70ms に 1 回まで（最後の位置を、あとで）。
//   ・`goto`（親 → 枠）：`rev` 一致・整数・範囲内のときだけ。範囲外・古い `rev` は無視（丸めない）。同じ位置なら何もしない。
//   ・現在のスライドの表示：`data-rk-cur`（属性）だけ。見せ方は `SLIDE_BASE_CSS`（`shared/slide-stage.ts`）。
//   ・タッチのスワイプ：信頼できる（`isTrusted`）`touchstart`／`touchend` の水平の移動（40px 以上・縦より横が大きい）を、`nav`（`next`｜`prev`）で知らせる（250ms に 1 回まで）。横にスクロールする箱の上は、送らない。
//   ・矢印キー：信頼できる（`isTrusted`）`keydown` の `ArrowLeft`／`ArrowRight`（修飾キーなし・変換中でない・ほかが `preventDefault` していない〔バブリングで受ける〕・入力欄／`select`／動画・音声／編集できる要素／`SLIDE_KEY_ROLES` の `role` の要素でない・
//     文字を選んでいる最中〔範囲のある選択〕でない・スライドがある）を、`key`（`prev`｜`next`）で知らせて、`preventDefault`。押しっぱなし（`repeat`）は 200ms に 1 回・それ以外は 50ms に 1 回まで。親が、`parseKey` で検査して、動かしてよい場面だけ `move` する。
//   ・**DOM に足すのは、属性だけ**（`data-rk-cur`）：要素を作らない・文字に触れない（`textContent`・`innerHTML`・`createTextNode`・`createElement`・`appendChild`・`insertAdjacentText` を呼ばない：テストが走査する）。
// 断片が使う変数・関数（`set`・`idOf`・`isConn`・`visible`・`docEl`・`onMoved`・`m1`・`m2`・`getter`・`RA`・`D`・`later`・`DN`・`post`・`listen`・`getAttr`・`flat`・`slice`・`hashRaw`・`textOf`・`lname`・`firstEC`・`nextEC`・`parentE`・`eClasses`・`qsa`・`gpv`・`GCS`・`isInt`・`isNum`・`mAbs`・`EMPTY`・`CREATE`）は、本体が退避したもの。
import { SLIDE_H, SLIDE_W } from '../shared/slide-stage';
import {
  SLIDE_FULL_CHARS,
  SLIDE_KEY_RATE,
  SLIDE_KEY_REPEAT_MS,
  SLIDE_KEY_ROLES,
  SLIDE_KEY_TAGS,
  SLIDE_NAV_RATE,
  SLIDE_NOTE_MAX,
  SLIDE_RUN_CHARS,
  SLIDE_RUNS_CHARS,
  SLIDE_RUNS_MAX,
  SLIDE_STATE_RATE,
  SLIDE_THUMB_CHARS,
  SLIDE_THUMB_H,
  SLIDE_THUMB_NODES,
  SLIDE_THUMB_W,
  SLIDE_TITLE_MAX,
  SLIDES_MAX,
} from '../shared/slides';

/** `slide-state` を送る間隔の下限（ms）。親は 1 秒に `SLIDE_STATE_RATE` 回まで受ける：その下に収める */
const STATE_GAP = Math.ceil(1000 / SLIDE_STATE_RATE) + 8;
/** `nav` を送る間隔の下限（ms）。親は 1 秒に `SLIDE_NAV_RATE` 回まで受ける */
const NAV_GAP = Math.ceil(1000 / SLIDE_NAV_RATE);
/** `key`（← →）を送る間隔の下限（ms）。親は 1 秒に `SLIDE_KEY_RATE` 回まで受ける */
const KEY_GAP = Math.ceil(1000 / SLIDE_KEY_RATE);
/** スワイプとみなす水平の移動の下限（px） */
const SWIPE_MIN = 40;
/** 縮小図（`thumb-req`）：撮り始めから、枠の側で諦めるまでの時間（ms）。親は、`SLIDE_THUMB_MS`（2000）で時間切れにする：その前に、枠が「撮れなかった」と答える */
const THUMB_GIVE_UP_MS = 1800;
/** フルサイズ（`size: 'full'`：PowerPoint の書き出し）：同じく、枠が諦めるまでの時間（ms）。親は、`SLIDE_FULL_MS`（10000）で時間切れにする */
const THUMB_FULL_GIVE_UP_MS = 9000;

export interface DeckFragments {
  /** H1：変数・関数（本体の `var PRI=…` のあと） */
  vars: string;
  /** H2a：`build()` の局所変数 */
  buildVars: string;
  /** H2b：`enter(el)`：スライドの検出（`br` の判定のあと） */
  enter: string;
  /** H2c：`enter(el)`：ブロックを作った直後 */
  block: string;
  /** H2d：`enter(el)`：走査の積み（`sp++` の前） */
  push: string;
  /** H2e：`leave()`：スライドの終わり */
  leave: string;
  /** H2f：ブロックの目印を作り終えたあと：スライドの一覧を作る */
  items: string;
  /** H2g：ブロック `blocks[i]` に足すキー */
  blockKey: string;
  /** H2h：ブロックの変更の判定に足す文字（`bk`） */
  blockSig: string;
  /** H2i：`build()` の戻り値に足すキー */
  ret: string;
  /** H3：`visible`（`checkVisibility`）の置き換え */
  visible: string;
  /** H3b：`onProbe`：どのブロックにも重ならない範囲（スライドの空いた背景）は、現在のスライドの、いちばん近いブロックを基準にする */
  probe: string;
  /** H4：`onMsg` の振り分け */
  dispatch: string;
  /** H5a：`sendDoc()` の最後 */
  sendDoc: string;
  /** H5b：`rebuild()`：`cur = m` の直後 */
  rebuild: string;
  /** H6：配線（`inFrame` の中） */
  wire: string;
}

/**
 * 文字の実行（`thumb-req` の `size: 'full-text'`：PowerPoint の「文字を編集できる」方式〔試験的〕）を集める断片。`THUMB_FRAGMENT` の一部（同じ走査の対象）。
 * 同期の 1 タスクの中（`data-rk-cur` を付け替えた間）に、**生きている**スライドの、見えるテキストノードを、表示上の 1 行ごとに分けて `{ t, x, y, w, h, fs, fw, it, c, ff, al, ul, ls }`（`SlideRun`）にする：
 * テキストノードごとに `Range.getClientRects()`（1 つなら、その 1 行。複数・`pre` は、1 文字ずつ矩形を見て、行〔矩形の縦の中心が、いまの行の中〕で分ける）・スタイルは親の計算済みスタイル。
 * SVG の `<text>` も、同じ（テキストノードの `Range`・`fill`・`text-anchor`・大きさは `getScreenCTM` の倍率）。**DOM は読むだけ**（書かない）。上限（行・1 行の字数・合計）を超えたら、`null`（撮れなかった扱い）。
 * 除く：`display:none`・`opacity:0`・`visibility` が見えない・`aside.notes`・`script`・`style`・`title` ほか。疑似要素・`input` の値・画像の中の文字は、取らない（画像のまま）。
 */
const RUNS_FRAGMENT = `// ---- 文字の実行（full-text）：生きているスライドの、見える文字を、表示上の 1 行ごとに集める（読むだけ）
var RNMAX=${SLIDE_RUNS_MAX},RNCH=${SLIDE_RUN_CHARS},RNTOT=${SLIDE_RUNS_CHARS},RNNODE=20000,RNDEPTH=200;
var RNSKIP=set('script style noscript template head textarea select iframe object embed audio video canvas title option'),RNSKIPSVG=set('title desc metadata defs'),RNPRE=set('pre pre-wrap break-spaces');
var RNGEN=set('serif sans-serif monospace cursive fantasy system-ui ui-serif ui-sans-serif ui-monospace ui-rounded math emoji fangsong blinkmacsystemfont');
var rnOut=null,rnN=0,rnC=0,rnBad=false,rnX=0,rnY=0,rnA=1,rnCtx=null,rnCol=CREATE(null),rnAlpha=CREATE(null),rnProbe=CREATE(null),rnRot=null,rnKeep=null,rnRoot=null,thRuns=null,thKeep=null;
var gCtm=typeof SVGGraphicsElement==='function'?m0(SVGGraphicsElement.prototype,'getScreenCTM'):null;
var sUp=m0(String.prototype,'toUpperCase'),sLow=m0(String.prototype,'toLowerCase'),pFloat=W.parseFloat;
function pf(s){var v=RA(pFloat,W,[s]);return isFin(v)?v:0;}
function hex2(v){var h=RA(NTS,mMin(255,mMax(0,mFloor(v+0.5))),[16]);return h.length<2?'0'+h:h;}
/** 'rgb(1, 2, 3)'・'rgba(1, 2, 3, 0.5)'・'rgb(1 2 3 / 50%)' → '#rrggbb'（alpha は rnA）。読めなければ '' */
function rgbOf(c){
if(slice(c,0,3)!=='rgb')return '';
var n=[],cur='',i,ch;
for(i=3;i<=c.length;i++){
ch=i<c.length?cc(c,i):32;
if((ch>=48&&ch<=57)||ch===46||ch===45||ch===43){cur+=c[i];continue;}
if(cur){n[n.length]=pf(cur);cur='';}
}
if(n.length<3)return '';
rnA=n.length>3?n[3]:1;
return '#'+hex2(n[0])+hex2(n[1])+hex2(n[2]);
}
/** 計算済みの色（rgb・oklch・color-mix の結果など）→ '#rrggbb'（alpha は rnA）。読めなければ '' */
function colorOf(c){
if(typeof c!=='string'||!c||c==='none'||slice(c,0,3)==='url')return '';
if(rnCol[c]!==undefined){rnA=rnAlpha[c];return rnCol[c];}
rnA=1;
var h=rgbOf(c);
if(h===''){
try{
if(!rnCtx)rnCtx=RA(mkEl,D,['canvas']).getContext('2d');
rnCtx.fillStyle='#000000';
rnCtx.fillStyle=c;
var u=rnCtx.fillStyle;
if(typeof u==='string')h=slice(u,0,1)==='#'&&u.length===7?u:rgbOf(u);
}catch(e){h='';}
}
rnCol[c]=h;rnAlpha[c]=rnA;
return h;
}
/** その名前の書体が、実際に使える（入っている・読み込み済み）か：canvas で、同じ文字の幅を、総称（monospace・serif・sans-serif）だけのときと、名前を先頭に付けたときで比べる（どれか 1 つでも違えば、使える）。Chrome が実際に描いた書体を、選ぶため */
function fontInstalled(name){
if(rnProbe[name]!==undefined)return rnProbe[name];
var ok=false,i,k,ch;
for(i=0;i<name.length;i++){ch=cc(name,i);if(ch===34||ch===92||ch<32){rnProbe[name]=false;return false;}}
try{
if(!rnCtx)rnCtx=RA(mkEl,D,['canvas']).getContext('2d');
var bases=['monospace','serif','sans-serif'],txt='mmmmmmmmmmlli wWあいう漢字',w1,w2;
for(k=0;k<3&&!ok;k++){
rnCtx.font='72px '+bases[k];w1=rnCtx.measureText(txt).width;
rnCtx.font='72px "'+name+'",'+bases[k];w2=rnCtx.measureText(txt).width;
if(w1!==w2)ok=true;
}
}catch(e){ok=false;}
rnProbe[name]=ok;
return ok;
}
/** font-family のうち、**実際に使える**先頭の、総称でない名前（-apple-system などの擬似名・引用符・前後の空白を除く）。どれも使えなければ、総称の目印（monospace｜serif）か ''。画面では使えた書体（例：入っていない SF Mono の次の Menlo）を選ぶ */
function fontOf(ff){
var first='',mono=false,ser=false,cur='',q='',i,ch;
for(i=0;i<=ff.length;i++){
ch=i<ff.length?ff[i]:',';
if(q===''&&(ch==='"'||ch==="'")){q=ch;continue;}
if(q!==''&&ch===q){q='';continue;}
if(q===''&&ch===','){
var name=flat(cur,80),low=name?sLow(name):'';
cur='';
if(!name)continue;
if(low==='monospace'||low==='ui-monospace')mono=true;
if(low==='serif'||low==='ui-serif')ser=true;
if(RNGEN[low]===1||cc(name,0)===45)continue;
if(first===''&&name.length<=64&&fontInstalled(name))first=name;
continue;
}
cur+=ch;
}
return first!==''?first:mono?'monospace':ser?'serif':'';
}
function underlined(el){
var e=el,n=0;
for(;e&&n<12;e=parentE(e),n++){
var cs=RA(GCS,W,[e]);
var d=gpv(cs,'text-decoration-line');
if(typeof d==='string'&&d.length>=9){var k;for(k=0;k+9<=d.length;k++)if(slice(d,k,k+9)==='underline')return true;}
var dp=gpv(cs,'display');
if(dp!=='inline'&&dp!=='contents')return false;
}
return false;
}
function rnd1(v){return mFloor(v*10+0.5)/10;}
/** 1 行を足す（上限を超えたら、rnBad） */
function rnPush(s,l,t,r,b,st){
if(s==='')return;
if(s.length>RNCH){rnBad=true;return;}
var x=rnd1(l-rnX),y=rnd1(t-rnY),w=rnd1(r-l),h=rnd1(b-t);
if(x+w<=0||x>=THSW||y+h<=0||y>=THSH)return;
rnN++;rnC+=s.length;
if(rnN>RNMAX||rnC>RNTOT){rnBad=true;return;}
rnOut[rnOut.length]={t:s,x:x,y:y,w:w,h:h,fs:st.fs,fw:st.fw,it:st.it,c:st.c,ff:st.ff,al:st.al,ul:st.ul,ls:st.ls};
}
/** 行の文字：空白を整える（pre 系は、途中の空白をそのまま〔改行・タブは空白 1 つ〕。ほかは、空白の連続を 1 つに）・前後を削る・text-transform（大文字・小文字） */
function rnLine(s,pre,tt){
var o='',pend=0,i,k,ch;
for(i=0;i<s.length;i++){
ch=s[i];
if(isCW(ch)){if(o.length)pend=pre?pend+1:1;continue;}
for(k=0;k<pend;k++)o+=' ';
pend=0;
o+=ch;
}
if(tt==='uppercase')o=sUp(o);else if(tt==='lowercase')o=sLow(o);
return o;
}
function rnStyle(pe,cs,svg){
var st={fs:0,fw:400,it:false,c:'',ff:'',al:'l',ul:false,ls:0},sc=1,m;
if(svg&&gCtm){try{m=gCtm(pe);if(m&&isFin(m.a)&&m.a>0)sc=m.a;}catch(e){}}
else sc=xformOf(pe).s;
st.fs=mFloor(pf(gpv(cs,'font-size'))*sc*100+0.5)/100;
st.fw=pf(gpv(cs,'font-weight'))>=600?700:400;
var fst=gpv(cs,'font-style');
st.it=fst==='italic'||(typeof fst==='string'&&slice(fst,0,7)==='oblique');
var c=svg?colorOf(gpv(cs,'fill')):'',a=rnA;
if(c===''||a===0){
c=colorOf(gpv(cs,'-webkit-text-fill-color'));a=rnA;
if(c===''||a===0){c=colorOf(gpv(cs,'color'));a=rnA;}
}
st.c=a===0?'':c;
st.ff=fontOf(gpv(cs,'font-family')||'');
var al=gpv(cs,'text-align'),dir=gpv(cs,'direction'),an=svg?gpv(cs,'text-anchor'):'';
if(svg&&(an==='middle'||an==='end'))st.al=an==='middle'?'c':'r';
else if(al==='center'||al==='-webkit-center')st.al='c';
else if(al==='right'||al==='-webkit-right'||(al==='end'&&dir!=='rtl')||(al==='start'&&dir==='rtl'))st.al='r';
st.ul=underlined(pe);
var ls=gpv(cs,'letter-spacing');
st.ls=ls&&ls!=='normal'?mFloor(pf(ls)*sc*100+0.5)/100:0;
return st;
}
/** 回転・縦書きの文字（軸に沿わない変形・SVG の回転・縦書き）か：横書きの箱にできない。画像のまま残す（透明にせず、実行にもしない） */
function rnRotated(pe,cs,svg){
if(svg&&gCtm){try{var m=gCtm(pe);if(m&&(mAbs(m.b)>0.001||mAbs(m.c)>0.001))return true;}catch(e){}}
var wm=gpv(cs,'writing-mode');
if(wm&&wm!=='horizontal-tb')return true;
return xformOf(pe).r;
}
/** 要素・祖先（スライドまで）の CSS の transform：回転・傾きがあるか（r）・拡大の倍率（s：軸に沿った拡大の積）。要素ごとに 1 度だけ調べる */
function xformOf(el){
var hit=mGet(rnRot,el);
if(hit!==undefined)return hit;
var r=false,s=1,tr=gpv(RA(GCS,W,[el]),'transform');
if(tr&&tr!=='none'){
var n=[],cur='',i,ch;
for(i=0;i<=tr.length;i++){
ch=i<tr.length?cc(tr,i):32;
if((ch>=48&&ch<=57)||ch===46||ch===45||ch===43){cur+=tr[i];continue;}
if(cur){n[n.length]=pf(cur);cur='';}
}
if(slice(tr,0,8)==='matrix3d')r=true;
else if(n.length>=4){if(mAbs(n[1])>0.001||mAbs(n[2])>0.001)r=true;else if(n[0]>0.01)s=n[0];}
}
var up=el!==rnRoot?parentE(el):null;
if(up){var u=xformOf(up);if(u.r)r=true;s*=u.s;}
var o={r:r,s:s};
mSet(rnRot,el,o);
return o;
}
function rnOk(r){return r&&r.width>0.01&&r.height>0.01;}
/** テキストノード 1 つ：行ごとの矩形に分けて、足す */
function rnText(tn,pe,cs,svg){
var data=cdData(tn),n=data.length,i,rg,all,k;
if(!n)return;
if(gpv(cs,'visibility')!=='visible')return;
var any=false;
for(i=0;i<n;i++)if(!isUWS(cc(data,i))){any=true;break;}
if(!any)return;
if(n>RNNODE){rnBad=true;return;}
rg=mkRange(D);
rSetStart(rg,tn,0);rSetEnd(rg,tn,n);
all=rRects(rg);
var cnt=0,only=null;
for(k=0;k<all.length;k++)if(rnOk(all[k])){cnt++;only=all[k];}
if(cnt===0&&svg){var bb=boxOf(pe);if(bb&&bb.width>0.01&&bb.height>0.01){cnt=1;only=bb;}}
if(cnt===0)return;
if(rnRotated(pe,cs,svg)){mSet(rnKeep,pe,1);return;}
var st=rnStyle(pe,cs,svg);
if(st.c===''||st.fs<=0)return;
var ws=gpv(cs,'white-space'),pre=RNPRE[ws]===1,tt=gpv(cs,'text-transform');
if(cnt===1&&!pre){
rnPush(rnLine(data,false,tt),only.left,only.top,only.right,only.bottom,st);
return;
}
// 複数の行（折り返し・pre）：1 文字ずつ矩形を見て、縦の中心が同じ行の中のものを 1 行にまとめる
var cur=null,ch,rr,c0,mid;
function flush(){if(cur&&cur.has)rnPush(rnLine(cur.s,pre,tt),cur.l,cur.t,cur.r,cur.b,st);cur=null;}
for(i=0;i<n&&!rnBad;i++){
ch=data[i];
rSetStart(rg,tn,i);rSetEnd(rg,tn,i+1);
all=rRects(rg);
rr=null;
for(k=0;k<all.length;k++)if(rnOk(all[k])){rr=all[k];break;}
c0=cc(data,i);
if(!rr||isUWS(c0)){if(cur)cur.s+=ch;continue;}
mid=rr.top+rr.height/2;
if(!cur||mid>cur.b||mid<cur.t){flush();cur={s:'',l:rr.left,r:rr.right,t:rr.top,b:rr.bottom,has:true};}
else{if(rr.left<cur.l)cur.l=rr.left;if(rr.right>cur.r)cur.r=rr.right;if(rr.top<cur.t)cur.t=rr.top;if(rr.bottom>cur.b)cur.b=rr.bottom;}
cur.s+=ch;
}
flush();
}
function rnWalk(el,depth,svg,root){
if(rnBad)return;
if(depth>RNDEPTH){rnBad=true;return;}
var t=lname(el);
if(RNSKIP[t]===1||(svg&&RNSKIPSVG[t]===1))return;
var cs=RA(GCS,W,[el]);
if(!root){
if(gpv(cs,'display')==='none'||gpv(cs,'opacity')==='0')return;
if(t==='aside'&&hasClass(el,'notes'))return;
}
var sv=svg&&t!=='foreignObject';
if(t==='svg')sv=true;
var c=firstC(el),nt;
for(;c&&!rnBad;c=nextS(c)){
nt=nType(c);
if(nt===3)rnText(c,el,cs,sv);
else if(nt===1)rnWalk(c,depth+1,sv,false);
}
}
/** 生きているスライド el の文字の実行（上限を超えたら null） */
function collectRuns(el){
if(!rRects||!mkRange||!sUp||!sLow)return null;
var b=boxOf(el);
rnX=b.left;rnY=b.top;rnOut=[];rnN=0;rnC=0;rnBad=false;rnRoot=el;rnRot=new MapC();rnKeep=new MapC();
try{rnWalk(el,0,false,true);}catch(e){rnBad=true;}
var o=rnOut;rnOut=null;rnRot=null;
thKeep=rnKeep;rnKeep=null;
return rnBad?null:o;
}
`;

/**
 * 縮小図・フルサイズ（`thumb-req` の `size`：`thumb`＝480×270・`full`＝1920×1080 の PowerPoint の書き出し〔F75〕→ `slide-thumb`）の断片。`size` は、この 2 つだけ（ほかは、答えない）。**切り離した複製だけに触れる**：要素を作るのは、画像にするための canvas（`createElement`・切り離したまま）だけ。生きている DOM に足す・付けるものはない
 * （現在のスライドの印〔`data-rk-cur`〕の付け替えと、すぐの戻しだけ）。試験（`appframe-deck-bridge.test.ts`）は、この断片を、ほかの断片とは別に走査する。
 */
export const THUMB_FRAGMENT = `// ---- 縮小図（thumb-req → slide-thumb）：対象のスライドだけを複製して、画像にする。生きている DOM に足すのは、現在のスライドの印（data-rk-cur）の付け替え（と、すぐの戻し）だけ。
// 付け替え・複製・戻しは、**同期の 1 つのタスクの中**（描画を挟まない：ちらつかない）。複製・シリアライズ・画像化は、複製（切り離した木）に対してだけ行う。
function thumbDone(id,slide,png,text,runs){var m={__rikai:1,type:'slide-thumb',id:id,slide:slide,png:png};if(text)m.runs=png===null?null:runs;post(m);}
function cssTextOf(cs,gt){
var t='';
try{t=gt?gt(cs):'';}catch(e){}
if(typeof t==='string'&&t.length)return t;
t='';
for(var j=0;j<cs.length;j++){var nm=cs[j];t+=nm+':'+gpv(cs,nm)+';';}
return t;
}
var cssTextGet=typeof CSSStyleDeclaration==='function'?getter(CSSStyleDeclaration.prototype,'cssText'):null;
var mkEl=DOCP.createElement,cloneNodeFn=NP.cloneNode,animsFn=EP.getAnimations,sReplace=String.prototype.replace,ENC=W.encodeURIComponent,XMLS=W.XMLSerializer,IMG=W.Image;
var XMLBAD=/[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\uFFFE\\uFFFF]/g;
${RUNS_FRAGMENT}// 文字の実行を撮るとき（full-text）：複製の文字は透明にする（color・text-fill・影・線・下線）。リストの印（::marker）は、文字でなく、画像に残す：li の元の色を --rk-mc に持たせ、marker だけ、その色で描く
var MKSTYLE='<style xmlns="http://www.w3.org/1999/xhtml">*::marker{color:var(--rk-mc,transparent)!important}</style>';
function thumbBg(el){
var c=gpv?gpv(RA(GCS,W,[el]),'background-color'):'';
return c&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent'?c:'';
}
/** 同期の 1 タスク：対象のスライドを、計算済みスタイルごと複製して、シリアライズした SVG の文字列にする（full：1920×1080 の等倍・そうでなければ縮小図の大きさ）。撮れなければ null */
function thumbPrep(k,full,text){
var el=slEls[k];
if(!el||isConn(el)===false||!gpv||!cloneNodeFn)return null;
var all=qsaE(el,'*');
if(all.length>THN)return null;
var ocur=slEls[curSlide],same=el===ocur,bg='';
var out=null;
try{
if(!same){if(ocur)rmAttr(ocur,'data-rk-cur');setAttr(el,'data-rk-cur','');}
try{
if(!same&&animsFn){var an=RA(animsFn,el,[{subtree:true}]),ai;for(ai=0;ai<an.length;ai++){try{an[ai].finish();}catch(e){}}}
thKeep=null;
if(text){thRuns=collectRuns(el);if(thRuns===null)return null;}
var c=RA(cloneNodeFn,el,[true]),cl=qsaE(c,'*'),i,s,d,cs;
if(cl.length!==all.length)return null;
bg=thumbBg(el)||thumbBg(docBody(D))||thumbBg(docEl(D))||'rgb(255, 255, 255)';
for(i=-1;i<all.length;i++){
s=i<0?el:all[i];d=i<0?c:cl[i];
cs=RA(GCS,W,[s]);
var css=cssTextOf(cs,cssTextGet),t=lname(d);
if(i<0)css+='position:absolute;left:0;top:0;margin:0;box-sizing:border-box;overflow:hidden;opacity:1;transform:none;background-color:'+bg+';width:'+THSW+'px;height:'+THSH+'px;max-width:none;max-height:none;';
css+='animation:none;transition:none;outline:none;';
if(text&&t!=='input'&&t!=='textarea'&&t!=='select'&&!(thKeep&&mGet(thKeep,s)===1)){
css+='color:transparent!important;-webkit-text-fill-color:currentcolor!important;-webkit-text-stroke-width:0!important;text-shadow:none!important;text-decoration-color:transparent!important;';
if(t==='text'||t==='tspan'||t==='textPath')css+='fill:transparent!important;stroke:none!important;';
if(gpv(cs,'display')==='list-item')css+='--rk-mc:'+gpv(cs,'color')+';';
}
if(t==='script'||t==='iframe'||t==='video'||t==='audio'||t==='object'||t==='embed'||t==='link'||t==='canvas')css+='visibility:hidden;';
setAttr(d,'style',css);
if(t==='style')setAttr(d,'media','not all');
else if(t==='img'){rmAttr(d,'srcset');var sv=getAttr(d,'src');if(typeof sv!=='string'||slice(sv,0,5)!=='data:')rmAttr(d,'src');}
}
setAttr(c,'xmlns','http://www.w3.org/1999/xhtml');
var xml=RA(sReplace,new XMLS().serializeToString(c),[XMLBAD,'']);
if(xml.length>40000000)return null;
out='<svg xmlns="http://www.w3.org/2000/svg" width="'+(full?THSW:THW)+'" height="'+(full?THSH:THH)+'" viewBox="0 0 '+THSW+' '+THSH+'"><foreignObject x="0" y="0" width="'+THSW+'" height="'+THSH+'">'+(text?MKSTYLE:'')+xml+'</foreignObject></svg>';
}finally{
if(!same){rmAttr(el,'data-rk-cur');if(ocur)setAttr(ocur,'data-rk-cur','');}
}
}catch(e){out=null;}
return out;
}
/** 画像（SVG）を、PNG（data URL）にする（切り離した canvas：画面に付けない）。縮小図（480×270）：THCH を超えたら、半分の大きさで、もう一度。それでも超えたら null。full（1920×1080）：半分にはしない（寸法が違えば、親が受け取らない）。THFCH を超えたら null */
function thumbPng(im,cb,full){
var tries=0;
function go(w,h){
try{
var cv=RA(mkEl,D,['canvas']);
cv.width=w;cv.height=h;
var g=cv.getContext('2d');
g.drawImage(im,0,0,w,h);
var u=cv.toDataURL('image/png');
if(u.length>(full?THFCH:THCH)){if(!full&&tries++<1){go(w>>1,h>>1);return;}cb(null);return;}
cb(u);
}catch(e){cb(null);}
}
if(full)go(THSW,THSH);else go(THW,THH);
}
function thumbRun(id,slide,full,text){
var fin=false,runs=null;
function done(png){if(fin)return;fin=true;thBusy=false;thumbDone(id,slide,png,text,runs);}
var svg=null;
thBusy=true;
thRuns=null;
try{svg=thumbPrep(slide,full,text);}catch(e){svg=null;}
runs=thRuns;thRuns=null;
if(svg===null||!IMG||!mkEl||!ENC){done(null);return;}
later(function(){done(null);},full?THFGIVE:THGIVE);
try{
var im=new IMG();
im.onload=function(){thumbPng(im,done,full);};
im.onerror=function(){done(null);};
im.src='data:image/svg+xml;charset=utf-8,'+ENC(svg);
}catch(e){done(null);}
}
function onThumbReq(d){
if(!cur||!idOf(d.id,'s')||!isInt(d.slide)||d.slide<0||d.slide>=slEls.length)return;
if(d.size!=='thumb'&&d.size!=='full'&&d.size!=='full-text')return;
if(thBusy){thumbDone(d.id,d.slide,null,d.size==='full-text',null);return;}
thumbRun(d.id,d.slide,d.size!=='thumb',d.size==='full-text');
}
`;

const vars = `
var SLMAX=${SLIDES_MAX},STATEGAP=${STATE_GAP},NAVGAP=${NAV_GAP},SWIPE=${SWIPE_MIN},SLTITLE=${SLIDE_TITLE_MAX},SLNOTE=${SLIDE_NOTE_MAX};
var slEls=EMPTY,curSlide=0,stSent='',stTimer=0,stAt=-1e9,navAt=-1e9,tsX=0,tsY=0,tsOk=false;
var THN=${SLIDE_THUMB_NODES},THW=${SLIDE_THUMB_W},THH=${SLIDE_THUMB_H},THCH=${SLIDE_THUMB_CHARS},THFCH=${SLIDE_FULL_CHARS},THSW=${SLIDE_W},THSH=${SLIDE_H},THGIVE=${THUMB_GIVE_UP_MS},THFGIVE=${THUMB_FULL_GIVE_UP_MS},thBusy=false;
var KEYGAP=${KEY_GAP},KEYREP=${SLIDE_KEY_REPEAT_MS},keyAt=-1e9,KTAGS=set('${SLIDE_KEY_TAGS.join(' ')}'),KROLES=set('${SLIDE_KEY_ROLES.join(' ')}');
var isCE=typeof HTMLElement==='function'?getter(HTMLElement.prototype,'isContentEditable'):null,evPD=typeof Event==='function'?m0(Event.prototype,'preventDefault'):null;
var qsaE=m1(EP,'querySelectorAll');
var setAttr=m2(EP,'setAttribute'),rmAttr=m1(EP,'removeAttribute'),qs1=m1(EP,'querySelector');
function hasClass(el,name){var cl=eClasses(el),i;if(cl)for(i=0;i<cl.length;i++)if(cl[i]===name)return true;return false;}
function validSid(s){
if(typeof s!=='string'||s.length<1||s.length>64)return false;
for(var i=0;i<s.length;i++){var c=cc(s,i),a=(c>=48&&c<=57)||(c>=65&&c<=90)||(c>=97&&c<=122);if(i===0?!a:!(a||c===95||c===46||c===58||c===45))return false;}
return true;
}
function uniqId(base,seen){
if(seen[base]!==1){seen[base]=1;return base;}
var b=slice(base,0,60),n=2,id;
for(;n<1000;n++){id=b+'-'+n;if(seen[id]!==1){seen[id]=1;return id;}}
return base;
}
function applyCur(){
try{
var old=qsa(D,'[data-rk-cur]'),i;
for(i=0;i<old.length;i++)if(slEls[curSlide]!==old[i])rmAttr(old[i],'data-rk-cur');
var el=slEls[curSlide];
if(el&&!hasAttr(el,'data-rk-cur'))setAttr(el,'data-rk-cur','');
}catch(e){}
}
function deckApply(){
slEls=cur&&cur.dkEls?cur.dkEls:EMPTY;
if(curSlide>=slEls.length)curSlide=0;
applyCur();
}
function sendState(){
if(!cur||!slEls.length)return;
var k=cur.rev+':'+curSlide;
if(k===stSent)return;
stSent=k;stAt=DN();
post({__rikai:1,type:'slide-state',rev:cur.rev,cur:curSlide});
}
function runState(){stTimer=0;sendState();}
function scheduleState(){
if(stTimer)return;
var w=stAt+STATEGAP-DN();
if(w<=0){sendState();return;}
stTimer=later(runState,w);
}
function sendSlides(){
if(!cur)return;
var it=cur.dkItems||EMPTY;
post({__rikai:1,type:'slides',rev:cur.rev,items:it});
stSent='';
sendState();
}
function onGoto(d){
if(!cur||!isInt(d.rev)||d.rev!==cur.rev||!isInt(d.slide))return;
if(d.slide<0||d.slide>=slEls.length||d.slide===curSlide)return;
curSlide=d.slide;
applyCur();
onMoved();
scheduleState();
}
/** フォーカスのある要素が、← → を自分で使うか（入力欄・動画・編集できる要素・操作部品の role）。調べられなければ、使うものとして扱う（動かさない） */
function keyBlocked(t){
try{
if(!t||nType(t)!==1)return false;
if(KTAGS[lname(t)]===1)return true;
if(isCE&&isCE(t)===true)return true;
var ce=getAttr(t,'contenteditable');
if(ce===''||ce==='true'||ce==='plaintext-only')return true;
var r=getAttr(t,'role');
if(typeof r==='string'){var f=flat(r,40),sp=0;while(sp<f.length&&f[sp]!==' ')sp++;if(KROLES[slice(f,0,sp).toLowerCase()]===1)return true;}
return false;
}catch(x){return true;}
}
function hasSel(){
try{
if(!GSEL||!selCount)return false;
var sel=RA(GSEL,W,EMPTY);
return !!sel&&selCount(sel)>0&&!selCollapsed(sel);
}catch(x){return true;}
}
function onKeyDown(e){
try{
if(e.isTrusted!==true||e.defaultPrevented||!slEls.length)return;
var k=e.key,dir=k==='ArrowLeft'?'prev':k==='ArrowRight'?'next':'';
if(!dir||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing||e.keyCode===229)return;
if(keyBlocked(e.target)||hasSel())return;
if(evPD)evPD(e);
var now=DN();
if(now-keyAt<(e.repeat?KEYREP:KEYGAP))return;
keyAt=now;
post({__rikai:1,type:'key',key:dir});
}catch(x){}
}
function scrollsX(el){
var e=el,n=0;
try{
for(;e&&n<40;e=parentE(e),n++){
if(nType(e)!==1)break;
var ox=gpv?gpv(RA(GCS,W,[e]),'overflow-x'):'';
if((ox==='auto'||ox==='scroll')&&e.scrollWidth>e.clientWidth+1)return true;
}
}catch(x){}
return false;
}
function onTouchStart(e){
try{
tsOk=false;
if(e.isTrusted!==true)return;
var t=e.touches;
if(!t||t.length!==1)return;
var p=t[0];
tsX=p.clientX;tsY=p.clientY;
tsOk=isNum(tsX)&&isNum(tsY)&&!scrollsX(e.target);
}catch(x){tsOk=false;}
}
function onTouchEnd(e){
try{
var ok=tsOk;
tsOk=false;
if(!ok||e.isTrusted!==true)return;
var t=e.changedTouches;
if(!t||t.length<1)return;
var p=t[0],dx=p.clientX-tsX,dy=p.clientY-tsY;
if(!isNum(dx)||!isNum(dy)||mAbs(dx)<SWIPE||mAbs(dx)<=mAbs(dy))return;
var now=DN();
if(now-navAt<NAVGAP)return;
navAt=now;
post({__rikai:1,type:'nav',dir:dx<0?'next':'prev'});
}catch(x){}
}

${THUMB_FRAGMENT}
`;

const items = `
var dkItems=[],dkHs=[],dkSeen=CREATE(null),dkK;
for(dkK=0;dkK<bCount;dkK++){var dkS0=dkB[dkK];if(dkS0>=0)dkHs[dkS0]=(dkHs[dkS0]||'')+bHash[dkK]+',';}
for(dkK=0;dkK<dkN;dkK++){
var dkEl0=dkEl[dkK],dkTxt=slice(out,dkS[dkK],dkE[dkK]),dkTitle=flat(getAttr(dkEl0,'data-title')||'',SLTITLE),dkNote='',dkId='',dkC;
if(!dkTitle){var dkH0=qs1(dkEl0,'h1,h2,h3,[role="heading"]');if(dkH0)dkTitle=flat(textOf(dkH0)||'',SLTITLE);}
if(!dkTitle)dkTitle='スライド '+(dkK+1);
for(dkC=firstEC(dkEl0);dkC;dkC=nextEC(dkC)){if(lname(dkC)==='aside'&&hasClass(dkC,'notes')){dkNote=flat(textOf(dkC)||'',SLNOTE);break;}}
dkId=getAttr(dkEl0,'data-slide-id')||'';
if(!validSid(dkId)){dkId=getAttr(dkEl0,'id')||'';if(!validSid(dkId))dkId='a-'+hashRaw(dkTitle+'|'+slice(dkTxt,0,80));}
dkItems[dkK]={id:uniqId(dkId,dkSeen),title:dkTitle,note:dkNote,hash:hashRaw(dkHs[dkK]||'')};
}
`;

const FRAGMENTS: DeckFragments = {
  vars,
  buildVars: `var dkEl=[],dkS=[],dkE=[],dkB=[],dkF=[],dkOpen=0,dkCur=-1,dkN=0;`,
  enter: `var dkNew=0;if(tag==='section'&&dkOpen===0&&hasClass(el,'slide')){dkOpen=1;dkNew=1;if(dkN<SLMAX){dkCur=dkN;dkEl[dkN]=el;dkS[dkN]=len;dkE[dkN]=len;dkN++;}else dkCur=-1;}`,
  block: `dkB[blk]=dkCur;`,
  push: `dkF[sp]=dkNew?(dkCur>=0?dkCur+1:-1):0;`,
  leave: `if(dkF[sp]!==0){if(dkF[sp]>0)dkE[dkF[sp]-1]=len;dkOpen=0;dkCur=-1;}`,
  items,
  blockKey: `,slide:dkB[i]`,
  blockSig: `+';'+dkB[i]`,
  ret: `,dkEls:dkEl,dkItems:dkItems`,
  visible: `(function(){var f=EP&&EP.checkVisibility;if(typeof f==='function'){var o={checkOpacity:true,checkVisibilityCSS:true,opacityProperty:true,visibilityProperty:true};visible=function(el){return RA(f,el,[o]);};}})();`,
  probe: `
if(k<0&&slEls.length&&slEls[curSlide]){
var near=1e9,pi,pb,pdx,pdy,pd;
for(pi=0;pi<cur.bCount;pi++){
if(!contains(slEls[curSlide],cur.bEls[pi]))continue;
pb=boxRect(cur.bEls[pi]);
if(pb.w<=0&&pb.h<=0)continue;
pdx=mMax(0,mMax(pb.x-(d.x+d.w),d.x-(pb.x+pb.w)));pdy=mMax(0,mMax(pb.y-(d.y+d.h),d.y-(pb.y+pb.h)));
pd=pdx*pdx+pdy*pdy;
if(pd<near){near=pd;k=pi;}
}
}`,
  dispatch: `else if(t==='goto')onGoto(d);else if(t==='thumb-req')onThumbReq(d);`,
  sendDoc: `sendSlides();`,
  rebuild: `deckApply();`,
  wire: `listen(W,'keydown',onKeyDown,false);
listen(W,'touchstart',onTouchStart,{capture:true,passive:true});
listen(W,'touchend',onTouchEnd,{capture:true,passive:true});`,
};

const NONE: DeckFragments = Object.fromEntries(Object.keys(FRAGMENTS).map((k) => [k, ''])) as unknown as DeckFragments;

/** `deck` が真のときだけ、断片を返す（偽は、すべて空文字：`pageBridgeSource(false)` を、いまの橋と同じ文字列にする） */
export const deckFragments = (deck: boolean): DeckFragments => (deck ? FRAGMENTS : NONE);
