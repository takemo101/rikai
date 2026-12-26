// .rikai/ の JSON の形（meta.json・threads.json・rounds/NNN.json）。サーバー・CLI・画面が共有する。DOM・Node の API に触れない。
// サーバーの lib（store・actions・agent）が実際に書く形だけを書く。

/** ページ（トピックのディレクトリ名）の ID の形。サーバー（`store`・`apply`・`watch`）・フロー（`flow.ts`）・書き出しの検査（`auditFlowExport.ts`）が、この 1 つを読む */
export const PAGE_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

/** コメントの対象（本文の範囲）。画像・図の中の範囲は rect（基準ブロックに対する比率） */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** スライド全体（`slide`）を指す印（F73。`Anchor.slide`・`RoundAnchor.slide`）：`id`＝版をまたぐ安定した ID（`data-slide-id`・`id`。`SLIDE_ID` の形）・`n`＝作ったときの 1 始まりの位置（1〜999）・`title`＝作ったときの題（120 字まで。手がかり） */
export interface SlideRef {
  id: string;
  n?: number;
  title?: string;
}

/**
 * フローのカード・線を指す印（F77。`Anchor.flow`・`RoundAnchor.flow`）：`kind`＝カード（`card`）か線（`edge`）・`id`＝版をまたぐ安定した ID（カード：`FlowCard.id`・線：`FlowEdge.id`か、導いた ID `from>to`・`from>to#2`）。
 * 以降は手がかり（作ったときの値。見つからないときの探し直しに使う）：`title`＝カードの題（120 字まで）・`from`・`to`＝線の端点・`label`＝線の `label`。位置は `id` で決まる（文字の索引は、ない）
 */
export interface FlowRef {
  kind: 'card' | 'edge';
  id: string;
  title?: string;
  from?: string;
  to?: string;
  label?: string;
}

/**
 * ボードのフレーム（画像）を指す印（F78。`Anchor.board`・`RoundAnchor.board`）の、フレームの部分：`id`＝版をまたぐ安定した ID（`BoardFrame.id`・`BOARD_ID` の形）・`image`＝付けた時点の画像の名前（`assets/` の下。**印の付け先の鍵**）。
 * 以降は手がかり（付けた時点の値）：`n`＝1 始まりの位置（1〜999）・`title`＝フレームの題（120 字まで）・`rev`＝画像の版（1〜9999）。**保存するとき、サーバーが、最新のボードの値で付け直す**
 * 動画ボード（F82〜）：素材は `image` か `video` の**どちらか 1 つ**（`image` に動画を入れない）。`take`＝テイクのフレームの、テイクの id。
 */
export interface BoardFrameRef {
  id: string;
  image?: string;
  video?: string;
  take?: string;
  n?: number;
  title?: string;
  rev?: number;
}

/** 書き込みの印の種類・色・太さ（F79）。色・太さは、固定の語（AI の文字・画面の値から CSS・属性を作らない：表から引く。`shared/boardMarks.ts`） */
export type BoardMarkKind = 'pen' | 'arrow' | 'rect' | 'ellipse' | 'pin';
export type BoardMarkColor = 'red' | 'blue' | 'green' | 'black';
export type BoardMarkWidth = 1 | 2 | 3;

/**
 * 書き込みの印 1 つ（F79）：`points`＝画像の左上 (0,0)・右下 (1,1) の正規化の座標（4 桁）。`pen`＝2〜64 点・`arrow`＝始点・終点・`rect`・`ellipse`＝対角の 2 隅・`pin`＝1 点（`text` が必須）。
 * 検査は `normMarks`（`shared/boardMarks.ts`）の 1 か所。保存するときの形（キーの順は `kind,color,width,points,pressures,text`）
 */
export interface BoardMark {
  kind: BoardMarkKind;
  color: BoardMarkColor;
  width: BoardMarkWidth;
  points: [number, number][];
  /** pen だけ：`points` と同じ長さ・各 0〜1（小数 2 桁）。筆圧を送るペンで描いたときだけ持つ（マウス・指・筆圧のないペンは、持たない） */
  pressures?: number[];
  text?: string;
}

/**
 * 動画の時刻（F83。コマ番号は 0 始まり・`0 ≤ from < to < コマ数`）。`to` があれば区間。`mark`＝印を付けたコマ：「印があり、`to` があり、`from` と違う」ときだけ持つ（印のコマは `mark ?? from`）
 */
