// 実行できる枠（html-app）の文書に、AI の中身より前に差し込む「橋」と「土台のスタイル」（F28・F40）。文字列を作る、純粋な関数だけ（`app.ts` が使う。橋の文字列に加えて、枠の文書の組み立て〔`frameDocument`〕も、ここ）。
// 橋は、枠と画面の通信路（どれも `postMessage`）：枠 → 画面は `resize`（高さ）・`pin`・`pick`・`pick-cancel`・`state`・`esc`・`snapshot`、画面 → 枠は `theme`（ライト／ダーク）・`pick-start`・`pick-cancel`・`snapshot-req`・`scroll`（完全な HTML のページの枠だけ）。
// 完全な HTML のページの枠は、続けて入る別の橋（`appframe-page-bridge.ts`）とも、やり取りする（形の正本は `shared/htmlpage-bridge.ts` の先頭と `docs/features/html-page.md`）。枠は、オリジンのない文書（sandbox に allow-same-origin がない）なので、送り先のオリジンは、指定できない（`'*'`）。送るのは、枠が自分で作った値（高さ・選んだ要素・状態・画像。画面の秘密は、渡らない）。
// **受ける側（画面）が、送り元の窓（`contentWindow`）で、検査する**（画面の側の `web/htmlapp/frameBridge.ts`）。枠が受けるのも、`e.source === parent` と、値の形を確かめてから。
// **土台のスタイル・画面の外観への追従は、中身が、対応を示したときだけ**（`shared/htmlapp-theme.ts` の `followsTheme`：オプトイン）。
// 示さない資料（従来の、自分で全部書いたもの）には、**橋のスクリプトだけ**を足す（土台なし・`data-theme` なし・`color-scheme` なし：常に、従来のライトの見た目）。
// 隔離（`APP_CSP`）は、変えない：インラインのスクリプト・スタイルは、すでに許されている。外への通信を足さない。

import { MAX_HEIGHT } from '../shared/frame-size';
import {
  COORD_MAX,
  REQ_ID,
  SNAPSHOT_MAX_SIDE,
  SNAPSHOT_SEND_MAX_CHARS,
  STATE_MAX_BYTES,
  STYLE_KEYS,
  STYLE_VALUE_MAX,
  TEXT_MAX,
} from '../shared/htmlapp-bridge';
import { BASE_STYLE, followsTheme } from '../shared/htmlapp-theme';
import { PAGE_MAX_HEIGHT } from '../shared/htmlpage-bridge';
import { SELECTOR_MAX } from '../shared/reveal';
import { SLIDE_BASE_CSS } from '../shared/slide-stage';
import { PAGE_BRIDGE_SOURCE, pageBridgeSource } from './appframe-page-bridge'; // 完全な HTML のページの、文字の索引・強調・選択の橋（`frameDocument(…, { page: true })` だけが差し込む）

/** スライド表示（`?deck=1`）の枠の、ページ用の橋（スライドの断片つき。`frameDocument(…, { page: true, deck: true })` だけが差し込む） */
const DECK_BRIDGE_SOURCE = pageBridgeSource(true);

export type FrameMode = 'light' | 'dark';

/**
 * クエリ `?mode=` の検査：`light` か `dark` が、ちょうど 1 つのときだけ。それ以外（なし・空・別の文字・複数）は、指定なし（null）。
 * 文書へ埋め込むのは、ここを通った 2 つの定数だけ（クエリの文字列を、そのまま入れない）
 */
export const parseMode = (values: readonly string[] | undefined): FrameMode | null =>
  values?.length === 1 && (values[0] === 'light' || values[0] === 'dark') ? values[0] : null;

/**
 * クエリ `?deck=` の検査：値が、ちょうど `['1']` のときだけ真（`parseMode` と同じ厳しさ。`['1','1']`・`['true']`・なし・空は、偽）。
 * 文書へ埋め込むのは、ここを通った真偽だけ（クエリの文字列を、そのまま入れない）
 */
export const parseDeck = (values: readonly string[] | undefined): boolean => values?.length === 1 && values[0] === '1';

