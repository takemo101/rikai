// 「PDF で保存」（F76）の、印刷用の使い捨ての枠：書き出した HTML（`exportPdf.ts`）を、**隔離した `iframe`** に入れ、その中から `window.print()` を呼ばせる（ブラウザの印刷の画面が開く：利用者が「PDF に保存」を選ぶ）。
// 親から `contentWindow.print()` は、呼べない（枠は、別オリジン）：枠の中の実行部（`server/appframe-print.ts`）が呼ぶ。**なぜ `srcdoc` でなく `/appframe/print` か**は、`shared/print-frame.ts` の先頭（画面の CSP が、`srcdoc` に引き継がれて、インラインのスクリプトが止まる）。
//
// 安全（N3）：
//   - **枠の中で動く JS は、こちらの実行部だけ**：渡す HTML は、資料の `<script>`・`on*`・`javascript:`・枠などを、取り除いたもの（`printInert.ts`）。`allow-modals` を持つ枠で、資料の JS を動かさない（子 `iframe` の `alert`・知らせの偽造を、起こさせない）。以下は、多層防御。
//   - `sandbox` は、**ちょうど `allow-scripts allow-modals`**（`PRINT_SANDBOX`）。`allow-same-origin` を付けない（オリジンのない文書：この画面の DOM・Cookie・合言葉・localStorage に触れない）・ポップアップ・移動・フォーム・ダウンロードを許さない。
//     `allow-modals` は、**この枠だけ**（Chrome は、これがないと、`sandbox` の枠の `print()` を無視する）：枠の中の実行部が、`alert` などを止め、**印刷が終わったら、すぐ、枠ごと片付ける**。
//   - 外への通信・外の読み込みは、枠の CSP（`PRINT_CSP`）と、書き出した HTML の `<meta>` の CSP が止める。
//   - 枠から来る知らせは、**`e.source`（この枠の窓）と形**（`parsePrintEvent`）を検査して受ける。枠の窓以外・形が違うものは、捨てる。**各知らせは、1 回だけ効く**（見張りを、偽の知らせで延ばせない）。渡すのは、書き出した HTML だけ（画面の秘密は、渡らない）。
//
// 片付け（作りっぱなしにしない）。見張りは、**段ごと**（`shared/print-frame.ts` の時間）：作成 → `print-ready`（10 秒）→ `print-call`（60 秒：読み込みの重さを、誤報にしない）→ `print-begin`／`print-end`（10 秒：来なければ、ブラウザが `print()` を止めた：`blocked`）。
// `print-begin` のあとは、段の見張りを解き、**枠の寿命の上限**（10 分：開いている印刷の画面を壊さない長さ。上限は、偽の知らせでも、延びない）。そのほか：`afterprint`（`print-end`）・やめる（`cancel`）・
// **`print()` が返ってから 60 秒**（`afterprint` を出さない環境の取りこぼし）。作成から `print-begin` までの寿命の上限は 5 分。
// 同時に 1 つだけ（DOM の `iframe[data-rikai-print]` を見る：状態を、モジュールの変数に持たない）。
import { PRINT_SANDBOX } from '../../../shared/htmlapp-csp';
import {
  PRINT_BEGIN_MS,
  PRINT_FRAME_PATH,
  PRINT_KEEP_MS,
  PRINT_LIFE_MS,
  PRINT_LOAD_MS,
  PRINT_OPEN_MS,
  PRINT_READY_MS,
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
  /** すでに受けた知らせ（各知らせは、1 回だけ効く：偽の知らせで、見張りを延ばさせない） */
  const seen = new Set<string>();
  let stage: number | undefined; // 段の見張り
  let life: number | undefined; // 枠の寿命の上限
  let keep: number | undefined; // `print()` が返ってからの保険

  const finish = (result: PrintResult): void => {
    if (over) return;
    over = true;
    window.clearTimeout(stage);
    window.clearTimeout(life);
    window.clearTimeout(keep);
    window.removeEventListener('message', onMessage);
    frame.remove();
    resolve(result);
  };
  /** 段の見張りを、`ms` 後に切れるものに替える（切れたら `blocked`） */
  const watch = (ms: number): void => {
    window.clearTimeout(stage);
    stage = window.setTimeout(() => finish('blocked'), ms);
  };

  function onMessage(e: MessageEvent): void {
    const win = frame.contentWindow;
    if (over || !win || e.source !== win) return;
    const type = parsePrintEvent(e.data);
    if (!type || seen.has(type)) return;
    seen.add(type);
    if (type === 'print-ready') {
      win.postMessage(printDocMessage(html), '*'); // 枠のオリジンは null：送り先は `*`（渡すのは、枠が受け取る、書き出した HTML だけ）
      if (!seen.has('print-call')) watch(PRINT_LOAD_MS);
    } else if (type === 'print-call') {
      if (!seen.has('print-begin')) watch(PRINT_BEGIN_MS);
    } else if (type === 'print-begin') {
      window.clearTimeout(stage);
      window.clearTimeout(life);
      life = window.setTimeout(() => finish('timeout'), PRINT_OPEN_MS); // 開いている印刷の画面を壊さない長さ。2 回目の `print-begin` は、ここへ来ない（`seen`）：延びない
      hooks.onBegin?.();
    } else if (type === 'print-end') {
      finish('done');
    } else {
      keep = window.setTimeout(() => finish('timeout'), PRINT_KEEP_MS); // `print-returned`
    }
  }

  window.addEventListener('message', onMessage);
  watch(PRINT_READY_MS);
  life = window.setTimeout(() => finish('timeout'), PRINT_LIFE_MS);
  document.body.append(frame);
  return { done: promise, cancel: () => finish('cancelled') };
}