export interface BoardAt {
  from: number;
  to?: number;
  mark?: number;
}

/** ボードのフレームへのコメントの位置（F78・F79。`Anchor.board`）：`frame`＝付け先・`at`＝動画の時刻（F83）・`marks`＝書き込みの印（`at` も印もなければ、フレーム全体へのコメント） */
export interface BoardRef {
  frame: BoardFrameRef;
  at?: BoardAt;
  marks?: BoardMark[];
}

/** 送った round に残る、ボードの位置（`RoundAnchor.board`）：`BoardRef` に、`no`（そのフレームの、印のあるコメントの番号：`boardNo`）と、`composite`（送る画像の絶対パス）が付く */
export interface RoundBoardRef extends BoardRef {
  no?: number;
  composite?: string;
  /** 印のない時刻つきコメントの、そのコマの静止画の絶対パス（F84。`composite` の代わり） */
  still?: string;
}

/** シーンの状態（F85）：確認中・作り直し・採用（固定） */
export type FrameStatus = 'review' | 'redo' | 'adopted';

/**
 * 人が決めた、シーンの状態（`threads.json` の `frames`。AI は書けない）：`take`＝選んだテイク・`media`＝採用した素材の名前（採用中だけ）・`sent`＝AI に送ったときの状態（なければ「確認中・1 つ目のテイク」）
 */
export interface FrameState {
  status: FrameStatus;
  take?: string;
  media?: string;
  sent?: { status: FrameStatus; take?: string; media?: string };
}

export interface Anchor {
  blockId: string;
  blockHash: string;
  blockTag: string;
  blockText: string;
  quote: string;
  prefix: string;
  suffix: string;
  label: string;
  rect?: Rect;
  /** 完全な HTML のページ（`PageKind` が `html`）の、枠の中の要素の selector（200 字まで。見える形にした文字。要素・範囲のコメントだけ）。ないものは、Markdown のページのコメントと同じ形 */
  sel?: string;
  /** スライドのあるページ（F73）の、スライド表示で作ったコメントだけ：作った時点のスライド。ラベル・確認問題は、これだけで位置を表す（文・要素も、手がかりとして持つ）。ないものは、いままでと同じ形（`SCHEMA` は上げない） */
  slide?: SlideRef;
  /** フローのページ（`PageKind` が `flow`。F77）の、カード・線へのコメントだけ：位置の正本（文字の索引は、ない）。ないものは、いままでと同じ形（省略できる項目：版は、上げない） */
  flow?: FlowRef;
  /** ボードのページ（`PageKind` が `board`。F78）の、フレームへのコメントだけ：フレームと、書き込みの印。`rect` は使わない（印の外接は `marks` から求める）。ないものは、いままでと同じ形（省略できる項目：版は、上げない） */
  board?: BoardRef;
}

export type AskType = 'single_choice' | 'multi_choice' | 'yes_no' | 'scale' | 'free_text';

export interface AskOption {
  id: string;
  label: string;
  detail?: string;
  /** 良い点・懸念点（短い文。各 5 個まで・80 字まで） */
  pros?: string[];
  cons?: string[];
}

/** AI から人への質問（normAsk が保存する形）。型ごとに、持つ項目が違う */
export interface SingleChoiceAsk {
  type: 'single_choice';
  question: string;
  options: AskOption[];
  allowOther: boolean;
  /** 推奨する選択肢の id（options のどれか）・その理由（200 字まで。recommended があるときだけ）・取り消せるか */
  recommended?: string;
  why?: string;
  reversible?: boolean;
}
export interface MultiChoiceAsk {
  type: 'multi_choice';
  question: string;
  options: AskOption[];
  allowOther: boolean;
  /** 推奨する選択肢の id（options のどれか）・その理由（200 字まで。recommended があるときだけ）・取り消せるか */
  recommended?: string;
  why?: string;
  reversible?: boolean;
}
export interface YesNoAsk {
  type: 'yes_no';
  question: string;
}
export interface ScaleAsk {
  type: 'scale';
  question: string;
  min: number;
  max: number;
  minLabel?: string;
  maxLabel?: string;
}
export interface FreeTextAsk {
  type: 'free_text';
  question: string;
  placeholder?: string;
}
export type Ask = SingleChoiceAsk | MultiChoiceAsk | YesNoAsk | ScaleAsk | FreeTextAsk;