// 完全な HTML のページの高さの測りに足す、下の余白（`tail`）：body の最後の子の下の余白が、body の外へ抜ける（余白の相殺。body に下の padding・border がなく、子の下端が親の下端と同じ）とき、その余白も入れる。
// 抜けるかは、CSS の規則を写さず、**位置**で見る（子の下端＝親の下端なら、抜けている）。絶対配置・固定配置・表示なしの子は、飛ばす。連なる余白は、大きい方（正の余白の相殺）。
// 高さ 0 の最後の子（空の `<p>`・`<div>`：上下の余白が 1 つに重なって抜ける）は、余白の分だけ下に置かれる：その位置で見る
const PAGE_TAIL = `function tail(b){
var m=parseFloat(getComputedStyle(b).marginBottom)||0,e=b,i=0;
for(;i<32;i++){
var c=e.lastElementChild,s=c&&getComputedStyle(c);
while(c&&(s.display==='none'||s.position==='absolute'||s.position==='fixed')){c=c.previousElementSibling;s=c&&getComputedStyle(c);}
var r=c&&c.getBoundingClientRect(),eb=e.getBoundingClientRect().bottom;
if(!c)break;
var mb=parseFloat(s.marginBottom)||0;
if(r.height===0){if(Math.abs(r.bottom-Math.max(mb,parseFloat(s.marginTop)||0)-eb)<1)m=Math.max(m,mb,parseFloat(s.marginTop)||0);break;}
if(Math.abs(r.bottom-eb)>=1)break;
m=Math.max(m,mb);e=c;
}
return m;
}
`;
// 橋のスクリプト（ブラウザで動く。`</script` を含めない。試験は、この本物のコードを、疑似の窓で動かす）。
// 高さ：`ResizeObserver`（html・body）・読み込み・フォント・数回の遅延で、body の高さ（上の余白・下の余白を含める）を測り、`resize` を送る。
// 高さの揺れ防止の、**循環の止め方だけが、html-app の枠（`APP_LOOP`）と、完全な HTML のページの枠（`PAGE_LOOP`）で違う**。違う所は、`HeightLoop` の 5 つの文字列に分けた（それ以外は、2 つの枠で、同じ橋）。
interface HeightLoop {
  /** 変数の宣言に足す（`,` から始める。なければ空） */
  vars: string;
  /** `measure` の前に置く関数（なければ空） */
  helpers: string;
  /** body の下の余白を測る式（`measure` が、高さに足す） */
  bottom: string;
  /** `update()` の、測ったあと〜循環の判定（往復の判定の前まで）。`return` で抜ける */
  settle: string;
  /** 画面 → 枠の振り分けに、`theme` より前に足す（なければ空。足すときは、末尾が改行） */
  scroll: string;
}

// html-app の枠：**揺れ防止**（スクロールバーの出入りで、幅が変わって、折り返しが変わる・`100vh` や `%` の高さで、枠の高さが、そのまま中身の高さになる、など）：
//   - 報告は、250ms に 1 回まで（測るのは、まとめて、遅らせる。測りも 50ms に 1 回まで）。1 秒に、数回を超えない。
//   - 1 秒以内の往復（A → B → A → B …）が、**私たちが枠の高さを変えた直後**（`innerHeight` が、前の測りから変わった）に、2 回続いたら、**大きい方（B）に留まる**
//     （小さい方 A へ戻る報告を、10 秒間、しない。A 以外の値への変化は、ふつうに知らせる）。1 回だけ戻る（利用者が、開いて、すぐ閉じた）のは、ふつうに知らせる。
//   - 枠の高さを変えると、中身が、同じだけ（`100vh` + 余白）伸びる循環は、増えかたが同じ（2 回）続いたら、**最後に測った高さ（大きい側）を、1 回報告して、止める**（`frozen`）。
//     止めたあと、**超える分が小さい**（枠の高さに追従する余白だけ：SLACK=64px 以下・報告する高さが上限 MAXH 以下。MAXH は、画面の上限 `MAX_HEIGHT`〔`shared/frame-size.ts`〕を、そのまま埋め込む）ときだけ、枠の中の縦のスクロールバーが出ないよう、
//     `overflow-y: hidden` にする。**それより大きい**（`100vh` のヒーローの下に、本物の節が続く）ときは、`auto`（枠の中を、スクロールして、全部読める）。止めたあとの、同じ増えかたは、無視する。
const APP_LOOP: HeightLoop = {
  vars: '',
  helpers: '',
  bottom: '(parseFloat(getComputedStyle(b).marginBottom)||0)',
  settle: `var driven=innerHeight!==seenH;
seenH=innerHeight;
if(m===last)return;
if(frozen){
if(m>last&&m-innerHeight===frozenExcess)return;
frozen=false;root.style.overflowY='';echo=0;lastExcess=-1;
}
if(m>last){
excess=m-innerHeight;
echo=driven&&excess>0&&excess===lastExcess?echo+1:0;
lastExcess=excess;
}else echo=0;
if(echo>=ECHO){frozen=true;frozenExcess=excess;root.style.overflowY=excess<=SLACK&&m<=MAXH?'hidden':'auto';send(m,now);return;}`,
  scroll: '',
};

