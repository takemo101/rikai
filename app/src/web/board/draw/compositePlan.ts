// 送る画像（F79）の、合成の計画：「元の画像＋未送信の印＋番号の丸」を、**描く命令の配列**にする、**純粋関数**（canvas・DOM に触れない）。描くのは `composite.ts`。
// **印の形は、画面と同じ `markGeom.markShape`**（SVG の `d`・色・太さ・白い縁取り）：画面は `<path d>`・合成は `new Path2D(d)`（同じ文字から描く：画面と、送る画像が、ずれない）。番号の丸・付箋ピンの文だけは、ここで作る命令。
// 座標・太さは、出力の大きさ（`w`×`h`）の px。同じ入力 → 同じ命令（テストで、座標・文字・色を固定する）。
import type { BoardMark } from '../../../shared/types';
import { markAnchor, markShape } from '../markGeom';

/** 出力の長い辺の候補：元の大きさと 1600px の小さい方から始め、PNG が 5MB を超えたら、1200・800 と縮める */
export const COMPOSITE_SIDES = [1600, 1200, 800] as const;

/** 番号の丸の色：送る画像に入るのは、未送信の印だけ（画面の「未送信＝琥珀」と同じ） */
export const BADGE_FILL = '#b45309';
/** 99 番まで：それ以上は「99+」 */
export const BADGE_MAX = 99;
/** 付箋の文の長さ（これを超えたら、`…` に切り詰める） */
const NOTE_CHARS = 14;

export interface CompositeEntry {
  /** 番号（`boardNo`：画面の丸・右のパネルのカード・`poll` の `no` と同じ） */
  no: number;
  marks: readonly BoardMark[];
}

type DrawOp =
  | { op: 'path'; d: string; stroke: string; width: number; halo: number; fill: string | null; haloFill: boolean }
  | { op: 'note'; x: number; y: number; w: number; h: number; radius: number; font: number; pad: number; text: string }
  | { op: 'badge'; x: number; y: number; r: number; ring: number; font: number; fill: string; label: string };

export interface CompositePlan {
  width: number;
  height: number;
  ops: DrawOp[];
}

/** 出力の大きさ：長い辺を `side` と、元の長い辺の小さい方にする（拡大はしない）。縦横比を保つ・1px 未満にしない */
export function compositeSize(natW: number, natH: number, side: number): { w: number; h: number } {
  const long = Math.max(natW, natH);
  const s = Math.min(1, side / long);
  return { w: Math.max(1, Math.round(natW * s)), h: Math.max(1, Math.round(natH * s)) };
}

/** 付箋の文：14 字まで（超えたら、13 字＋`…`）。幅は、ASCII を 0.55em・それ以外を 1em と見積もる（測らない：同じ入力 → 同じ幅） */
export function noteOf(text: string, font: number, pad: number): { text: string; w: number } {
  const cs = Array.from(text);
  const shown = cs.length > NOTE_CHARS ? `${cs.slice(0, NOTE_CHARS - 1).join('')}…` : text;
  let w = pad * 2;
  for (const c of shown) w += (c.charCodeAt(0) < 256 ? 0.55 : 1) * font;
  return { text: shown, w };
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** 番号の丸の文字：99 番まで・それ以上は「99+」 */
export const numberText = (no: number): string => (no > BADGE_MAX ? `${BADGE_MAX}+` : String(no));

/**
 * 合成の計画。順：すべての印（白い縁取り → 色）→ 付箋の文 → 番号の丸（丸が、いちばん上：印に隠れない）。
 * 丸は、最初の印の近く（`markAnchor`：付箋ピン＝点・矢印＝始点・ほかは外接の左上）・画像の中に収める。半径は、画像の幅に比例（800px の幅で 13px）
 */
export function compositePlan(w: number, h: number, entries: readonly CompositeEntry[]): CompositePlan {
  const ops: DrawOp[] = [];
  const notes: DrawOp[] = [];
  const badges: DrawOp[] = [];
  const r = round(Math.max(10, w * 0.0165));
  const font = round(r * 1.08);
  const noteFont = round(r * 0.95);
  const pad = round(noteFont * 0.5);
  for (const e of entries) {
    for (const m of e.marks) {
      const s = markShape(m, w, h);
      ops.push({
        op: 'path',
        d: s.d,
        stroke: s.stroke,
        width: round(s.width),
        halo: round(s.halo),
        fill: s.fill,
        haloFill: s.haloFill,
      });
      const p = m.points[0];
      if (m.kind === 'pin' && m.text && p) {
        const n = noteOf(m.text, noteFont, pad);
        const nh = round(noteFont * 1.6);
        const bx = p[0] * w;
        const by = p[1] * h;
        const right = bx + r * 1.4;
        const x = right + n.w > w ? Math.max(0, bx - r * 1.4 - n.w) : right;
        notes.push({
          op: 'note',
          x: round(x),
          y: round(Math.max(0, Math.min(h - nh, by - r * 0.9))),
          w: round(n.w),
          h: nh,
          radius: round(noteFont * 0.3),
          font: noteFont,
          pad,
          text: n.text,
        });
      }
    }
    const a = markAnchor(e.marks);
    if (a)
      badges.push({
        op: 'badge',
        x: round(Math.min(w - r, Math.max(r, a[0] * w))),
        y: round(Math.min(h - r, Math.max(r, a[1] * h))),
        r,
        ring: round(Math.max(1.5, r * 0.15)),
        font,
        fill: BADGE_FILL,
        label: numberText(e.no),
      });
  }
  return { width: w, height: h, ops: [...ops, ...notes, ...badges] };
}