/** 人の回答（normAnswer が保存する形）。質問の型ごとに違う */
export type AskAnswer =
  | { choice: string }
  | { other: string }
  | { choices: string[]; other?: string }
  | { value: boolean }
  | { value: number }
  | { text: string };

/** 枠の中で選んだ要素の情報（枠の自己申告。`parsePick` の出力） */
export interface FramePick {
  selector: string;
  tag: string;
  text: string;
  rect: Rect;
  styles: Record<string, string>;
  frame: { w: number; h: number };
}

/**
 * 枠から取った情報（F45）。**`html-app` の枠の中のコードが作ったデータ（自己申告）で、利用者の言葉ではない**：コメントの本文（`text`）とは別の項目に持つ。
 * `pick`：選んだ要素（利用者が押した要素とは限らない）・`state`：枠の状態（`rikai.state`）の、**JSON の文字列**（`parseState` の出力：検査・見える化して書き直した、object か配列の JSON。8KB まで）・
 * `imageFromFrame`：添付の画像が、枠自身が作ったもの。検査は `parseFrameMeta`（`shared/htmlapp-bridge.ts`）の 1 か所。省略できる（なければ、旧い形か、枠と関係のないコメント）。
 * `state` を、入れ子の型にしないのは、画面が受ける応答の型（Hono）と、`Thread` の型が、互いに代入できなくなるため
 */
export interface FrameMeta {
  pick?: FramePick;
  state?: string;
  imageFromFrame?: true;
}

export type MessageKind = 'comment' | 'followup' | 'answer' | 'reply';

export interface Message {
  id: string;
  author: 'user' | 'ai';
  kind: MessageKind;
  at: string;
  /** 人の comment・followup と、AI の reply は本文を持つ。answer は持たない */
  text?: string;
  /** 人の comment：枠から取った情報（F45。省略できる。サーバーが検査して保存する） */
  frameMeta?: FrameMeta;
  images?: string[];
  /** 人の送信済みの印（AI のメッセージは、いつも true） */
  sent?: boolean;
  /** 送信された round の番号（人のメッセージ） */
  round?: number;
  /** AI の質問 */
  ask?: Ask;
  /** answer：答えた質問のメッセージ ID と、回答 */
  to?: string;
  answer?: AskAnswer;
  /** AI の reply：リンク先のページ（新しいスレッドの link・返信の page） */
  page?: string;
  /** AI の reply：その返信と同時に直った版 */
  revision?: number;
}

/**
 * 手動の付け直し（F70）の記録：利用者が、別の文に付け直したときだけ付く。`from`＝付け直す前の位置（「元に戻す」で、これを `anchor` に戻す。元の引用でもある）・`fromVersion`＝そのときの `version`・`at`＝付け直した時刻。
 * 自動の付け替え（moved）・要確認・孤児は、**保存しない**（表示のたびに、`anchor` と新しい版の本文から、求め直す）
 */
export interface Reanchored {
  from: Anchor;
  fromVersion: number;
  at: string;
}

export interface Thread {
  id: string;
  page: string;
  /** 位置（`anchor`）を付けた時点の、ページの版。手動で付け直したら、付け直した版（元の版は、`reanchor.fromVersion`） */
  version: number;
  anchor: Anchor | null;
  /** 手動で付け直したときだけ（F70） */
  reanchor?: Reanchored;
  resolved: boolean;
  /** 解決の変更を AI に送ったか（false なら、未送信の変更がある） */
  resolveSent: boolean;
  createdAt: string;
  origin: 'user' | 'ai';
  messages: Message[];
}

export interface ThreadsFile {
  seq: number;
  threads: Thread[];
  /** 動画ボードの、人の状態（F85）：ページ → フレームの id → 状態。なければ持たない。`id` は `constructor` も通るので、`Object.hasOwn` で読む */
  frames?: Record<string, Record<string, FrameState>>;
}

/** ページの種類：`md`（Markdown。既定）・`html`（完全な HTML のページ。隔離した枠に、ページ全体を入れる）・`flow`（カードと線のつながり：F77。原本は `vN.flow.json`）・`board`（画像の一覧のストーリーボード：F78。原本は `vN.board.json`）。作ったときに決まり、版をまたいで変えない */
export type PageKind = 'md' | 'html' | 'flow' | 'board';

