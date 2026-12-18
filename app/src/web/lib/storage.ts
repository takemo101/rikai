// このブラウザの localStorage に覚えるもの：`rikai-seen`（見た AI のメッセージの ID）・`rikai-ui`（左の一覧の開閉・幅・折りたたみ、右の幅と、利用者が決めた印・関連の線の表示・コメントの印の表示・外観のモード・本文の幅／書体／文字サイズ・スライド表示の解説欄の高さ〔本文の領域に対する割合〕・ボードの説明欄の高さ〔px〕）・`rikai-send-hint`（送信後の案内を、見せたか）。
// サーバーには送らない（資料・コメントとは別）。壊れていたら既定のまま・保存できなくても使える。**古い版が保存した `motion`・`transition`（スライドの動きの量・切り替え：0.3.0 の途中で廃止）は、読まずに捨てる**（`loadUi` は、知っている項目だけを読む。次に保存するとき、キーごと消える）。
import { parseBoardCapH } from './boardCapHeight';
import { NOTES_RATIO_DEFAULT, parseNotesH } from './notesHeight';
import { DEFAULT_PPTX_FONT, type PptxFont, parsePptxFont } from './pptxFont';
import { DEFAULT_THEME, parseTheme, type ThemeMode } from './theme';
import { DEFAULT_VIEW, parseView, type ViewPrefs } from './viewPrefs';

export const SEEN_KEY = 'rikai-seen';
export const UI_KEY = 'rikai-ui';
/** 「Claude Code 以外は…」の案内を、もう見せたか（初めての送信のあとの待ちだけ、見える文字で出す） */
export const SEND_HINT_KEY = 'rikai-send-hint';
/** 覚える ID の数（新しいほうから） */
export const SEEN_MAX = 2000;

/** 左の一覧の幅（F23(7)）：既定 230（変えない）・下限 200・上限 480。ドラッグで 140px 未満まで狭めて離すと、畳む（`SIDE_COLLAPSE_BELOW`。幅は、畳む直前のまま残る） */
export const SIDE_DEFAULT = 230;
export const SIDE_MIN = 200;
export const SIDE_MAX = 480;
export const SIDE_COLLAPSE_BELOW = 140;

/**
 * 左の一覧の、折りたたみ・展開の状態（`rikai-ui` の `sideFold`）。**全部、既定は false**（false が、これまでの見え方）。
 * `topicsFolded`・`pagesFolded`・`tocFolded`：その節の見出しを押して畳んだ・`closedOpen`：「終了したトピック」を開いた・`yoursMore`・`activeMore`・`closedMore`・`pagesMore`：各グループ・ページの木の「ほか n 件を表示」を開いた
 */
export const SIDE_FOLD_KEYS = [
  'topicsFolded',
  'pagesFolded',
  'tocFolded',
  'closedOpen',
  'yoursMore',
  'activeMore',
  'closedMore',
  'pagesMore',
] as const;
export type SideFoldKey = (typeof SIDE_FOLD_KEYS)[number];
export type SideFold = Record<SideFoldKey, boolean>;
export const DEFAULT_SIDE_FOLD: SideFold = {
  topicsFolded: false,
  pagesFolded: false,
  tocFolded: false,
  closedOpen: false,
  yoursMore: false,
  activeMore: false,
  closedMore: false,
  pagesMore: false,
};

/** 保存した値から。項目ごとに検査し、boolean でない・知らない項目は、既定（壊れた値が、ほかの項目に及ばない） */
export function parseSideFold(v: unknown): SideFold {
  const fold = { ...DEFAULT_SIDE_FOLD };
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    for (const k of SIDE_FOLD_KEYS) if (typeof o[k] === 'boolean') fold[k] = o[k];
  }
  return fold;
}

/** 保存した左の幅。数で、下限〜上限の中のときだけ（整数に丸める）。それ以外（文字・範囲外・NaN）は、既定 */
export function parseSideW(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return SIDE_DEFAULT;
  const w = Math.round(v);
  return w >= SIDE_MIN && w <= SIDE_MAX ? w : SIDE_DEFAULT;
}

