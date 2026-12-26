// ボードの書き込み（F79）の、画面の言葉。**画面と書き出しが、両方出す文は `lib/boardText.ts`**：ここは、書き込み（道具の帯・印の入力カード・送る画像のプレビュー・送るダイアログ）だけの文。
// 用語：「フレーム」は、ボードのフレーム。「印」は、書き込みの印（F56 の「印を隠す」の印＝番号の丸とは別）。
import type { BoardMarkColor, BoardMarkWidth } from '../../../shared/types';
import type { DrawTool, LimitReason } from './tools';

export const DRAW_TEXT = {
  // 道具の帯
  toolbarLabel: '書き込みの道具',
  toolsLabel: '道具',
  colorsLabel: '色',
  widthsLabel: '太さ',
  tools: {
    select: { label: '選択', hint: '印・番号を押すと、右のコメントが開きます' },
    pen: { label: 'ペン', hint: 'ドラッグで描く（自由な線）' },
    arrow: { label: '矢印', hint: 'ドラッグで、始点から終点へ' },
    rect: { label: '四角', hint: 'ドラッグで囲む' },
    ellipse: { label: '丸', hint: 'ドラッグで囲む' },
    pin: { label: '付箋ピン', hint: '押した所に付箋を置く（文は必須）' },
    eraser: { label: '消しゴム', hint: 'なぞって消す（未送信の印だけ）' },
  } satisfies Record<DrawTool, { label: string; hint: string }>,
  colors: { red: '赤', blue: '青', green: '緑', black: '黒' } satisfies Record<BoardMarkColor, string>,
  widths: { 1: '細', 2: '中', 3: '太' } satisfies Record<BoardMarkWidth, string>,
  undo: '元に戻す',
  undoTitle: '元に戻す（コメントにする前の印）',
  redo: 'やり直す',
  clear: '未送信の印を全部消す',
  clearTitle: '全部消す（このフレームの、未送信の印だけ）',
  // 描けないとき
  cannotOlder: '過去の画像の上には、書けません。最新の画像を選んでください',
  cannotRead: 'このトピックは終了しています（書き込みはできません）',
  cannotLatest: '最新の版でないため、書き込めません',
  otherComa: (coma: number): string =>
    `書きかけの印が、コマ ${coma} にあります。そのコメントを追加するか、やめてから、描いてください`,
  // 上限
  limit: (r: LimitReason): string =>
    r === 'perComment'
      ? '1 つのコメントに付けられる印は 12 個までです。いまのコメントを追加してから、続けてください'
      : r === 'points'
        ? '1 つのコメントの印が、大きくなりすぎました（点の合計 256 まで）。いまのコメントを追加してから、続けてください'
        : 'このフレームの、この画像（動画はこのコマ）への印は、60 個までです',
  // 消しゴム
  eraseSent: '送信済みの印は、消せません（履歴として残ります）',
  erased: (n: number): string => `未送信の印を ${n} 個消しました`,
  eraseNone: '消せる印（未送信）はありません',
  // 印の入力カード
  composerLabel: '印へのコメント',
  composerHead: (n: number, kinds: string): string => `フレーム ${n} ・ ${kinds}に付けるコメント`,
  commentPlaceholder: 'この印について、気になること（なくても、印だけを追加できます）',
  pinLabel: (i: number): string => `付箋 ${i} の文（必須）`,
  pinPlaceholder: '付箋に書く文（80 字まで）',
  merge: (no: number): string => `前の ${no} にまとめる`,
  mergeTitle: (no: number): string => `この印を、前のコメント ${no} にまとめます（まだ AI には送られません）`,
  markOnly: '印だけ',
  markOnlyTitle: '本文なしで、印だけを追加します（まだ AI には送られません）',
  submit: 'コメントする',
  cancel: 'やめる',
  composerKeys: 'Esc で取り消し ・ ⌘／Ctrl + Enter で、コメントする',
  composerNote: '追加しても、まだ AI には送られません（「AI に送る」で送ります）',
  merged: (no: number): string => `前のコメント ${no} に、印をまとめました`,
  // 送る画像のプレビュー（右のパネル）
  previewHead: '送る画像のプレビュー',
  previewNone: '送る画像：未送信の印は、ありません',
  previewOrig: '元の画像は、変わりません。',
  previewNote: 'AI には、この画像（印と番号を重ねた PNG）と、右のコメントの文が届きます。元の画像は、変わりません。',
  previewAlt: (n: number, title: string): string => `フレーム ${n}「${title}」に、未送信の印を重ねた、送る画像`,
  previewStillNote: 'AI には、このコマの静止画と、右のコメントの文が届きます。元の動画は、変わりません。',
  previewFrameAlt: (n: number, title: string, coma: number): string =>
    `フレーム ${n}「${title}」のコマ ${coma} の、送る画像`,
  previewBusy: '送る画像を作っています…',
  previewFail: '送る画像を作れませんでした',
  stateUnsent: '未送信',
  // 送るダイアログ
  frameHead: (n: number | null, title: string): string => (n ? `フレーム ${n}「${title}」` : `フレーム「${title}」`),
  sendsImage: '印を重ねた画像（PNG）を 1 枚、いっしょに送ります',
  noImage: '画像は送りません（印がないため）',
  sendsFrame: (coma: number): string => `コマ ${coma} に印を重ねた画像（PNG）を 1 枚、いっしょに送ります`,
  sendsStill: (coma: number): string => `コマ ${coma} の静止画（PNG）を 1 枚、いっしょに送ります`,
  tooMany: (max: number): string => `送る画像が ${max} 枚を超えています。コメントを減らすか、分けて送ってください`,
  imageBusy: '送る画像を作っています…',
  imageFail: (why: string): string => `送る画像を作れませんでした：${why}`,
  skipImage: 'この画像なしで送る',
  skipImageOn: '画像なしで送ります（印の位置は、コメントのデータで、AI に届きます）',
  zoomImage: '送る画像を大きく見る',
  marksCount: (n: number): string => `印 ${n} つ`,
  onlyMarks: '（印だけ）',
  aiAnswer: 'AI の質問への答え',
  elementsOnly: '（コメントなし）',
  sendBlocked: '画像を作れないフレームがあります。「この画像なしで送る」を選ぶか、印を直してください',
  // 失敗の理由
  errLoad: (name: string): string => `画像を読み込めません（assets/${name}）`,
  errHuge: (name: string): string => `画像が大きすぎて合成できません（assets/${name}）`,
  errFrame: (name: string, coma: number): string => `動画のコマ ${coma} を取り出せません（assets/${name}）`,
  errCanvas: 'このブラウザでは、画像を合成できません（canvas が使えません）',
  errPng: '合成した画像を、PNG にできませんでした',
  errBig: '合成した画像が大きすぎます（5MB を超えます）',
} as const;
