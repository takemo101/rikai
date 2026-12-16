// 配置した結果の型と、固定の大きさ（F77）。**配置のライブラリ（dagre）を含む `layout.ts` と、分ける**：画面の部品（カード・線・キャンバス）は、ここだけを import する
// （`layout.ts` は、フローを開いたときだけ、動的に読む：画面の部品が、`layout.ts` を静的に import すると、動的な読み込みの意味がなくなる）。型と定数だけ：依存なし。
import type { FlowCard, FlowDirection, FlowEdge } from '../../shared/flow';

/** カード（固定の大きさ）・線の札（px）。文字の長さで変えない：配置が、動かない */
export const CARD_W = 240;
export const CARD_H = 108;
export const LABEL_W = 96;
export const LABEL_H = 24;

/** 判断の形：左右の角を切った六角形（カードの SVG の `points`：画面の `FlowCard`・書き出しの `exportFlowDom` が使う） */
export const DECISION_POINTS = `${CARD_H / 2.4},0 ${CARD_W - CARD_H / 2.4},0 ${CARD_W},${CARD_H / 2} ${CARD_W - CARD_H / 2.4},${CARD_H} ${CARD_H / 2.4},${CARD_H} 0,${CARD_H / 2}`;

/** 矢じりの大きさ（世界の座標 px：線の太さに依らず、読める大きさ）。選んだ線は、少し大きい（画面の `marker`・書き出しの `<path>`） */
export const MARKER_SIZE = { plain: 12, rel: 12, sel: 15 } as const;

/** 矢じりの形：10×10 の絵を、基準点（`refX`・`refY`）で線の終点に合わせる。先端は基準点の 1 先（`tip`）・底は 9 手前（`back`）の両側 4（`half`）。画面の `marker` の `path` と、書き出しの `arrowHead` が、同じ形を作る */
export const ARROW = { box: 10, refX: 9, refY: 5, tip: 1, back: -9, half: 4 } as const;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 配置したカード：`x`・`y` は、左上（世界の座標） */
export interface LaidCard extends Rect {
  card: FlowCard;
}

/** 配置した線：`points`＝端から端までの点列（カードの縁から）・`label`＝線の札の位置（`label`・`condition` のある線だけ） */
export interface LaidEdge {
  /** 書いた `id`、なければ導いた ID（`edgeIdOf`） */
  id: string;
  edge: FlowEdge;
  points: Array<{ x: number; y: number }>;
  label: Rect | null;
}

export interface FlowLayout {
  direction: FlowDirection;
  /** 原本の順 */
  cards: LaidCard[];
  edges: LaidEdge[];
  /** 全体の外接（カード・線の札・経路の点）。空のフローは、0 の大きさ */
  bounds: Rect;
}