export interface UiPrefs {
  sideOpen: boolean;
  /** 左の一覧の幅（取っ手で変える：`SIDE_MIN`〜`SIDE_MAX`。畳んでも、開き直すと、この幅） */
  sideW: number;
  /** 左の一覧の、折りたたみ・展開の状態 */
  sideFold: SideFold;
  panelW: number;
  /** 右の幅を、利用者が取っ手で決めたか（値でなく、印で持つ：380 を、わざと選んでも、「既定のまま」と見分けるため）。false は、既定のまま（1100px 以下では、細い既定 280 で出す）。古い保存（この印がない）は false */
  panelUser: boolean;
  /** コメントと本文の対象を結ぶ線（関連の線）を出すか */
  links: boolean;
  /** コメントの印（文の強調・ブロックの外枠・範囲の枠・番号の丸・関連の線。本文・拡大表示）を出すか。false の間は、入力中の対象の印（pending）以外を、出さない（html-app の中の操作を、印が邪魔しない）。旧い名前 `regionBoxes`（0.1.6）も読む */
  marks: boolean;
  /** 外観のモード（ライト・ダーク・システム） */
  theme: ThemeMode;
  /** ブラウザの通知（F41）を、使うか。既定はオフ。許可（Notification.permission）が granted でなければ、オンでも、オフとして扱う */
  notify: boolean;
  /** 本文の見え方（幅・書体・文字サイズ：F66）。項目ごとに検査し、知らない値の項目だけ既定に戻る */
  view: ViewPrefs;
  /** 「PowerPoint で保存」の書体（F75）：`page`（ページのまま）｜`google`（Google スライド向け）。本文の見え方ではないので、`view` には入れない。知らない値は、既定 */
  pptxFont: PptxFont;
  /** スライド表示の解説欄の高さ：**本文の領域（`#article.deck`）の高さに対する割合**（px ではない：窓の大きさが変わっても、割合を保つ。`lib/notesHeight.ts`）。仕切り（`layout/NotesResizer.tsx`）で変える。範囲外・数でない保存値は、既定（0.26）。最大表示の解説のシートも、この値 */
  notesH: number;
  /** ボードの説明欄（ストリップ・フォーカス・比較の、舞台の下：F78）の高さ（**px**：`lib/boardCapHeight.ts`）。仕切り（`board/CapResizer.tsx`）で変える。null は、変えていない（CSS の高さのまま：168px・≤560px では 124px）。範囲外・数でない保存値は、null。スライドの解説欄の高さ（`notesH`）とは別 */
  boardCapH: number | null;
}
export const PANEL_MIN = 280;
export const PANEL_DEFAULT = 380;
export const DEFAULT_UI: UiPrefs = {
  sideOpen: true,
  sideW: SIDE_DEFAULT,
  sideFold: DEFAULT_SIDE_FOLD,
  panelW: PANEL_DEFAULT,
  panelUser: false,
  links: true,
  marks: true,
  theme: DEFAULT_THEME,
  notify: false,
  view: DEFAULT_VIEW,
  pptxFont: DEFAULT_PPTX_FONT,
  notesH: NOTES_RATIO_DEFAULT,
  boardCapH: null,
};

export function loadSeen(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveSeen(seen: ReadonlySet<string>): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-SEEN_MAX)));
  } catch {
    // 保存できなくても、使える
  }
}

export function loadSendHintSeen(): boolean {
  try {
    return localStorage.getItem(SEND_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSendHintSeen(): void {
  try {
    localStorage.setItem(SEND_HINT_KEY, '1');
  } catch {
    // 保存できなくても、使える（毎回、出るだけ）
  }
}

export function loadUi(): UiPrefs {
  const ui = { ...DEFAULT_UI };
  try {
    const v: unknown = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}');
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.sideOpen === 'boolean') ui.sideOpen = o.sideOpen;
      ui.sideW = parseSideW(o.sideW);
      ui.sideFold = parseSideFold(o.sideFold);
      if (typeof o.links === 'boolean') ui.links = o.links;
      // 旧い名前（0.1.6：`regionBoxes`。範囲の枠だけを隠す設定だった）も読む。新しい名前があれば、そちら
      if (typeof o.marks === 'boolean') ui.marks = o.marks;
      else if (typeof o.regionBoxes === 'boolean') ui.marks = o.regionBoxes;
      if (typeof o.notify === 'boolean') ui.notify = o.notify;
      ui.theme = parseTheme(o.theme);
      ui.view = parseView(o.view);
      ui.pptxFont = parsePptxFont(o.pptxFont);
      ui.notesH = parseNotesH(o.notesH);
      ui.boardCapH = parseBoardCapH(o.boardCapH);
      if (typeof o.panelW === 'number' || typeof o.panelW === 'string') {
        const w = Number(o.panelW);
        if (w) {
          ui.panelW = w;
          if (typeof o.panelUser === 'boolean') ui.panelUser = o.panelUser; // 幅が読めたときだけ、印を信じる
        }
      }
    }
  } catch {
    // 壊れていたら、既定のまま
  }
  return ui;
}

export function saveUi(ui: UiPrefs): void {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {
    // 保存できなくても、使える
  }
}
