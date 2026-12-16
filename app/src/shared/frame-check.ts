// 枠（html-app・完全な HTML のページ）から来た値の、検査の道具（`htmlapp-bridge.ts`・`frame-size.ts`・`htmlpage-bridge.ts` と、画面の受け口が共有する）。
// `flat`（空白の整形）・`byteLength` は、枠の検査の外（`flow.ts`・`where.ts`・`slides.ts`・`reveal.ts`・`anchor.ts`・`diff.ts`・`server/anchor.ts`）からも使う、`shared` の小さな共通の道具。
// 検査の流儀：手で書く・**自分の持つキーだけを読む**・余分なキーは捨てる（過不足なし）・返す値は新しく作ったオブジェクト。DOM に触れない純粋な関数だけ。
import type { Rect } from './types';

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const has = Object.prototype.hasOwnProperty;

/** 自分の持つキーが、ちょうどこの一覧（過不足なし）。継承したキー・余分なキー・足りないキーは、不可 */
export const exactKeys = (o: Obj, keys: readonly string[]): boolean => {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => has.call(o, k));
};

/** 余分なキーがない（own key が、許す名前だけ。**省略できるキー**があるときだけ使う：`frameMeta`。必須のキーがそろうことは、呼ぶ側が見る） */
export const onlyKeys = (o: Obj, allowed: readonly string[]): boolean =>
  Object.keys(o).every((k) => allowed.includes(k));

export const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** 有限の数で、`[min, max]` の中（それ以外は null）。`int` と違い、小数を許す */
export const fin = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;

/** `{ x, y, w, h }`（過不足なし・整数。`x`・`y` は ±`max`、`w`・`h` は 0〜`max`）の矩形。枠の種類ごとに、座標の上限 `max` が違う（`COORD_MAX`・`PAGE_COORD_MAX`）。返すのは新しいオブジェクト */
export function rectOf(v: unknown, max: number): Rect | null {
  if (!isObj(v) || !exactKeys(v, ['x', 'y', 'w', 'h'])) return null;
  const x = int(v.x, -max, max);
  const y = int(v.y, -max, max);
  const w = int(v.w, 0, max);
  const h = int(v.h, 0, max);
  return x === null || y === null || w === null || h === null ? null : { x, y, w, h };
}

/** 空白（改行・タブを含む）の連なりを 1 つの空白にして、前後を落とす */
export const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** UTF-8 のバイト数（`TextEncoder` は、ブラウザ・Node のどちらにもある） */
export const byteLength = (s: string): number => new TextEncoder().encode(s).length;

/** 内容のない知らせ（`{ __rikai: 1, type }` の 2 つのキーだけ。余分なキーは、不可）か：`esc`・`pin`・`pick-cancel`・`moved`・`over` */
export const parseBare = (data: unknown, type: string): boolean =>
  isObj(data) && data.__rikai === 1 && data.type === type && exactKeys(data, ['__rikai', 'type']);
