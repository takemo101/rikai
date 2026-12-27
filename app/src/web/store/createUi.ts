// 画面の状態の、ストアを作る：8 つのスライス（`slices/`）を、1 つの `create<UiStore>()` に合成する。**1 つの操作は、1 回の `set`**（購読者が、中間の状態を見ない）：
// 複数のスライスにまたがる操作は、ほかのスライスの項目を直接書かず、そのスライスが公開した「次の状態を返す関数」を、自分の 1 回の `set` に合成する（`slices/compare.ts`）。
// 上の層（api・lib/view）は import しない：必要なものは、作成時に、`deps` で受け取る（`deps.ts`）。
import { create } from 'zustand';
import type { UiDeps } from './deps';
import { type ChatUiSlice, type ChatUiState, createChatSlice, initialChatUi } from './slices/chat';
import { type CompareSlice, type CompareSliceState, createCompareSlice, initialCompare } from './slices/compare';
import { createDraftSlice, type DraftSlice, type DraftState, initialDraft } from './slices/composer';
import { createDeckUiSlice, type DeckUiSlice, type DeckUiState, initialDeckUi } from './slices/deckUi';
import { createSelectSlice, initialSelect, type SelectSlice, type SelectState } from './slices/select';
import { createSettingsSlice, initialSettings, type SettingsSlice, type SettingsState } from './slices/settings';
import { createStageSlice, initialStage, type StageSlice, type StageState } from './slices/stage';
import { createZoomSlice, initialZoom, type ZoomSlice, type ZoomState } from './slices/zoom';

export type UiState = SettingsState &
  ZoomState &
  DraftState &
  SelectState &
  CompareSliceState &
  StageState &
  DeckUiState &
  ChatUiState;
export type UiStore = SettingsSlice &
  ZoomSlice &
  DraftSlice &
  SelectSlice &
  CompareSlice &
  StageSlice &
  DeckUiSlice &
  ChatUiSlice;

/** 状態の初期値（localStorage から、seen・ui を読む）。テストが、ストアを戻すのにも使う */
export function initialUi(): UiState {
  return {
    ...initialSettings(),
    ...initialZoom(),
    ...initialDraft(),
    ...initialSelect(),
    ...initialCompare(),
    ...initialStage(),
    ...initialDeckUi(),
    ...initialChatUi(),
  };
}

/** スライスを、E（設定・一時）→ D（拡大表示・範囲）→ A（入力欄・下書き）→ B（パネルの選択）→ C（比較）→ F（舞台：最大表示）→ G（スライド表示の絞り込み・概観）→ H（右の欄のタブ・チャット）の順に合成する */
export const createUi = (deps: UiDeps) =>
  create<UiStore>()((...a) => ({
    ...createSettingsSlice(...a),
    ...createZoomSlice(...a),
    ...createDraftSlice(deps)(...a),
    ...createSelectSlice(...a),
    ...createCompareSlice(deps)(...a),
    ...createStageSlice(...a),
    ...createDeckUiSlice(...a),
    ...createChatSlice(...a),
  }));
