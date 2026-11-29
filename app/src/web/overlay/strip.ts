// 密度ストリップ（本文の右端の細い縦の帯）の、純粋な計算（測定を含まない）：jsdom で試せる。
// 目盛り＝コメントのスレッド 1 つ。位置は、本文全体の高さ（`#docscroll` の `scrollHeight`）に対する割合。色・長さ・太さの 3 つで、種類を言う（色だけに頼らない）。
import type { Thread } from '../../shared/types';
import { clamp } from '../lib/geom';
import { threadStatus } from '../panel/logic';

/** 目盛りの種類。mine＝あなたの番（AI の返信・未回答の質問。カードの札 `new`・`yours`）・open＝未解決・resolved＝解決済み */
export type TickKind = 'mine' | 'open' | 'resolved';

export const TICK_LABEL: Readonly<Record<TickKind, string>> = {
  mine: 'あなたの番',
  open: '未解決',
  resolved: '解決済み',
};

/** 帯の幅・本文の右端（スクロールバーの内側）からの距離（px） */
export const STRIP_W = 14;
export const STRIP_GAP = 6;
/** 帯を出すのに要る、本文（`#article`）の右の空き（px）。帯と、その外側の隙間が収まらない狭い窓・広げた右パネルでは、本文に重ねず、出さない */
export const STRIP_ROOM = STRIP_W + STRIP_GAP + 2;
/** 帯の上下の余白（px）。下は、右下に浮かぶ「範囲を選ぶ」ボタン（`#regbtn`）に、目盛りを隠させない分 */
export const STRIP_INSET_TOP = 8;
export const STRIP_INSET_BOTTOM = 60;

/** スレッドの種類：解決済み → resolved・カードの札が「AI の返信」「未回答の質問」→ mine（あなたの番）・それ以外 → open */
export function tickKind(t: Pick<Thread, 'resolved' | 'messages'>, pending: readonly number[] = []): TickKind {
  if (t.resolved) return 'resolved';
  const [, cls] = threadStatus(t, pending);
  return cls === 'new' || cls === 'yours' ? 'mine' : 'open';
}

/** 本文全体の高さに対する位置（0〜1）。`top`・`scrollerTop`：ビューポートでの、対象の上端・`#docscroll` の上端。高さが 0 以下・数が有限でないときは 0 */
export function docRatio(top: number, scrollerTop: number, scrollTop: number, scrollHeight: number): number {
  if (!(scrollHeight > 0)) return 0;
  const r = (top - scrollerTop + scrollTop) / scrollHeight;
  return Number.isFinite(r) ? clamp(r, 0, 1) : 0;
}

/** 見えている範囲（帯の中の薄い枠）：上端と高さの、帯の高さに対する割合（0〜1）。本文が 1 画面に収まるときは、全体 */
export function viewportOf(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): { top: number; height: number } {
  if (!(scrollHeight > clientHeight) || !(clientHeight > 0)) return { top: 0, height: 1 };
  const height = clamp(clientHeight / scrollHeight, 0, 1);
  return { top: clamp(scrollTop / scrollHeight, 0, 1 - height), height };
}

/**
 * 帯を出すか。目盛りが 1 つもない・本文が 1 画面に収まる（概観が要らない。目盛りの先は、番号の丸ですでに見えている）・本文の右の空きが足りない（本文に重なる）・
 * 帯の高さが取れないときは、出さない
 */
export function stripShown(i: {
  count: number;
  scrollHeight: number;
  clientHeight: number;
  room: number;
  stripHeight: number;
}): boolean {
  return i.count > 0 && i.scrollHeight - i.clientHeight > 1 && i.room >= STRIP_ROOM && i.stripHeight >= 24;
}

/** 目盛りの順（位置の順・同じ位置は、番号の順）。キーボードの移動の順 */
export function orderTicks<T extends { ratio: number; n: number }>(ticks: readonly T[]): T[] {
  return [...ticks].sort((a, b) => a.ratio - b.ratio || a.n - b.n);
}

/**
 * Tab の止まる 1 つ（roving tabindex。目盛りの数だけ Tab 順を長くしない）：直前にフォーカスしたもの・なければ、選んでいるスレッド・「あなたの番」の最初・先頭。
 * `ids`：表示順の ID
 */
export function tabStop(
  ids: readonly string[],
  last: string | null,
  active: string | null,
  mine: (id: string) => boolean,
): string | null {
  if (last && ids.includes(last)) return last;
  if (active && ids.includes(active)) return active;
  return ids.find(mine) ?? ids[0] ?? null;
}

/** 矢印キー・Home・End での、次の位置（範囲の外へは出ない。他のキーは null） */
export function stepIndex(key: string, i: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return Math.min(count - 1, i + 1);
    case 'ArrowUp':
    case 'ArrowLeft':
      return Math.max(0, i - 1);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
