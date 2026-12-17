// ストーリーボード（board）モード（F78）の契約：型・上限・検査（`normBoard`）・保存の形（`serializeBoard`・`readBoard`）・フレームの位置の探し直し（`locateBoard`）・番号（`boardNo`）・版の突き合わせ（`diffBoards`）。
// **純粋・依存なし**（DOM・ストア・Node の API に触れない。サーバー・画面・試験が共有する）。書き込みの印（`marks`）の検査は `boardMarks.ts`。
//
// **ボード**＝種別 `board` のページの 1 つの版（`pages/<page>/vN.board.json`。書いたあと変えない）。フレーム（`frames[]`）の並び：画像の名前（`assets/` の中だけ）と、題・説明。**座標・印は持たない**（印は、人が、コメントの位置に書く）。
// AI が書く入力と、保存する原本は、同じ形（`Board`）：**境界（`apply`・`new`）で、`normBoard` が一度だけ検査し、新しいオブジェクトを作る**（内側・画面は、再検証しない）。
// **`asset`（画像の大きさ・中身のハッシュ・画像の版 `rev`・前の画像 `hist`）は、サーバーが、画像のファイルから求めて付ける**（`server/board.ts` の `deriveBoard`）：AI が書いても、読み捨てる（保存したファイルを読んで、そのまま返しても、効かない）。
// **書くとき（`apply`・`new`）は、厳しく**：未知のキーは断る。**読むとき**（保存したファイル：`readBoard`）は、寛容に：未知のキーは捨てる・`asset` を読む。
// **ID**：フレームの `id` が、コメントの付け先。AI が、版をまたいで保つ（変えない・使い回さない）。**画像の名前も、印の付け先の鍵**：同じ名前の画像の中身は、変えない（変えるなら、新しい名前で。`id` は同じまま）。
// **用語**：ここの「フレーム」は、ボードのフレーム（`BoardFrame`）。html-app の枠（`iframe`）ではない（docs は、必ず、書き分ける）。

import { CANDIDATES_MAX, LOCATE_NEAR, normTitle, similarity, titleNear } from './anchor';
import { isSafeAssetName } from './assetName';
import { hasMarks } from './boardMarks';
import { alignById } from './diff';
import { byteLength, flat, int } from './frame-check';
import { reveal, SHOWN_ESCAPE } from './reveal';
import type { BoardFrameRef, BoardRef, Thread } from './types';

// ---- 上限・定数 ----

/** フレームの数の上限 */
export const BOARD_FRAMES_MAX = 100;
/** 文字の上限（コードポイント。`\uXXXX` に見える化した字は 1 字と数える） */
export const BOARD_TITLE_MAX = 80;
export const BOARD_CAPTION_MAX = 300;
export const BOARD_NOTE_MAX = 200;
export const BOARD_CHANGE_MAX = 300;
/** `Anchor.board.frame.title`（手がかり）の上限（`Anchor.label` と同じ） */
export const BOARD_REF_TITLE_MAX = 120;
/** 保存する 1 つの版（`serializeBoard` の文字。`asset`・`hist` を含む）の大きさの上限（UTF-8 のバイト数） */
export const BOARD_JSON_MAX = 512 * 1024;
/** 画像の版の履歴（`asset.hist`）の上限（古いものから落とす） */
export const BOARD_HIST_MAX = 8;
/** 画像（`assets/` の中の、ラスタ画像だけ。SVG は、スクリプトを持てるので、受けない）：許す拡張子・1 枚の大きさ・1 ボードの合計・長い辺・画素数の上限 */
export const BOARD_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp'] as const;
export const BOARD_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const BOARD_IMAGE_TOTAL_MAX_BYTES = 400 * 1024 * 1024;
export const BOARD_IMAGE_MAX_SIDE = 6000;
export const BOARD_IMAGE_MAX_PIXELS = 24_000_000;
/** フレームの ID の形（`FLOW_ID`・`SLIDE_ID` と同じ）。`>`・`#` を含まない */
export const BOARD_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
/** 画像の中身のハッシュ（SHA-256 の先頭 16 桁の 16 進：`assets/c-<16 桁>.png` の名前と同じ長さ） */
export const BOARD_SHA = /^[0-9a-f]{16}$/;