export interface PageInfo {
  title: string;
  parent: string | null;
  versions: number;
  createdAt: string;
  /** ページの種類。**ない = `md`**（既存のデータは、そのまま） */
  kind?: PageKind;
}

export interface Meta {
  /** データの版。ない古い形は 1 として読む（保存すると入る） */
  schema?: number;
  slug: string;
  title: string;
  source: string;
  createdAt: string;
  rev: number;
  round: number;
  closed: boolean;
  pending: number[];
  pages: Record<string, PageInfo>;
}

/** Round の items[].anchor（AI に渡す形） */
export interface RoundAnchor {
  quote: string;
  label: string;
  prefix: string;
  suffix: string;
  region?: Rect;
  /** 完全な HTML のページ（`kind: html`）の、要素・範囲のコメントだけ：枠の中の要素の selector（`Anchor.sel`。見える形・200 字まで）。ないものは、Markdown のページのコメントと同じ形 */
  sel?: string;
  /** スライド表示で作ったコメントだけ（`Anchor.slide`）。ないものは、いままでと同じ形 */
  slide?: SlideRef;
  /** フローのカード・線へのコメントだけ（`Anchor.flow`）。ないものは、いままでと同じ形 */
  flow?: FlowRef;
  /** ボードのフレームへのコメントだけ（`Anchor.board`）：`no`・`composite` は、`submit` が足す。ないものは、いままでと同じ形 */
  board?: RoundBoardRef;
}

/**
 * 版が変わって、コメントの文が、そのままでは見つからないときの、近い文の探し直しの結果（F70。出力にだけ付ける。保存しない）：poll・pull の `items[].anchor.follow`・apply の `follow[]`。
 * `state`：`moved`（高い確信で付け替えた：画面も、自動で付け替えて見せる）・`review`（近い文はあるが、付け替えない。利用者が確かめる）・`orphan`（見つからない）。そのまま見つかるコメントには、付かない。
 * `reason`・`score`・`now`（moved の、いまの文）・`candidates`（review の、近い文）。サーバーは、Markdown から求める（画面は、描いた本文から）ので、境目の近いものは、画面と食い違うことがある
 */
export interface FollowOut {
  state: 'moved' | 'review' | 'orphan';
  reason: string;
  score: number;
  now?: string;
  candidates?: { text: string; score: number }[];
}

/**
 * コメントの位置の手がかり（出力にだけ付ける。保存しない）：poll・pull の `items[].anchor.where`。サーバーが、コメントを付けた版の `vN.md` から求める（`shared/where.ts`）。
 * `headings`：見出しの階層（上位から。見出しより前なら空）。`block`：その見出しの下の、何番目の最上位ブロックか（1 始まり。**見出しそのものへのコメントは 0**）。
 * `lines`：`version` の `vN.md` の行番号（1 始まり。開始・終了）。`approx`：引用が元の文字で見つからない・決められないので、**ブロック全体の行**
 * HTML のページ（`kind: html`）：`vN.html` から求める（`shared/where-html.ts`・`html-index.ts`）。`block` は付かない。`lines` は、引用の最初の文字から最後の文字まで（要素・範囲は、開始タグから終了タグまで）の、`vN.html` の行。
 * `approx` は、同じ引用が要素の中に複数あって決められないので、**要素全体の行**。見つからない・決められないものには、`where` を付けない（嘘の位置を出さない）
 * フローのページ（`kind: flow`）：`vN.flow.json` から求める（`shared/where-flow.ts`）。付け先（`anchor.flow`）のカード・線の、`{` から `}` までの行。`headings` は空・`block`・`approx` は付かない
 * ボードのページ（`kind: board`）：`vN.board.json` から求める（`shared/where-board.ts`）。付け先（`anchor.board.frame`）のフレームの、`{` から `}` までの行（`asset`・`hist` の入れ子を含む）。`headings` は空・`block`・`approx` は付かない
 */
export interface Where {
  headings: string[];
  /** 見出しの下の何番目のブロックか。**HTML のページ（`vN.html`）には付かない**（ブロックは CSS で決まり、サーバーには分からない） */
  block?: number;
  lines: [number, number];
  version: number;
  approx?: true;
}

