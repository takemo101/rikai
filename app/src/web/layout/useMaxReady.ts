import { useEffect, useState } from 'react';

/**
 * 最大表示に入って、2 フレームあとから true（`#app.max-ready`）。欄の開閉の動き（CSS の `transition`）は、このクラスの下だけ：
 * 入った瞬間に、畳まれる欄（左の一覧・右のコメント欄）が、横へ滑って消える動きを、出さない（出すのは、取っ手で開閉するときだけ）
 */
export function useMaxReady(max: boolean): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!max) {
      setReady(false);
      return;
    }
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [max]);
  return max && ready;
}