export const BOARD_ASPECTS = ['4:3', '16:9', '3:4', '9:16', '1:1'] as const;
export type BoardAspect = (typeof BOARD_ASPECTS)[number];

/**
 * ワンクリックのラベル（F73 を、フレームへ移した変種）：`text` が、コメントの本文そのもの（AI が、そのまま読める。ラベル名は保存しない）。
 * 「わかった」＝コメントを作って、すぐ解決にする（履歴に残り、AI は `userMarked: 'resolved'` で受ける。返信は要らない）。`LABELS`（スライド）は、文・位置の形が違うので、流用しない
 */
export const BOARD_LABELS = [
  { id: 'confused', label: 'わからない', text: 'このフレームが、わかりません' },
  { id: 'ok', label: 'わかった', text: 'このフレームは、わかりました' },
] as const;
export type BoardLabelId = (typeof BOARD_LABELS)[number]['id'];

/** 本文が、ラベルの文と同じ（全体が一致）なら、そのラベル */
export const boardLabelOfText = (text: string | undefined): BoardLabelId | null =>
  BOARD_LABELS.find((l) => l.text === text)?.id ?? null;

// ---- 型 ----

/** 前の画像（`asset.hist` の 1 件）：`rev` が上がるとき、前の画像を、先頭に足す */
export interface BoardHistItem {
  image: string;
  w: number;
  h: number;
  sha: string;
  rev: number;
}

/** サーバーが付ける、画像の情報：`w`・`h`＝画像の大きさ・`sha`＝中身のハッシュ・`rev`＝画像の版（1 から。同じフレームで、中身が変わるたびに 1 つ増える）・`hist`＝前の画像（新しい順・最大 8） */
export interface BoardAsset {
  w: number;
  h: number;
  sha: string;
  rev: number;
  hist: BoardHistItem[];
}

/**
 * ボードのフレーム。`image`：`assets/` の中の、名前だけ（`assets/` の接頭辞は、あっても落とす）。`caption`：1〜2 文の説明・`note`：音・触覚・メモなど、絵に載らない補足・
 * `change`：この版で、この画像が変わった理由（画像が変わったフレームだけ）。`asset`：サーバーが付ける（`new` で、画像がまだないときは、ない）
 */
export interface BoardFrame {
  id: string;
  image: string;
  title: string;
  caption?: string;
  note?: string;
  change?: string;
  asset?: BoardAsset;
}

/** ボード：検査済みの形（`normBoard`・`readBoard` が作る）。`aspect`：グリッド・ストリップの、枠の縦横比 */
export interface Board {
  aspect: BoardAspect;
  frames: BoardFrame[];
}

// ---- 検査（境界で一度だけ） ----

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 自分の持つキーだけを読む（継承したキー・`__proto__` を、値として拾わない） */
const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
/** 文字数（コードポイント）。見える化した `\uXXXX`・`\u{XXXXX}` は 1 字 */
const cpLength = (s: string): number => Array.from(s.replace(SHOWN_ESCAPE, '.')).length;
/** 検査の前の、長さの下限の見積もり：見える化は、1 字を最大 10 字にする。これを超えるものは、見える化の前に断る（巨大な文字列を処理しない） */
const RAW_FACTOR = 12;

const BOARD_KEYS = ['aspect', 'frames'] as const;
const FRAME_KEYS = ['id', 'image', 'title', 'caption', 'note', 'change', 'asset'] as const;
/** 座標・印・大きさのキー：書けない（印は、人が、画面で書く） */
const GEOMETRY_KEYS = ['x', 'y', 'w', 'h', 'pos', 'position', 'width', 'height', 'left', 'top', 'size', 'marks'];