/** Round の中の、メッセージの要約（AI に渡す形。画像は絶対パス） */
export interface RoundMessage {
  id: string;
  author: 'user' | 'ai';
  kind: MessageKind;
  text?: string;
  frameMeta?: FrameMeta;
  ask?: Ask;
  answer?: AskAnswer;
  to?: string;
  page?: string;
  revision?: number;
  images?: string[];
}

export interface RoundItem {
  thread: string;
  page: string;
  createdOnVersion: number;
  latestVersion: number;
  anchor: RoundAnchor | null;
  userMarked?: 'resolved' | 'reopened';
  history: RoundMessage[];
  new: RoundMessage[];
}

/**
 * poll・pull が出す、書き込みの印（AI が読みやすい形：保存した `BoardMark` から、出力のときに求める。保存しない）。`bbox`＝`[x0, y0, x1, y1]`（画像に対する比率）・`at`＝画像を 3×3 に分けた、`bbox` の中心の位置の言葉。
 * `pen` は、`points` を出さず（最大 64 点）、`pointsCount`・`path`（点を、等間隔に、8 点まで取ったもの）を出す。ほかの種類は、`points`（`pin` は `text` も）
 */
export interface FeedbackMark {
  kind: BoardMarkKind;
  color: BoardMarkColor;
  width: BoardMarkWidth;
  points?: [number, number][];
  text?: string;
  bbox: [number, number, number, number];
  at: string;
  pointsCount?: number;
  path?: [number, number][];
}

/** poll・pull が出す、ボードの位置：`olderImage`＝付けた画像が、そのフレームの現在の画像と違う（印は、前の画像のもの） */
export interface FeedbackBoardRef extends Omit<RoundBoardRef, 'marks'> {
  olderImage?: true;
  /** 付けた動画が、そのフレームの現在の素材と違う（F83） */
  olderVideo?: true;
  /** `at` の時刻の表示（`mm:ss:ff`）と秒（出力にだけ付ける） */
  time?: { from: string; to?: string; mark?: string; fromSec: number; toSec?: number; fps: number };
  marks?: FeedbackMark[];
}

/** poll・pull が出す `items[].anchor`（保存した `RoundAnchor` に、`where` を足したもの） */
export interface FeedbackAnchor extends Omit<RoundAnchor, 'board'> {
  board?: FeedbackBoardRef;
  where?: Where;
  follow?: FollowOut;
  /** 利用者が、別の文に付け直したコメント（F70）：付け直す前の引用と版 */
  reanchored?: { fromVersion: number; quote: string };
}

/** poll・pull が出す `items[]`（保存した `RoundItem` の `anchor` に、`where` が付く） */
export interface FeedbackItem extends Omit<RoundItem, 'anchor'> {
  anchor: FeedbackAnchor | null;
}

export interface RoundPage {
  title: string;
  version: number;
  file: string;
  /** ページの種類。ない = `md`（`file` は `vN.md`）。`html` なら、`file` は `vN.html`・`flow` なら、`file` は `vN.flow.json`・`board` なら、`file` は `vN.board.json` */
  kind?: PageKind;
}

/** Round の `locked[]`：固定中のシーン。素材は `image` か `video`・`take` はテイクのフレームだけ */
export interface RoundLocked {
  page: string;
  frame: string;
  n: number;
  title: string;
  take?: string;
  image?: string;
  video?: string;
}

/** Round の `states[]`：状態・テイクが変わったシーン（`take` は、テイクのフレームで、変わったときだけ） */
export interface RoundState extends Omit<RoundLocked, 'take'> {
  status: { from: FrameStatus; to: FrameStatus };
  take?: { from: string; to: string };
}

/** rounds/NNN.json：Submit の記録 */
export interface Round {
  round: number;
  status: 'pending' | 'handled';
  submittedAt: string;
  topic: string;
  overallNote?: string;
  pages: Record<string, RoundPage>;
  items: RoundItem[];
  /** 前に送ってから、状態・テイクが変わったシーン（F85）。なければ持たない */
  states?: RoundState[];
  /** 送った時点で固定中の、すべてのシーン（F85）。なければ持たない */
  locked?: RoundLocked[];
  handledAt?: string;
}
