// スライド表示（F73）の、本文の領域（`#article.deck`：上のバー・舞台・操作帯・ラベル・解説欄の縦の積み）の、高さに関する決まり事と測り方。命令的な島（`PageFrame.tsx`）が使う。
// 解説欄の高さは、**固定**（スライドを移っても変わらない：舞台が揺れない）：本文の領域に対する割合（`rikai-ui` の `notesH`：`lib/notesHeight.ts`）× 本文の領域の高さ。範囲（最小 96px・最大 60% かつ舞台 280px）は、舞台以外の高さに依るので、CSS では決められない：ここで測る。
//   ・**測る**（`measureDeck`・`observeDeck`）：本文の領域の高さ（`total`）と、舞台・解説欄を除いた高さ（`other`：上のバー・操作帯・ラベル）。解説欄の今の高さ（畳む・広げる）に、よらない。`layout/SlideNotes.tsx` が、これで、欄の高さ・仕切りの範囲を決める。
//   ・**広げて始めてよいか**（`notesFit`）：設定した高さの解説欄を出しても、舞台が `STAGE_MIN_H` を下回らないとき。足りない窓では、畳んで始める（見出し行は、残る）。
//   ・**舞台の下の高さ**（`trackDeckUnder`）：浮かぶ「範囲を選ぶ」（`#regbtn`：`#doc` の右下の絶対位置）が、舞台の領域の隅に来るように、`#doc` の CSS 変数 `--deck-under` に、舞台の下の高さ（操作帯・ラベル・解説欄）を入れる。
//     スライド表示を離れる（枠を消す）と、変数を外す：通常のページの置き場所は、変わらない。
import { notesPx } from './notesHeight';

/** 舞台の高さの下限（px）：設定した高さの解説欄を出しても、舞台がこれを下回らない窓だけ、広げて始める（1920×1080 を 640×360 まで縮めた大きさ） */
export const STAGE_MIN_H = 360;
/** 舞台の下の高さを入れる CSS 変数（`#doc` に置く。`styles/app.css` の `#regbtn` が読む） */
export const DECK_UNDER_VAR = '--deck-under';
/** 最大表示で浮かぶ操作帯の上へ「範囲を選ぶ」を避けるときの、帯の高さに足す分（px）：帯の下の余白 18 ＋ すき間 8 − ボタンの下の余白 20 */
const FLOAT_LIFT = 6;

/** 本文の領域の、縦の積みの 3 つの要素：`host`＝本文の領域（`#article.deck`）・`stage`＝舞台の置き場・`notes`＝解説欄の置き場（空なら高さ 0） */
export interface DeckBox {
  host: HTMLElement;
  stage: HTMLElement;
  notes: HTMLElement;
}

/** 本文の領域の高さ（`total`）と、舞台・解説欄を除いた高さ（`other`：上のバー・操作帯・ラベルなど）・解説欄のいまの高さ（`notes`）。どれも整数（px）。ボードの説明欄（`board/useCapHeight.ts`）は、`host`＝舞台（`.bd-stage`）・`stage`＝画像の窓・`notes`＝説明欄で、同じ測り方を使う */
export interface DeckMetrics {
  total: number;
  other: number;
  notes: number;
}

/**
 * いまの寸法。`other` は、`total` から、舞台と解説欄の今の高さを引いて求める（解説欄を畳む・広げる・高さを変えても、変わらない）。測れない（高さ 0：レイアウトのない環境）ときは null
 */
export function measureDeck({ host, stage, notes }: DeckBox): DeckMetrics | null {
  const total = host.clientHeight;
  if (total === 0) return null;
  return { total, other: total - stage.offsetHeight - notes.offsetHeight, notes: notes.offsetHeight };
}

/**
 * 解説欄を、広げて始めてよいか。`ratio`：いま設定している割合。その高さの欄を出しても、舞台が `STAGE_MIN_H` 以上のとき。測れない（レイアウトのない環境）ときは、広げる。
 */
export function notesFit(box: DeckBox, ratio: number): boolean {
  const m = measureDeck(box);
  if (!m) return true;
  return m.total - m.other - notesPx(ratio, m.total, m.other) >= STAGE_MIN_H;
}

/**
 * 寸法が変わるたびに `onChange` を呼ぶ（`ResizeObserver`：窓の大きさ・操作帯の折り返し・解説欄の出入り）。呼ぶのは描く前（React が、同じフレームの描画で、反映する）。止める関数を返す。`ResizeObserver` がない環境では、何もしない
 */
export function observeDeck(box: DeckBox, onChange: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {};
  const ro = new ResizeObserver(onChange);
  ro.observe(box.host);
  ro.observe(box.stage);
  ro.observe(box.notes);
  return () => ro.disconnect();
}

/**
 * 舞台の下の高さを、`#doc` の `--deck-under` に入れ続ける（`ResizeObserver`：解説欄を畳む・広げる・スライドを移る・窓を変えるたびに、描く前に更新される）。止める関数は、変数を外す。
 * `#doc` がなければ（テスト）、何もしない
 */
export function trackDeckUnder(host: HTMLElement, stage: HTMLElement): () => void {
  const doc = host.closest<HTMLElement>('#doc');
  if (!doc) return () => {};
  let ro: ResizeObserver | null = null;
  let watched: HTMLElement | null = null; // 大きさを見ている帯
  const apply = (): void => {
    let under = doc.getBoundingClientRect().bottom - stage.getBoundingClientRect().bottom;
    // 最大表示：操作帯は、舞台の下の端に浮かぶ（場所を取らない）。「範囲を選ぶ」は、帯の上へ避ける（帯の高さ ＋ 帯の下の余白 18px ＋ すき間 8px − ボタンの下の余白 20px）
    const bar = host.querySelector<HTMLElement>('.max-float');
    if (bar && bar !== watched) {
      watched = bar;
      ro?.observe(bar); // 折り返しなどで高さが変わったら、測り直す
    }
    if (bar && getComputedStyle(bar).position === 'absolute') under += bar.offsetHeight + FLOAT_LIFT;
    doc.style.setProperty(DECK_UNDER_VAR, `${Math.max(0, Math.round(under * 100) / 100)}px`);
  };
  ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
  apply();
  ro?.observe(doc);
  ro?.observe(stage);
  // 帯は、あとから描かれる（React の根）・最大表示に入ると、浮かぶ：大きさ・置き場の変化を拾う
  const barHost = host.querySelector<HTMLElement>('.deck-barhost');
  const mo = barHost && typeof MutationObserver !== 'undefined' ? new MutationObserver(apply) : null;
  if (barHost) {
    mo?.observe(barHost, { childList: true, subtree: true });
    ro?.observe(barHost);
  }
  return () => {
    mo?.disconnect();
    ro?.disconnect();
    doc.style.removeProperty(DECK_UNDER_VAR);
  };
}