// 完全な HTML のページの枠：循環の止め方が違う（`100vh`・`min-height: 100vh`・`height: 100%` の連鎖：枠の高さを増やすと、中身が、同じ（以上）だけ伸びる。節が 4 つなら、枠の 4 倍）。
// 下の余白（`PAGE_TAIL`）：`body{margin:0}` の下に、最後の要素の下の余白が、body の外へ抜けることが多い：その分も、高さに入れる。入れないと、枠の中に、縦のスクロールバーが出る。
//   - 検出：**私たちが枠の高さを変えた直後**（`innerHeight` が変わった）に、中身の高さが、枠の増えた分の 90% 以上増えた（かつ、中身が枠より高い）測りが、2 回（`ECHO`）続いたら、循環。
//     増え方が一定でなくてよい（html-app の枠の止め方は、「増える分が同じ」だけを見る：節が 2 つ以上だと、増える分が毎回大きくなり、検出されず、上限まで伸びた）。
//   - 止め方：**最後の高さを知らせず、`{ __rikai: 1, type: 'pin' }`（内容なし）を 1 回送る**。画面が、枠の高さを、本文の見える高さに**固定**し（`web/htmlpage/pageFit.ts`）、`100vh` が、窓の高さに解決される。
//     枠の文書の縦のスクロールは `overflow-y: auto`（`<html>` に付ける）：枠の中でスクロールして、全部読める（超える分が SLACK 以下なら `hidden`）。
//   - 固定のあいだは、高さの知らせ（`resize`）を送らない（窓の大きさの変化は、画面が、固定の高さを更新する）。**中身が枠より低くなった**（`m < innerHeight - 1`：`100vh` の最小がなくなった）ときだけ、固定を解いて、ふつうに知らせる（画面は、`resize` が届くと固定を解く）。
//   - 画面 → 枠の `{ __rikai: 1, type: 'scroll', dy, smooth }`（目次・カード・候補へ動かす：固定のあいだだけ、画面が送る）：枠の文書を `dy` だけスクロールする（|dy| が 100 万以下の有限の数のときだけ）。
const PAGE_LOOP: HeightLoop = {
  vars: ',pinned=false,pm=0,GROW=0.9',
  helpers: PAGE_TAIL,
  bottom: 'tail(b)',
  settle: `var driven=innerHeight!==seenH,dI=innerHeight-seenH;
seenH=innerHeight;
if(pinned){
if(m>=innerHeight-1){root.style.overflowY=m-innerHeight<=SLACK?'hidden':'auto';pm=m;return;}
pinned=false;root.style.overflowY='';echo=0;
}
if(m===pm)return;
echo=driven&&dI>0&&m>pm&&m>innerHeight&&m-pm>=dI*GROW?echo+1:0;
pm=m;
if(echo>=ECHO){pinned=true;root.style.overflowY=m-innerHeight<=SLACK?'hidden':'auto';if(parent!==window)parent.postMessage({__rikai:1,type:'pin'},'*');return;}
if(m===last)return;`,
  scroll:
    "if(d.type==='scroll'){if(typeof d.dy==='number'&&isFinite(d.dy)&&Math.abs(d.dy)<=1000000)scrollBy({top:d.dy,behavior:d.smooth===true?'smooth':'instant'});return;}\n",
};