/** 未知のキーの文言：キーの名前だけ（見える形・40 字まで）。近い名前があれば、それを案内する。座標・印は、書けない */
function unknownKey(w: string, key: string, allowed: readonly string[]): string {
  const shown = Array.from(flat(reveal(key)))
    .slice(0, 40)
    .join('');
  const lower = key.toLowerCase();
  if (GEOMETRY_KEYS.includes(lower))
    return `${w}.${shown} は使えません（座標・印は書けません。印は、人が画面で書きます）`;
  let best: string | null = null;
  let score = 0.5;
  for (const k of allowed) {
    const s = similarity(lower, k);
    if (s >= score) {
      best = k;
      score = s;
    }
  }
  return `${w}.${shown} は使えません${best ? `。\`${best}\` では？` : `（使えるキー：${allowed.join('・')}）`}`;
}

/** 文字の項目（`flat(reveal())`・コードポイントで数える）。なければ（null・空）undefined。必須で、なければ・型が違えば、`errs` に積む */
function textOf(o: Obj, key: string, max: number, w: string, errs: string[], required = false): string | undefined {
  const v = own(o, key);
  if (v == null) {
    if (required) errs.push(`${w}.${key} が必要です`);
    return undefined;
  }
  if (typeof v !== 'string') {
    errs.push(`${w}.${key} は文字列で指定してください`);
    return undefined;
  }
  if (v.length > max * RAW_FACTOR) {
    errs.push(`${w}.${key} は ${max} 字まで`);
    return undefined;
  }
  const s = flat(reveal(v));
  if (!s) {
    if (required) errs.push(`${w}.${key} が空`);
    return undefined;
  }
  if (cpLength(s) > max) {
    errs.push(`${w}.${key} は ${max} 字まで`);
    return undefined;
  }
  return s;
}

/** 画像の拡張子（小文字。なければ ''） */
const extOf = (name: string): string => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');

/**
 * 画像の名前の検査と整形：文字列・`assets/` の接頭辞は、あれば 1 つ落とす・`isSafeAssetName`（区切り・`..`・予約名・先頭の `.` を断る：サブフォルダは作らない）・**`%` を含まない**・拡張子が `png`・`jpg`・`jpeg`・`gif`・`webp`。
 * `%` を断る理由：資料の画像の URL（`assetSrcOfRef`）は、名前を、区切りごとに「いったん戻して、エンコードし直す」（Markdown の `%XX` 済みの参照と、べき等にするため）。名前の `%2F`・`%25` が、
 * 戻されて別の名前になり、`apply` が検査したファイルと、画面・書き出し・合成が読むファイルが、食い違う。ボードは、名前を生のまま持つので、`%` を使えなくして、食い違いの余地をなくす（Markdown・ほかのページの名前の扱いは、変えない）。
 * 使えなければ null。画面・サーバーが、同じ関数を使う
 */
export function boardImageName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.startsWith('assets/') ? v.slice('assets/'.length) : v;
  if (name.includes('%') || !isSafeAssetName(name)) return null;
  return (BOARD_IMAGE_EXTS as readonly string[]).includes(extOf(name)) ? name : null;
}

/** 使えない画像の名前（`boardImageName` が null）の、理由：`%` を含むものは、別の名前にするよう伝える。AI が、直すのに要る */
export const imageNameError = (v: unknown): string =>
  typeof v === 'string' && v.includes('%')
    ? '名前に % は使えません。% を含まない別の名前で assets/ に置いてください（例 100pct.png）'
    : '名前が使えません（assets/ の直下の、png・jpg・gif・webp だけ）';

/** 名前の拡張子が表す形式（`jpeg` は `jpg`）。`boardImageName` を通った名前だけを渡す */
export const imageExtKind = (name: string): 'png' | 'jpg' | 'gif' | 'webp' => {
  const e = extOf(name);
  return e === 'jpeg' ? 'jpg' : (e as 'png' | 'jpg' | 'gif' | 'webp');
};

/** エラーの文言に入れる、画像の名前（見える形・60 字まで。AI が、直すのに要る） */
export const shownName = (v: unknown): string =>
  typeof v === 'string'
    ? Array.from(flat(reveal(v)))
        .slice(0, 60)
        .join('')
    : '';

/** 画像の情報（`w`・`h`・`sha`・`rev`）を、寛容に読む（保存したファイル）：形が合わなければ null */
function assetCoreOf(raw: Obj): Pick<BoardAsset, 'w' | 'h' | 'sha' | 'rev'> | null {
  const w = int(own(raw, 'w'), 1, 65535);
  const h = int(own(raw, 'h'), 1, 65535);
  const sha = own(raw, 'sha');
  const rev = int(own(raw, 'rev'), 1, 9999);
  return w === null || h === null || rev === null || typeof sha !== 'string' || !BOARD_SHA.test(sha)
    ? null
    : { w, h, sha, rev };
}

/** 前の画像（`hist` の 1 件）を、寛容に読む：形が合わなければ null */
function histOf(raw: unknown): BoardHistItem | null {
  if (!isObj(raw)) return null;
  const image = boardImageName(own(raw, 'image'));
  const core = assetCoreOf(raw);
  return image === null || core === null ? null : { image, ...core };
}

/** `asset` を、寛容に読む（保存したファイル）：形が合わなければ null（読み捨てる） */
function assetOf(raw: unknown): BoardAsset | null {
  if (!isObj(raw)) return null;
  const core = assetCoreOf(raw);
  const list = own(raw, 'hist');
  if (core === null || !Array.isArray(list) || list.length > BOARD_HIST_MAX) return null;
  const hist = list.map(histOf);
  return hist.every((x) => x !== null) ? { ...core, hist } : null;
}

/** `normBoard` の設定。`lenient`：読むとき（未知のキーを捨てる・`asset` を読む。保存したファイルを、寛容に読む） */
export interface NormBoardOptions {
  lenient?: boolean;
}

/**
 * ボード（AI が書く入力・保存する原本）の検査と整形。`w`：誤りの文言の頭（`revisions[0].board`）。**すべての誤りを `errs` に集める**（呼ぶ側が、まとめて 400 にする）。
 * 誤りがあれば null（新しいオブジェクトを返す：入力を、そのまま保たない）。誤りの文言は、位置と規則だけ（題・説明などの値を入れない。未知のキーの名前は、見える形で）。
 * 検査：`board` はオブジェクト（JSON を文字にしたものは不可）・未知のキー（書くときは断る。座標・印は「書けません」）・フレーム 1〜100・`id` の形と一意・`image` の名前（`boardImageName`）・
 * 文字は `flat(reveal())`（見えない・紛らわしい文字を見える形に。空白を 1 つに）・長さの上限（コードポイント）・列挙・保存する形の大きさ（`BOARD_JSON_MAX`）。
 * **`asset` は、書くとき（既定）は、読み捨てる**（サーバーが、画像から求める）。**画像のファイルの検査は、ここでは見ない**（`server/board.ts` の `deriveBoard`：ファイルに触れる）
 */
export function normBoard(raw: unknown, w: string, errs: string[], opts: NormBoardOptions = {}): Board | null {
  const lenient = opts.lenient === true;
  const before = errs.length;
  if (!isObj(raw)) {
    errs.push(
      typeof raw === 'string'
        ? `${w} は JSON のオブジェクトで指定してください（JSON を文字にしたものは不可）`
        : `${w} は JSON のオブジェクトで指定してください`,
    );
    return null;
  }
  if (!lenient)
    for (const k of Object.keys(raw))
      if (!(BOARD_KEYS as readonly string[]).includes(k)) errs.push(unknownKey(w, k, BOARD_KEYS));
  const rawAspect = own(raw, 'aspect');
  let aspect: BoardAspect = '4:3';
  if (rawAspect != null) {
    if (typeof rawAspect === 'string' && (BOARD_ASPECTS as readonly string[]).includes(rawAspect))
      aspect = rawAspect as BoardAspect;
    else errs.push(`${w}.aspect は ${BOARD_ASPECTS.join(' / ')} のどれか`);
  }

  const rawFrames = own(raw, 'frames');
  const frames: BoardFrame[] = [];
  if (rawFrames == null) errs.push(`${w}.frames が必要です`);
  else if (!Array.isArray(rawFrames)) errs.push(`${w}.frames は配列で指定してください`);
  else if (rawFrames.length === 0) errs.push(`${w}.frames は 1 個以上`);
  else if (rawFrames.length > BOARD_FRAMES_MAX) errs.push(`${w}.frames は ${BOARD_FRAMES_MAX} 個まで`);
  else {
    const ids = new Set<string>();
    rawFrames.forEach((f, i) => {
      const fw = `${w}.frames[${i}]`;
      if (!isObj(f)) {
        errs.push(`${fw} はオブジェクトで指定してください`);
        return;
      }
      if (!lenient)
        for (const k of Object.keys(f))
          if (!(FRAME_KEYS as readonly string[]).includes(k)) errs.push(unknownKey(fw, k, FRAME_KEYS));
      const rawId = own(f, 'id');
      let id = '';
      if (rawId == null) errs.push(`${fw}.id が必要です`);
      else if (typeof rawId !== 'string' || !BOARD_ID.test(rawId))
        errs.push(`${fw}.id は、英数字で始まる 64 字までの識別子（英数字と _ . : - ）`);
      else {
        id = rawId;
        if (ids.has(id)) errs.push(`${fw}.id が重複しています`);
        ids.add(id);
      }
      const rawImage = own(f, 'image');
      let image = '';
      if (rawImage == null) errs.push(`${fw}.image が必要です（assets/ の中の画像の名前）`);
      else {
        const name = boardImageName(rawImage);
        if (name === null) errs.push(`${fw}.image: ${imageNameError(rawImage)}: ${shownName(rawImage)}`);
        else image = name;
      }
      const title = textOf(f, 'title', BOARD_TITLE_MAX, fw, errs, true);
      const caption = textOf(f, 'caption', BOARD_CAPTION_MAX, fw, errs);
      const note = textOf(f, 'note', BOARD_NOTE_MAX, fw, errs);
      const change = textOf(f, 'change', BOARD_CHANGE_MAX, fw, errs);
      const asset = lenient ? assetOf(own(f, 'asset')) : null;
      frames.push({
        id,
        image,
        title: title ?? '',
        ...(caption ? { caption } : {}),
        ...(note ? { note } : {}),
        ...(change ? { change } : {}),
        ...(asset ? { asset } : {}),
      });
    });
  }

  if (errs.length > before) return null;
  const board: Board = { aspect, frames };
  if (byteLength(serializeBoard(board)) > BOARD_JSON_MAX) {
    errs.push(`${w} が大きすぎます（保存する形で ${BOARD_JSON_MAX / 1024}KB まで）`);
    return null;
  }
  return board;
}

// ---- 保存の形 ----

/** 保存する文字：キーの順は、検査が作った順（board：`aspect,frames`・frame：`id,image,title,caption,note,change,asset`・asset：`w,h,sha,rev,hist`・hist：`image,w,h,sha,rev`）・2 字下げ・末尾の改行 */
export const serializeBoard = (board: Board): string => `${JSON.stringify(board, null, 2)}\n`;

/** 保存したファイルを読む（寛容に：未知のキーは捨てる・`asset` を読む。壊れていれば null）。画面・サーバーが、保存した版から、検査済みの形を作る */
export function readBoard(text: string): Board | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  return normBoard(raw, 'board', [], { lenient: true });
}

// ---- 位置の手がかり・フレームへの印 ----

/**
 * その印（`BoardRef`）の、フレームの手がかり（位置 `n`・題 `title`・画像の版 `rev`）を、いまのボードから付け直した印。`frame.id` が、このボードになければ null。
 * `image`：`image` を渡さなければ（AI の `threads[].anchor.board = { frame: { id } }`）、いまの画像。`marks` は、そのまま
 */
export function boardRefOf(
  board: Board,
  ref: { frame: { id: string; image?: string }; marks?: BoardRef['marks'] },
): BoardRef | null {
  const at = board.frames.findIndex((f) => f.id === ref.frame.id);
  const f = board.frames[at];
  if (!f) return null;
  const title = Array.from(f.title).slice(0, BOARD_REF_TITLE_MAX).join('');
  const frame: BoardFrameRef = {
    id: f.id,
    image: ref.frame.image ?? f.image,
    n: at + 1,
    title,
    ...(f.asset ? { rev: f.asset.rev } : {}),
  };
  return { frame, ...(ref.marks?.length ? { marks: ref.marks } : {}) };
}

// ---- 番号 ----

/** 番号を数えるスレッドの、読む部分（`Thread` が、そのまま渡せる） */
export type BoardNoThread = Pick<Thread, 'id' | 'page' | 'origin'> & {
  anchor: Pick<NonNullable<Thread['anchor']>, 'board'> | null;
};

const threadSeq = (id: string): number => {
  const m = /^t(\d+)$/.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
};

/**
 * **番号**＝そのフレーム（`frame.id`）の、人が作った・印が 1 つ以上あるコメントを、スレッドの作った順（`t<数>` の数）に並べた、1 からの位置。**画像の版（`image`）をまたいで数える**。
 * 印のないコメント（全体・ラベル・AI の質問）は、数えない（`null`）。スレッドを削除すると、後ろの番号が、1 つずつ繰り上がる。画面（丸・パネル）とサーバー（`submit` の `no`）が、この 1 つの関数を使う
 */
export function boardNo(
  threads: readonly BoardNoThread[],
  page: string,
  frameId: string,
  threadId: string,
): number | null {
  const counted = threads
    .filter(
      (t) => t.page === page && t.origin === 'user' && t.anchor?.board?.frame.id === frameId && hasMarks(t.anchor),
    )
    .sort((a, b) => threadSeq(a.id) - threadSeq(b.id));
  const at = counted.findIndex((t) => t.id === threadId);
  return at < 0 ? null : at + 1;
}

/**
 * **送る画像に入る印を持つコメントか**：人が作った・印がある・**最初の発言が、自分の（人の）未送信の発言**（印は、最初の発言と同時に作られる：送信済みの印は、もう送った）・未解決。
 * 画面（`sendPlan`：送る画像の合成）とサーバー（`submit`：送る画像の対応・`no`・`composite`）が、この 1 つの関数を使う：続報（返信）だけ・解決の変更だけのコメントには、送る画像も番号も付かない
 */
export function sendsMarks(t: Pick<Thread, 'origin' | 'anchor' | 'resolved' | 'messages'>): boolean {
  const first = t.messages[0];
  return t.origin === 'user' && hasMarks(t.anchor) && !t.resolved && first?.author === 'user' && !first.sent;
}

// ---- 位置の探し直し（版をまたぐ） ----

/**
 * `locateBoard` の結果：`same`（`id` が一致し、画像も同じ：印を、画像の上に描く）・`older`（`id` は一致するが、画像が新しくなった：印は、前の画像のもの。画像の上には描かない）・
 * `moved`（`id` はないが、題が、ちょうど 1 つ一致：自動で付け替えて見せてよい）・`review`（近い題はあるが、確かめる）・`orphan`（見つからない）。
 * `index`：`frames` の添字（`orphan` は −1）・`candidates`：近いものの添字（3 つまで。`review` のとき）・`image`：`same`・`older`・`moved` のとき、付けた画像が、そのフレームの現在の画像と同じか・
 * `rev`：`older`（`moved` で画像が違うときも）で、付けた画像が `asset.hist` にあれば、その画像の版（「v n への印」。なければ null：「前の画像への印」で、比較はない）
 */
export interface BoardLoc {
  state: 'same' | 'older' | 'moved' | 'review' | 'orphan';
  index: number;
  candidates: number[];
  image?: 'same' | 'older';
  rev?: number | null;
}

const orphan: BoardLoc = { state: 'orphan', index: -1, candidates: [] };

/** 付けた画像（`ref.image`）と、そのフレームの現在の画像の比べ：`same`／`older`（`hist` の `rev`、なければ null） */
function imageOf(ref: Pick<BoardFrameRef, 'image'>, f: BoardFrame): Pick<BoardLoc, 'image' | 'rev'> {
  if (ref.image === f.image) return { image: 'same' };
  return { image: 'older', rev: f.asset?.hist.find((h) => h.image === ref.image)?.rev ?? null };
}

/**
 * コメントの付け先（フレーム）の位置を、いまの版の `board` から探す（保存しない。表示のたびに計算：F70・`locateFlow` と同じ）。
 * ①`id` が一致 → 画像が同じなら `same`・違えば `older` ②なければ、題が一致（1 つだけ）→ `moved` ③なければ、題の近さが `LOCATE_NEAR` 以上のものがあれば `review`（候補は、近い順に 3 つまで）④なければ `orphan`。
 * `review` を、自動では付け直さない（F77・ADR-0086 と同じ：`reanchor` が、ボードの位置を受けない）
 */
export function locateBoard(ref: BoardFrameRef, board: Board): BoardLoc {
  const at = board.frames.findIndex((f) => f.id === ref.id);
  const found = board.frames[at];
  if (found) {
    const img = imageOf(ref, found);
    return { state: img.image === 'same' ? 'same' : 'older', index: at, candidates: [], ...img };
  }
  const title = typeof ref.title === 'string' ? normTitle(ref.title) : '';
  if (!title) return orphan;
  const same: number[] = [];
  const scored: Array<{ i: number; score: number }> = [];
  board.frames.forEach((f, i) => {
    if (normTitle(f.title) === title) same.push(i);
    const score = titleNear(title, f.title);
    if (score >= LOCATE_NEAR) scored.push({ i, score });
  });
  if (same.length === 1) {
    const i = same[0] as number;
    return { state: 'moved', index: i, candidates: [], ...imageOf(ref, board.frames[i] as BoardFrame) };
  }
  const candidates = scored
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, CANDIDATES_MAX)
    .map((x) => x.i);
  return candidates.length ? { state: 'review', index: candidates[0] as number, candidates } : orphan;
}

// ---- 版の突き合わせ ----

export const BOARD_FRAME_FIELDS = ['image', 'title', 'caption', 'note', 'change'] as const;
export type BoardFrameField = (typeof BOARD_FRAME_FIELDS)[number];

/** 1 行：`id`・`kind`（`same`＝変わらない・`changed`＝対応するが、変わった項目がある・`added`＝次にだけ・`removed`＝前にだけ）・`fields`＝変わった項目（`changed` のとき）・`imageChanged`＝画像が新しくなった（名前か中身のハッシュが違う）・`prev`・`next`＝それぞれの版での添字 */
export interface BoardDiffRow {
  id: string;
  kind: 'same' | 'changed' | 'added' | 'removed';
  fields: BoardFrameField[];
  imageChanged: boolean;
  prev: number | null;
  next: number | null;
}

/**
 * `frames`：次の版の順の行に、前の版にだけあるもの（`removed`）を、前の版で直前にあった行のあとに入れたもの（先頭にあったものは、先頭）。
 * `counts`：`kept`＝両方にあるもの（`same`＋`changed`）・`imageChanged`・`reordered`＝両方にあるフレームの、順番が変わった・`aspectChanged`
 */
export interface BoardDiff {
  frames: BoardDiffRow[];
  counts: { kept: number; added: number; removed: number; imageChanged: number };
  reordered: boolean;
  aspectChanged: boolean;
}

/**
 * 前の版と次の版を、`id` で突き合わせる（純粋）。`apply` の出力の要約と、画面の「変更を重ねる」が使う。
 * 画像が新しい：画像の名前が違う・どちらにも `asset` があり、`sha` が違う
 */
export function diffBoards(prev: Board, next: Board): BoardDiff {
  const counts = { kept: 0, added: 0, removed: 0, imageChanged: 0 };
  const frames = alignById(
    prev.frames.map((f) => f.id),
    next.frames.map((f) => f.id),
  ).map(({ id, prev: pi, next: ni }): BoardDiffRow => {
    if (ni === null) {
      counts.removed++;
      return { id, kind: 'removed', fields: [], imageChanged: false, prev: pi, next: null };
    }
    if (pi === null) {
      counts.added++;
      return { id, kind: 'added', fields: [], imageChanged: false, prev: null, next: ni };
    }
    const a = prev.frames[pi] as BoardFrame;
    const b = next.frames[ni] as BoardFrame;
    const fields = BOARD_FRAME_FIELDS.filter((k) => a[k] !== b[k]);
    const imageChanged = a.image !== b.image || (!!a.asset && !!b.asset && a.asset.sha !== b.asset.sha);
    counts.kept++;
    if (imageChanged) counts.imageChanged++;
    return { id, kind: fields.length ? 'changed' : 'same', fields, imageChanged, prev: pi, next: ni };
  });
  const prevIds = new Set(prev.frames.map((f) => f.id));
  const nextIds = new Set(next.frames.map((f) => f.id));
  const order = (b: Board, other: Set<string>): string =>
    b.frames
      .filter((f) => other.has(f.id))
      .map((f) => f.id)
      .join('\n');
  return {
    frames,
    counts,
    reordered: order(prev, nextIds) !== order(next, prevIds),
    aspectChanged: prev.aspect !== next.aspect,
  };
}
