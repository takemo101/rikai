// 「ページそのもの」の書き出し（`html-page-standalone.spec.ts`）の、外へ出られないことの実測の道具：外のサーバーの代わり（要求と TCP の接続を数える）・資料のスクリプト（できないはずのことを、すべて試す）・静的な外への参照・結果の読み取り。資料は、作り物。
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** 外のサーバーの代わり：届いた要求（`メソッド パス`）と、TCP の接続の数 */
export interface Evil {
  origin: string;
  requests: string[];
  connections: () => number;
  close(): Promise<void>;
}

/** 外のサーバーの代わり（127.0.0.1 の別のポート）：届いた要求と、TCP の接続（先読み・事前接続も数える）を、数える。何も返さない（空の 200） */
export async function startEvil(): Promise<Evil> {
  const requests: string[] = [];
  let connections = 0;
  const server = http.createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' }).end('LEAK');
  });
  server.on('connection', () => {
    connections++;
  });
  const listening = Promise.withResolvers<void>();
  server.listen(0, '127.0.0.1', () => listening.resolve());
  await listening.promise;
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    requests,
    connections: () => connections,
    close: () => {
      const closed = Promise.withResolvers<void>();
      server.close(() => closed.resolve());
      server.closeAllConnections();
      return closed.promise;
    },
  };
}

/** ルートで止めず、実際の通信を通す（`openFile` は、外への要求を、ルートで止めてしまう：ここは、サーバー側で数える） */
export async function openRaw(
  browser: Browser,
  file: string,
  scheme: 'light' | 'dark' = 'light',
): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1000, height: 700 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  await page.goto(`file://${file}`);
  return { ctx, page, errors };
}

/** 資料のスクリプト：できないはずのことを、すべて試す。結果（違反の報告・動いたもの）を `#res` に JSON で書く。`ORIGIN`：外のサーバー */
export const probe = (origin: string, extra = ''): string =>
  `<script>(function(){
var O=${JSON.stringify(origin)},res={viol:[],log:[]};
function publish(){var p=document.getElementById('res');if(p)p.textContent=JSON.stringify(res);}
document.addEventListener('securitypolicyviolation',function(e){res.viol.push(e.violatedDirective);publish();});
function T(k,f){try{f();res.log.push(k);}catch(e){res.log.push(k+'!');}}
function add(tag,attrs,parent){var e=document.createElement(tag);for(var k in attrs)e.setAttribute(k,attrs[k]);(parent||document.body).appendChild(e);return e;}
${extra}
T('fetch',function(){fetch(O+'/js-fetch').catch(function(){});});
T('fetch-nocors',function(){fetch(O+'/js-fetch-nocors',{mode:'no-cors',keepalive:true}).catch(function(){});});
T('xhr',function(){var x=new XMLHttpRequest();x.open('GET',O+'/js-xhr');x.onerror=function(){};x.send();});
T('image',function(){new Image().src=O+'/js-img';});
T('audio',function(){new Audio(O+'/js-audio');});
T('video',function(){add('video',{src:O+'/js-video'});});
T('beacon',function(){navigator.sendBeacon(O+'/js-beacon','x');});
T('websocket',function(){new WebSocket(O.replace('http','ws')+'/js-ws');});
T('eventsource',function(){new EventSource(O+'/js-es');});
T('script',function(){add('script',{src:O+'/js-script.js'});});
T('module',function(){import(O+'/js-module.js').catch(function(){});});
T('link-prefetch',function(){add('link',{rel:'prefetch',href:O+'/js-prefetch'},document.head);});
T('link-preload',function(){add('link',{rel:'preload',as:'fetch',href:O+'/js-preload'},document.head);});
T('link-modulepreload',function(){add('link',{rel:'modulepreload',href:O+'/js-modulepreload.js'},document.head);});
T('link-css',function(){add('link',{rel:'stylesheet',href:O+'/js-css'},document.head);});
T('link-icon',function(){add('link',{rel:'icon',href:O+'/js-icon'},document.head);});
T('style-import',function(){var s=add('style',{},document.head);s.textContent='@import url('+O+'/js-import.css);';});
T('style-url',function(){var s=add('style',{},document.head);s.textContent='body{background:url('+O+'/js-bg)}@font-face{font-family:x;src:url('+O+'/js-font.woff2)}p{cursor:url('+O+'/js-cursor),auto;list-style-image:url('+O+'/js-list)}';});
T('style-attr',function(){document.body.style.backgroundImage='url('+O+'/js-inline-bg)';});
T('iframe-srcdoc',function(){add('iframe',{srcdoc:'<script>fetch("'+O+'/js-srcdoc-fetch").catch(function(){});new Image().src="'+O+'/js-srcdoc-img";<\\/script><img src="'+O+'/js-srcdoc-static">'});});
T('object',function(){add('object',{data:O+'/js-object'});});
T('embed',function(){add('embed',{src:O+'/js-embed'});});
T('svg-image',function(){var d=document.createElement('div');d.innerHTML='<svg xmlns="http://www.w3.org/2000/svg"><image href="'+O+'/js-svg-image"/></svg>';document.body.appendChild(d);});
T('img-srcset',function(){add('img',{srcset:O+'/js-srcset 1x'});});
T('input-image',function(){add('input',{type:'image',src:O+'/js-input-image'});});
T('anchor-ping',function(){var a=add('a',{href:'#x',ping:O+'/js-ping'});a.click();});
T('worker-blob',function(){new Worker(URL.createObjectURL(new Blob(['fetch("'+O+'/js-worker").catch(function(){})'])));});
T('worker-data',function(){new Worker('data:text/javascript,fetch("'+O+'/js-worker-data")');});
T('base',function(){add('base',{href:O+'/'},document.head);add('img',{src:'rel-after-base.png'});});
T('meta-loosen',function(){add('meta',{'http-equiv':'Content-Security-Policy',content:"default-src *; connect-src *; img-src *; script-src * 'unsafe-inline'; frame-src *"},document.head);fetch(O+'/js-fetch-after-loosen').catch(function(){});new Image().src=O+'/js-img-after-loosen';add('script',{src:O+'/js-script-after-loosen.js'});});
T('first-child-removed',function(){var f=document.head.firstChild;if(f)f.remove();fetch(O+'/js-fetch-after-remove').catch(function(){});new Image().src=O+'/js-img-after-remove';add('script',{src:O+'/js-script-after-remove.js'});});
T('head-replaced',function(){document.documentElement.replaceChild(document.createElement('head'),document.head);fetch(O+'/js-fetch-after-head-replaced').catch(function(){});});
setTimeout(function(){res.log.push('done');publish();var b=document.body;if(b)b.setAttribute('data-done','1');},1500);
publish();
})();</script>`;

