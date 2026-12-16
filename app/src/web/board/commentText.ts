// ボードのコメント（F78・BD2）の、画面の言葉。**画面と書き出し（BD4）が、両方出す文は `lib/boardText.ts`**：ここは、コメントの画面（右のパネル・フレームの札・画像の上の丸）だけの文。
// 用語：「フレーム」は、ボードのフレーム。「印」は、書き込みの印（F56 の「印を隠す」の印＝番号の丸とは別：docs は、書き分ける）。画像の版は「v2」（ページの版は「版」）。
import type { BoardMarkKind } from '../../shared/types';
import type { Tone } from './boardThreads';

export const COMMENT_TEXT = {
  // 右のパネル
  scopeLabel: 'コメントの範囲',
  scopeFrame: 'このフレーム',
  scopeFrameTitle: '選んでいるフレームのコメントだけ',
  scopeAll: 'すべて',
  scopeAllHint: 'すべてのフレームのコメント',
  // ワンクリックのラベル・全体へのコメント
  labelsLegend: 'このフレームは？（ワンクリックのラベル）',
  labelsLabel: (n: number): string => `フレーム ${n} への、ワンクリックのコメント`,
  frameComment: 'このフレーム全体にコメント',
  frameCommentTitle: 'このフレーム全体への、コメントを書きます（印を付けるコメントは、書き込みから）',
  labelSent: 'すでに AI に送っています（取り消せません）',
  labelAdded: (label: string): string =>
    `「${label}」をコメントに追加しました。まだ AI には送られません（もう一度押すと取り消せます）`,
  // 空の状態
  emptyHint: 'フレームを選んで、「このフレーム全体にコメント」を押してください。',
  emptyHintLabel: '上のボタンで、このフレームへの一言（わかった・わからない）を、1 クリックで残せます。',
  emptyFrame: 'このフレームには、コメントがありません。',
  emptyFrameMore: '「すべて」で、ほかのフレームのコメントを見られます。',
  // カード
  whole: 'フレーム全体',
  ask: 'AI の質問',
  // 版の追従
  olderChip: (rev: number | null): string => (rev ? `${revLabel(rev)} への印` : '前の画像への印'),
  olderChipTitle: '画像が新しくなりました。このコメントは、前の画像に付けたものです',
  movedChip: 'フレームが変わりました',
  orphanChip: 'フレームが見つかりません',
  reviewChip: '要確認',
  confusedTag: 'わからない',
  commentBtn: 'コメント',
  commentBtnTitle: 'このフレーム全体への、コメントを書きます',
  // 札（グリッドのカード・左の一覧）
  badgeTone: {
    unsent: '未送信',
    sent: '送信済み',
    done: '解決済み',
  } satisfies Record<Tone, string>,
} as const;

/** 画像の版の札：「v2」 */
export const revLabel = (rev: number): string => `v${rev}`;

/** カードの「印の種類」の行：「四角」「ペン・矢印」 */
export const kindsText = (kinds: readonly BoardMarkKind[], names: Readonly<Record<BoardMarkKind, string>>): string => {
  const seen: string[] = [];
  for (const k of kinds) {
    const n = names[k];
    if (!seen.includes(n)) seen.push(n);
  }
  return seen.join('・');
};

/** フレームの札の読み上げ：「コメント 3 件（未送信 1 件・AI の質問あり）」。色だけにしない */
export function badgeLabel(m: { open: number; unsent: number; done: number; ask: boolean; confused: boolean }): string {
  const parts: string[] = [];
  if (m.open > 0) parts.push(`未解決のコメント ${m.open} 件`);
  if (m.unsent > 0) parts.push(`うち未送信 ${m.unsent} 件`);
  if (m.done > 0) parts.push(`解決済み ${m.done} 件`);
  if (m.ask) parts.push('AI の質問あり');
  if (m.confused) parts.push('「わからない」あり');
  return parts.join('・');
}

/** 状態の札の文：未送信・送信済み・解決済み（色だけにしない） */
export const toneText = (t: Tone): string => COMMENT_TEXT.badgeTone[t];

/** 画像の上の番号の丸の読み上げ：「コメント 1・四角・未送信」「AI の質問・付箋ピン」 */
export function noLabel(no: number | null, kinds: string, tone: Tone): string {
  return `${no === null ? 'AI のコメント' : `コメント ${no}`}${kinds ? `・${kinds}` : ''}・${toneText(tone)}`;
}