// Esc の転送（F43）：枠の中にフォーカスがあるとき、Esc は、枠の文書が受けて、親（個別表示）に届かない：親へ `{ __rikai: 1, type: 'esc' }` を送る（150ms に 1 回まで。形は、これだけ）。
// 親が、送り元の窓・形・頻度を検査し、**個別表示の枠だけ**が使う。選択モード（pick）の Esc は、`block` が処理して `pick-cancel` を送る：二重にならないよう、`block` より先に登録して、選択モードのときは、送らない。
// 画面からの `theme`：`e.source === parent`・`mode` が 2 つの値・`by` が 2 つの値のどちらか、のときだけ。`by: 'auto'`（画面の外観の変化）は、
// 資料が対応を示した枠（サーバーが付けた `<html data-follow>`）だけ。`by: 'user'`（ツールバー：利用者の明示の操作）は、どの枠でも効く。
// 効くときは、`<html data-theme>` と `color-scheme` を更新する（再読み込みしない。枠の中の状態は、保たれる）。
// 枠の中の資料は、`data-theme` の変化（`MutationObserver`）や、`color-scheme` で、色を合わせられる
// `maxHeight`：自動の高さの上限（html-app の枠は `MAX_HEIGHT`〔2400〕・完全な HTML のページは `PAGE_MAX_HEIGHT`〔30000〕：画面の側の上限〔`parseResize`〕と、同じ値を埋め込む）。`loop`：高さの循環の止め方（上の 2 つ）。
const bridgeSource = (maxHeight: number, loop: HeightLoop): string => `(function(){
var GAP=250,STEP=50,FLIP=1000,HOLD=10000,ECHO=2,SLACK=64,MAXH=${maxHeight};
var root=document.documentElement;
// 選択モードで、イベントを止める関数は、**このスクリプトが動いた時点の本物**を、退避して使う（中身のコードが、あとから Event.prototype の関数を置き換えても、止められる）。
// 呼ぶのも、退避した Reflect.apply で（Function.prototype.call・apply を、中身のコードが置き換えても、すり抜けられない。この橋は、head の先頭＝中身より前に動く）。橋の中で、call・apply・bind は、使わない
var RA=Reflect.apply,SL=Array.prototype.slice;
var PD=Event.prototype.preventDefault,SIP=Event.prototype.stopImmediatePropagation;
var last=0,prev=0,prevAt=0,lastAt=-GAP,ranAt=0,timer=0,echo=0,seenH=innerHeight,lastExcess=-1,flipLow=0,flipUntil=0,flips=0,frozen=false,frozenExcess=0,excess=0${loop.vars};
${loop.helpers}function measure(){
var b=document.body;
if(!b)return 0;
var top=Math.max(0,b.getBoundingClientRect().top+scrollY);
return Math.ceil(top+b.scrollHeight+${loop.bottom});
}
function send(h,now){
prev=last;prevAt=lastAt;last=h;lastAt=now;
if(parent!==window)parent.postMessage({__rikai:1,type:'resize',height:h},'*');
}
function update(){
timer=0;
var now=Date.now();
ranAt=now;
var m=measure();
if(m<=0)return;
${loop.settle}
if(m<last&&m===flipLow&&now<flipUntil)return;
flips=m===prev&&driven&&now-prevAt<FLIP?flips+1:0;
if(flips>=2&&m<last){flipLow=m;flipUntil=now+HOLD;return;}
send(m,now);
}
function request(){
if(timer)return;
var wait=Math.max(lastAt+GAP,ranAt+STEP)-Date.now();
timer=setTimeout(update,wait>0?wait:0);
}
if(typeof ResizeObserver==='function'){
var ro=new ResizeObserver(request);
ro.observe(root);
document.addEventListener('DOMContentLoaded',function(){if(document.body)ro.observe(document.body);request();});
}
addEventListener('load',request);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(request);
[100,500,1500].forEach(function(t){setTimeout(request,t);});
var inFrame=parent!==window;
var STYLES=${JSON.stringify(STYLE_KEYS)},STATE_MAX=${STATE_MAX_BYTES},SGAP=250;
function post(m){if(inFrame)parent.postMessage(m,'*');}
var lastState=null,pendingState=null,stateTimer=0,stateAt=0;
function sendState(){
stateTimer=0;
var j=pendingState;
pendingState=null;
if(j===null||j===lastState)return;
lastState=j;
stateAt=Date.now();
post({__rikai:1,type:'state',json:j});
}
function setState(obj){
var j;
try{j=JSON.stringify(obj);if(typeof obj!=='object'||obj===null||typeof j!=='string'||new TextEncoder().encode(j).length>STATE_MAX)return false;}catch(e){return false;}
pendingState=j;
if(!stateTimer)stateTimer=setTimeout(sendState,Math.max(0,stateAt+SGAP-Date.now()));
return true;
}
Object.defineProperty(window,'rikai',{value:Object.freeze({state:setState})});
var picking=false,hl=null;
function esc(s){return typeof CSS==='object'&&CSS.escape?CSS.escape(s):String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&');}
function part(el){
var t=el.tagName.toLowerCase();
if(el.id)return t+'#'+esc(el.id);
var s=t,cl=el.classList;
for(var i=0;i<cl.length&&i<2;i++)s+='.'+esc(cl[i]);
var p=el.parentElement;
if(p){
var same=0,idx=0;
for(var c=p.firstElementChild;c;c=c.nextElementSibling){if(c.tagName===el.tagName){same++;if(c===el)idx=same;}}
if(same>1)s+=':nth-of-type('+idx+')';
}
return s;
}
function selectorOf(el){
var sel=part(el),cur=el;
for(var d=0;d<4;d++){
try{if(document.querySelectorAll(sel).length===1)break;}catch(e){break;}
cur=cur.parentElement;
if(!cur||cur===document.documentElement)break;
sel=part(cur)+' > '+sel;
}
return sel.slice(0,${SELECTOR_MAX});
}
function describe(el){
var r=el.getBoundingClientRect(),cs=getComputedStyle(el),st={};
for(var i=0;i<STYLES.length;i++){var v=cs.getPropertyValue(STYLES[i]);if(v)st[STYLES[i]]=String(v).slice(0,${STYLE_VALUE_MAX});}
var m={__rikai:1,type:'pick',selector:selectorOf(el),tag:el.tagName.toLowerCase(),
text:(el.textContent||'').replace(/\\s+/g,' ').trim().slice(0,${TEXT_MAX}),
rect:{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)},
styles:st,frame:{w:Math.round(innerWidth),h:Math.round(innerHeight)}};
var bo=window.__rikaiBlockOf;
if(typeof bo==='function'){var b=bo(el);if(b)m.block=b;}
return m;
}
function pickEnd(){
picking=false;
if(hl&&hl.parentNode)hl.parentNode.removeChild(hl);
hl=null;
}
function pickStart(){
if(picking)return;
picking=true;
hl=document.createElement('div');
hl.setAttribute('data-rikai-pick','');
hl.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;border:2px solid #2563eb;background:rgba(37,99,235,.12);left:0;top:0;width:0;height:0';
document.documentElement.appendChild(hl);
}
function hover(e){
var t=e.target;
if(!picking||!hl||!t||t.nodeType!==1||t===hl)return;
var r=t.getBoundingClientRect();
hl.style.left=r.left+'px';hl.style.top=r.top+'px';hl.style.width=r.width+'px';hl.style.height=r.height+'px';
}
function block(e){
if(!picking)return;
if(e.type==='keydown'&&e.key==='Escape'){RA(PD,e,[]);RA(SIP,e,[]);pickEnd();post({__rikai:1,type:'pick-cancel'});return;}
RA(PD,e,[]);
RA(SIP,e,[]);
if(e.type==='click'){
var t=e.target;
if(!t||t.nodeType!==1||t===hl)return;
var m=describe(t);
pickEnd();
post(m);
}
}
var ESC_GAP=150,escAt=0;
addEventListener('keydown',function(e){
if(picking||!inFrame||e.key!=='Escape'||e.repeat||e.isComposing||e.keyCode===229)return;
var n=Date.now();
if(n-escAt<ESC_GAP)return;
escAt=n;
post({__rikai:1,type:'esc'});
},true);
['click','dblclick','auxclick','mousedown','mouseup','pointerdown','pointerup','touchstart','touchend','contextmenu','submit','keydown','keypress','keyup','dragstart'].forEach(function(t){addEventListener(t,block,{capture:true,passive:false});});
var SNAP_SIDE=${SNAPSHOT_MAX_SIDE},SNAP_CHARS=${SNAPSHOT_SEND_MAX_CHARS},SNAP_NODES=3000,SNAP_SHELLS=20000;
function sane(r){return !!r&&typeof r==='object'&&typeof r.x==='number'&&typeof r.y==='number'&&typeof r.w==='number'&&typeof r.h==='number'&&isFinite(r.x+r.y+r.w+r.h)&&r.w>=1&&r.h>=1&&r.w<=${COORD_MAX}&&r.h<=${COORD_MAX};}
// 範囲の画像（rect：枠の座標の整数。完全な HTML のページの範囲のコメント）：範囲と重なる要素（とその祖先）は、写したスタイルごと複製する（数えるのは、この要素：3000 超は失敗）。
// 重ならない要素のうち、表示される箱（インラインでない）は、**中身を空にした箱**で残す：複製の中は、箱の大きさを、写したスタイルの width・height で決める（箱ごと落とすと、あとの要素が、上へずれる）。
// 箱に写すのは、大きさ・余白・並びに効くスタイルだけ（SHELL_PROPS：全部は写さない）。数は、別に数える（SNAP_SHELLS 超は失敗）：巨大なページ（要素が 6000 個の平らな列など）でも、範囲の画像が撮れる。
// 重ならなくても、インラインの要素（行の中の幅・高さを決める）はまるごと・display が contents の要素は、子を 1 つずつ（子が、親の並びに入る）。表示されない・絶対配置・固定配置の要素は、落とす（あとの要素の位置に効かない）。
// rect がなければ、従来どおり（本文全体・枠の大きさ）
var SHELL_PROPS=['display','position','float','clear','box-sizing','width','height','min-width','min-height','max-width','max-height','margin-top','margin-right','margin-bottom','margin-left','padding-top','padding-right','padding-bottom','padding-left','border-top-width','border-right-width','border-bottom-width','border-left-width','border-top-style','border-right-style','border-bottom-style','border-left-style','top','right','bottom','left','flex-grow','flex-shrink','flex-basis','order','align-self','justify-self','grid-row-start','grid-row-end','grid-column-start','grid-column-end'];
function rangeCopy(b,ox,oy,W,H){
var X2=ox+W,Y2=oy+H,memo=new Map(),src=[],dst=[],cnt=0,shells=0;
function hit(e){var r=e.getBoundingClientRect();return (r.width>0||r.height>0)&&r.right>ox&&r.left<X2&&r.bottom>oy&&r.top<Y2;}
function reach(e){var v=memo.get(e);if(v!==undefined)return v;v=hit(e);for(var k=e.firstElementChild;k&&!v;k=k.nextElementSibling)if(reach(k))v=true;memo.set(e,v);return v;}
function add(s,d){src.push(s);dst.push(d);if(++cnt>SNAP_NODES)throw new Error('many');}
function shell(k,cs){
if(++shells>SNAP_SHELLS)throw new Error('many');
var d=k.cloneNode(false),css='',i;
for(i=0;i<SHELL_PROPS.length;i++)css+=SHELL_PROPS[i]+':'+cs.getPropertyValue(SHELL_PROPS[i])+';';
d.setAttribute('style',css);
return d;
}
function flow(s,d,deep){
for(var k=s.firstChild;k;k=k.nextSibling){
if(k.nodeType===3){d.appendChild(k.cloneNode(false));continue;}
if(k.nodeType!==1)continue;
var tg=String(k.tagName).toLowerCase();
if(tg==='script'||tg==='style'||tg==='template'||tg==='noscript'||tg==='link'||tg==='meta')continue;
var inside=deep||reach(k),cs=inside?null:getComputedStyle(k),disp=inside?'':cs.display,whole=false;
if(!inside){
if(disp==='none'||cs.position==='absolute'||cs.position==='fixed')continue;
if(disp!=='contents'&&disp.indexOf('inline')!==0){d.appendChild(shell(k,cs));continue;}
whole=disp!=='contents';
}
var cd=k.cloneNode(false);
add(k,cd);d.appendChild(cd);
flow(k,cd,deep||whole);
}
}
var c=b.cloneNode(false);
add(b,c);flow(b,c,false);
return{c:c,src:src,dst:dst};
}
function snapshot(id,rect){
var fin=false,timer=0;
function done(png){if(fin)return;fin=true;clearTimeout(timer);post({__rikai:1,type:'snapshot',id:id,png:png});}
timer=setTimeout(function(){done(null);},1500);
try{
var b=document.body,ranged=rect!==undefined,W,H,K=1,ox=0,oy=0;
if(ranged){W=Math.round(rect.w);H=Math.round(rect.h);ox=rect.x;oy=rect.y;K=Math.min(2,SNAP_SIDE/Math.max(W,H));}
else{W=Math.min(SNAP_SIDE,Math.round(innerWidth));H=Math.min(SNAP_SIDE,Math.round(innerHeight));}
if(!b||!(W>0)||!(H>0)||(!ranged&&document.getElementsByTagName('*').length>SNAP_NODES)){done(null);return;}
var bg=getComputedStyle(root).backgroundColor;
if(!bg||bg==='rgba(0, 0, 0, 0)'||bg==='transparent')bg=getComputedStyle(b).backgroundColor;
if(ranged&&(!bg||bg==='rgba(0, 0, 0, 0)'||bg==='transparent'))bg='rgb(255, 255, 255)';
var box=document.createElement('div');
box.setAttribute('xmlns','http://www.w3.org/1999/xhtml');
box.style.cssText='position:relative;overflow:hidden;width:'+W+'px;height:'+H+'px;background:'+(bg||'transparent');
var cp=ranged?rangeCopy(b,ox,oy,W,H):null,c=cp?cp.c:b.cloneNode(true),src=cp?cp.src:[b].concat(RA(SL,b.querySelectorAll('*'),[])),dst=cp?cp.dst:[c].concat(RA(SL,c.querySelectorAll('*'),[])),drop=[];
for(var i=0;i<src.length;i++){
var s=src[i],d=dst[i];
if(!s||!d)continue;
var cs=getComputedStyle(s),css='';
for(var j=0;j<cs.length;j++)css+=cs[j]+':'+cs.getPropertyValue(cs[j])+';';
d.setAttribute('style',css+'outline:none;');
var t=String(d.tagName).toLowerCase();
if(t==='script'||t==='style'||t==='iframe'||t==='video'||t==='audio'||t==='object'||t==='embed'||t==='link')drop.push(d);
else if(t==='canvas'&&ranged){try{var ci=document.createElement('img');ci.setAttribute('src',s.toDataURL('image/png'));ci.setAttribute('style',d.getAttribute('style'));d.parentNode.replaceChild(ci,d);}catch(e){drop.push(d);}}
else if(t==='input')d.setAttribute('value',String(s.value));
else if(t==='textarea')d.textContent=String(s.value);
else if(t==='img'){d.removeAttribute('srcset');if(!/^data:/i.test(d.getAttribute('src')||''))d.removeAttribute('src');}
}
drop.forEach(function(d){if(d.parentNode)d.parentNode.removeChild(d);});
var r=b.getBoundingClientRect(),pos={position:'absolute',margin:'0','box-sizing':'border-box',left:(r.left-ox)+'px',top:(r.top-oy)+'px',width:r.width+'px',height:r.height+'px'};
for(var k in pos)c.style.setProperty(k,pos[k],'important');
box.appendChild(c);
var xml=new XMLSerializer().serializeToString(box).replace(/[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\uFFFE\\uFFFF]/g,'');
if(xml.length>40000000){done(null);return;}
var SW=Math.round(W*K),SH=Math.round(H*K);
var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+SW+'" height="'+SH+'" viewBox="0 0 '+W+' '+H+'"><foreignObject x="0" y="0" width="'+W+'" height="'+H+'">'+xml+'</foreignObject></svg>';
var im=new Image();
im.onload=function(){
try{
var cv=document.createElement('canvas'),g;
cv.width=SW;cv.height=SH;
g=cv.getContext('2d');g.drawImage(im,0,0,SW,SH);
var u=cv.toDataURL('image/png');
if(u.length>SNAP_CHARS){
cv.width=Math.round(SW/2);cv.height=Math.round(SH/2);
g=cv.getContext('2d');g.drawImage(im,0,0,cv.width,cv.height);
u=cv.toDataURL('image/png');
if(u.length>SNAP_CHARS)u=null;
}
done(u);
}catch(e){done(null);}
};
im.onerror=function(){done(null);};
im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}catch(e){done(null);}
}
addEventListener('mousemove',hover,true);
addEventListener('message',function(e){
var d=e.data;
if(e.source!==parent||!d||d.__rikai!==1)return;
if(d.type==='pick-start'){pickStart();return;}
if(d.type==='pick-cancel'){pickEnd();return;}
if(d.type==='snapshot-req'){if(typeof d.id==='string'&&/${REQ_ID.source}/.test(d.id)){if(d.rect===undefined)snapshot(d.id);else if(sane(d.rect))snapshot(d.id,d.rect);else post({__rikai:1,type:'snapshot',id:d.id,png:null});}return;}
${loop.scroll}if(d.type!=='theme')return;
if(d.mode!=='light'&&d.mode!=='dark')return;
if(d.by!=='auto'&&d.by!=='user')return;
if(d.by==='auto'&&!root.hasAttribute('data-follow'))return;
root.setAttribute('data-theme',d.mode);
root.style.colorScheme=d.mode;
});
})();`;

