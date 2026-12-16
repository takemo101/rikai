// 窓の幅の条件（`max-width: 760px` など）が、いま真か：窓の大きさが変わると、描き直す（CSS の `@media` では決められない見せ方：並べる比較を、上下にする）。`matchMedia` がない環境（jsdom）では、偽。
import { useSyncExternalStore } from 'react';

export function useMatchMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window.matchMedia !== 'function') return () => undefined;
      const m = window.matchMedia(query);
      m.addEventListener('change', notify);
      return () => m.removeEventListener('change', notify);
    },
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false,
  );
}
