// スライド表示（F73：`?deck=1` で作った枠）のときだけ、ページ用の橋（`appframe-page-bridge.ts` の `pageBridgeSource(true)`）に差し込む**文字列の断片**。
// 別のスクリプトにしない理由：`cur`（文字の索引）・`blockEl`・`later`・退避した組み込みを使う（別にすると、同じ退避を二重に持つか、内部を公開する：`window.rikai` を出さない規則に反する）。
// `deck: false` の出力は、断片を**1 文字も**足さない（`PAGE_BRIDGE_SOURCE` とバイト一致：`test/server/page-bridge-freeze.test.ts`）。
//
// 役目（契約は `shared/htmlpage-bridge.ts`・`shared/slides.ts`）：
//   ・スライドの検出（`SLIDE_RULE`：`section.slide`・入れ子は外側だけ・200 枚まで。`template` の中は、そもそも走査しない）。各ブロックに `slide`（0 始まり。スライドの外・201 枚目以降は −1）。
//     `hidden`・`display: none` のスライドも数える（親の `hasDeck` と同じ）。題・安定した ID・解説・内容の目印を、スライドごとに作る。**段階表示（`data-step`）は SL4：`steps` は、いつも 0**。
//   ・`slides`（一覧）は、`page-doc` と同じ契機で送る（同じ `rev`）。`slide-state`（現在の位置）は、変わったときだけ・70ms に 1 回まで（最後の位置を、あとで）。
//   ・`goto`（親 → 枠）：`rev` 一致・整数・範囲内のときだけ。範囲外・古い `rev` は無視（丸めない）。同じ位置なら何もしない。
//   ・現在のスライドの表示：`data-rk-cur`（属性）だけ。見せ方は `SLIDE_BASE_CSS`（`shared/slide-fx.ts`）。
//   ・タッチのスワイプ：信頼できる（`isTrusted`）`touchstart`／`touchend` の水平の移動（40px 以上・縦より横が大きい）を、`nav`（`next`｜`prev`）で知らせる（250ms に 1 回まで）。横にスクロールする箱の上は、送らない。
//   ・**DOM に足すのは、属性だけ**（`data-rk-cur`）：要素を作らない・文字に触れない（`textContent`・`innerHTML`・`createTextNode`・`createElement`・`appendChild`・`insertAdjacentText` を呼ばない：テストが走査する）。
// 断片が使う変数・関数（`RA`・`D`・`later`・`DN`・`post`・`listen`・`getAttr`・`flat`・`slice`・`hashRaw`・`textOf`・`lname`・`firstEC`・`nextEC`・`parentE`・`eClasses`・`qsa`・`gpv`・`GCS`・`isInt`・`isNum`・`mAbs`・`EMPTY`・`CREATE`）は、本体が退避したもの。
import { SLIDE_NAV_RATE, SLIDE_NOTE_MAX, SLIDE_STATE_RATE, SLIDE_TITLE_MAX, SLIDES_MAX } from '../shared/slides';

/** `slide-state` を送る間隔の下限（ms）。親は 1 秒に `SLIDE_STATE_RATE` 回まで受ける：その下に収める */
const STATE_GAP = Math.ceil(1000 / SLIDE_STATE_RATE) + 8;
/** `nav` を送る間隔の下限（ms）。親は 1 秒に `SLIDE_NAV_RATE` 回まで受ける */
const NAV_GAP = Math.ceil(1000 / SLIDE_NAV_RATE);
/** スワイプとみなす水平の移動の下限（px） */
const SWIPE_MIN = 40;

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
  /** H4：`onMsg` の振り分け */
  dispatch: string;
  /** H5a：`sendDoc()` の最後 */
  sendDoc: string;
  /** H5b：`rebuild()`：`cur = m` の直後 */
  rebuild: string;
  /** H6：配線（`inFrame` の中） */
  wire: string;
}

const vars = `
var SLMAX=${SLIDES_MAX},STATEGAP=${STATE_GAP},NAVGAP=${NAV_GAP},SWIPE=${SWIPE_MIN},SLTITLE=${SLIDE_TITLE_MAX},SLNOTE=${SLIDE_NOTE_MAX};
var slEls=EMPTY,curSlide=0,curStep=0,stSent='',stTimer=0,stAt=-1e9,navAt=-1e9,tsX=0,tsY=0,tsOk=false;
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
if(curSlide>=slEls.length){curSlide=0;curStep=0;}
applyCur();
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
if(d.slide<0||d.slide>=slEls.length||d.step!==0)return;
if(d.slide===curSlide&&d.step===curStep)return;
curSlide=d.slide;curStep=d.step;
applyCur();
scheduleState();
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
dkItems[dkK]={id:uniqId(dkId,dkSeen),title:dkTitle,steps:0,note:dkNote,hash:hashRaw(dkHs[dkK]||'')};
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
  dispatch: `else if(t==='goto')onGoto(d);`,
  sendDoc: `sendSlides();`,
  rebuild: `deckApply();`,
  wire: `listen(W,'touchstart',onTouchStart,{capture:true,passive:true});
listen(W,'touchend',onTouchEnd,{capture:true,passive:true});`,
};

const NONE: DeckFragments = Object.fromEntries(Object.keys(FRAGMENTS).map((k) => [k, ''])) as unknown as DeckFragments;

/** `deck` が真のときだけ、断片を返す（偽は、すべて空文字：`pageBridgeSource(false)` を、いまの橋と同じ文字列にする） */
export const deckFragments = (deck: boolean): DeckFragments => (deck ? FRAGMENTS : NONE);
