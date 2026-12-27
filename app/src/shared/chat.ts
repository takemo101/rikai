// 画面のエージェントとのチャット（F93）：サーバーが返し、画面が読む。**型と定数だけ**（画面のバンドルに Zod を入れない）。
// 会話は、資料ごと（コメントへの返信と同じ会話）と、プロジェクト全体の 1 本。
// 人の文（`user` の `text`）は人の文字、引用は資料の文字、AI の答えは非信頼の文字。

/** 全体の会話の鍵（トピック名に使えない文字） */
export const CHAT_PROJECT = '*';
export const CHAT_TEXT_MAX = 10_000;
export const CHAT_QUOTE_MAX = 2_000;

export interface ChatUserMessage {
  role: 'user';
  id: string;
  at: string;
  text: string;
  /** 本文で選んで聞いた文 */
  quote: string | null;
}

/** wait・work は、いまの列と仕事から決まる。interrupted は、答えの出る前にサーバーが終わったもの */
export type ChatState = 'wait' | 'work' | 'done' | 'stopped' | 'failed' | 'interrupted';

export interface ChatAiMessage {
  role: 'ai';
  id: string;
  at: string;
  state: ChatState;
  /** done の答え（work の間の途中の文は、`AgentView.log` から） */
  text: string;
  error: { text: string; command: string | null } | null;
  /** この答えの仕事で進めた（作った）ページの、新しい版 */
  updated: { page: string; version: number }[];
  /** 前の答えと会話が違う（AI は、前のやり取りを覚えていない） */
  reset: boolean;
}

export type ChatMessage = ChatUserMessage | ChatAiMessage;

export interface ChatView {
  messages: ChatMessage[];
  /** 「新しい会話」を元に戻せる */
  restorable: boolean;
}
