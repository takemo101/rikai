// ワンクリックのラベル（`SlideLabels`・`BoardLabels`）の「押している間の門」：押したあと、結果（取り直したスレッド）が届くまで、同じラベルをもう一度押せなくする。
// ラベルの意味（どのスレッドを「押した状態」とするか・どう作るか）は、共有しない：ここは、門だけ。
import { useEffect, useRef, useState } from 'react';

/** 押したあと、結果が届くまで、同じラベルを押せなくする最長の時間（ms） */
const BUSY_MAX_MS = 3000;

/**
 * `sig`：押した状態の署名（変わったら、結果が届いたとして、すべて解除する）・`scopeKey`：どのスライド・フレームか（変わったら、同じく解除する）。
 * `held(id)`：いま押している間か（同じ描画の中の 2 度押しも防ぐので、状態でなく ref を見る）・`enter(id)`：押している間にする（最長 `BUSY_MAX_MS` で、自分で外れる）・`release(id)`：解除（タイマーも止める）。
 */
export function useLabelBusy<K extends string>(
  sig: string,
  scopeKey: unknown,
): {
  busy: ReadonlySet<K>;
  held: (id: K) => boolean;
  enter: (id: K) => void;
  release: (id: K) => void;
} {
  const [busy, setBusy] = useState<ReadonlySet<K>>(new Set());
  const held = useRef<Map<K, number>>(new Map());

  const release = (id: K): void => {
    window.clearTimeout(held.current.get(id));
    held.current.delete(id);
    setBusy(new Set(held.current.keys()));
  };
  const enter = (id: K): void => {
    held.current.set(
      id,
      window.setTimeout(() => release(id), BUSY_MAX_MS),
    );
    setBusy(new Set(held.current.keys()));
  };
  // 結果が届いた（押した状態が変わった）：押せるようにする。タイマーも止める（あとで、次の押下の門を外さない）
  // biome-ignore lint/correctness/useExhaustiveDependencies: sig・scopeKey が、押した状態の変化
  useEffect(() => {
    if (held.current.size) {
      for (const timer of held.current.values()) window.clearTimeout(timer);
      held.current.clear();
      setBusy(new Set());
    }
  }, [sig, scopeKey]);

  return { busy, held: (id) => held.current.has(id), enter, release };
}
