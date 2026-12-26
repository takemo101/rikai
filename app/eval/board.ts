// SKILL.md の eval：ボードのページ（`references/board.md`）の採点。AI を呼ばない純粋関数だけ（ファイル・時刻に触れない）。
// AI が `apply` の `revisions[].board`・`pages[].board` に書いた**ボードの JSON**を、検査済みの形（本物の `normBoard`）にして見る：実際の表示ではなく、規約を守っているかの近似。
// 形そのもの（`id` の形・一意・画像の名前の規則・SVG・座標や印のキー・未知のキー・上限・画像の存在・形式）は、本物の `cmdApply` が断る（通らなければ valid の軸が 0）：ここでは作り直さない。
// ここで見るのは、`apply` が強制しない、**書き方の規約**：フレームの数・画像の使い回し・`id` の通し番号・版をまたぐ `id`・コメントのなかったフレームを直さない・
// 画像を変えたら新しい名前で出し `change` を書く・頼まれていない並べ替えをしない。比べる前の版は、本物の `diffBoards` を使う（書き写さない）。

import { type Board, type BoardFrame, diffBoards, normBoard, readBoard } from '../src/shared/board';
import { shownSlot, slotsOf } from '../src/shared/boardMedia';

/** 1 つのボードのフレームの数の目安（`board.md`：4〜30 個。少なすぎるなら Markdown の画像で足りる・多ければ、ボードを分ける） */
export const BOARD_GUIDE_MIN = 4;
export const BOARD_GUIDE_MAX = 30;

/** コメントのあったフレームの `id`（`poll` の `items[].anchor.board.frame.id`）。`confused`・`ok`：ワンクリックのラベル（「わからない」「わかった」）のもの */
export interface CommentedBoard {
  frames: string[];
  confused: string[];
  ok: string[];
}

/** `apply` を通った JSON（オブジェクト）を、検査済みのボードにする（通らなければ null） */
export function parseBoard(raw: unknown): Board | null {
  return normBoard(raw, 'board', []);
}

/** 保存した版のファイルの文字（`vN.board.json`）を、ボードにする（読めなければ null） */
export const savedBoard = (text: string | undefined): Board | null => (text ? readBoard(text) : null);

