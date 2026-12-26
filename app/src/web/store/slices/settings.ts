// スライス E：設定・一時の状態（画面の広さ・外観・通知・トースト・ダイアログ・SSE の接続）。ほかのスライスを知らない。
import type { StateCreator } from 'zustand';
import { clampBoardCapH } from '../../lib/boardCapHeight';
import { clampNotesRatio, NOTES_RATIO_DEFAULT } from '../../lib/notesHeight';
import type { PptxFont } from '../../lib/pptxFont';
import { loadUi, SIDE_MAX, SIDE_MIN, type SideFoldKey, saveUi, type UiPrefs } from '../../lib/storage';
import { applyTheme, type ThemeMode } from '../../lib/theme';
import { applyViewPrefs, DEFAULT_VIEW, type ViewPrefs } from '../../lib/viewPrefs';
import type { UiStore } from '../createUi';

export type DialogKind = 'submit' | 'end' | 'new' | 'result';

/**
 * 削除の「元に戻す」（F60）の帯：削除した発言（スレッドごと消えたときは、スレッド）があった場所に出す、細い帯（`panel/UndoStrip.tsx`）。トーストとは、別の寿命：トーストが消えても、帯は、時間が切れるまで残る。
 * `undo`：サーバーが覚えている削除の記録の ID・`round`：削除したときの round（AI に送って進んだら、帯を出さない）・`page`：削除したページ（別のページ・トピックへ移ったら、帯は消える）。
 * `thread`・`msg`：消した発言（帯は、その発言が、いま画面のデータにないときだけ出る：スレッドごと消えたなら、カードの一覧の中・発言だけなら、そのカードの中）。
 * `before`・`beforeMsg`：帯を置く場所（消したものの、次にあったカード・発言の ID。なければ末尾）。`height`：消したものの高さ（帯の高さの下限：削除で、上下のカードが動かない）。
 */
export interface UndoStrip {
  /** 表示ごとに増える（続けて削除したとき、前の帯と見分ける） */
  id: number;
  topic: string;
  page: string;
  undo: string;
  round: number;
  thread: string;
  msg: string;
  /** 削除ボタンのあった場所：右のパネル（`panel`）か、拡大表示のドック（`dock`）。ドックが閉じたら、パネルに出す */
  where: 'panel' | 'dock';
  before: string | null;
  beforeMsg: string | null;
  height: number;
  /** 削除の応答が届いた時刻（ms）。残り時間の線は、ここから数える（帯が、別の場所に描き直されても、続きから） */
  at: number;
  /** 削除ボタンにフォーカスがあった（削除で、その部品が消え、フォーカスが失われる）：帯の「元に戻す」に、フォーカスを移す */
  focus: boolean;
  /** 前の帯が出ている間に、続けて削除した（前のものは、戻せなくなった） */
  replaced: boolean;
}

export interface ToastState {
  /** 表示ごとに増える（Toast が、自分の表示の消し時を、見分ける） */
  id: number;
  msg: string;
  err: boolean;
  /** 見えない（読み上げだけ）：見た目は、ほかの部品が持つ（削除の帯） */
  quiet?: boolean;
}

export interface SettingsState {
  toast: ToastState | null;
  /** 削除の「元に戻す」の帯。戻せるのは、最後の 1 件だけ（続けて削除したら、前の帯は消える） */
  undoStrip: UndoStrip | null;
  /** 画面の広さ（左の一覧の開閉・右の幅・関連の線。localStorage `rikai-ui`） */
  ui: UiPrefs;
  /** 自動で隠す窓（1100px 以下）で、☰ で、左の一覧を、本文の上に重ねて（ドロワー）出しているか（保存しない。保存した `ui.sideOpen` は、書き換えない：F23(3)） */
  narrowSideOpen: boolean;
  /** 狭い窓（〜900px）で、取っ手で変えた右の幅（保存しない：リロード・窓を広げると、保存した幅に戻る。保存した `ui.panelW` は、書き換えない：F23(3)）。null は、保存した幅のまま */
  panelWNarrow: number | null;
  /** 開いているダイアログ（`<dialog>`。`confirm()` は使わない：F34） */
  dialog: DialogKind | null;
  /** 画面のエージェントの欄（上のバーの札の下）を開いているか */
  agentPanel: boolean;
  /** 「あとで」と閉じた許可の確認の番号（断ったのではない：サーバーでは待ったまま） */
  permHidden: number | null;
  /** サーバーからの通知（SSE：`api/events.ts`）がつながっている間 true。true の間は、1.5 秒ごとの取得（ポーリング）を止める（保険：切れたら、取得に戻る） */
  live: boolean;
}

