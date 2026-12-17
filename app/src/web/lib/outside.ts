import { useEffect, useRef } from 'react';

/**
 * 外を押したら閉じる（焦点は、押した先のまま）。`pointerdown` を捕捉で `document` に付ける（押した先が止めても届く）。`active` が偽の間は、何も付けない。
 * `isInside`：押した先が「内」なら真（閉じない）。渡さなければ、どこを押しても閉じる。`close`・`isInside` は、描くたびに作り直されてよい（最新のものを使う）
 */
export function useOutsideClose(active: boolean, close: () => void, isInside?: (target: Element) => boolean): void {
  const latest = useRef({ close, isInside });
  latest.current = { close, isInside };
  useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent): void => {
      if (e.target instanceof Element && latest.current.isInside?.(e.target)) return;
      latest.current.close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [active]);
}