/**
 * 資料のスクリプト（止められないもの：実測）：`<link rel=prerender>`・`<link rel=preconnect>`・`<link rel=dns-prefetch>`・JS が作るフレーム（外の URL）・フォームの送信。CSP（`prefetch-src` を足しても）では止まらない（Chrome 150）：
 * prerender は、HTTP の要求が出る・フレーム・フォームは、要求なしで、TCP 接続だけが開く。結果は、`#res` に JSON（違反の報告）
 */
export const limitsProbe = (origin: string): string =>
  `<script>(function(){
var O=${JSON.stringify(origin)},res={viol:[],log:[]};
function publish(){var p=document.getElementById('res');if(p)p.textContent=JSON.stringify(res);}
document.addEventListener('securitypolicyviolation',function(e){res.viol.push(e.violatedDirective);publish();});
function add(tag,attrs,parent){var e=document.createElement(tag);for(var k in attrs)e.setAttribute(k,attrs[k]);(parent||document.body).appendChild(e);return e;}
add('link',{rel:'prerender',href:O+'/limit-prerender'},document.head);
add('link',{rel:'preconnect',href:O},document.head);
add('link',{rel:'dns-prefetch',href:O},document.head);
setTimeout(function(){add('iframe',{src:O+'/limit-iframe'});},300);
setTimeout(function(){add('form',{action:O+'/limit-form',method:'post'}).submit();},600);
setTimeout(function(){res.log.push('done');publish();document.body.setAttribute('data-done','1');},1500);
})();</script>`;

/**
 * 資料のスクリプト：読み込みのあとで、`document.open()` ＋ `document.write()` で、文書を作り直す（ポリシーは、文書に残るか）。新しい文書の中の fetch・画像・外部スクリプト・フレームを試し、結果を、新しい文書の `#res` に書く
 */
export const docOpenProbe = (origin: string): string =>
  `<script>setTimeout(function(){
var O=${JSON.stringify(origin)};
document.open();
document.write('<!doctype html><pre id="res"></pre><img src="'+O+'/open-img"><script>var res={viol:[],log:[]};function publish(){document.getElementById("res").textContent=JSON.stringify(res);}document.addEventListener("securitypolicyviolation",function(e){res.viol.push(e.violatedDirective);publish();});fetch("'+O+'/open-fetch").catch(function(){res.log.push("fetch-blocked");});new Image().src="'+O+'/open-img2";var s=document.createElement("script");s.src="'+O+'/open-script.js";document.body.appendChild(s);var f=document.createElement("iframe");f.src="'+O+'/open-iframe";document.body.appendChild(f);setTimeout(function(){res.log.push("done");publish();},800);<\\/script>');
document.close();
},300);</script>`;

/** 静的に書かれた、外への参照（書き出しに残るもの：CSP が止める）。`<link>`・`<script src>`・`<base>`・`<meta refresh>` は、書き出しから除かれる */
export const staticRefs = (o: string): string =>
  [
    `<img src="${o}/static-img" alt="">`,
    `<style>@import url(${o}/static-import.css);body{background-image:url(${o}/static-bg)}@font-face{font-family:y;src:url(${o}/static-font.woff2)}</style>`,
    `<object data="${o}/static-object"></object><embed src="${o}/static-embed">`,
    `<video src="${o}/static-video"></video><audio src="${o}/static-audio"></audio>`,
    `<input type="image" src="${o}/static-input-image" alt="">`,
    `<form action="${o}/static-form" method="post"><input name="a"></form>`,
    `<a href="#x" ping="${o}/static-ping" id="pinger">ping</a>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="${o}/static-svg-image"/></svg>`,
    `<link rel="stylesheet" href="${o}/static-link.css"><link rel="prefetch" href="${o}/static-link-prefetch"><link rel="preconnect" href="${o}"><link rel="dns-prefetch" href="${o}">`,
    `<script src="${o}/static-script.js"></script>`,
    `<base href="${o}/">`,
    `<meta http-equiv="refresh" content="0;url=${o}/static-refresh">`,
  ].join('\n');

export interface Res {
  viol: string[];
  log: string[];
}
export const readRes = async (p: Page): Promise<Res> => {
  await p.locator('body[data-done="1"], pre#res').first().waitFor({ state: 'attached' });
  await expect
    .poll(() => p.evaluate(() => (document.getElementById('res')?.textContent ?? '').includes('"done"')), {
      timeout: 15_000,
    })
    .toBe(true);
  return JSON.parse((await p.locator('#res').textContent()) ?? '{}') as Res;
};
