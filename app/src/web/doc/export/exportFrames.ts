// HTML の書き出し：実行できる枠（html-app）。**隔離した枠のまま入れる**：`<iframe sandbox="allow-scripts">`（`allow-same-origin` を付けない：オリジンのない文書になり、書き出した文書の DOM・Cookie に触れない。
// ポップアップ・上の画面の移動・フォーム・ダウンロードも、できない）＋ `srcdoc`。中身は、画面の枠と同じ：サーバーが、資料から取り出して配る文書（`/appframe/…`。SPEC F28。橋・土台のスタイル・AI の中身）。
// 橋のスクリプトは、枠の文書の中にあるので、`rikai.*` は、枠の中で定義されたまま（書き出した文書には、受け取る側がないので、何も起きない：呼んでも、エラーにならない）。
// **外へ通信できない状態を保つ**：サーバーは、枠の文書の CSP（`default-src 'none'`・`connect-src 'none'` …）を、HTTP ヘッダで付ける。`srcdoc` の文書には、ヘッダがないので、同じ CSP を、`<meta http-equiv>` で、先頭に入れる
// （`sandbox`・`frame-ancestors` は、`<meta>` では効かない：除く。`sandbox` は、`<iframe>` の属性が持つ）。ヘッダの CSP は、サーバーの値を、そのまま使う（ここに、二重に書かない）。読めない・通信を止めていないときは、入れない（隔離を保てない）。
// 書き出した文書（ホスト）には、CSP の `<meta>` も入れる（`HOST_CSP`：通信・画像・フォント・フレームを、`data:`・`about:` だけにする）。`srcdoc` の枠は、親の CSP も受け継ぐので、`script-src`・`default-src` は、親に書かない（書くと、枠の中のスクリプトが止まる）。
// 実際の Chrome で、この構成（親：HOST_CSP・枠：`<meta>` の CSP＋`sandbox="allow-scripts"`）を試した：枠のスクリプトは動き、`fetch`・XHR・画像・`window.parent.document`・`top.location`・`window.open` は、外へ出られない。
import { MAX_HEIGHT, parseResize } from '../../../shared/htmlapp-resize';
import { appName } from '../../htmlapp/appName';
import { h } from '../../lib/dom';

/** 書き出した文書（ホスト）の CSP。スクリプトの指定（`script-src`・`default-src`）は、書かない：`srcdoc` の枠が、受け継いで、止まる */
export const HOST_CSP =
  "base-uri 'none'; object-src 'none'; form-action 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; frame-src about:";

/** `<meta>` の CSP では効かない指示（`sandbox`・`frame-ancestors`・報告先）を除く */
const META_INEFFECTIVE = /^(?:sandbox|frame-ancestors|report-uri|report-to)\b/i;

/**
 * 枠の応答の CSP（HTTP ヘッダ）から、`<meta>` で効く指示だけを取る。通信を止めていない（`connect-src 'none'` がない）CSP は、拒む（隔離を保てない）
 */
export function metaCsp(header: string): string {
  const directives = header
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d && !META_INEFFECTIVE.test(d));
  if (!directives.some((d) => /^connect-src\s+'none'$/i.test(d)))
    throw new Error('枠の CSP が、通信を止める設定ではありません');
  return directives.join('; ');
}

const CHARSET = '<meta charset="utf-8">';
const escAttr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** 枠の文書（`/appframe/…` の本文）の先頭に、CSP の `<meta>` を入れる（文字コードの直後：中身〔橋・AI のスクリプト〕より前） */
export function frameSrcdoc(doc: string, csp: string): string {
  const i = doc.indexOf(CHARSET);
  if (i < 0) throw new Error('枠の文書の形が、想定と違います');
  const at = i + CHARSET.length;
  return `${doc.slice(0, at)}\n<meta http-equiv="Content-Security-Policy" content="${escAttr(csp)}">${doc.slice(at)}`;
}