export const BRIDGE_SOURCE = bridgeSource(MAX_HEIGHT, APP_LOOP);
/** 完全な HTML のページの枠の橋（高さの上限と、高さの循環の止め方が違う。それ以外は、html-app の枠と同じ） */
export const PAGE_FRAME_BRIDGE = bridgeSource(PAGE_MAX_HEIGHT, PAGE_LOOP);

/**
 * 枠の文書。**対応を示した中身**（`followsTheme`）：doctype・`<html data-follow data-theme?>`（mode があるときだけ data-theme）・文字コード・土台のスタイル・橋・AI の中身（そのまま、最後）。
 * **示さない中身**：doctype・文字コード・橋・中身だけ（従来の文書に、橋のスクリプトを足しただけ：土台・`<html>` の属性なし）。mode は、使わない。
 * `<head>` は、閉じない（従来の「文字コードのあとに、すぐ中身」と同じ構文木：中身の `<html>`・`<head>`・`<body>`・`<style>` は、これまでどおり、解釈される）
 * `opts.page`：完全な HTML のページ（`pages[page].kind` が `html`）。橋の高さの上限が `PAGE_MAX_HEIGHT` になり、ページ用の橋（`PAGE_BRIDGE_SOURCE`）が、続けて入る（html-app の枠は、変えない）。
 * 橋は、**いつも中身より前**（AI の中身が、`</body>` のあとに別の `<script>` を置いても・`<base>`・CSP の `<meta>` を置いても、隔離は、応答の CSP ヘッダー〔`APP_CSP`〕が守る：文書の中のタグでは、緩められない）
 * `opts.deck`（`page` のときだけ。スライド表示：`?deck=1`）：`<html data-rk-deck>`・スライドの土台の CSS（`SLIDE_BASE_CSS`）：AI の中身より前・スライドの断片つきの橋（`pageBridgeSource(true)`）。**`deck` のない文書は、1 バイトも変わらない**
 */
export function frameDocument(
  content: string,
  mode: FrameMode | null,
  opts: { page?: boolean; deck?: boolean } = {},
): string {
  const page = opts.page === true;
  const deck = page && opts.deck === true;
  const bridge = `<script>${page ? PAGE_FRAME_BRIDGE : BRIDGE_SOURCE}</script>${page ? `\n<script>${deck ? DECK_BRIDGE_SOURCE : PAGE_BRIDGE_SOURCE}</script>` : ''}`;
  if (!followsTheme(content))
    return deck
      ? `<!doctype html>\n<html data-rk-deck>\n<meta charset="utf-8">\n<style>${SLIDE_BASE_CSS}</style>\n${bridge}\n${content}`
      : `<!doctype html>\n<meta charset="utf-8">\n${bridge}\n${content}`;
  return `<!doctype html>\n<html data-follow${deck ? ' data-rk-deck' : ''}${mode ? ` data-theme="${mode}"` : ''}>\n<meta charset="utf-8">\n<style>${BASE_STYLE}</style>\n${deck ? `<style>${SLIDE_BASE_CSS}</style>\n` : ''}${bridge}\n${content}`;
}