export interface SettingsActions {
  showToast: (msg: string, err?: boolean) => void;
  /** 削除のあと：読み上げのトースト（見えない）と、削除した場所の「元に戻す」の帯。前の帯が出ていれば、置き換える（`replaced`） */
  showUndo: (msg: string, strip: Omit<UndoStrip, 'id' | 'at' | 'replaced'>) => void;
  /** id の表示が、まだ出ているときだけ、消す */
  clearToast: (id: number) => void;
  /** id の帯が、まだ出ているときだけ、消す */
  clearUndo: (id: number) => void;
  openDialog: (kind: DialogKind) => void;
  closeDialog: () => void;
  setAgentPanel: (open: boolean) => void;
  /** 許可の確認を、番号で隠す・null で出し直す */
  hidePermission: (id: number | null) => void;
  setLive: (live: boolean) => void;
  /** 左の一覧を、しまう・出す。autoHidden（1100px 以下の、自動で隠す窓）では、保存せず、本文の上に重ねて出す・しまう。広い窓では、保存して、重ねて出したものは、しまう */
  toggleSide: (autoHidden?: boolean) => void;
  /** 重ねて出した左の一覧（ドロワー）を、しまう */
  closeSideDrawer: () => void;
  /** 左の一覧の幅（`SIDE_MIN`〜`SIDE_MAX` に抑える）。save: false は、ドラッグの途中（離したとき、persistUi か toggleSide で保存する） */
  setSideW: (w: number, opts?: { save?: boolean }) => void;
  /** 左の一覧の、折りたたみ・展開の 1 項目を、反転して保存する */
  toggleFold: (key: SideFoldKey) => void;
  /** 狭い窓で、取っ手で変えた右の幅（保存しない）。null で、保存した幅に戻す */
  setPanelWNarrow: (w: number | null) => void;
  /** 関連の線（コメントと本文の対象を結ぶ線）の、出す・隠す */
  toggleLinks: () => void;
  /** コメントの印（本文・拡大表示の、文の強調・ブロックの外枠・範囲の枠・番号の丸・関連の線）の、出す・隠す（保存する）。隠している間も、右のパネル・ドックのカードは、そのまま使える */
  toggleMarks: () => void;
  /** ブラウザの通知（F41）を、オン・オフにする（保存する）。許可を求めるのは、呼ぶ側（ベルの押下） */
  setNotify: (on: boolean) => void;
  /** 外観のモードを選ぶ（ライト・ダーク・システム）。`<html data-theme>` に反映して、保存する */
  setTheme: (mode: ThemeMode) => void;
  /** 本文の見え方（幅・書体・文字サイズ：F66）を、項目ごとに選ぶ。`<html>` の `data-view-*` に反映して、保存する（置き直しは、本文の大きさの変化〔ResizeObserver〕と `ui` の変化で走る） */
  setView: (patch: Partial<ViewPrefs>) => void;
  /** 本文の見え方を、既定（ふつう・ゴシック・ふつう）に戻す */
  resetView: () => void;
  /** 「PowerPoint で保存」の書体（F75）を選ぶ（保存する。本文の見え方ではないので、`resetView` では戻らない） */
  setPptxFont: (font: PptxFont) => void;
  /** 右の幅を変える。save: false は、ドラッグの途中（離したとき、persistUi で保存する）。user: false は、「もとの幅」に戻す（利用者が決めた印を消す）。既定は、利用者が決めた幅（印を付ける） */
  setPanelW: (w: number, opts?: { save?: boolean; user?: boolean }) => void;
  /** スライド表示の解説欄の高さ（本文の領域に対する割合：`lib/notesHeight.ts`。範囲外は、範囲に収める）。`save: false` は、ドラッグの途中（離したとき、`persistUi` で保存する）。`ratio` を省くと、既定に戻す（ダブルクリック） */
  setNotesH: (ratio?: number, opts?: { save?: boolean }) => void;
  /** ボードの説明欄の高さ（px：`lib/boardCapHeight.ts`。範囲外は、範囲に収める）。`save: false` は、ドラッグの途中（離したとき、`persistUi` で保存する）。`px` を省くと、もとの高さ（CSS の高さ）に戻す（ダブルクリック） */
  setBoardCapH: (px?: number, opts?: { save?: boolean }) => void;
  persistUi: () => void;
}

export type SettingsSlice = SettingsState & SettingsActions;

export function initialSettings(): SettingsState {
  return {
    toast: null,
    undoStrip: null,
    ui: loadUi(),
    narrowSideOpen: false,
    panelWNarrow: null,
    dialog: null,
    agentPanel: false,
    permHidden: null,
    live: false,
  };
}

