// ボード（F78・F79）のコメント・送る画像の、サーバー側の規則：印の上限・最新の画像だけに付ける・送る画像と印のあるコメントの対応・番号。
// `actions.ts`（画面からの操作）が使う。ほかの操作とは状態を共有しない（`store` から、ページの情報・版のファイルを引くだけ）。
import fs from 'node:fs';
import path from 'node:path';
import {
  BOARD_FRAMES_MAX,
  BOARD_ID,
  type Board,
  boardImageName,
  boardLabelOfText,
  boardNo,
  boardRefOf,
  readBoard,
  sendsMarks,
} from '../shared/board';
import { MARKS_PER_FRAME } from '../shared/boardMarks';
import type { Anchor, BoardRef, Meta, RoundBoardRef, Thread, ThreadsFile } from '../shared/types';
import { IMG_NAME_RE } from './image';
import type { Store } from './store';
import { HttpError } from './util';

/** ボードのフレーム全体を指す位置（ラベル・全体へのコメント）：`board` があり、印（`marks`）がなく、文・要素・範囲を持たない */
export const isFrameWide = (a: Anchor): boolean => !!a.board && !a.board.marks?.length && !a.quote && !a.sel && !a.rect;

/** `t` は、このページに、人が作った、同じ文の、未送信・メッセージ 1 つ（画像なし）のスレッドか（ラベルの重複。スライド全体の `sameSlideComment` と共通の部分：解決の扱いと、付け先の比べ方は、呼ぶ側） */
export function loneUnsentNote(t: Thread, page: string, text: string): boolean {
  const m = t.messages[0];
  return (
    t.page === page &&
    t.origin === 'user' &&
    t.messages.length === 1 &&
    m?.author === 'user' &&
    !m.sent &&
    !m.images?.length &&
    m.text === text
  );
}

/**
 * `t` は、このページのこのフレーム（同じ画像）に、人が作った、同じ文の、未送信・メッセージ 1 つ（画像なし）のスレッドか（ラベルの重複）。
 * 未解決に限る。**ただし「わかった」は、作ってすぐ解決にする**ので、解決済みでも、同じものと見る
 */
export function sameFrameComment(t: Thread, page: string, a: Anchor, text: string): boolean {
  return (
    loneUnsentNote(t, page, text) &&
    (!t.resolved || boardLabelOfText(text) === 'ok') &&
    !!t.anchor &&
    isFrameWide(t.anchor) &&
    t.anchor.board?.frame.id === a.board?.frame.id &&
    t.anchor.board?.frame.image === a.board?.frame.image
  );
}

/** `submit` の `boards[]` の 1 件（検査済み）：ボードの、送る画像 */
export interface BoardSend {
  page: string;
  frame: string;
  image: string;
  composite: string;
}