/** 枠の文書を、サーバーから取る（同じオリジンの `/appframe/…`。画面の枠が読むものと同じ）。`srcdoc` にする文字列を返す。読めなければ投げる */
export async function fetchFrameDoc(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`枠の中身を読めません（${r.status}）`);
  const csp = r.headers.get('Content-Security-Policy');
  if (!csp) throw new Error('枠の CSP を読めません');
  return frameSrcdoc(await r.text(), metaCsp(csp));
}

/** 自動の高さの枠の、高さを測る間、最後の知らせから待つ時間（枠は、250ms に 1 回まで、知らせる）・測る時間の上限 */
const QUIET_MS = 600;
const MEASURE_MAX_MS = 4000;
/** 測れなかった（知らせが来ない）ときの高さ（px。画面の枠の、最初の高さと同じ。中は、枠の中でスクロールする） */
export const FALLBACK_HEIGHT = 200;

/**
 * 自動の高さの枠の高さを、測る：画面の枠と同じ形（`src`＝`/appframe/…`・`sandbox="allow-scripts"`）の枠を、見えない状態で、`width` の幅で置き、枠が知らせる高さ（橋の `resize`）を待つ。
 * 画面の枠は、遅延読み込みで、スクロールするまで読まれない・選んだ幅に左右される：書き出す幅（本文の幅）で、測り直す。知らせが来なければ、null。
 * `srcdoc` ではなく `src`：画面の CSP が、`script-src 'self'` で、`srcdoc` の中のスクリプトを止めるため
 * `maxHeight`：知らせを受ける高さの上限（既定は html-app の枠の上限。完全な HTML のページは、`PAGE_MAX_HEIGHT`）。**待つのは、最後の知らせから `QUIET_MS`・全体で `MEASURE_MAX_MS` まで**：巨大・遅い・止まった資料でも、この時間で必ず終わる（知らせが 1 つもなければ null：呼ぶ側が、代わりの高さを使う）
 */
export function measureFrameHeight(url: string, width: number, maxHeight: number = MAX_HEIGHT): Promise<number | null> {
  const iframe = h('iframe', {
    sandbox: 'allow-scripts',
    referrerpolicy: 'no-referrer',
    allow: '',
    src: url,
    'aria-hidden': 'true',
    tabindex: '-1',
    inert: true,
  });
  iframe.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${FALLBACK_HEIGHT}px;border:0;opacity:0;pointer-events:none;z-index:-1`;
  const { promise, resolve } = Promise.withResolvers<number | null>();
  let height: number | null = null;
  let quiet = 0;
  const finish = (): void => {
    clearTimeout(quiet);
    clearTimeout(max);
    removeEventListener('message', onMessage);
    iframe.remove();
    resolve(height);
  };
  const onMessage = (e: MessageEvent): void => {
    if (e.source !== iframe.contentWindow) return; // ほかの窓のメッセージは、受けない
    const next = parseResize(e.data, maxHeight);
    if (next === null) return;
    height = next;
    clearTimeout(quiet);
    quiet = window.setTimeout(finish, QUIET_MS);
  };
  const max = window.setTimeout(finish, MEASURE_MAX_MS);
  addEventListener('message', onMessage);
  document.body.append(iframe);
  return promise;
}

/** 書き出す枠の置き場（画面と同じ入れ物：`.appview` > `.appscale` > iframe。CSS は、画面の規則が、そのまま効く）。`follows`：画面の配色への対応を示す枠は、OS の設定・書き出した文書のボタンに従う・示さない従来の枠は、常にライト。`auto`：自動の高さ（`height` は、測った初期値） */
export function frameBlock(
  n: number,
  srcdoc: string,
  height: number,
  follows: boolean,
  auto: boolean,
  title: string = appName(n),
): HTMLElement {
  const iframe = h('iframe', {
    class: 'appframe',
    title,
    sandbox: 'allow-scripts',
    referrerpolicy: 'no-referrer',
    allow: '',
    height: String(height),
    'data-mode': follows ? null : 'light',
    'data-auto': auto ? true : null, // 自動の高さ：ホストのスクリプトが、枠の知らせで、高さを変える（固定の高さの枠は、変えない）
  });
  iframe.setAttribute('srcdoc', srcdoc);
  return h('div', { class: 'appview' }, h('div', { class: 'appscale' }, iframe));
}