let toastSeq = 0;

/** トーストを出す（次の状態だけを返す。ほかのスライスの操作が、自分の 1 回の `set` に合成する） */
export const toastState = (msg: string, err = false): Pick<SettingsState, 'toast'> => ({
  toast: { id: ++toastSeq, msg, err },
});

/** 重ねて出した左の一覧（ドロワー）をしまった状態（次の状態だけを返す。最大表示に入る操作が、自分の 1 回の `set` に合成する） */
export const closeSideDrawerState = (): Pick<SettingsState, 'narrowSideOpen'> => ({ narrowSideOpen: false });

export const createSettingsSlice: StateCreator<UiStore, [], [], SettingsSlice> = (set, get) => ({
  ...initialSettings(),

  showToast: (msg, err = false) => set(toastState(msg, err)),
  showUndo: (msg, strip) =>
    set((s) => ({
      toast: { id: ++toastSeq, msg, err: false, quiet: true },
      undoStrip: { ...strip, id: ++toastSeq, at: Date.now(), replaced: s.undoStrip !== null },
    })),
  clearToast: (id) => set((s) => (s.toast?.id === id ? { toast: null } : s)),
  clearUndo: (id) => set((s) => (s.undoStrip?.id === id ? { undoStrip: null } : s)),
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
  setAgentPanel: (agentPanel) => set({ agentPanel }),
  hidePermission: (permHidden) => set({ permHidden }),
  setLive: (live) => set({ live }),

  toggleSide: (autoHidden = false) => {
    if (autoHidden) {
      set((s) => ({ narrowSideOpen: !s.narrowSideOpen }));
      return;
    }
    set((s) => ({ narrowSideOpen: false, ui: { ...s.ui, sideOpen: !s.ui.sideOpen } }));
    saveUi(get().ui);
  },
  closeSideDrawer: () => set({ narrowSideOpen: false }),
  setSideW: (w, opts) => {
    set((s) => ({ ui: { ...s.ui, sideW: Math.round(Math.min(Math.max(w, SIDE_MIN), SIDE_MAX)) } }));
    if (opts?.save !== false) saveUi(get().ui);
  },
  setNotesH: (ratio, opts) => {
    const notesH = ratio === undefined || !Number.isFinite(ratio) ? NOTES_RATIO_DEFAULT : clampNotesRatio(ratio);
    set((s) => (s.ui.notesH === notesH ? s : { ui: { ...s.ui, notesH } }));
    if (opts?.save !== false) saveUi(get().ui);
  },
  setBoardCapH: (px, opts) => {
    const boardCapH = px === undefined ? null : clampBoardCapH(px);
    set((s) => (s.ui.boardCapH === boardCapH ? s : { ui: { ...s.ui, boardCapH } }));
    if (opts?.save !== false) saveUi(get().ui);
  },
  toggleFold: (key) => {
    set((s) => ({ ui: { ...s.ui, sideFold: { ...s.ui.sideFold, [key]: !s.ui.sideFold[key] } } }));
    saveUi(get().ui);
  },
  setPanelWNarrow: (w) => set({ panelWNarrow: w }),
  setNotify: (on) => {
    set((s) => ({ ui: { ...s.ui, notify: on } }));
    saveUi(get().ui);
  },
  setTheme: (mode) => {
    applyTheme(mode);
    set((s) => ({ ui: { ...s.ui, theme: mode } }));
    saveUi(get().ui);
  },
  setView: (patch) => {
    const view = { ...get().ui.view, ...patch };
    applyViewPrefs(view); // 先に属性を付ける：このあとの置き直し（`ui` の変化で走る）が、新しい見た目を測る
    set((s) => ({ ui: { ...s.ui, view } }));
    saveUi(get().ui);
  },
  resetView: () => get().setView(DEFAULT_VIEW),
  setPptxFont: (pptxFont) => {
    set((s) => (s.ui.pptxFont === pptxFont ? s : { ui: { ...s.ui, pptxFont } }));
    saveUi(get().ui);
  },
  toggleLinks: () => {
    set((s) => ({ ui: { ...s.ui, links: !s.ui.links } }));
    saveUi(get().ui);
  },
  toggleMarks: () => {
    set((s) => ({ ui: { ...s.ui, marks: !s.ui.marks } }));
    saveUi(get().ui);
  },
  setPanelW: (w, opts) => {
    set((s) => ({ ui: { ...s.ui, panelW: w, panelUser: opts?.user ?? true } }));
    if (opts?.save !== false) saveUi(get().ui);
  },
  persistUi: () => saveUi(get().ui),
});
