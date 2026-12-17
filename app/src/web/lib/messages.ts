// トーストの文言のうち、複数の場所で同じ意味で使うもの・書き出し（保存）の成功／中止／失敗の文言（1 か所に置いて、言い方をそろえる）。
// 文言の規則（トースト全体）：通常の知らせ＝「〜しました」「〜されました」（完了・変化）／エラー＝何が起きたか＋次にすること（「〜してください」）。です・ます体。文末に「。」は付けない（文の途中の「。」はよい）。
// エラーかどうかは、`toast(msg, true)` の第 2 引数（見た目と読み上げが変わる：`layout/Toast.tsx`）。
import { UNDO_WINDOW_MS } from '../../shared/undo';

/** 範囲が小さすぎる（本文の範囲選択・画像・図・個別表示のステージのどこでも同じ） */
export const RANGE_TOO_SMALL = '範囲が小さすぎます。ドラッグで、範囲を選んでください';
/** 個別表示のステージで、範囲の位置が測れない */
export const RANGE_UNMEASURABLE = '範囲が小さすぎるか、本文の枠の位置を測れません。もう一度、範囲を選んでください';
/** 範囲を選んだ位置に、範囲の基準にできる本文がない（本文の範囲選択・HTML のページの範囲選択のどちらでも同じ） */
export const REGION_NO_BASE = 'そこには本文がありません。本文の上で、範囲を選んでください';
/** 範囲を選べる本文が、そもそもない */
export const REGION_NO_TEXT = '範囲を選べる本文がありません';
/** クリップボードへ書けない */
export const COPY_FAILED = 'コピーできませんでした。文を選んで、コピーしてください';
/** 画像のアップロード中は、コメント・返信を追加できない */
export const UPLOADING_NOW = '画像のアップロード中です。終わってから、追加してください';

// 保存（書き出し）：Markdown・HTML・PowerPoint・PDF・フローの HTML（ボードの保存の文言は `doc/export/boardExportText.ts`）
/** 本文（Markdown・HTML のソース）を、ファイルとして保存できない（ブラウザが、ファイルを作れなかった）。`label`：押したボタンの名前（「Markdown を保存」・「HTML のソースを保存」：もう一度押すボタンを、案内する） */
export const saveFailed = (label: string): string => `保存できませんでした。もう一度、「${label}」を押してください`;
/** 本文が、まだ届いていない間、保存のボタンが押せない理由（`title`）。`failed`：取得に失敗している */
export const saveSourceWait = (failed: boolean): string =>
  failed ? '本文を取得できないため、保存できません' : '本文を読み込み中です';
/** HTML を、ファイルとして保存できない（作る途中の失敗・ブラウザがファイルを作れなかった） */
export const HTML_SAVE_FAILED = 'HTML を保存できませんでした。もう一度、「HTML を保存」を押してください';
/** 読み込めず、文字に置き換えたものの名前（`lost`：1 件以上）を、保存のトーストの末尾に付ける文 */
const lostNote = (lost: readonly string[]): string =>
  `読み込めなかったものは、文字に置き換えました：${lost.join('、')}`;
/** HTML を保存した（`size`：大きさの表示）。`lost`：読み込めず、文字に置き換えたものの名前（あれば、同じトーストで知らせる） */
export const htmlSaved = (size: string, lost: readonly string[]): string =>
  lost.length ? `HTML を保存しました（${size}）。${lostNote(lost)}` : `HTML を保存しました（${size}）`;
/**
 * フローの HTML を保存した（`size`：大きさの表示）。子ページ：`included` 件を入れた・`omitted` 件は、上限を超えて、入れなかった・`skipped` 件は、Markdown でないので、入れなかった。
 * `limits`：子ページの上限（ページ数・バイト数）。`lost`：読み込めず、文字に置き換えたもの（画像・実行できる枠）。入れなかったもの・置き換えたものがあれば、`warn`（注意のトースト：黙って切らない）
 */
