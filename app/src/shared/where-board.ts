// ボードのページ（`kind: 'board'`）のコメントの位置の手がかり（`where`）：poll・pull の出力にだけ付ける。保存するデータは、変えない。
// コメントを付けた版の `vN.board.json` の中で、付け先（フレーム）の、**行**を求める（AI が `vN.board.json` を直すときの手がかり）。純粋（DOM・Node に触れない）。
//
// 保存した文字は、`serializeBoard` が作った決まった形（2 字下げ・キーの順・末尾の改行）：フレームは、`frames` の配列の中の、4 字下げの `{` から `}`（または `},`）まで
// （`asset`・`hist` の入れ子は、6 字・10 字下げなので、取り違えない）。パーサーは作らず、この**行の規則**だけで求める。
// **嘘の位置は出さない**：文字が決まった形でない（手で書き換えた）・数が合わない・`id` の行が合わないなら、null（`where` を出さない）。
import type { Board } from './board';
import type { Where } from './types';

/** 配列の中の、1 つの項目（オブジェクト）の行の範囲（1 始まり・開始と終了を含む） */
type LineRange = [number, number];

/** `frames` の各項目の行（保存した形の `vN.board.json`）。配列の順 */
export interface BoardIndex {
  frames: LineRange[];
  lines: string[];
}

/** 保存した文字から、フレームの行を求める（1 回だけ走査） */
export function indexBoard(text: string): BoardIndex {
  const lines = text.split('\n');
  const frames: LineRange[] = [];
  let inside = false;
  let start = 0;
  lines.forEach((line, i) => {
    if (line === '  "frames": [') inside = true;
    else if (line === '  ],' || line === '  ]') inside = false;
    else if (inside && line === '    {') start = i + 1;
    else if (inside && (line === '    }' || line === '    },') && start > 0) {
      frames.push([start, i + 1]);
      start = 0;
    }
  });
  return { frames, lines };
}

/**
 * 付け先（フレーム）の、`version` の `vN.board.json` の行。`board`：同じ文字を、`readBoard` で読んだもの（`id` から添字を引く）。
 * 見つからない・決められない（`id` がない・文字が決まった形でない）ときは、null
 */
export function whereOfBoard(text: string, board: Board, frameId: string, version: number): Where | null {
  const idx = indexBoard(text);
  if (idx.frames.length !== board.frames.length) return null;
  const at = board.frames.findIndex((f) => f.id === frameId);
  const range = idx.frames[at];
  // 決まった形なら、項目の 2 行目は、`"id"`（キーの順の先頭）
  if (!range || idx.lines[range[0]] !== `      "id": ${JSON.stringify(frameId)},`) return null;
  return { headings: [], lines: [range[0], range[1]], version };
}
