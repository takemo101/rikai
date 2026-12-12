// 「PDF で保存」（F76）の、印刷用の使い捨ての枠：書き出した HTML（`exportPdf.ts`）を、**隔離した `iframe`** に入れ、その中から `window.print()` を呼ばせる（ブラウザの印刷の画面が開く：利用者が「PDF に保存」を選ぶ）。
// 親から `contentWindow.print()` は、呼べない（枠は、別オリジン）：枠の中の実行部（`server/appframe-print.ts`）が呼ぶ。**なぜ `srcdoc` でなく `/appframe/print` か**は、`shared/print-frame.ts` の先頭（画面の CSP が、`srcdoc` に引き継がれて、インラインのスクリプトが止まる）。
//
// 安全（N3）：
//   - `sandbox` は、**ちょうど `allow-scripts allow-modals`**（`PRINT_SANDBOX`）。`allow-same-origin` を付けない（オリジンのない文書：この画面の DOM・Cookie・合言葉・localStorage に触れない）・ポップアップ・移動・フォーム・ダウンロードを許さない。
//     `allow-modals` は、**この枠だけ**（Chrome は、これがないと、`sandbox` の枠の `print()` を無視する）。資料の JS が、`alert` などを呼べるようになる：枠の中の実行部が、ふつうの呼び出しを止め、**印刷が終わったら、すぐ、枠ごと片付ける**。
//   - 外への通信・外の読み込みは、枠の CSP（`PRINT_CSP`）と、書き出した HTML の `<meta>` の CSP が止める。
//   - 枠から来る知らせは、**`e.source`（この枠の窓）と形**（`parsePrintEvent`）を検査して受ける。枠の窓以外・形が違うものは、捨てる。渡すのは、書き出した HTML だけ（画面の秘密は、渡らない）。
//
// 片付け（作りっぱなしにしない）：`afterprint`（`print-end`）・やめる（`cancel`）・**10 秒たっても印刷の画面が出ない**（`print-begin` も `print-end` も来ない：ブラウザが `print()` を止めた・枠が読めない）・
// **`print()` が返ってから 60 秒**（`afterprint` を出さない環境の取りこぼし）。印刷の画面を開いている間（`print()` が返らない間）は、時間では片付けない：開いたままの印刷の画面を、壊さない。
// 同時に 1 つだけ（DOM の `iframe[data-rikai-print]` を見る：状態を、モジュールの変数に持たない）。
import { PRINT_SANDBOX } from '../../../shared/htmlapp-csp';
import {
  PRINT_BEGIN_MS,
  PRINT_FRAME_PATH,
  PRINT_KEEP_MS,
  parsePrintEvent,
  printDocMessage,
} from '../../../shared/print-frame';

/** 印刷の枠の印（同時に 1 つだけを確かめる・試験が見つける） */
const MARK = 'data-rikai-print';

/** 終わりかた：`done`＝印刷の画面が閉じた（`afterprint`）・`timeout`＝閉じた知らせが来ないまま、`print()` が返って 60 秒・`blocked`＝印刷の画面が出なかった・`cancelled`＝やめた */
export type PrintResult = 'done' | 'timeout' | 'blocked' | 'cancelled';

export interface PrintSession {
  /** 枠を片付けたあと、終わりかたで解決する（拒否はしない） */
  readonly done: Promise<PrintResult>;
  /** やめる：すぐ、枠を片付ける（何度呼んでもよい） */
  cancel(): void;
}

export interface PrintHooks {
  /** 印刷の画面が出る（`beforeprint`）：1 回 */
  onBegin?: () => void;
}

/**
 * `html`（書き出した HTML）を、印刷用の枠に入れて、印刷させる。すでに、印刷の枠があれば、作らず、null。
 * 枠の中の実行部が、読み込みを終えて「受け口ができた」と言ってから、HTML を渡す（それまでは、何も渡さない）。
 */
export function openPrintFrame(html: string, hooks: PrintHooks = {}): PrintSession | null {
  if (document.querySelector(`iframe[${MARK}]`)) return null;
  const frame = document.createElement('iframe');
  frame.setAttribute(MARK, '');
  frame.setAttribute('sandbox', PRINT_SANDBOX);
  frame.setAttribute('allow', '');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('tabindex', '-1');
  frame.setAttribute('src', PRINT_FRAME_PATH);
  // 画面の外（スクリーンショット・スクロール・フォーカス・クリックに、現れない）。大きさは、スライドの設計の寸法（資料が、窓の大きさで測る処理を持っていても、印刷の見た目に近い）。
  // **`display:none`・`opacity:0`・1px にしない**：隠した枠の印刷は、ブラウザによって、空白になる・レイアウトが狂うことがある（一般に言われること：実際の印刷の画面は、自動で確かめられず、未確認）。画面の外に置くだけ（`aria-hidden`・`tabindex=-1` で、読み上げ・Tab からも外す）
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1920px;height:1080px;border:0;pointer-events:none';

  const { promise, resolve } = Promise.withResolvers<PrintResult>();
  let over = false;
  let sent = false;
  let begun = false;
  let startTimer: number | undefined;
  let keepTimer: number | undefined;

  const finish = (result: PrintResult): void => {
    if (over) return;
    over = true;
    window.clearTimeout(startTimer);
    window.clearTimeout(keepTimer);
    window.removeEventListener('message', onMessage);
    frame.remove();
    resolve(result);
  };

  function onMessage(e: MessageEvent): void {
    const win = frame.contentWindow;
    if (over || !win || e.source !== win) return;
    const type = parsePrintEvent(e.data);
    if (!type) return;
    if (type === 'print-ready') {
      if (sent) return;
      sent = true;
      win.postMessage(printDocMessage(html), '*'); // 枠のオリジンは null：送り先は `*`（渡すのは、枠が受け取る、書き出した HTML だけ）
    } else if (type === 'print-begin') {
      window.clearTimeout(startTimer);
      if (begun) return;
      begun = true;
      hooks.onBegin?.();
    } else if (type === 'print-end') {
      finish('done');
    } else if (!keepTimer) {
      keepTimer = window.setTimeout(() => finish('timeout'), PRINT_KEEP_MS); // `print-returned`
    }
  }

  window.addEventListener('message', onMessage);
  startTimer = window.setTimeout(() => finish('blocked'), PRINT_BEGIN_MS);
  document.body.append(frame);
  return { done: promise, cancel: () => finish('cancelled') };
}