export function flowHtmlSaved(
  size: string,
  docs: { included: number; omitted: number; skipped: number },
  lost: readonly string[],
  limits: { pages: number; bytes: number },
): { text: string; warn: boolean } {
  let text = `HTML を保存しました（${size}）`;
  if (docs.included) text += `。子ページ ${docs.included} 件を含めました`;
  if (docs.omitted)
    text += `。上限（${limits.pages} ページ・${limits.bytes / 1024 / 1024} MB）を超えた子ページ ${docs.omitted} 件は、含めていません`;
  if (docs.skipped) text += `。Markdown でない子ページ ${docs.skipped} 件は、含めていません`;
  if (lost.length) text += `。${lostNote(lost)}`;
  return { text, warn: docs.omitted > 0 || docs.skipped > 0 || lost.length > 0 };
}
/** フローの HTML を、ファイルとして保存できない（作る途中の失敗・ブラウザがファイルを作れなかった） */
export const FLOW_HTML_SAVE_FAILED = 'フローの HTML を保存できませんでした。もう一度、「HTML を保存」を押してください';
/** PowerPoint を、ファイルとして保存できない（作る途中の失敗・ブラウザがファイルを作れなかった） */
export const PPTX_SAVE_FAILED = 'PowerPoint を保存できませんでした。もう一度、「PowerPoint で保存」を押してください';
/** スライドの表示が、まだ・もう、ない（保存を始められない） */
export const PPTX_NOT_READY =
  'スライドの表示の準備ができていません。少し待って、もう一度、「PowerPoint で保存」を押してください';
/** PowerPoint を保存した（スライドの枚数・大きさの表示・編集できる文字の行数・発表者ノートの数〔0 なら省く〕） */
export const pptxSaved = (slides: number, size: string, lines: number, notes: number): string =>
  `PowerPoint を保存しました（${slides} 枚・${size}・文字 ${lines} 行を編集できます${notes ? `・発表者ノート ${notes} 枚` : ''}）`;
/** 利用者が、PowerPoint の保存を、やめた（エラーではない） */
export const PPTX_CANCELLED = 'PowerPoint の保存を、やめました';
/** PDF を、印刷の画面から保存できない（書き出しの組み立ての失敗） */
export const PDF_SAVE_FAILED = 'PDF の保存を始められませんでした。もう一度、「PDF で保存」を押してください';
/** 印刷の画面が出なかった（ブラウザが `print()` を止めた・枠を読み込めない。10 秒待っても、印刷の画面が始まらない） */
export const PDF_PRINT_BLOCKED =
  '印刷の画面を開けませんでした。ブラウザの印刷（Ctrl／⌘+P）を、書き出した HTML で、お使いください';
/** 印刷の画面を開いている間の札（送り先の案内つき） */
export const PDF_OPENED = '印刷の画面を開きました。送信先を「PDF に保存」にしてください';
/** 資料のスクリプトを取り除いて印刷する（印刷の枠は、資料の JS を動かさない）：取り除いたものが 1 つ以上あったときの、始めのトースト・札の追記 */
export const PDF_SCRIPTS_NOT_RUN =
  '資料のスクリプトは、印刷では動かしません。JavaScript で描いた部分は、PDF に出ないことがあります';
export const PDF_SCRIPTS_NOTE = '（資料のスクリプトは、動かしていません）';

/** 終了したトピックは、閲覧専用（F54）：上の帯の文言・コメントの入口を開こうとしたときのトースト（同じ文） */
export const READ_ONLY_REASON = 'このトピックはレビューを終了しています（閲覧専用・コメントできません）';
/** コメントは最新版にだけ付けられる：トースト（コメントを足そうとした操作）と、個別表示の入口の `reason`（言い回しが違う：どちらも、そのまま） */
export const COMMENT_LATEST_ONLY = 'コメントは最新版にだけ付けられます';
export const COMMENT_LATEST_ONLY_REASON = '最新版にだけ、コメントを付けられます';

