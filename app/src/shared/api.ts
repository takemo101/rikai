// HTTP の POST /api/<操作> のリクエストの形（Zod）。型のための、ゆるい形だけ。
// 意味の検査（長さ・値の範囲・存在・状態）と、エラーの文言は、サーバーの actions・norm* が行う。
// 値の型は、実行時に受ける範囲（数の文字列など）に合わせて、ゆるくしてある。
// **この形に合わない本文も、サーバーは、捨てない**：受け取ったままの値を、操作へ流す（`server/app.ts` の `lenient`。Zod は、型付きの RPC〔`hc`〕の型のためだけ）。
import { z } from 'zod';

const topic = z.string();
const thread = z.string();
const msg = z.string();

export const attachBody = z.object({ topic, data: z.unknown() });
export const commentBody = z.object({
  topic,
  page: z.string(),
  version: z.union([z.number(), z.string()]),
  anchor: z.unknown().optional(),
  text: z.unknown().optional(),
  images: z.unknown().optional(),
  frameMeta: z.unknown().optional(),
});
export const replyBody = z.object({ topic, thread, text: z.unknown().optional(), images: z.unknown().optional() });
export const answerBody = z.object({ topic, thread, msg, answer: z.unknown().optional() });
export const editBody = z.object({ topic, thread, msg, text: z.unknown().optional() });
export const deleteBody = z.object({ topic, thread, msg });
/** 削除の取り消し：`delete` が返した `undo`（サーバーが覚えている、削除の記録の ID） */
export const restoreBody = z.object({ topic, undo: z.string() });
/** 手動の付け直し（F70）：`version` は、いま見ている版（最新版でなければ、断る）。`anchor` は、画面が、最新版の本文から作った位置（`normAnchor` が検査する） */
export const reanchorBody = z.object({
  topic,
  thread,
  version: z.union([z.number(), z.string()]),
  anchor: z.unknown(),
});
/** 付け直しを元に戻す（F70）：記録（`Thread.reanchor`）の `from` に戻す */
export const unreanchorBody = z.object({ topic, thread });
export const resolveBody = z.object({ topic, thread, resolved: z.unknown().optional() });
/** `boards`：ボードの、送る画像（F79。`{ page, frame, image, composite }[]`：`composite` は、`attach` が返した名前）。検査は `actions.submit` */
export const submitBody = z.object({ topic, note: z.unknown().optional(), boards: z.unknown().optional() });
/** 未送信のコメントの、書き込みの印を置き換える（F79）：`marks` は、印の配列（空なら、印を消す）。検査は `normMarks`（`actions.marks`） */
export const marksBody = z.object({ topic, thread, marks: z.unknown().optional() });
/** 動画ボードの、シーンの状態（F85）：望む状態の全体。`take`・`media` の検査は `actions.frameState` */
export const frameStateBody = z.object({
  topic,
  page: z.string(),
  version: z.union([z.number(), z.string()]),
  frame: z.string(),
  status: z.enum(['review', 'redo', 'adopted']),
  take: z.string().optional(),
  media: z.string().optional(),
});
export const endBody = z.object({ topic });
/** AI の進捗メッセージ（`rikai progress`）。`text` の検査は、`shared/progressMsg.ts` の `normProgress`（サーバーが、境界で行う） */
export const progressBody = z.object({ topic, text: z.unknown().optional() });
export const progressClearBody = z.object({ topic });

/** 操作名は、actions のキーと同じ */
export const apiBodies = {
  attach: attachBody,
  comment: commentBody,
  reply: replyBody,
  answer: answerBody,
  edit: editBody,
  delete: deleteBody,
  restore: restoreBody,
  reanchor: reanchorBody,
  unreanchor: unreanchorBody,
  resolve: resolveBody,
  submit: submitBody,
  marks: marksBody,
  frameState: frameStateBody,
  end: endBody,
  progress: progressBody,
  progressClear: progressClearBody,
} as const;

/** `GET /api/topic/<slug>` の問い合わせ：画面が前に受け取った rev（同じなら、`{ unchanged: true }` だけが返る） */
export const topicQuery = z.object({ since: z.string().optional() });

/**
 * `GET /api/events`（SSE）の `changed` の本体：「変わった」という通知だけ（データは送らない）。
 * `topics`：トピックの一覧が変わった（新しい・消えた・AI の進捗メッセージが出た・消えた）。`slug`・`rev`：そのトピックの rev が N になった（一覧の `pending`・`progress` なども変わりうる）。
 * 型だけ（画面は、Zod を、バンドルに入れない：`web/api/events.ts` が、手で確かめる）
 */
export type ChangedEvent = { topics: true } | { slug: string; rev: number };

export type AttachBody = z.infer<typeof attachBody>;
export type CommentBody = z.infer<typeof commentBody>;
export type ReplyBody = z.infer<typeof replyBody>;
export type AnswerBody = z.infer<typeof answerBody>;
export type EditBody = z.infer<typeof editBody>;
export type DeleteBody = z.infer<typeof deleteBody>;
export type RestoreBody = z.infer<typeof restoreBody>;
export type ReanchorBody = z.infer<typeof reanchorBody>;
export type UnreanchorBody = z.infer<typeof unreanchorBody>;
export type ResolveBody = z.infer<typeof resolveBody>;
export type SubmitBody = z.infer<typeof submitBody>;
export type MarksBody = z.infer<typeof marksBody>;
export type FrameStateBody = z.infer<typeof frameStateBody>;
export type EndBody = z.infer<typeof endBody>;
export type ProgressBody = z.infer<typeof progressBody>;
export type ProgressClearBody = z.infer<typeof progressClearBody>;
