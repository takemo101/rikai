// 完全な HTML のページ（`PageKind` が `html`）の枠に、AI の中身より前に差し込む「ページ用の橋」（`appframe-bridge.ts` の `BRIDGE_SOURCE` の**あとに**足す）。
// 文字列を作る、純粋な定数だけ（枠の文書の組み立て〔`frameDocument`〕は `appframe-bridge.ts`）。試験は、この本物のコードを、jsdom と実際の Chrome で動かす。
//
// 役目（契約は `shared/htmlpage-bridge.ts`。枠は**非信頼な親の入力**も検査する）：
//   (1) text model：`document.body` の文字を、**1 本の文字列**（`page-doc.text`）にし、ブロック（見出し・段落・リスト項目・表のセル・図・直接の文字を持つ箱…）・見出し・`rev`・`caps` と一緒に、親へ送る。
//       親は、この文字列に、`findQuote`・`locateQuote`・`locateBlock`（`shared/`）をかけて、コメントの位置（文字の範囲 `[s, e)`）を決める。枠は、**範囲を受けて、強調と矩形を返すだけ**。
//   (2) `selection`：枠の中の文の選択（`quote`・前後の文脈・始まりのブロック・矩形）を送る。**利用者が選んだ選択だけ**：信頼できる（`isTrusted`）pointerup・keyup の時点と同じ選択のときだけ送る
//       （資料の JS が作った選択・操作のあとに資料の JS が変えた選択は、送らない。送らないときの、選びが外れた〔`none`〕は、前に送っていた選択があるときだけ）。ドラッグの途中（pointerup の前）も送らない。
//   (3) `hl`（親 → 枠）：範囲を、**DOM を書き換えず**に、CSS Custom Highlight API（`rk-live` など）で強調する。
//   (4) `locate`（親 → 枠）：文字の範囲・ブロックの、枠の座標の矩形を返す（`located`）。
//   (5) `probe`（親 → 枠）：矩形の左上を含むブロックを返す（`probed`）。
//   (6) `hit`：強調・範囲の枠・要素の外枠（親が `zones` で教えた矩形）を押したら、`tid` を送る。観察だけ（`preventDefault` しない：枠の中のボタン・リンクの操作を止めない）。信頼できる（`isTrusted`）クリックだけ。
//       押した位置（信頼できる pointerdown）と近い（5px 以内）click だけ：ドラッグでの文字の選択・語の選択（ダブルクリック）・キーで押した click は、押したことにしない。
//       重なるとき：文の強調（押した文字が、強調の中）→ 矩形のうち面積が最小のもの（同じ面積は、`zones` の並びの先：範囲の枠 → 要素の外枠）。文は、最も細かい対象で、小さい箱は、大きい箱の内側にある。
//   (7) `window.__rikaiBlockOf(el)`：要素（`pick`）に、最も近いブロック `{ id, hash, tag, text }` を返す（`BRIDGE_SOURCE` の `pick` が、`block` に入れる）。
//   (8) `moved`（枠 → 親。内容なし）：位置が動いた知らせ（スクロール〔枠の中の箱も〕・transitionend・animationend・class・style・hidden・open の変更・文字が変わらない作り直し）。親が `hl`・`locate` を送ったあとだけ・150ms に 1 回まで。親が、矩形を取り直す。
//   (9) `over`（枠 → 親）：ポインターが、枠の中の要素に入った・強調／範囲の枠／要素の外枠の上へ動いた・そこから出た知らせ（130ms に 1 回まで。信頼できる〔`isTrusted`〕マウスの動きだけ）。枠へ入る・枠の中を動くとき、親には、mouseout・mouseover が届かない：
//       `tid` つきは、その `tid` のカードを光らせる。`tid` なしは、光らせていたカードを戻す（(6) と同じ重なりの規則）。
//   (10) `zones`（親 → 枠）：押せる矩形（要素の外枠・範囲の枠。枠の座標）。親が `pointer-events` の層を重ねると、枠の中の選択・クリックを塞ぐので、枠が、ポインターの位置を照らす。`rev` が、いまの索引と違えば、使わない。
//
// **text model の規則**（描画〔強調・矩形〕と選択〔`quote`〕が、同じ文字の並びを使う。設計 §2.7 からの変更点は、下の「変更点」）：
//   ・対象：`document.body` の、テキストノード。`script`・`style`・`noscript`・`template`・`head`・`svg` の `title`・`desc`・`metadata`・`iframe`・`object`・`embed`・`canvas`/`video`/`audio` の中身・`textarea`・`select` は除く。
//   ・**隠れた文字（`display: none`・`hidden`・`aria-hidden`・閉じた `details`）も含める**（タブ・アコーディオンの切り替えで、文字の並びが変わらない：コメントの位置が、操作で、ずれない）。隠れている間は、矩形が空（位置なし）。
//   ・**空白は、CSS と同じに畳む**（`white-space: normal` の連続した空白・改行は 1 つの空白にし、ブロックの先頭・末尾・`<br>` の前後の空白は落とす。`pre`・`white-space: pre*` の中は、そのまま）。
//     HTML のソースの字下げが、引用に混ざらない。畳んだ空白の元の位置は、文字ごとに記録する（`srcOff`）：選択・強調・矩形の変換は、この表で、文字の位置 ⇄ ノードの位置を行き来する。
//   ・区切り：ブロックの開始・終了、`<br>`、`svg` の `text`・`foreignObject`・位置を持つ `tspan` に、**仮想の `\n`**（ノードを持たない：表で `-1`。続けて入れない）。
//   ・ブロック（`id` は `f<n>`・文書の順）：① `h1〜h6`・`p`・`li`・`dt`・`dd`・`pre`・`blockquote`・`figcaption`・`caption`・`summary`・`td`・`th` ② `img`・`canvas`・`video`・`table`・`figure`・最も外側の `svg`
//     ③ `display` が `inline`・`contents` でない要素で、直接の子に空白でない文字を持つもの（①②の中にあるものは、別にしない） ④ `[data-rikai-block]`。①②④は、入れ子にできる。`blockHash`：文字は、空白を畳んだ文字の djb2（`web/lib/dom.ts` の `hash`）・
//     メディア（`svg`・`img`・`canvas`・`video`）は `tag|alt|aria-label|<title>|viewBox|子の数`。文字のないブロックも、メディアの目印を使う。
//   ・見出し：`h1〜h3` と `[role=heading]`（`aria-level` が 1〜3。なければ 2）。
//   ・上限：文字 `PAGE_TEXT_MAX`・ブロック `PAGE_BLOCKS_MAX`・見出し `PAGE_HEADINGS_MAX`（超えたら、そこで切って、`truncated: true`）。
//   ・作り直し：読み込み後・`MutationObserver`（`childList`・`characterData`・`subtree`）・`resize`・フォントの読み込み後に、**350ms に 1 回まで**。**文字・ブロック・見出しが、前と同じなら、送らない**（`rev` も増やさない）。
//   変更点：①空白を畳む（設計は、生の文字のまま：字下げが、引用・ハッシュ・前後の文脈に混ざるため）。②`aria-hidden`・`display: none` を除かない（設計どおり）。③`svg` の `text`・`foreignObject` にも、仮想の改行を入れる（ラベルが、くっつかないように）。
//   対象外：`::before`・`::after` の `content`・`<input>` の値・開いた/閉じた Shadow DOM・`iframe` の中・`contenteditable` の編集・`text-transform`（見た目の変換は、元の文字のまま）。
//
// **防御**（資料の JS が、あとから、組み込みを置き換えても壊れない）：この橋は、`<head>` の先頭＝中身より前に動く。使う組み込み（`Reflect.apply`・prototype の関数・getter・`postMessage`・`addEventListener`・`Map`・`getComputedStyle`・
// `setTimeout`・`Date.now`・`Math`・`Highlight` など）は、**読み込み時に退避**し、呼ぶのも、退避した `Reflect.apply` で（`Function.prototype.call`・`apply`・`bind`、`Array.prototype`・`String.prototype`・`JSON` を、中身が置き換えても、すり抜けない。
// この橋は、`.call`・`.apply`・`.bind`・`JSON`・配列の組み込みの関数・正規表現を、使わない）。`window.parent` も、退避した値（`window.parent = …` で、送り先を変えられない）。受けるのは、`event.source === 退避した parent` のメッセージだけ
// （`capture` で、最初に登録：中身が `stopImmediatePropagation` しても、先に届く）。名前空間は、汚さない（`window.rikai` は、公開しない。`__rikaiBlockOf` だけ、`defineProperty`〔書き換え不可〕）。
// **ページを妨げない**：リスナーは、受動的（`passive`）・観察だけ（`preventDefault`・`stopPropagation` をしない）・`pointer-events`・`user-select` に触れない・DOM を書き換えない
// （強調は `CSS.highlights`・スタイルは `adoptedStyleSheets`〔なければ `<style>` を 1 つ〕）。外へ送るのは、親への `postMessage`（宛先 `'*'`：枠は、オリジンのない文書）だけ。
import { TEXT_MAX } from '../shared/htmlapp-bridge';
import {
  PAGE_BLOCKS_MAX,
  PAGE_CONTEXT_MAX,
  PAGE_COORD_MAX,
  PAGE_HEADING_TEXT_MAX,
  PAGE_HEADINGS_MAX,
  PAGE_LABEL_MAX,
  PAGE_LOCATE_MAX,
  PAGE_QUOTE_MAX,
  PAGE_RECTS_MAX,
  PAGE_TEXT_MAX,
} from '../shared/htmlpage-bridge';
import { SELECTOR_MAX } from '../shared/reveal';
import { deckFragments } from './appframe-deck-bridge';

