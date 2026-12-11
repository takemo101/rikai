// スライド表示（F73：`?deck=1` で作った枠）のときだけ、ページ用の橋（`appframe-page-bridge.ts` の `pageBridgeSource(true)`）に差し込む**文字列の断片**。
// 別のスクリプトにしない理由：`cur`（文字の索引）・`blockEl`・`later`・退避した組み込みを使う（別にすると、同じ退避を二重に持つか、内部を公開する：`window.rikai` を出さない規則に反する）。
// `deck: false` の出力は、断片を**1 文字も**足さない（`PAGE_BRIDGE_SOURCE` とバイト一致：`test/server/page-bridge-freeze.test.ts`）。
//
// 役目（契約は `shared/htmlpage-bridge.ts`・`shared/slides.ts`）：
//   ・スライドの検出（`SLIDE_RULE`：`section.slide`・入れ子は外側だけ・200 枚まで。`template` の中は、そもそも走査しない）。各ブロックに `slide`（0 始まり。スライドの外・201 枚目以降は −1）。
//     `hidden`・`display: none` のスライドも数える（親の `hasDeck` と同じ）。題・安定した ID・解説・内容の目印を、スライドごとに作る。段階数（`steps`）は、スライドの中の `data-step`（1〜50）の最大。
//   ・`slides`（一覧）は、`page-doc` と同じ契機で送る（同じ `rev`）。`slide-state`（現在の位置）は、変わったときだけ・70ms に 1 回まで（最後の位置を、あとで）。
//   ・`goto`（親 → 枠）：`rev` 一致・整数・範囲内（`step` は 0〜そのスライドの `steps`）のときだけ。範囲外・古い `rev` は無視（丸めない）。同じ位置なら何もしない。
//   ・現在のスライドの表示：`data-rk-cur`（属性）だけ。見せ方は `SLIDE_BASE_CSS`（`shared/slide-fx.ts`）。
//   ・段階表示（SL4）：現在の `step` より大きい `data-step` の部品に `data-rk-hide`（`opacity:0; visibility:hidden`：レイアウトは保つ。`checkVisibility` が偽になり、矩形は空・文字の索引には入る）。段階が進むと外して `data-rk-in="<動き>"`（入場）を付け、`animationend` で外す（安全のため時間でも外す）。戻るときは、動かさない。
//     `data-no-anim`（部品・スライド・`<html>`）の範囲・`motion: none` は、`data-rk-in` を付けない。`calm` は、フェードだけ（`data-rk-in="calm"`）。`count-up` は、本物の文字を残し、`--rk-n`（インラインの数）を足して疑似要素が数える：`data-to` が整数でなければ動かさない。
//   ・切り替え（SL4）：`goto` で別のスライドへ移ると、新しいスライドに `data-rk-tr="next|prev|jump"`（隣＝next・prev／それ以外＝jump）。旧スライドの動きの印は外す。
//   ・`fx`（親 → 枠）：`motion`（`full｜calm｜none`）・`transition`（`fade｜slide｜zoom｜none`）を、`<html data-rk-motion data-rk-tr-kind>` に。`none` にしたとき、動いている最中の印は外す。
//   ・`pulse`（親 → 枠）：`rev` 一致・対象（`LocateTarget` から `tid` を除いた形）の要素に `data-rk-pulse` を 1 秒余り付ける。見えない要素（隠れたスライド・段階）は、何もしない。
//   ・最初のスライドが段階つきなら、最初は 1 段階目が出た状態（`entryStep(…, 'next')` と同じ）。
//   ・タッチのスワイプ：信頼できる（`isTrusted`）`touchstart`／`touchend` の水平の移動（40px 以上・縦より横が大きい）を、`nav`（`next`｜`prev`）で知らせる（250ms に 1 回まで）。横にスクロールする箱の上は、送らない。
//   ・矢印キー：信頼できる（`isTrusted`）`keydown` の `ArrowLeft`／`ArrowRight`（修飾キーなし・変換中でない・ほかが `preventDefault` していない〔バブリングで受ける〕・入力欄／`select`／動画・音声／編集できる要素／`SLIDE_KEY_ROLES` の `role` の要素でない・
//     文字を選んでいる最中〔範囲のある選択〕でない・スライドがある）を、`key`（`prev`｜`next`）で知らせて、`preventDefault`。押しっぱなし（`repeat`）は 200ms に 1 回・それ以外は 50ms に 1 回まで。親が、`parseKey` で検査して、動かしてよい場面だけ `move` する。
//   ・**DOM に足すのは、属性だけ**（`data-rk-cur`）：要素を作らない・文字に触れない（`textContent`・`innerHTML`・`createTextNode`・`createElement`・`appendChild`・`insertAdjacentText` を呼ばない：テストが走査する）。
// 断片が使う変数・関数（`set`・`digits`・`idOf`・`boxOf`・`blockEl`・`blockIdxAt`・`isConn`・`visible`・`docEl`・`onMoved`・`MapC`・`mGet`・`mSet`・`m1`・`m2`・`getter`・`SELMAX`・`RA`・`D`・`later`・`DN`・`post`・`listen`・`getAttr`・`flat`・`slice`・`hashRaw`・`textOf`・`lname`・`firstEC`・`nextEC`・`parentE`・`eClasses`・`qsa`・`gpv`・`GCS`・`isInt`・`isNum`・`mAbs`・`EMPTY`・`CREATE`）は、本体が退避したもの。
import { ANIM_NAMES, SLIDE_H, SLIDE_W, STAGGER_MAX } from '../shared/slide-fx';
import {
  SLIDE_KEY_RATE,
  SLIDE_KEY_REPEAT_MS,
  SLIDE_KEY_ROLES,
  SLIDE_KEY_TAGS,
  SLIDE_NAV_RATE,
  SLIDE_NOTE_MAX,
  SLIDE_STATE_RATE,
  SLIDE_STEPS_MAX,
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
/** 動きの印（`data-rk-in`・`data-rk-tr`）を、`animationend` が来なくても外す時間（ms）。`stagger` の最後の子まで、十分に足りる長さ */
const FX_SAFE_MS = 2600;
/** 縮小図（`thumb-req`）：撮り始めから、枠の側で諦めるまでの時間（ms）。親は、`SLIDE_THUMB_MS`（2000）で時間切れにする：その前に、枠が「撮れなかった」と答える */
const THUMB_GIVE_UP_MS = 1800;
/** 現在のスライドの入場・切り替えの動きの最中は、動きが終わるまで、撮るのを待つ（動きの途中の値を、写さない）。待つ間隔・回数 */
const THUMB_WAIT_MS = 450;
const THUMB_WAIT_TIMES = 3;
/** `data-rk-pulse` を付けておく時間（ms）：輪を広げる 2 回（0.9 秒 × 2）／広げない（枠線だけ）*/
const PULSE_MS = 1900;
const PULSE_STILL_MS = 1000;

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
 * 縮小図（`thumb-req` → `slide-thumb`）の断片。**切り離した複製だけに触れる**：要素を作るのは、画像にするための canvas（`createElement`・切り離したまま）だけ。生きている DOM に足す・付けるものはない
 * （現在のスライドの印〔`data-rk-cur`〕の付け替えと、すぐの戻しだけ）。試験（`appframe-deck-bridge.test.ts`）は、この断片を、ほかの断片とは別に走査する。
 */
export const THUMB_FRAGMENT = `// ---- 縮小図（thumb-req → slide-thumb）：対象のスライドだけを複製して、画像にする。生きている DOM に足すのは、現在のスライドの印（data-rk-cur）の付け替え（と、すぐの戻し）だけ。
// 付け替え・複製・戻しは、**同期の 1 つのタスクの中**（描画を挟まない：ちらつかない）。複製・シリアライズ・画像化は、複製（切り離した木）に対してだけ行う。
function thumbDone(id,slide,png){post({__rikai:1,type:'slide-thumb',id:id,slide:slide,png:png});}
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
function thumbBg(el){
var c=gpv?gpv(RA(GCS,W,[el]),'background-color'):'';
return c&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent'?c:'';
}
/** 同期の 1 タスク：対象のスライドを、計算済みスタイルごと複製して、シリアライズした SVG の文字列にする。撮れなければ null、動きの最中で待つべきなら 'wait' */
function thumbPrep(k){
var el=slEls[k];
if(!el||isConn(el)===false||!gpv||!cloneNodeFn)return null;
var all=qsaE(el,'*');
if(all.length>THN)return null;
var ocur=slEls[curSlide],same=el===ocur,bg='';
if(same&&(hasAttr(el,'data-rk-tr')||qsaE(el,'[data-rk-in],[data-rk-tr]').length))return 'wait';
var out=null;
try{
if(!same){if(ocur)rmAttr(ocur,'data-rk-cur');setAttr(el,'data-rk-cur','');}
try{
if(!same&&animsFn){var an=RA(animsFn,el,[{subtree:true}]),ai;for(ai=0;ai<an.length;ai++){try{an[ai].finish();}catch(e){}}}
var c=RA(cloneNodeFn,el,[true]),cl=qsaE(c,'*'),i,s,d,cs,hide,inHide,hm=new MapC();
if(cl.length!==all.length)return null;
var hs=qsaE(el,'[data-rk-hide]'),hj,hd,hn;
for(hj=0;hj<hs.length;hj++){mSet(hm,hs[hj],2);hd=qsaE(hs[hj],'*');for(hn=0;hn<hd.length;hn++)mSet(hm,hd[hn],1);}
bg=thumbBg(el)||thumbBg(docBody(D))||thumbBg(docEl(D))||'rgb(255, 255, 255)';
for(i=-1;i<all.length;i++){
s=i<0?el:all[i];d=i<0?c:cl[i];
cs=RA(GCS,W,[s]);
var css=cssTextOf(cs,cssTextGet),t=lname(d);
if(i<0)css+='position:absolute;left:0;top:0;margin:0;box-sizing:border-box;overflow:hidden;opacity:1;transform:none;background-color:'+bg+';width:'+THSW+'px;height:'+THSH+'px;max-width:none;max-height:none;';
hide=mGet(hm,s);
if(hide===2)css+='opacity:1;visibility:visible;';else if(hide===1)css+='visibility:visible;';
css+='animation:none;transition:none;outline:none;';
if(t==='script'||t==='iframe'||t==='video'||t==='audio'||t==='object'||t==='embed'||t==='link'||t==='canvas')css+='visibility:hidden;';
setAttr(d,'style',css);
if(t==='style')setAttr(d,'media','not all');
else if(t==='img'){rmAttr(d,'srcset');var sv=getAttr(d,'src');if(typeof sv!=='string'||slice(sv,0,5)!=='data:')rmAttr(d,'src');}
}
setAttr(c,'xmlns','http://www.w3.org/1999/xhtml');
var xml=RA(sReplace,new XMLS().serializeToString(c),[XMLBAD,'']);
if(xml.length>40000000)return null;
out='<svg xmlns="http://www.w3.org/2000/svg" width="'+THW+'" height="'+THH+'" viewBox="0 0 '+THSW+' '+THSH+'"><foreignObject x="0" y="0" width="'+THSW+'" height="'+THSH+'">'+xml+'</foreignObject></svg>';
}finally{
if(!same){rmAttr(el,'data-rk-cur');if(ocur)setAttr(ocur,'data-rk-cur','');}
}
}catch(e){out=null;}
return out;
}
/** 画像（SVG）を、480×270 の PNG（data URL）にする（切り離した canvas：画面に付けない）。THCH を超えたら、半分の大きさで、もう一度。それでも超えたら null */
function thumbPng(im,cb){
var tries=0;
function go(w,h){
try{
var cv=RA(mkEl,D,['canvas']);
cv.width=w;cv.height=h;
var g=cv.getContext('2d');
g.drawImage(im,0,0,w,h);
var u=cv.toDataURL('image/png');
if(u.length>THCH){if(tries++<1){go(w>>1,h>>1);return;}cb(null);return;}
cb(u);
}catch(e){cb(null);}
}
go(THW,THH);
}
function thumbRun(id,slide,tries){
var fin=false;
function done(png){if(fin)return;fin=true;thBusy=false;thumbDone(id,slide,png);}
var svg=null;
thBusy=true;
try{svg=thumbPrep(slide);}catch(e){svg=null;}
if(svg==='wait'){
if(tries>=THTIMES){done(null);return;}
later(function(){thBusy=false;fin=true;thumbRun(id,slide,tries+1);},THWAIT);
return;
}
if(svg===null||!IMG||!mkEl||!ENC){done(null);return;}
later(function(){done(null);},THGIVE);
try{
var im=new IMG();
im.onload=function(){thumbPng(im,done);};
im.onerror=function(){done(null);};
im.src='data:image/svg+xml;charset=utf-8,'+ENC(svg);
}catch(e){done(null);}
}
function onThumbReq(d){
if(!cur||!idOf(d.id,'s')||!isInt(d.slide)||d.slide<0||d.slide>=slEls.length)return;
if(thBusy){thumbDone(d.id,d.slide,null);return;}
thumbRun(d.id,d.slide,0);
}
`;

const vars = `
var SLMAX=${SLIDES_MAX},STATEGAP=${STATE_GAP},NAVGAP=${NAV_GAP},SWIPE=${SWIPE_MIN},SLTITLE=${SLIDE_TITLE_MAX},SLNOTE=${SLIDE_NOTE_MAX};
var slEls=EMPTY,curSlide=0,curStep=0,stSent='',stTimer=0,stAt=-1e9,navAt=-1e9,tsX=0,tsY=0,tsOk=false,stInit=false;
var ANIMS=set('${ANIM_NAMES.join(' ')}'),FXM=set('full calm none'),FXT=set('fade slide zoom none'),STEPMAX=${SLIDE_STEPS_MAX},STAGMAX=${STAGGER_MAX},SAFE=${FX_SAFE_MS},PULSEMS=${PULSE_MS},STILLMS=${PULSE_STILL_MS};
var fxMotion='full',fxTrans='slide',fxTok=0,fxToks=new MapC(),pulseEl=null,pulseTok=0;
var THN=${SLIDE_THUMB_NODES},THW=${SLIDE_THUMB_W},THH=${SLIDE_THUMB_H},THCH=${SLIDE_THUMB_CHARS},THSW=${SLIDE_W},THSH=${SLIDE_H},THGIVE=${THUMB_GIVE_UP_MS},THWAIT=${THUMB_WAIT_MS},THTIMES=${THUMB_WAIT_TIMES},thBusy=false;
var KEYGAP=${KEY_GAP},KEYREP=${SLIDE_KEY_REPEAT_MS},keyAt=-1e9,KTAGS=set('${SLIDE_KEY_TAGS.join(' ')}'),KROLES=set('${SLIDE_KEY_ROLES.join(' ')}');
var isCE=typeof HTMLElement==='function'?getter(HTMLElement.prototype,'isContentEditable'):null,evPD=typeof Event==='function'?m0(Event.prototype,'preventDefault'):null;
var qsaE=m1(EP,'querySelectorAll'),closest=m1(EP,'closest');
var styleOf=typeof HTMLElement==='function'?getter(HTMLElement.prototype,'style'):null,setProp=typeof CSSStyleDeclaration==='function'?m2(CSSStyleDeclaration.prototype,'setProperty'):null,rmProp=typeof CSSStyleDeclaration==='function'?m1(CSSStyleDeclaration.prototype,'removeProperty'):null;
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
function stepNum(el){
var v=getAttr(el,'data-step'),n=typeof v==='string'?digits(v,0,2):-1;
return n>=1&&n<=STEPMAX?n:0;
}
function slideSteps(el){
var l=qsaE(el,'[data-step]'),i,n,m=0;
for(i=0;i<l.length;i++){n=stepNum(l[i]);if(n>m)m=n;}
return m;
}
function stepsOf(k){return cur&&cur.dkItems&&cur.dkItems[k]?cur.dkItems[k].steps:0;}
function noAnim(el){try{return !!(closest&&closest(el,'[data-no-anim]'));}catch(e){return false;}}
function toOf(el){var v=getAttr(el,'data-to');return typeof v==='string'?digits(v,0,9):-1;}
function clearIn(el){
if(!hasAttr(el,'data-rk-in'))return;
try{if(getAttr(el,'data-rk-in')==='count-up'&&styleOf&&rmProp)rmProp(styleOf(el),'--rk-n');}catch(e){}
rmAttr(el,'data-rk-in');
}
/** 動きの印を、時間でも外す（animationend が来ない：画面の外・止められた動き）。同じ要素が、続けて動いたとき、新しいほうを、古い時間が切らない */
function expire(el,attr){
var t=++fxTok;
mSet(fxToks,el,t);
later(function(){try{if(mGet(fxToks,el)===t){if(attr==='data-rk-in')clearIn(el);else rmAttr(el,attr);}}catch(e){}},SAFE);
}
function animOf(el){
var a=getAttr(el,'data-anim');
if(typeof a!=='string'||ANIMS[a]!==1)a='fade-up';
if(fxMotion==='calm')return 'calm';
if(a==='count-up'){
if(toOf(el)<0)return '';
var ps=gpv?gpv(RA(GCS,W,[el]),'position'):'';
if(ps&&ps!=='static')a='fade-up';
}
if(a==='draw'&&getAttr(el,'pathLength')!=='1')a='fade-up';
return a;
}
function enterEl(el){
if(fxMotion==='none'||noAnim(el))return;
var a=animOf(el);
if(!a)return;
clearIn(el);
if(a==='count-up'){try{setProp(styleOf(el),'--rk-n',''+toOf(el));}catch(e){a='fade-up';}}
boxOf(el);
setAttr(el,'data-rk-in',a);
expire(el,'data-rk-in');
}
/** 現在のスライドの段階を、curStep に合わせる。from：前の段階（同じスライドで進んだとき）。新しく出る部品だけ、入場の動きを付ける（戻る・入り直しは、動かさない） */
function stepsApply(from){
var el=slEls[curSlide];
if(!el)return;
var l=qsaE(el,'[data-step]'),i,n,hide;
for(i=0;i<l.length;i++){
n=stepNum(l[i]);
if(n<1)continue;
hide=n>curStep;
if(hide){if(!hasAttr(l[i],'data-rk-hide'))setAttr(l[i],'data-rk-hide','');clearIn(l[i]);}
else if(hasAttr(l[i],'data-rk-hide')){rmAttr(l[i],'data-rk-hide');if(from>=0&&n>from)enterEl(l[i]);}
}
}
function clearFx(el){
if(!el)return;
rmAttr(el,'data-rk-tr');
var l=qsaE(el,'[data-rk-in],[data-rk-tr]'),i;
for(i=0;i<l.length;i++){clearIn(l[i]);rmAttr(l[i],'data-rk-tr');}
}
function trSet(el,dir){
if(!el||fxMotion==='none'||fxTrans==='none'||noAnim(el))return;
rmAttr(el,'data-rk-tr');
boxOf(el);
setAttr(el,'data-rk-tr',dir);
expire(el,'data-rk-tr');
}
function deckApply(){
slEls=cur&&cur.dkEls?cur.dkEls:EMPTY;
if(curSlide>=slEls.length){curSlide=0;curStep=0;}
var st=stepsOf(curSlide);
if(!stInit&&slEls.length){stInit=true;curStep=st>0?1:0;}
else if(curStep>st)curStep=st;
applyCur();
stepsApply(-1);
}
function sendState(){
if(!cur||!slEls.length)return;
var k=cur.rev+':'+curSlide+':'+curStep;
if(k===stSent)return;
stSent=k;stAt=DN();
post({__rikai:1,type:'slide-state',rev:cur.rev,cur:curSlide,step:curStep});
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
if(!cur||!isInt(d.rev)||d.rev!==cur.rev||!isInt(d.slide)||!isInt(d.step))return;
if(d.slide<0||d.slide>=slEls.length||d.step<0||d.step>stepsOf(d.slide))return;
if(d.slide===curSlide&&d.step===curStep)return;
var from=curStep,old=curSlide,same=d.slide===curSlide;
curSlide=d.slide;curStep=d.step;
applyCur();
if(!same){clearFx(slEls[old]);trSet(slEls[curSlide],d.slide===old+1?'next':d.slide===old-1?'prev':'jump');}
stepsApply(same?from:-1);
onMoved();
scheduleState();
}
function onFx(d){
if(typeof d.motion!=='string'||FXM[d.motion]!==1||typeof d.transition!=='string'||FXT[d.transition]!==1)return;
fxMotion=d.motion;fxTrans=d.transition;
var h=docEl(D);
setAttr(h,'data-rk-motion',fxMotion);
setAttr(h,'data-rk-tr-kind',fxTrans);
if(fxMotion==='none'){
var l=qsa(D,'[data-rk-in],[data-rk-tr],[data-rk-pulse]'),i;
for(i=0;i<l.length;i++){clearIn(l[i]);rmAttr(l[i],'data-rk-tr');rmAttr(l[i],'data-rk-pulse');}
pulseEl=null;
}
onMoved();
}
function onPulse(d){
if(!cur||!isInt(d.rev)||d.rev!==cur.rev)return;
var el=null,k;
try{
if(d.k==='text'){
if(!isInt(d.s)||!isInt(d.e)||d.s<0||d.e<=d.s||d.e>cur.len)return;
k=blockIdxAt(d.s);
if(k>=0)el=cur.bEls[k];
}else if(d.k==='blk'){
if(typeof d.id!=='string')return;
if(typeof d.sel==='string'&&d.sel.length&&d.sel.length<=SELMAX){
var l=qsa(D,d.sel);
if(l.length===1&&(typeof d.tag!=='string'||!d.tag.length||lname(l[0])===d.tag))el=l[0];
}
if(!el)el=blockEl(d.id);
}else return;
if(!el||isConn(el)===false||(visible&&!visible(el)))return;
if(pulseEl)rmAttr(pulseEl,'data-rk-pulse');
boxOf(el);
setAttr(el,'data-rk-pulse','');
pulseEl=el;
var t=++pulseTok;
later(function(){try{if(pulseTok===t&&pulseEl){rmAttr(pulseEl,'data-rk-pulse');pulseEl=null;}}catch(e){}},fxMotion==='full'&&!noAnim(el)?PULSEMS:STILLMS);
}catch(e){}
}
function onAnimEnd(e){
try{
var el=e.target;
if(!el||nType(el)!==1)return;
var n=e.animationName;
if(typeof n!=='string'||slice(n,0,3)!=='rk-')return;
if(hasAttr(el,'data-rk-tr'))rmAttr(el,'data-rk-tr');
if(hasAttr(el,'data-rk-in'))clearIn(el);
else{
var p=parentE(el);
if(p&&getAttr(p,'data-rk-in')==='stagger'){
var c=firstEC(p),i=0;
for(;c&&c!==el&&i<STAGMAX;c=nextEC(c))i++;
if(i>=STAGMAX-1||!nextEC(el))clearIn(p);
}
}
}catch(x){}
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
dkItems[dkK]={id:uniqId(dkId,dkSeen),title:dkTitle,steps:slideSteps(dkEl0),note:dkNote,hash:hashRaw(dkHs[dkK]||'')};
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
  dispatch: `else if(t==='goto')onGoto(d);else if(t==='fx')onFx(d);else if(t==='pulse')onPulse(d);else if(t==='thumb-req')onThumbReq(d);`,
  sendDoc: `sendSlides();`,
  rebuild: `deckApply();`,
  wire: `listen(W,'keydown',onKeyDown,false);
listen(W,'touchstart',onTouchStart,{capture:true,passive:true});
listen(W,'touchend',onTouchEnd,{capture:true,passive:true});
listen(W,'animationend',onAnimEnd,{capture:true,passive:true});
listen(W,'animationcancel',onAnimEnd,{capture:true,passive:true});`,
};

const NONE: DeckFragments = Object.fromEntries(Object.keys(FRAGMENTS).map((k) => [k, ''])) as unknown as DeckFragments;

/** `deck` が真のときだけ、断片を返す（偽は、すべて空文字：`pageBridgeSource(false)` を、いまの橋と同じ文字列にする） */
export const deckFragments = (deck: boolean): DeckFragments => (deck ? FRAGMENTS : NONE);
