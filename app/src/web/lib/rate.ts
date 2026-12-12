// 枠・キーから届く入力の、頻度の上限（1 秒の窓）。資料の JS が、偽の通知を連打しても、画面が詰まらない・できることが増えない、ための共通の部品。
// 時刻は `now()` で読む（既定は `Date.now()`：フェイクタイマーが効くよう、呼ぶたびに読む）。

/** 1 秒あたり `perSec` 回までを通す。超えた分は通さない（数えない）。`retryIn`：次に通るまでの時間（ms） */
export interface RateWindow {
  allow(): boolean;
  retryIn(): number;
}

const RATE_WINDOW_MS = 1000;

export function rateWindow(perSec: number, now: () => number = () => Date.now()): RateWindow {
  let times: number[] = [];
  return {
    allow() {
      const t = now();
      times = times.filter((x) => t - x < RATE_WINDOW_MS);
      if (times.length >= perSec) return false;
      times.push(t);
      return true;
    },
    retryIn: () => Math.max(0, (times[0] ?? 0) + RATE_WINDOW_MS - now()),
  };
}

/**
 * 1 秒に `perSec` 回まで、すぐ `handle` に渡す。超えた分は、**最後の 1 つだけ**覚えて、窓が空いたあとで渡す（捨てると、親が古い値のまま止まる）。
 * より新しいものが先に通ったら、覚えていたものは古いので捨てる。`dispose`：覚えているものとタイマーを捨てる（以後、何も渡さない）
 */
export function holdLast<T extends object>(
  perSec: number,
  handle: (data: T) => void,
): { push(data: T): void; dispose(): void } {
  const rate = rateWindow(perSec);
  let held: T | null = null;
  let timer = 0;
  const release = (): void => {
    timer = 0;
    const h = held;
    held = null;
    if (h) push(h);
  };
  function push(data: T): void {
    if (!rate.allow()) {
      held = data;
      if (!timer) timer = window.setTimeout(release, rate.retryIn());
      return;
    }
    held = null;
    window.clearTimeout(timer);
    timer = 0;
    handle(data);
  }
  return {
    push,
    dispose() {
      window.clearTimeout(timer);
      timer = 0;
      held = null;
    },
  };
}
