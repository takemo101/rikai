// スライス H：右の欄のタブ（コメント・AI に聞く：F93）と、チャットの対象・入力欄の下書き・引用。どれも保存しない。
// 会話そのものは、サーバーの状態（`api/chat.ts`）。下書き・引用の鍵は、トピック名（全体は `CHAT_PROJECT`）。
import type { StateCreator } from 'zustand';
import type { UiStore } from '../createUi';

export type PanelTab = 'comments' | 'chat';
export type ChatScope = 'doc' | 'all';

export interface ChatUiState {
  panelTab: PanelTab;
  chatScope: ChatScope;
  chatDrafts: Record<string, string>;
  chatQuotes: Record<string, string>;
  /** 入力欄へ、フォーカスを移してほしい（入力欄が受け取ったら、false） */
  chatFocus: boolean;
}

export interface ChatUiActions {
  setPanelTab: (tab: PanelTab) => void;
  setChatScope: (scope: ChatScope) => void;
  setChatDraft: (key: string, text: string) => void;
  /** 空文字で外す */
  setChatQuote: (key: string, quote: string) => void;
  /** 本文で選んだ文について聞く：「AI に聞く・この資料」を開き、引用を入れて、入力欄へ */
  askAbout: (slug: string, quote: string) => void;
  takeChatFocus: () => void;
}

export type ChatUiSlice = ChatUiState & ChatUiActions;

export function initialChatUi(): ChatUiState {
  return { panelTab: 'comments', chatScope: 'doc', chatDrafts: {}, chatQuotes: {}, chatFocus: false };
}

/** コメントの操作で「コメント」タブへ戻す（次の状態だけを返す。ほかのスライスの操作が、自分の 1 回の `set` に合成する） */
export const commentsTab = (): Pick<ChatUiState, 'panelTab'> => ({ panelTab: 'comments' });

export const createChatSlice: StateCreator<UiStore, [], [], ChatUiSlice> = (set) => ({
  ...initialChatUi(),
  setPanelTab: (panelTab) => set({ panelTab }),
  setChatScope: (chatScope) => set({ chatScope }),
  setChatDraft: (key, text) => set((s) => ({ chatDrafts: { ...s.chatDrafts, [key]: text } })),
  setChatQuote: (key, quote) => set((s) => ({ chatQuotes: { ...s.chatQuotes, [key]: quote } })),
  askAbout: (slug, quote) =>
    set((s) => ({
      panelTab: 'chat',
      chatScope: 'doc',
      chatQuotes: { ...s.chatQuotes, [slug]: quote },
      chatFocus: true,
    })),
  takeChatFocus: () => set({ chatFocus: false }),
});