/** `page-doc` を作り直す間隔の下限（ms）。画面は 1 秒に 4 回まで受ける（`PAGE_DOC_RATE`）：その下に収める */
const DOC_GAP = 350;
/** `selection`・`hit` を送る間隔の下限（ms）。画面は 1 秒に 8 回まで受ける（`PAGE_SELECTION_RATE`・`PAGE_HIT_RATE`）：その下に収める */
const SEL_GAP = 130;
/** 橋が送る前後の文脈の長さ（`PAGE_CONTEXT_MAX` の半分。`normAnchor` と同じ 32） */
const CONTEXT = 32;
/** ブロックのラベルに使う、文字の先頭の長さ（`regionLabel` と同じ流儀） */
const LABEL_TEXT = 40;

/**
 * ページ用の橋のソース。`deck`（スライド表示：`?deck=1` の枠）が偽の出力は、スライドの断片を 1 文字も足さない（いままでの `PAGE_BRIDGE_SOURCE` と同じ文字列：`test/server/page-bridge-freeze.test.ts` が、ハッシュで守る）。
 * 真のときだけ、`appframe-deck-bridge.ts` の断片を、同じ IIFE の決まった箇所（`${F.…}`）に差し込む
 */
export const pageBridgeSource = (deck: boolean): string => {
  const F = deckFragments(deck);
  return String.raw`(function(){
'use strict';
var MAXT=${PAGE_TEXT_MAX},MAXB=${PAGE_BLOCKS_MAX},MAXH=${PAGE_HEADINGS_MAX},MAXRECT=${PAGE_RECTS_MAX},MAXLOC=${PAGE_LOCATE_MAX},COORD=${PAGE_COORD_MAX};
var QMAX=${PAGE_QUOTE_MAX},CTX=${CONTEXT},CTXMAX=${PAGE_CONTEXT_MAX},LABMAX=${PAGE_LABEL_MAX},HEADMAX=${PAGE_HEADING_TEXT_MAX},LABTXT=${LABEL_TEXT},SELMAX=${SELECTOR_MAX},PICKTXT=${TEXT_MAX};
var DOCGAP=${DOC_GAP},SELGAP=${SEL_GAP};
var W=window,D=document,RA=Reflect.apply,EMPTY=[];
// ---- 退避：中身が、あとから、組み込みを置き換えても、使うのは、ここで取った本物 ----
var PARENT=W.parent,inFrame=PARENT!==W,PM=null;
try{PM=PARENT.postMessage;}catch(e){}
function post(m){if(!inFrame||!PM)return;try{RA(PM,PARENT,[m,'*']);}catch(e){}}
var GOPD=Object.getOwnPropertyDescriptor,DPROP=Object.defineProperty,CREATE=Object.create;
function getter(p,n){try{var d=GOPD(p,n);if(d&&typeof d.get==='function'){var g=d.get;return function(o){return RA(g,o,EMPTY);};}}catch(e){}return function(o){return o[n];};}
function m0(p,n){var f=p&&p[n];return typeof f==='function'?function(o){return RA(f,o,EMPTY);}:null;}
function m1(p,n){var f=p&&p[n];return typeof f==='function'?function(o,a){return RA(f,o,[a]);}:null;}
function m2(p,n){var f=p&&p[n];return typeof f==='function'?function(o,a,b){return RA(f,o,[a,b]);}:null;}
var NP=Node.prototype,EP=Element.prototype,DOCP=Document.prototype,RP=Range.prototype,SP=typeof Selection==='function'?Selection.prototype:null;
var nType=getter(NP,'nodeType'),firstC=getter(NP,'firstChild'),nextS=getter(NP,'nextSibling'),parentN=getter(NP,'parentNode'),kidsOf=getter(NP,'childNodes'),textOf=getter(NP,'textContent');
var cdData=getter(CharacterData.prototype,'data'),lname=getter(EP,'localName'),eId=getter(EP,'id'),eClasses=getter(EP,'classList'),eKids=getter(EP,'childElementCount');
var firstEC=getter(EP,'firstElementChild'),nextEC=getter(EP,'nextElementSibling'),parentE=getter(NP,'parentElement');
var docBody=getter(DOCP,'body'),docEl=getter(DOCP,'documentElement'),isConn=getter(NP,'isConnected');
var rStartC=getter(RP,'startContainer'),rStartO=getter(RP,'startOffset'),rEndC=getter(RP,'endContainer'),rEndO=getter(RP,'endOffset');
var selCount=SP?getter(SP,'rangeCount'):null,selCollapsed=SP?getter(SP,'isCollapsed'):null,selRange=SP?m1(SP,'getRangeAt'):null;
var getAttr=m1(EP,'getAttribute'),hasAttr=m1(EP,'hasAttribute'),boxOf=m0(EP,'getBoundingClientRect'),contains=m1(NP,'contains'),cmpPos=m1(NP,'compareDocumentPosition'),visible=m0(EP,'checkVisibility');${F.visible}
var qsa=m1(DOCP,'querySelectorAll'),mkRange=m0(DOCP,'createRange'),caretRange=m2(DOCP,'caretRangeFromPoint'),caretPos=m2(DOCP,'caretPositionFromPoint'),atPoint=m2(DOCP,'elementsFromPoint');
var rSetStart=m2(RP,'setStart'),rSetEnd=m2(RP,'setEnd'),rBox=m0(RP,'getBoundingClientRect'),rRects=m0(RP,'getClientRects');
var gpv=typeof CSSStyleDeclaration==='function'?m1(CSSStyleDeclaration.prototype,'getPropertyValue'):null;
var GCS=W.getComputedStyle,GSEL=W.getSelection,AEL=EventTarget.prototype.addEventListener,ST=W.setTimeout,DN=Date.now;
var MapC=Map,mGet=m1(Map.prototype,'get'),mSet=m2(Map.prototype,'set');
var CSSO=W.CSS,CSSESC=CSSO&&typeof CSSO.escape==='function'?CSSO.escape:null;
var REG=CSSO&&CSSO.highlights?CSSO.highlights:null,HLC=typeof W.Highlight==='function'?W.Highlight:null;
var regSet=REG?REG.set:null,regDel=REG?REG.delete:null,hlAdd=HLC?HLC.prototype.add:null;
var CAPS=!!(REG&&HLC&&typeof regSet==='function'&&typeof regDel==='function'&&typeof hlAdd==='function');
var mFloor=Math.floor,mCeil=Math.ceil,mMin=Math.min,mMax=Math.max,mAbs=Math.abs,isArr=Array.isArray,isFin=isFinite;
var CCA=String.prototype.charCodeAt,sSlice=m2(String.prototype,'slice'),NTS=Number.prototype.toString,A1=[0];
var Int32C=typeof Int32Array==='function'?Int32Array:null;
function later(fn,ms){return RA(ST,W,[fn,ms]);}
function listen(t,type,fn,o){try{RA(AEL,t,[type,fn,o]);}catch(e){}}
function cc(s,i){A1[0]=i;return RA(CCA,s,A1);}
function n36(n){return RA(NTS,n,[36]);}
function slice(s,a,b){return sSlice(s,a,b);}
function isInt(v){return typeof v==='number'&&isFin(v)&&mFloor(v)===v;}
function isNum(v){return typeof v==='number'&&isFin(v);}
function set(names){var o=CREATE(null),a=names.split(' ');for(var i=0;i<a.length;i++)o[a[i]]=1;return o;}
var SKIP=set('script style noscript template head textarea select iframe object embed audio'),SKIPSVG=set('title desc metadata');
var NODESC=set('canvas video img');
var R1=set('h1 h2 h3 h4 h5 h6 p li dt dd pre blockquote figcaption caption summary td th'),R2=set('img canvas video table figure');
var MEDIA=set('svg img canvas video'),PRE=set('pre listing xmp plaintext');
var PRI={resolved:0,cand:1,live:2,pending:3,active:4};${F.vars}
// ---- 文字の分類（手で書く：正規表現・組み込みの関数に頼らない） ----
function isCW(c){return c===' '||c==='\n'||c==='\t'||c==='\r'||c==='\f';}
function isUWS(c){return (c>=9&&c<=13)||c===32||c===160||c===0x1680||(c>=0x2000&&c<=0x200a)||c===0x2028||c===0x2029||c===0x202f||c===0x205f||c===0x3000||c===0xfeff;}
function digits(s,from,max){var n=0,i=from;if(i>=s.length)return -1;for(;i<s.length;i++){var c=cc(s,i);if(c<48||c>57||i-from>=max)return -1;n=n*10+(c-48);}return n;}
function idOf(s,p){return typeof s==='string'&&s.length>1&&s.length<=12&&s[0]===p&&digits(s,1,10)>=0;}
function validTag(t){if(typeof t!=='string'||t.length<1||t.length>32)return false;for(var i=0;i<t.length;i++){var c=cc(t,i),a=(c>=65&&c<=90)||(c>=97&&c<=122);if(i===0?!a:!(a||(c>=48&&c<=57)||c===45))return false;}return true;}
/** 空白を 1 つに畳んで、前後を落とした文字（max 文字まで） */
function flat(t,max){var out='',sp=false,i,c;for(i=0;i<t.length&&out.length<max;i++){c=cc(t,i);if(isUWS(c)){if(out.length)sp=true;continue;}if(sp){out+=' ';sp=false;if(out.length>=max)break;}out+=t[i];}return out;}
function hashText(t){var x=5381,sp=false,started=false,i,c;for(i=0;i<t.length;i++){c=cc(t,i);if(isUWS(c)){if(started)sp=true;continue;}if(sp){x=((x<<5)+x+32)|0;sp=false;}x=((x<<5)+x+c)|0;started=true;}return started?n36(x>>>0):'';}
function hashRaw(t){var x=5381,i;for(i=0;i<t.length;i++)x=((x<<5)+x+cc(t,i))|0;return n36(x>>>0);}
// ---- 矩形（枠の座標・整数） ----
function clampC(v){return v>COORD?COORD:v<-COORD?-COORD:v;}
function rectOf(l,t,r,b){var x=clampC(mFloor(l)),y=clampC(mFloor(t)),x2=clampC(mCeil(r)),y2=clampC(mCeil(b));return{x:x,y:y,w:mMax(0,x2-x),h:mMax(0,y2-y)};}
function boxRect(el){var b=boxOf(el);return rectOf(b.left,b.top,b.left+b.width,b.top+b.height);}
/** 同じ行の隣り合う矩形を、まとめる。MAXRECT 個を超えたら、順に区切って、それぞれ囲む */
function mergeRects(list){
var out=[],i,a,b;
for(i=0;i<list.length;i++){
a=list[i];
if(a.w<=0||a.h<=0)continue;
b=out.length?out[out.length-1]:null;
if(b){
var ov=mMin(b.y+b.h,a.y+a.h)-mMax(b.y,a.y),gap=a.x-(b.x+b.w);
if(ov*2>=mMin(b.h,a.h)&&gap<=12&&gap>=-b.w){
var x1=mMin(b.x,a.x),y1=mMin(b.y,a.y),x2=mMax(b.x+b.w,a.x+a.w),y2=mMax(b.y+b.h,a.y+a.h);
out[out.length-1]={x:x1,y:y1,w:x2-x1,h:y2-y1};continue;
}
}
out[out.length]={x:a.x,y:a.y,w:a.w,h:a.h};
}
if(out.length<=MAXRECT)return out;
var g=mCeil(out.length/MAXRECT),res=[],j,k;
for(j=0;j<out.length;j+=g){
var u=out[j],lim=mMin(out.length,j+g);
var ux1=u.x,uy1=u.y,ux2=u.x+u.w,uy2=u.y+u.h;
for(k=j+1;k<lim;k++){var q=out[k];ux1=mMin(ux1,q.x);uy1=mMin(uy1,q.y);ux2=mMax(ux2,q.x+q.w);uy2=mMax(uy2,q.y+q.h);}
res[res.length]={x:ux1,y:uy1,w:ux2-ux1,h:uy2-uy1};
}
return res;
}
// ---- 要素の selector（安定した、短いもの。200 字まで） ----
function esc(s){
if(CSSESC){try{return RA(CSSESC,CSSO,[s]);}catch(e){}}
var o='',i,c;
for(i=0;i<s.length;i++){c=cc(s,i);o+=(c>=48&&c<=57&&i===0)?'\\3'+s[i]+' ':((c>=48&&c<=57)||(c>=65&&c<=90)||(c>=97&&c<=122)||c===95||c===45||c>=128)?s[i]:'\\'+s[i];}
return o;
}
function part(el){
var t=lname(el),id=eId(el);
if(id)return t+'#'+esc(id);
var s=t,cl=eClasses(el),i;
if(cl)for(i=0;i<cl.length&&i<2;i++)s+='.'+esc(cl[i]);
var p=parentE(el);
if(p){
var same=0,idx=0,c;
for(c=firstEC(p);c;c=nextEC(c)){if(lname(c)===t){same++;if(c===el)idx=same;}}
if(same>1)s+=':nth-of-type('+idx+')';
}
return s;
}
function selectorOf(el){
var sel=part(el),cur=el,d;
for(d=0;d<4;d++){
try{if(qsa(D,sel).length===1)break;}catch(e){return '';}
cur=parentE(cur);
if(!cur||cur===docEl(D))break;
sel=part(cur)+' > '+sel;
}
return sel.length<=SELMAX?sel:'';
}
// ---- text model ----
var SO=null;
var cur=null,rev=0,lastText=null,lastBK='',lastHK='',lastTrunc=false;
var wsEl=null,wsVal=0;
function wsModeOf(p){
if(p===wsEl)return wsVal;
var v=0;
try{
if(PRE[lname(p)]===1)v=1;
else if(GCS&&gpv){
var cs=RA(GCS,W,[p]),x=gpv(cs,'white-space-collapse')||gpv(cs,'white-space');
if(x==='pre'||x==='pre-wrap'||x==='preserve'||x==='break-spaces')v=1;
else if(x==='pre-line'||x==='preserve-breaks')v=2;
}
}catch(e){}
wsEl=p;wsVal=v;
return v;
}
function hasDirectText(el){
var c=firstC(el),d,i;
for(;c;c=nextS(c)){
if(nType(c)!==3)continue;
d=cdData(c);
for(i=0;i<d.length;i++)if(!isCW(d[i]))return true;
}
return false;
}
function displayInline(el){
try{
var d=gpv?gpv(RA(GCS,W,[el]),'display'):'';
return d==='inline'||d==='contents'||d==='';
}catch(e){return true;}
}
function headingLevel(el,tag,isSvg){
if(tag==='h1')return 1;
if(tag==='h2')return 2;
if(tag==='h3')return 3;
if(isSvg)return 0;
if(getAttr(el,'role')==='heading'){
var l=getAttr(el,'aria-level');
if(l===null||l===undefined||l==='')return 2;
return l==='1'?1:l==='2'?2:l==='3'?3:0;
}
return 0;
}
function build(){
if(!SO)SO=Int32C?new Int32C(MAXT+2):[];
wsEl=null;
var body=docBody(D);
var out='',len=0,trunc=false,lastNL=true,pend=0,pendNode=null,pendOff=0,curSpan=-1;
var sN=[],sS=[],sE=[],nodeMap=new MapC(),elMap=new MapC();
var bEls=[],bS=[],bE=[],bTag=[],bCount=0;
var hS=[],hE=[],hL=[],hCount=0;
var fEl=[],fBlk=[],fHd=[],fSep=[],fSvg=[],fB12=[],sp=0,svgDepth=0,b12=0;${F.buildVars}
function sep(){
pend=0;
if(len>0&&!lastNL){
if(len>=MAXT){trunc=true;return;}
SO[len]=-1;out+='\n';len++;lastNL=true;
}
}
function newline(){
pend=0;
if(len>=MAXT){trunc=true;return;}
SO[len]=-1;out+='\n';len++;lastNL=true;
}
function span(node){
if(curSpan<0||sN[curSpan]!==node){sN[sN.length]=node;sS[sS.length]=len;sE[sE.length]=len;curSpan=sN.length-1;mSet(nodeMap,node,curSpan);}
}
function emit(ch,off,node){
if(len>=MAXT){trunc=true;return false;}
span(node);
SO[len]=off;out+=ch;len++;sE[curSpan]=len;
lastNL=ch==='\n';
return true;
}
function flushPend(){
if(pend){
if(len>0&&!lastNL)emit(' ',pendOff,pendNode);
pend=0;
}
}
function addText(n){
var d=cdData(n),L=d.length,i=0,j,mode=-1,ch,k,room;
while(i<L&&!trunc){
ch=d[i];
if(isCW(ch)){
if(mode<0)mode=wsModeOf(parentN(n));
if(mode===1){flushPend();if(!emit(ch,i,n))break;i++;continue;}
if(mode===2&&ch==='\n'){pend=0;if(len>=MAXT){trunc=true;break;}emit('\n',i,n);i++;continue;}
if(!pend){pend=1;pendNode=n;pendOff=i;}
i++;continue;
}
j=i+1;
while(j<L&&!isCW(d[j]))j++;
flushPend();
room=MAXT-len;
if(room<=0){trunc=true;break;}
if(j-i>room){j=i+room;trunc=true;}
span(n);
for(k=i;k<j;k++)SO[len+k-i]=k;
out+=slice(d,i,j);len+=j-i;sE[curSpan]=len;lastNL=false;
i=j;
}
}
function finish(blk,hd,sepEnd){
if(hd>=0)hE[hd]=len;
if(blk>=0){bE[blk]=len;sep();}
else if(sepEnd)sep();
}
function enter(el){
var tag=lname(el),isSvg=svgDepth>0,kind=0,blk=-1,hd=-1,sepBoth=false,incSvg=0,incB12=0;
if(SKIP[tag]===1||(isSvg&&SKIPSVG[tag]===1))return false;
if(tag==='br'){newline();return false;}${F.enter}
if(R1[tag]===1)kind=1;
else if(tag==='svg'){if(svgDepth===0)kind=2;}
else if(R2[tag]===1)kind=2;
else if(hasAttr(el,'data-rikai-block'))kind=4;
else if(isSvg){
if(tag==='text'||tag==='foreignObject'||(tag==='tspan'&&(hasAttr(el,'x')||hasAttr(el,'y'))))sepBoth=true;
}else if(b12===0&&hasDirectText(el)&&!displayInline(el))kind=3;
if(kind===1||kind===2)incB12=1;
if(tag==='svg')incSvg=1;
if(kind>0||sepBoth)sep();
if(kind>0&&bCount<MAXB){
blk=bCount++;bEls[blk]=el;bS[blk]=len;bE[blk]=len;bTag[blk]=tag;mSet(elMap,el,blk);${F.block}
}
if(hCount<MAXH){
var lv=headingLevel(el,tag,isSvg);
if(lv>0){hd=hCount++;hS[hd]=len;hE[hd]=len;hL[hd]=lv;}
}
if(NODESC[tag]===1){finish(blk,hd,kind>0||sepBoth);return false;}
fEl[sp]=el;fBlk[sp]=blk;fHd[sp]=hd;fSep[sp]=kind>0||sepBoth;fSvg[sp]=incSvg;fB12[sp]=incB12;${F.push}sp++;
svgDepth+=incSvg;b12+=incB12;
return true;
}
function leave(){
sp--;
svgDepth-=fSvg[sp];b12-=fB12[sp];${F.leave}
finish(fBlk[sp],fHd[sp],fSep[sp]);
return fEl[sp];
}
if(body){
var node=firstC(body),t,e;
for(;;){
if(trunc)break;
if(node){
t=nType(node);
if(t===3){addText(node);node=nextS(node);}
else if(t===1){
if(enter(node)){node=firstC(node);continue;}
node=nextS(node);
}else node=nextS(node);
}else{
if(sp===0)break;
e=leave();
node=nextS(e);
}
}
while(sp>0)leave();
}
// ここまでで、out は 1 本の文字列。ブロックの目印・ラベル・見出しは、できあがった文字から作る（途中で切らない：文字列が、何度も平らにならないように）
var blocks=[],bHash=[],bLabel=[],bk='',i,txt;
for(i=0;i<bCount;i++){
var el=bEls[i],tg=bTag[i],h;
txt=slice(out,bS[i],bE[i]);
var title='',alt='',aria=getAttr(el,'aria-label')||'';
if(MEDIA[tg]===1||tg==='table'||tg==='figure'){
if(tg==='img')alt=getAttr(el,'alt')||'';
else if(tg==='svg'){
var c=firstC(el);
for(;c;c=nextS(c)){if(nType(c)===1&&lname(c)==='title'){title=textOf(c)||'';break;}}
}
}
var media=tg+'|'+alt+'|'+aria+'|'+title+'|'+(tg==='svg'?(getAttr(el,'viewBox')||''):'')+'|'+eKids(el);
h=(MEDIA[tg]===1)?hashRaw(media):(hashText(txt)||hashRaw(media));
var lab=tg==='img'?alt:tg==='svg'?title:'';
if(!lab)lab=aria;
if(!lab)lab=flat(slice(txt,0,LABTXT*8),LABTXT);
bHash[i]=h;bLabel[i]=slice(flat(lab,LABMAX),0,LABMAX);
var tagOut=validTag(tg)?tg:'custom';
blocks[i]={id:'f'+i,hash:h,tag:tagOut,label:bLabel[i],s:bS[i],e:bE[i]${F.blockKey}};
bk+=i+','+bS[i]+','+bE[i]+','+h+','+tagOut+','+bLabel[i]+';'${F.blockSig};
}${F.items}
var heads=[],hk='';
for(i=0;i<hCount;i++){
var ht=flat(slice(out,hS[i],hE[i]),HEADMAX);
heads[i]={level:hL[i],text:ht,s:hS[i]};
hk+=hL[i]+','+hS[i]+','+ht+';';
}
return{text:out,len:len,trunc:trunc,sN:sN,sS:sS,sE:sE,nodeMap:nodeMap,elMap:elMap,bEls:bEls,bS:bS,bE:bE,bHash:bHash,bLabel:bLabel,bTag:bTag,bCount:bCount,blocks:blocks,heads:heads,bk:bk,hk:hk,rev:0${F.ret}};
}
// ---- 位置の変換：文字の位置 ⇄ ノードの位置 ----
function spanOf(c){
var lo=0,hi=cur.sN.length-1,s=cur.sS,found=-1;
while(lo<=hi){var mid=(lo+hi)>>1;if(s[mid]<=c){found=mid;lo=mid+1;}else hi=mid-1;}
return found>=0&&c<cur.sE[found]?found:-1;
}
/** [from, to) のうちの、最初の実際の文字（仮想の改行でない）。なければ -1 */
function nextReal(from,to){for(var c=from;c<to;c++)if(SO[c]>=0)return c;return -1;}
function prevReal(from,to){for(var c=from;c>=to;c--)if(SO[c]>=0)return c;return -1;}
function nodeAt(c){var k=spanOf(c);return k<0?null:cur.sN[k];}
function rangeOf(s,e){
if(!cur||s>=e||e>cur.len)return null;
var a=nextReal(s,e),b=prevReal(e-1,s);
if(a<0||b<0||a>b)return null;
var na=nodeAt(a),nb=nodeAt(b);
if(!na||!nb)return null;
try{var r=mkRange(D);rSetStart(r,na,SO[a]);rSetEnd(r,nb,SO[b]+1);return r;}catch(e2){return null;}
}
/**
 * (container, offset) の位置の、文字の位置。始まり（isEnd が偽）：その位置以降の、最初の文字／終わり（isEnd が真）：その位置より前の、最後の文字の次。
 * テキストノードは、文字ごとの元の位置の表（SO）で、探す。ほかは、文書の順で、ノードの前後の位置を決める
 */
function boundary(cont,off,isEnd){
var si=mGet(cur.nodeMap,cont),lo,hi,mid;
if(si!==undefined){
lo=cur.sS[si];hi=cur.sE[si];
while(lo<hi){mid=(lo+hi)>>1;if(SO[mid]>=off)hi=mid;else lo=mid+1;}
return lo;
}
var t=nType(cont),ref,after,n=cur.sN.length;
if(t===1||t===9||t===11){
var kids=kidsOf(cont);
if(off<kids.length){ref=kids[off];after=false;}else{ref=cont;after=true;}
}else{ref=cont;after=off>0;}
lo=0;hi=n;
while(lo<hi){
mid=(lo+hi)>>1;
var c=cmpPos(ref,cur.sN[mid]),ok=after?(!(c&2)&&!(c&16)):!(c&2);
if(ok)hi=mid;else lo=mid+1;
}
if(isEnd)return lo>0?cur.sE[lo-1]:0;
return lo<n?cur.sS[lo]:cur.len;
}
function blockIdxAt(c){
var b=cur.bS,lo=0,hi=cur.bCount-1,k=-1;
while(lo<=hi){var mid=(lo+hi)>>1;if(b[mid]<=c){k=mid;lo=mid+1;}else hi=mid-1;}
for(var n=0;k>=0&&n<MAXB+1;k--,n++){if(cur.bE[k]>c)return k;}
return -1;
}
// ---- 送る：page-doc ----
var docTimer=0,docAt=-1e9;
function sendDoc(){
post({__rikai:1,type:'page-doc',rev:cur.rev,text:cur.text,truncated:cur.trunc,blocks:cur.blocks,headings:cur.heads,caps:{highlight:CAPS}});${F.sendDoc}
}
function rebuild(){
var m;
try{m=build();}catch(e){cur={text:'',len:0,trunc:false,sN:[],sS:[],sE:[],nodeMap:new MapC(),elMap:new MapC(),bEls:[],bS:[],bE:[],bHash:[],bLabel:[],bTag:[],bCount:0,blocks:[],heads:[],bk:'',hk:'',rev:rev};lastText=null;return;}
var changed=lastText===null||m.text!==lastText||m.bk!==lastBK||m.hk!==lastHK||m.trunc!==lastTrunc;
if(changed){rev++;lastText=m.text;lastBK=m.bk;lastHK=m.hk;lastTrunc=m.trunc;}
m.rev=rev;
cur=m;${F.rebuild}
if(changed)sendDoc();
else{if(hlMarks&&hlRev===rev)applyHl();onMoved();}
if(selSent!==null)scheduleSel();
}
function runDoc(){docTimer=0;docAt=DN();rebuild();}
function requestDoc(){
if(docTimer)return;
var w=docAt+DOCGAP-DN();
docTimer=later(runDoc,w>0?w:0);
}
// ---- 強調（hl） ----
var hlMarks=null,hlRev=-1,styleSheet=null,styleEl=null;
var CSS_TEXT='::highlight(rk-resolved){background-color:rgba(100,116,139,.30)}::highlight(rk-cand){background-color:rgba(168,85,247,.38)}::highlight(rk-live){background-color:rgba(250,204,21,.45)}::highlight(rk-pending){background-color:rgba(59,130,246,.42)}::highlight(rk-active){background-color:rgba(249,115,22,.58)}'
+':root[data-theme="dark"] ::highlight(rk-resolved){background-color:rgba(148,163,184,.34)}:root[data-theme="dark"] ::highlight(rk-cand){background-color:rgba(192,132,252,.42)}:root[data-theme="dark"] ::highlight(rk-live){background-color:rgba(250,204,21,.36)}:root[data-theme="dark"] ::highlight(rk-pending){background-color:rgba(96,165,250,.46)}:root[data-theme="dark"] ::highlight(rk-active){background-color:rgba(234,88,12,.55)}';
function ensureStyle(){
try{
var sd=GOPD(DOCP,'adoptedStyleSheets');
if(sd&&typeof sd.get==='function'&&typeof sd.set==='function'&&typeof CSSStyleSheet==='function'){
if(!styleSheet){styleSheet=new CSSStyleSheet();styleSheet.replaceSync(CSS_TEXT);}
var list=RA(sd.get,D,EMPTY),has=false,next=[],i;
for(i=0;i<list.length;i++){if(list[i]===styleSheet)has=true;next[next.length]=list[i];}
if(!has){next[next.length]=styleSheet;RA(sd.set,D,[next]);}
return;
}
}catch(e){}
try{
if(styleEl&&parentN(styleEl))return;
styleEl=D.createElement('style');
styleEl.textContent=CSS_TEXT;
(D.head||docEl(D)).appendChild(styleEl);
}catch(e2){}
}
function applyHl(){
if(!CAPS||!hlMarks)return;
ensureStyle();
var per={live:[],resolved:[],active:[],pending:[],cand:[]},i,names=['live','resolved','active','pending','cand'];
for(i=0;i<hlMarks.length;i++){
var mk=hlMarks[i],r=rangeOf(mk.s,mk.e),l=per[mk.st];
if(r)l[l.length]=r;
}
for(i=0;i<names.length;i++){
var st=names[i],rs=per[st],name='rk-'+st;
try{
if(rs.length){
var h=new HLC(),k;
h.priority=PRI[st];
for(k=0;k<rs.length;k++)RA(hlAdd,h,[rs[k]]);
RA(regSet,REG,[name,h]);
}else RA(regDel,REG,[name]);
}catch(e){}
}
}
function onHl(d){
engaged=true;
if(!cur||!isInt(d.rev)||d.rev!==cur.rev||!isArr(d.marks)||d.marks.length>MAXLOC)return;
var out=[],i;
for(i=0;i<d.marks.length;i++){
var m=d.marks[i];
if(!m||typeof m!=='object')continue;
var tid=m.tid,s=m.s,e=m.e,st=m.st;
if(typeof tid!=='string'||!tid.length||tid.length>64||!isInt(s)||!isInt(e)||s<0||e<=s||e>cur.len||typeof st!=='string'||typeof PRI[st]!=='number')continue;
out[out.length]={tid:tid,s:s,e:e,st:st};
}
hlMarks=out;hlRev=d.rev;
applyHl();
}
// ---- locate / probe ----
function textRects(s,e){
if(!cur||s>=e||e>cur.len)return[];
var list=[],k=spanOf(s),n=cur.sN.length,steps=0,r;
if(k<0){var a0=nextReal(s,e);if(a0<0)return[];k=spanOf(a0);if(k<0)return[];}
try{r=mkRange(D);}catch(x){return[];}
for(;k<n&&cur.sS[k]<e&&steps<400;k++,steps++){
var lo=mMax(s,cur.sS[k]),hi=mMin(e,cur.sE[k]),node=cur.sN[k];
if(hi<=lo)continue;
if(visible){var pe=parentE(node);if(pe&&!visible(pe))continue;}
try{
rSetStart(r,node,SO[lo]);rSetEnd(r,node,SO[hi-1]+1);
var rl=rRects(r),i;
if(rl)for(i=0;i<rl.length;i++){var q=rl[i];list[list.length]=rectOf(q.left,q.top,q.left+q.width,q.top+q.height);}
}catch(x2){}
}
return mergeRects(list);
}
function blockEl(id){
if(!idOf(id,'f'))return null;
var n=digits(id,1,10);
if(n<0||n>=cur.bCount)return null;
return cur.bEls[n];
}
function blockRects(t){
var el=null,i;
if(typeof t.sel==='string'&&t.sel.length&&t.sel.length<=SELMAX){
try{
var l=qsa(D,t.sel);
if(l.length===1&&(typeof t.tag!=='string'||!t.tag.length||lname(l[0])===t.tag))el=l[0];
}catch(e){}
}
if(!el&&typeof t.id==='string')el=blockEl(t.id);
if(!el)return[];
if(isConn(el)===false)return[];
if(visible&&!visible(el))return[];
var r=boxRect(el);
return r.w>0&&r.h>0?[r]:[];
}
function onLocate(d){
engaged=true;
if(!isInt(d.rev)||!isArr(d.targets)||d.targets.length>MAXLOC||!idOf(d.id,'l'))return;
var items=[],seen=CREATE(null),i,ok=cur&&d.rev===cur.rev;
for(i=0;i<d.targets.length;i++){
var t=d.targets[i];
if(!t||typeof t!=='object'||typeof t.tid!=='string'||!t.tid.length||t.tid.length>64||seen[t.tid]===1)continue;
seen[t.tid]=1;
var rects=[];
if(ok){
try{
if(t.k==='text'){if(isInt(t.s)&&isInt(t.e))rects=textRects(t.s,t.e);}
else if(t.k==='blk')rects=blockRects(t);
}catch(e){rects=[];}
}
items[items.length]={tid:t.tid,rects:rects,ok:rects.length>0};
}
post({__rikai:1,type:'located',id:d.id,rev:cur?cur.rev:0,items:items});
}
function blockAncestor(el){
var c=el,k;
while(c){
k=mGet(cur.elMap,c);
if(k!==undefined)return k;
c=parentN(c);
if(!c||nType(c)!==1)break;
}
return -1;
}
/** pick の要素に最も近いブロック：el を含むもの。なければ、el に含まれる、最初のもの */
function blockOfEl(el){
var k=blockAncestor(el);
if(k>=0)return k;
for(k=0;k<cur.bCount;k++){if(contains(el,cur.bEls[k]))return k;}
return -1;
}
function pickMedia(list){
var i,k,first=-1;
for(i=0;i<list.length;i++){
k=blockAncestor(list[i]);
if(k<0)continue;
if(first<0)first=k;
if(MEDIA[cur.bTag[k]]===1)return k;
}
return first;
}
function onProbe(d){
if(!idOf(d.id,'p')||!isNum(d.x)||!isNum(d.y)||!isNum(d.w)||!isNum(d.h))return;
var base=null;
try{
if(cur&&cur.bCount){
var k=-1,list=atPoint?atPoint(D,d.x,d.y):[];
if(list&&list.length)k=pickMedia(list);
if(k<0){
var best=0,i;
for(i=0;i<cur.bCount;i++){
var b=boxRect(cur.bEls[i]),ix=mMin(b.x+b.w,d.x+d.w)-mMax(b.x,d.x),iy=mMin(b.y+b.h,d.y+d.h)-mMax(b.y,d.y);
if(ix>0&&iy>0&&ix*iy>best){best=ix*iy;k=i;}
}
}${F.probe}
if(k>=0){
var el=cur.bEls[k];
base={id:'f'+k,hash:cur.bHash[k],tag:validTag(cur.bTag[k])?cur.bTag[k]:'custom',label:cur.bLabel[k],sel:selectorOf(el),rect:boxRect(el)};
}
}
}catch(e){base=null;}
post({__rikai:1,type:'probed',id:d.id,base:base});
}
// ---- 選択（selection） ----
var selTimer=0,selAt=-1e9,selSent=null;
function readSel(){
if(!cur||!GSEL||!selCount)return null;
var sel=RA(GSEL,W,EMPTY);
if(!sel||selCount(sel)<1||selCollapsed(sel))return null;
var r=selRange(sel,0),s=boundary(rStartC(r),rStartO(r),false),e=boundary(rEndC(r),rEndO(r),true),t=cur.text;
while(s<e&&(SO[s]<0||isUWS(cc(t,s))))s++;
while(e>s&&(SO[e-1]<0||isUWS(cc(t,e-1))))e--;
if(e-s>QMAX){e=s+QMAX;var hc=cc(t,e-1);if(hc>=0xd800&&hc<=0xdbff)e--;while(e>s&&(SO[e-1]<0||isUWS(cc(t,e-1))))e--;}
if(s>=e)return null;
var bi=blockIdxAt(s),b=rBox(r);
return{__rikai:1,type:'selection',rev:cur.rev,s:s,e:e,quote:slice(t,s,e),prefix:slice(t,mMax(0,s-CTX),s),suffix:slice(t,e,mMin(cur.len,e+CTX)),blockId:bi<0?'':'f'+bi,blockHash:bi<0?'':cur.bHash[bi],rect:rectOf(b.left,b.top,b.left+b.width,b.top+b.height)};
}
function runSel(){
selTimer=0;selAt=DN();
var m=null;
try{m=readSel();if(m!==null&&!sameSig(sigOf(),gSig))m=null;}catch(e){m=null;}
if(m===null){
if(selSent!==null&&selSent!=='none'){post({__rikai:1,type:'selection',none:true});}
selSent='none';
return;
}
var key=m.rev+':'+m.s+':'+m.e+':'+m.rect.x+':'+m.rect.y+':'+m.rect.w+':'+m.rect.h;
if(key===selSent)return;
selSent=key;
post(m);
}
function scheduleSel(){
if(selTimer)return;
var w=selAt+SELGAP-DN();
selTimer=later(runSel,w>0?w:0);
}
// 利用者の操作の印：**信頼できる（isTrusted）pointerup・keyup の時点の選択**を覚える。いまの選択が、その選択と同じときだけ、親へ送る（資料の JS が作った選択・資料の JS が、操作のあとに変えた選択は、送らない）。
// 資料の JS が、偽の pointerup・keyup を送っても、isTrusted は偽になる（作れない）。選択の範囲は、操作の時点のもの（両端のノードと位置）で比べる
var gSig=null;
function sigOf(){
if(!GSEL||!selCount)return null;
var sel=RA(GSEL,W,EMPTY);
if(!sel||selCount(sel)<1||selCollapsed(sel))return null;
var r=selRange(sel,0);
return[rStartC(r),rStartO(r),rEndC(r),rEndO(r)];
}
function sameSig(a,b){return !!a&&!!b&&a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3];}
function onGesture(e){
try{
if(e.isTrusted!==true)return;
gSig=sigOf();
scheduleSel();
}catch(x){}
}
// 位置が動いた知らせ（親が、矩形を取り直す）：スクロール（枠の中の箱も）・transition・animation の終わり。**親が強調・位置を求めたあとだけ**・内容のない知らせ・間引く
var engaged=false,movedTimer=0,movedAt=-1e9,MOVEGAP=150;
function runMoved(){movedTimer=0;movedAt=DN();post({__rikai:1,type:'moved'});}
function onMoved(){
if(!engaged||movedTimer)return;
var w=movedAt+MOVEGAP-DN();
movedTimer=later(runMoved,w>0?w:0);
}
// ---- 押せる矩形（zones）：親が教えた、要素の外枠・範囲の枠（枠の座標）。ポインターの位置と照らす ----
var zones=null,zonesRev=-1;
function onZones(d){
if(!cur||!isInt(d.rev)||d.rev!==cur.rev||!isArr(d.items)||d.items.length>MAXLOC)return;
var out=[],i;
for(i=0;i<d.items.length;i++){
var z=d.items[i];
if(!z||typeof z!=='object')continue;
var tid=z.tid,x=z.x,y=z.y,w=z.w,h=z.h;
if(typeof tid!=='string'||!tid.length||tid.length>64||!isInt(x)||!isInt(y)||!isInt(w)||!isInt(h)||w<1||h<1||x<-COORD||x>COORD||y<-COORD||y>COORD||w>COORD||h>COORD)continue;
out[out.length]={tid:tid,x:x,y:y,w:w,h:h};
}
zones=out;zonesRev=d.rev;
}
// 文の強調の上か：押した（動いた）位置の文字が、強調の中で、その文字の矩形の上（狭い強調が優先）。なければ ''
function textTidAt(x,y){
if(!hlMarks||!hlMarks.length||!cur||hlRev!==cur.rev)return '';
var pc=null,po=0;
if(caretRange){var r=caretRange(D,x,y);if(r){pc=rStartC(r);po=rStartO(r);}}
else if(caretPos){var p=caretPos(D,x,y);if(p){pc=p.offsetNode;po=p.offset;}}
if(!pc)return '';
var c=boundary(pc,po,false),best=-1,bestLen=1e12,i;
for(i=0;i<hlMarks.length;i++){
var mk=hlMarks[i];
if(c>=mk.s&&c<=mk.e&&mk.e-mk.s<=bestLen){
var rs=textRects(mk.s,mk.e),j,hit=false;
for(j=0;j<rs.length;j++){var q=rs[j];if(x>=q.x-1&&x<=q.x+q.w+1&&y>=q.y-1&&y<=q.y+q.h+1){hit=true;break;}}
if(hit){best=i;bestLen=mk.e-mk.s;}
}
}
return best>=0?hlMarks[best].tid:'';
}
// 要素の外枠・範囲の枠の上か：重なる矩形のうち、面積が最小のもの（同じ面積は、並びの先）。なければ ''
function zoneTidAt(x,y){
if(!zones||!zones.length||!cur||zonesRev!==cur.rev)return '';
var best=-1,bestA=1e18,i;
for(i=0;i<zones.length;i++){
var z=zones[i];
if(x>=z.x&&x<=z.x+z.w&&y>=z.y&&y<=z.y+z.h){var a=z.w*z.h;if(a<bestA){bestA=a;best=i;}}
}
return best>=0?zones[best].tid:'';
}
function pointTid(x,y){return textTidAt(x,y)||zoneTidAt(x,y);}
// 利用者のポインター（over）：親は、枠の中の動きを、直接は見られない。信頼できる（isTrusted）mouseover・mousemove だけ。位置を照らして、対象の上なら、動くたびに over（tid つき）を送る
// （親が光らせたカードを、カードへ移る・入力欄を開くなどで戻していても、動けば、また光る：送った tid の覚えとは、突き合わせない）。対象の外なら、外へ出たとき・要素に入るときだけ、tid なしの over を送る。
// 130ms に 1 回まで（動き続けていても、最後の位置で）。対象のない窓（強調も矩形もない）では、mousemove は何もしない
var hoverTid='',hoverTimer=0,hoverAt=-1e9,hpx=0,hpy=0,hEnter=false,hIn=false;
function runHover(){
hoverTimer=0;hoverAt=DN();
var t='',enter=hEnter;hEnter=false;
try{t=hIn?pointTid(hpx,hpy):'';}catch(e){t='';}
if(t===''&&hoverTid===''&&!enter)return;
hoverTid=t;
post(t?{__rikai:1,type:'over',tid:t}:{__rikai:1,type:'over'});
}
function onHover(e){
try{
if(e.isTrusted!==true)return;
var x=e.clientX,y=e.clientY;
if(!isNum(x)||!isNum(y))return;
var enter=e.type==='mouseover';
if(!enter&&!hoverTid&&!(hlMarks&&hlMarks.length)&&!(zones&&zones.length))return;
hpx=x;hpy=y;hIn=true;
if(enter)hEnter=true;
if(hoverTimer)return;
var w=hoverAt+SELGAP-DN();
hoverTimer=later(runHover,w>0?w:0);
}catch(x2){}
}
// 窓の外へ出た（relatedTarget なし）：光らせていたカードを戻す。待っている位置の照らしは、古い（外へ出たあとに、対象の上の位置で送らない）
function onLeave(e){
try{
if(e.isTrusted!==true||e.relatedTarget)return;
hIn=false;
if(hoverTid){hoverTid='';post({__rikai:1,type:'over'});}
}catch(x){}
}
// ---- 押した（hit） ----
// 押した位置（信頼できる pointerdown）と、離した位置が近い click だけ：文字を選ぶドラッグ・ダブルクリックの語の選択・キーで押した click（位置が 0,0。直前に pointerdown がない）は、押したことにしない。
// 以前は、選択が残っていれば無視した：コメントを付けたあとに、選択が残り、最初の 1 回の click が、強調を押せなかった（click の時点では、まだ選択が畳まれていない：実測）。
var hitAt=-1e9,downX=0,downY=0,downOk=false,DRAG=5;
function onDown(e){
try{
downOk=false;
if(e.isTrusted!==true||e.button!==0)return;
var x=e.clientX,y=e.clientY;
if(!isNum(x)||!isNum(y))return;
downX=x;downY=y;downOk=true;
}catch(x2){}
}
function onClick(e){
try{
var ok=downOk;
downOk=false;
if(!ok||e.isTrusted!==true||!cur||e.button!==0||e.detail>1)return;
var now=DN();
if(now-hitAt<SELGAP)return;
var x=e.clientX,y=e.clientY;
if(!isNum(x)||!isNum(y)||mAbs(x-downX)>DRAG||mAbs(y-downY)>DRAG)return;
var t=pointTid(x,y);
if(t){hitAt=now;post({__rikai:1,type:'hit',tid:t});}
}catch(x2){}
}
// ---- 親からのメッセージ（親の窓からのものだけ） ----
function onMsg(e){
try{
var d=e.data;
if(e.source!==PARENT||!d||typeof d!=='object'||d.__rikai!==1)return;
var t=d.type;
if(t==='hl')onHl(d);
else if(t==='locate')onLocate(d);
else if(t==='zones')onZones(d);
else if(t==='probe')onProbe(d);${F.dispatch}
}catch(x){}
}
// ---- 要素選択（pick）に足す：最も近いブロック ----
function blockOf(el){
try{
if(!cur||!el||nType(el)!==1)return null;
var k=blockOfEl(el);
if(k<0)return null;
return{id:'f'+k,hash:cur.bHash[k],tag:validTag(cur.bTag[k])?cur.bTag[k]:'custom',text:flat(slice(cur.text,cur.bS[k],cur.bE[k]),PICKTXT)};
}catch(e){return null;}
}
try{DPROP(W,'__rikaiBlockOf',{value:blockOf});}catch(e){}
// ---- 配線 ----
var moc=typeof W.MutationObserver==='function'?W.MutationObserver:null;
function ready(){return D.readyState!=='loading';}
var onMutation=requestDoc;
if(moc){
try{
var mo=new moc(onMutation),obs=m2(moc.prototype,'observe');
obs(mo,docEl(D),{childList:true,characterData:true,subtree:true});
// 見え方だけが変わる変更（タブ・折りたたみ・アニメーションの class・style・hidden・open）：文字は変わらないので page-doc は送らない。親が矩形を取り直す（moved）
var mo2=new moc(onMoved);
obs(mo2,docEl(D),{attributes:true,attributeFilter:['class','style','hidden','open'],subtree:true});
}catch(e){}
}
listen(D,'DOMContentLoaded',requestDoc,false);
listen(W,'load',requestDoc,false);
listen(W,'resize',requestDoc,false);
try{if(D.fonts&&D.fonts.ready)D.fonts.ready.then(requestDoc);}catch(e){}
later(requestDoc,700);
later(requestDoc,2000);
if(ready())requestDoc();
if(inFrame){
listen(W,'message',onMsg,true);
listen(D,'selectionchange',scheduleSel,{passive:true});
listen(W,'pointerup',onGesture,{capture:true,passive:true});
listen(W,'mouseup',scheduleSel,{capture:true,passive:true});
listen(W,'keyup',onGesture,{capture:true,passive:true});
listen(W,'scroll',onMoved,{capture:true,passive:true});
listen(W,'transitionend',onMoved,{capture:true,passive:true});
listen(W,'animationend',onMoved,{capture:true,passive:true});
listen(W,'pointerdown',onDown,{capture:true,passive:true});
listen(W,'click',onClick,{capture:true,passive:true});
listen(W,'mouseover',onHover,{capture:true,passive:true});
listen(W,'mousemove',onHover,{capture:true,passive:true});
listen(W,'mouseout',onLeave,{capture:true,passive:true});${F.wire}
}
})();`;
};
/** 通常の表示の枠（`?deck=1` なし）の橋：いままでと同じ文字列 */
export const PAGE_BRIDGE_SOURCE = pageBridgeSource(false);
