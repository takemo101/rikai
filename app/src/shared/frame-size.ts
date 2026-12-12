// 枠（html-app・完全な HTML のページ）が知らせた高さの検査（画面の側の、橋が使う。DOM に触れない純粋な関数）。余分なキーのあるメッセージは、捨てる（他の検査〔`htmlapp-bridge.ts`〕と同じ：橋が送る形は、固定）。
import { exactKeys, isObj, parseBare } from './frame-check';

/** 枠の高さの上下限（px）。枠が知らせた値は、この範囲に収める。上限は html-app の枠の既定（完全な HTML のページは、`PAGE_MAX_HEIGHT`〔`htmlpage-bridge.ts`〕を渡す） */
export const MIN_HEIGHT = 120;
export const MAX_HEIGHT = 2400;

/** 枠が知らせた高さの検査：`{ __rikai: 1, type: 'resize', height }`（この 3 つのキーだけ：余分なキーは、捨てる）。数（有限・正）だけ。整数に丸めて、`MIN_HEIGHT`〜`max`（既定 `MAX_HEIGHT`）に収める。それ以外は null */
export function parseResize(data: unknown, max: number = MAX_HEIGHT): number | null {
  if (!isObj(data) || data.__rikai !== 1 || data.type !== 'resize' || !exactKeys(data, ['__rikai', 'type', 'height']))
    return null;
  const h = data.height;
  if (typeof h !== 'number' || !Number.isFinite(h) || h <= 0) return null;
  return Math.min(max, Math.max(MIN_HEIGHT, Math.round(h)));
}

/**
 * 枠が知らせた「窓の高さに固定してほしい」の検査：`{ __rikai: 1, type: 'pin' }`（内容なし：この 2 つのキーだけ。余分なキーは、捨てる）。
 * 完全な HTML のページの枠の橋が、`100vh` の循環（枠の高さを増やすと、中身が、同じ以上に伸びる）を検出したときに、1 回送る。高さは、画面が決める（枠の言う値は、使わない）
 */
export const parsePin = (data: unknown): boolean => parseBare(data, 'pin');
