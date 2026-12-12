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
 * 縮小図・フルサイズ（`thumb-req` の `size`：`thumb`＝480×270・`full`＝1920×1080 の PowerPoint の書き出し〔F75〕→ `slide-thumb`）の断片。`size` は、この 2 つだけ（ほかは、答えない）。**切り離した複製だけに触れる**：要素を作るのは、画像にするための canvas（`createElement`・切り離したまま）だけ。生きている DOM に足す・付けるものはない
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
/** 同期の 1 タスク：対象のスライドを、計算済みスタイルごと複製して、シリアライズした SVG の文字列にする（full：1920×1080 の等倍・そうでなければ縮小図の大きさ）。撮れなければ null */
function thumbPrep(k,full){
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
var c=RA(cloneNodeFn,el,[true]),cl=qsaE(c,'*'),i,s,d,cs;
if(cl.length!==all.length)return null;
bg=thumbBg(el)||thumbBg(docBody(D))||thumbBg(docEl(D))||'rgb(255, 255, 255)';
for(i=-1;i<all.length;i++){
s=i<0?el:all[i];d=i<0?c:cl[i];
cs=RA(GCS,W,[s]);
var css=cssTextOf(cs,cssTextGet),t=lname(d);
if(i<0)css+='position:absolute;left:0;top:0;margin:0;box-sizing:border-box;overflow:hidden;opacity:1;transform:none;background-color:'+bg+';width:'+THSW+'px;height:'+THSH+'px;max-width:none;max-height:none;';
css+='animation:none;transition:none;outline:none;';
if(t==='script'||t==='iframe'||t==='video'||t==='audio'||t==='object'||t==='embed'||t==='link'||t==='canvas')css+='visibility:hidden;';
setAttr(d,'style',css);
if(t==='style')setAttr(d,'media','not all');
else if(t==='img'){rmAttr(d,'srcset');var sv=getAttr(d,'src');if(typeof sv!=='string'||slice(sv,0,5)!=='data:')rmAttr(d,'src');}
}
setAttr(c,'xmlns','http://www.w3.org/1999/xhtml');
var xml=RA(sReplace,new XMLS().serializeToString(c),[XMLBAD,'']);
if(xml.length>40000000)return null;
out='<svg xmlns="http://www.w3.org/2000/svg" width="'+(full?THSW:THW)+'" height="'+(full?THSH:THH)+'" viewBox="0 0 '+THSW+' '+THSH+'"><foreignObject x="0" y="0" width="'+THSW+'" height="'+THSH+'">'+xml+'</foreignObject></svg>';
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
function thumbRun(id,slide,full){
var fin=false;
function done(png){if(fin)return;fin=true;thBusy=false;thumbDone(id,slide,png);}
var svg=null;
thBusy=true;
try{svg=thumbPrep(slide,full);}catch(e){svg=null;}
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
if(d.size!=='thumb'&&d.size!=='full')return;
if(thBusy){thumbDone(d.id,d.slide,null);return;}
thumbRun(d.id,d.slide,d.size==='full');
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