/**
 * 未送信の発言を消した（F60）：トーストは、読み上げの窓口だけ（見た目は、削除した場所の「元に戻す」の帯が持つ）。消したものの呼び方は、発言の種類で決める。
 * `replacing`：まだ「元に戻す」の帯が出ているうちに、続けて消した（戻せるのは、最後の 1 件だけ：1 つ前のものは、戻せなくなったことを、知らせる）
 */
export const deletedMessage = (kind: 'comment' | 'followup', replacing = false): string =>
  `${kind === 'followup' ? '返信' : 'コメント'}を削除しました。${UNDO_WINDOW_MS / 1000} 秒のあいだ、削除した場所の「${UNDO_LABEL}」で戻せます${replacing ? `（${UNDO_REPLACED}）` : ''}`;
/** 「元に戻す」が成功した */
export const UNDO_DONE = '元に戻しました';

// 手動の付け直し（F70）
export const REANCHOR_DONE = '付け直しました';
export const REANCHOR_UNDONE = '付け直しを、元に戻しました';
export const REANCHOR_LATEST_ONLY = '付け直せるのは、最新版だけです';
export const REANCHOR_COMPOSER_OPEN = '入力中のコメントを、先に追加するか、閉じてください';
/** 「元に戻す」のボタンの文言 */
export const UNDO_LABEL = '元に戻す';
/** 削除した場所に出す帯の文言（F60）と、続けて削除したときの補足 */
export const UNDO_STRIP_TEXT = '削除しました';
export const UNDO_REPLACED = '1 つ前の削除は、戻せなくなりました';

// 最大表示（F74）の全画面（ブラウザの Fullscreen API）
export const FULLSCREEN_FAILED = '全画面にできませんでした';
export const FULLSCREEN_EXIT_FAILED = '全画面を終えられませんでした（Esc で終えられます）';

/**
 * サーバーが起動し直されて、この画面の合言葉が古くなった（サーバーが 403 を返す：F64）。古い画面は、新しい URL を同じブラウザで開くと（同じポートなら、Cookie が置き換わって）、書きかけの内容を残したまま、使えるようになる。
 * `ERROR`：操作が断られたときのトースト・取得の失敗の文言／`CHIP`：上のバーの札（短く）／`HINT`：札の title（やることを、順に）
 */
export const STALE_SERVER_ERROR =
  'サーバーが起動し直されたため、操作できません。rikai open の新しい URL をこのブラウザで開くと、書きかけの内容を残したまま続けられます';
export const STALE_SERVER_CHIP = 'サーバーが起動し直されました。新しい URL を開いてください';
export const STALE_SERVER_HINT =
  'rikai のサーバーが起動し直されたため、この画面の合言葉が古くなりました。`rikai open <トピック名>` を実行して（Claude Code には「rikai を開き直して」と頼んでください）、出力された新しい URL を、このブラウザで開いてください。この画面も、書きかけの内容を残したまま、使えるようになります';
/** サーバーに接続できない（止まっている）：上のバーの札の title */
export const OFFLINE_HINT =
  'rikai のサーバーが止まっているようです。`rikai open <トピック名>` を実行して（Claude Code には「rikai を開き直して」と頼んでください）、出力された URL を、このブラウザで開いてください。この画面も、つながり直します';

// ワンクリックのラベル（スライド：F73・ボードのフレーム：F78）
/** ラベルを押した：スライド・フレーム全体を指す、未送信のコメントを作った（「元に戻す」は、もう一度押す） */
export const labelAdded = (label: string): string =>
  `「${label}」をコメントに追加しました。まだ AI には送られません（もう一度押すと取り消せます）`;
/** 送信済みのラベル：押せない理由（`title`） */
export const LABEL_SENT = 'すでに AI に送っています（取り消せません）';
/** カードを押して、スライドを移せなかった（枠が応えない・読み込み中） */
export const SLIDE_GOTO_FAILED = 'スライドを切り替えられませんでした。もう一度、カードを押してください';