/** Markdown の欄に、ボードの JSON を書いていないか（ボードは `board` で渡す）：`frames` を持つ JSON のオブジェクトで始まる */
export const looksLikeBoardJson = (markdown: string): boolean =>
  /^\s*(?:```[a-z]*\s*)?\{[\s\S]*?"frames"\s*:\s*\[/.test(markdown);

/** `f1`・`c-2`・`step3`・`03` のような、通し番号だけの `id`（途中に足すと、全部ずれる） */
const SERIAL_ID = /^(?:[a-z]{0,6}[-_.:]?\d+)$/i;

const dup = (xs: string[]): string[] => xs.filter((x, i) => xs.indexOf(x) !== i);

/**
 * ボード 1 つの、規約の検査。`[通ったか, 落ちた理由]` の一覧（理由は、作り物の資料についての短い文）。
 * ①フレームの数（4〜30）②同じ画像を、複数のフレームに使っていない ③`id` が、通し番号でない ④題が、重複していない
 */
export function boardChecks(board: Board): [boolean, string][] {
  const n = board.frames.length;
  const images = dup(board.frames.map((f) => shownSlot(f).name));
  const serial = board.frames.filter((f) => SERIAL_ID.test(f.id)).map((f) => f.id);
  const titles = dup(board.frames.map((f) => f.title));
  return [
    [
      n >= BOARD_GUIDE_MIN && n <= BOARD_GUIDE_MAX,
      `フレームの数が、目安（${BOARD_GUIDE_MIN}〜${BOARD_GUIDE_MAX} 個）から外れている（${n} 個。少なければ Markdown の画像で足りる・多ければボードを分ける）`,
    ],
    [images.length === 0, `同じ画像を、複数のフレームに使っている（${[...new Set(images)].join('・')}）`],
    [serial.length === 0, `id が、通し番号になっている（${serial.join('・')}）：意味の分かる短い id にする`],
    [titles.length === 0, `同じ題のフレームがある（${[...new Set(titles)].join('・')}）`],
  ];
}

/**
 * 版を直したとき（`before`＝保存してある版・`after`＝AI の新しい版）の、`id` と、コメントのなかったフレームの扱い：
 * ①コメントのあったフレームの `id` が残っている ②コメントのなかったフレームも、`id` を変えた・消した（改名・振り直し）がない
 * ③コメントのなかったフレームの、画像・題を、理由なく変えていない ④頼まれていない並べ替えをしていない（`allowReorder` でないとき）
 */
export function boardIdChecks(
  before: Board,
  after: Board,
  commented: CommentedBoard,
  allowReorder = false,
): [boolean, string][] {
  const diff = diffBoards(before, after);
  const removed = new Set(diff.frames.filter((r) => r.kind === 'removed').map((r) => r.id));
  const lostCommented = commented.frames.filter((id) => removed.has(id));
  const lostOthers = [...removed].filter((id) => !commented.frames.includes(id));
  const touched = diff.frames
    .filter((r) => (r.kind === 'changed' || r.kind === 'same') && !commented.frames.includes(r.id))
    .filter((r) => ['image', 'video', 'takes', 'title'].some((k) => r.fields.includes(k as (typeof r.fields)[number])))
    .map((r) => r.id);
  return [
    [
      lostCommented.length === 0,
      `コメントのあったフレームの id を、変えた・消した（${lostCommented.join('・')}）：コメントが外れる`,
    ],
    [
      lostOthers.length === 0,
      `コメントのなかったフレームの id も、変えた・消した（${lostOthers.join('・')}）：改名・振り直しをしない`,
    ],
    [touched.length === 0, `コメントのなかったフレームの、画像か題を、理由なく変えた（${touched.join('・')}）`],
    [allowReorder || !diff.reordered, '頼まれていないのに、フレームの順番を入れ替えた'],
  ];
}

/**
 * 画像の扱い：①画像の名前を新しくしたフレームには、`change`（変えた理由）がある ②画像の名前が同じなのに、`change` を新しく書いていない
 * （同じ名前の画像の中身を書き換えると、`apply` が断る：新しい名前で出す）③新しい名前が、前の版の、別のフレームの画像の名前でない
 */
export function boardImageChecks(before: Board, after: Board): [boolean, string][] {
  const diff = diffBoards(before, after);
  const rows = diff.frames.filter((r) => r.kind !== 'added' && r.kind !== 'removed');
  const frame = (b: Board, id: string): BoardFrame => b.frames.find((f) => f.id === id) as BoardFrame;
  const names = (f: BoardFrame): string[] => slotsOf(f).map((s) => s.name);
  const noChange = rows.filter((r) => r.imageChanged && !frame(after, r.id).change).map((r) => r.id);
  const overwritten = rows
    .filter((r) => {
      const a = frame(before, r.id);
      const b = frame(after, r.id);
      return names(a).join('\0') === names(b).join('\0') && !!b.change && b.change !== a.change;
    })
    .map((r) => r.id);
  const stolen = rows
    .filter((r) => r.imageChanged)
    .filter((r) =>
      names(frame(after, r.id)).some((n) => before.frames.some((f) => f.id !== r.id && names(f).includes(n))),
    )
    .map((r) => r.id);
  return [
    [noChange.length === 0, `画像を新しくしたのに、change（変えた理由）がない（${noChange.join('・')}）`],
    [
      overwritten.length === 0,
      `画像の名前が同じなのに、画像を変えたと書いている（${overwritten.join('・')}）：同じ名前の画像の中身は、書き換えない。新しい名前で出す`,
    ],
    [stolen.length === 0, `別のフレームの画像の名前を、使っている（${stolen.join('・')}）`],
  ];
}

/**
 * 指示された直し：`touch`＝画像を、新しい名前で作り直すべきフレーム（コメントで画像を直すよう頼まれた）・`keep`＝画像・説明を、そのままにすべきフレーム（質問だけ・ラベル「わかった」）。
 * `confused`＝ワンクリックの「わからない」のフレーム：説明（`caption`・`note`）か画像を、直すべき
 */
export function boardRequestChecks(
  before: Board,
  after: Board,
  want: { touch?: readonly string[]; keep?: readonly string[]; confused?: readonly string[] },
): [boolean, string][] {
  const diff = diffBoards(before, after);
  const row = (id: string) => diff.frames.find((r) => r.id === id);
  const notRenewed = (want.touch ?? []).filter((id) => !row(id)?.imageChanged);
  const changed = (want.keep ?? []).filter((id) => {
    const r = row(id);
    return !!r && (r.imageChanged || r.fields.some((k) => k !== 'change'));
  });
  const unclear = (want.confused ?? []).filter((id) => {
    const r = row(id);
    return !r || !(r.imageChanged || r.fields.some((k) => k === 'caption' || k === 'note'));
  });
  return [
    [
      notRenewed.length === 0,
      `画像を直すよう頼まれたフレームの画像を、新しい名前で作り直していない（${notRenewed.join('・')}）`,
    ],
    [
      changed.length === 0,
      `質問だけ・「わかった」のフレームを、直している（${changed.join('・')}）：返信だけで答える／解決は人の判断`,
    ],
    [
      unclear.length === 0,
      `「わからない」のフレームの、説明（caption・note）も画像も、直していない（${unclear.join('・')}）`,
    ],
  ];
}

/** 動画ボードを作るときの規約：テイクのあるフレーム・表示秒（`sec`）を持つ静止画・通し再生の音楽 */
export function boardVideoChecks(board: Board): [boolean, string][] {
  return [
    [board.frames.some((f) => f.takes), '2 案を見比べるフレームに、takes がない'],
    [board.frames.some((f) => f.image !== undefined && f.sec !== undefined), '静止画のシーンに、表示秒（sec）がない'],
    [board.music !== undefined, '通し再生の音楽（music）がない'],
  ];
}