export function createBoardRules(store: Pick<Store, 'pageOf' | 'pageFileOf' | 'tdir'>) {
  const { tdir, pageFileOf } = store;

  /** ボードのページの、最新版のボード（読めなければ 500：壊れたファイル） */
  function latestBoard(meta: Meta, page: string): Board {
    const pg = store.pageOf(meta, page);
    if (!pg) throw new HttpError(400, 'ページがありません');
    const board = readBoard(fs.readFileSync(pageFileOf(meta, page, pg.versions), 'utf8'));
    if (!board) throw new HttpError(500, 'ボードの版のファイルを読めません（壊れています）');
    return board;
  }

  /** 同じ `(page, frame, image)` の、人の印（全コメントの合計。`except` のスレッドは数えない）に、`add` 個を足しても、`MARKS_PER_FRAME` 以内か。超えるなら 400。`comment`・`marks`・`restore` が、同じ数え方を使う */
  function assertMarksRoom(
    th: ThreadsFile,
    page: string,
    frame: { id: string; image: string },
    add: number,
    except?: string,
  ): void {
    const used = th.threads
      .filter(
        (t) =>
          t.id !== except &&
          t.page === page &&
          t.origin === 'user' &&
          t.anchor?.board?.frame.id === frame.id &&
          t.anchor.board.frame.image === frame.image,
      )
      .reduce((n, t) => n + (t.anchor?.board?.marks?.length ?? 0), 0);
    if (used + add > MARKS_PER_FRAME)
      throw new HttpError(400, `このフレームの、この画像への印は、${MARKS_PER_FRAME} 個までです（いま ${used} 個）`);
  }

  /**
   * ボードのフレームへのコメント（`anchor.board`）の検査：ボードのページで・フレームが最新版にあり・画像が現在の画像と同じ（最新の画像にだけ付けられる）・同じ `(page, frame, image)` の人の印が、合計 60 まで
   * （`except`：その数から除く、いまのスレッド。**ロックの下で数える**：同時の 2 つのコメントが、上限を競って越えない）。手がかり（`n`・`title`・`rev`）は、最新のボードの値で付け直した印を返す
   */
  function boardAnchorOf(meta: Meta, th: ThreadsFile, page: string, ref: BoardRef, except?: string): BoardRef {
    if (store.pageOf(meta, page)?.kind !== 'board')
      throw new HttpError(
        400,
        `${page} は、ボードのページではありません（フレームへのコメントは、ボードのページにだけ付けられます）`,
      );
    const board = latestBoard(meta, page);
    const frame = board.frames.find((f) => f.id === ref.frame.id);
    if (!frame) throw new HttpError(400, 'フレームが、最新版のボードにありません');
    if (frame.image !== ref.frame.image)
      throw new HttpError(400, 'このフレームの画像は、新しくなっています。最新の画像に付けてください');
    if (ref.marks?.length) assertMarksRoom(th, page, frame, ref.marks.length, except);
    return boardRefOf(board, ref) as BoardRef; // フレームは、上で見つかっている
  }

  /** `submit` の `boards[]` の検査（形・名前・`assets/` にあること・同じ `(page, frame, image)` が 1 枚）。送るコメントとの対応は、呼ぶ側が見る */
  function normBoardSends(slug: string, list: unknown): BoardSend[] {
    if (list == null) return [];
    if (!Array.isArray(list) || list.length > BOARD_FRAMES_MAX)
      throw new HttpError(400, `送る画像は、配列で、${BOARD_FRAMES_MAX} 件までです`);
    const seen = new Set<string>();
    return list.map((x, i) => {
      const w = `boards[${i}]`;
      if (!x || typeof x !== 'object' || Array.isArray(x))
        throw new HttpError(400, `${w} はオブジェクトで指定してください`);
      const o = x as Record<string, unknown>;
      const page = Object.hasOwn(o, 'page') ? o.page : undefined;
      const frame = Object.hasOwn(o, 'frame') ? o.frame : undefined;
      const image = Object.hasOwn(o, 'image') ? boardImageName(o.image) : null;
      const composite = Object.hasOwn(o, 'composite') ? o.composite : undefined;
      if (typeof page !== 'string' || typeof frame !== 'string' || !BOARD_ID.test(frame) || image === null)
        throw new HttpError(400, `${w} は { page, frame, image, composite } で指定してください`);
      if (typeof composite !== 'string' || !IMG_NAME_RE.test(composite))
        throw new HttpError(400, `${w}.composite の画像の名前が不正です`);
      if (!fs.existsSync(path.join(tdir(slug), 'assets', composite)))
        throw new HttpError(400, `${w}.composite の画像がありません`);
      const key = `${page}\0${frame}\0${image}`;
      if (seen.has(key)) throw new HttpError(400, `${w}: 同じフレーム・同じ画像の、送る画像が、2 枚あります`);
      seen.add(key);
      return { page, frame, image, composite };
    });
  }

  return { assertMarksRoom, boardAnchorOf, normBoardSends };
}

/**
 * 送る画像（`s`）は、このスレッドの位置（`board`）の、フレーム・画像か：**送る画像に入る印を持つコメントだけ**（`sendsMarks`：人が作った・印のある・最初の発言が未送信・未解決。画面の合成と、同じ条件。
 * AI が付けた印・送信済みへの続報だけ・解決の変更だけのコメントには、付かない）
 */
export const matchesSend = (t: Thread, s: BoardSend): boolean =>
  sendsMarks(t) && t.page === s.page && t.anchor?.board?.frame.id === s.frame && t.anchor.board.frame.image === s.image;

/**
 * 送った round に残る、ボードの位置：`frame`・`marks`（保存したとおり）・`no`（`boardNo`：印のあるコメントだけ）・`composite`（送る画像の絶対パス：同じフレーム・同じ画像の、印のあるコメントすべてに、同じもの）。
 * キーの順は `frame,marks,no,composite`
 */
export function roundBoardOf(t: Thread, th: ThreadsFile, sends: readonly BoardSend[], assets: string): RoundBoardRef {
  const ref = t.anchor?.board as BoardRef; // 呼ぶ側が、`anchor.board` を見ている
  // 番号・送る画像は、送る画像に入る印だけ（`sendsMarks`：画面の合成と同じ条件）。続報だけ・解決の変更だけのコメントの `marks` は、保存したとおり付くが、番号・画像は付かない
  const no = sendsMarks(t) ? boardNo(th.threads, t.page, ref.frame.id, t.id) : null;
  const send = sends.find((s) => matchesSend(t, s));
  return {
    frame: ref.frame,
    ...(ref.marks?.length ? { marks: ref.marks } : {}),
    ...(no !== null ? { no } : {}),
    ...(send ? { composite: path.join(assets, send.composite) } : {}),
  };
}
