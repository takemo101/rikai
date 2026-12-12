import { useSlides } from '../store/slides';

/** 左の一覧に、スライドの一覧を出すか：このページ（`key`）の枠が、スライド表示で、スライドが 1 枚以上届いている */
export function useShowSlideList(key: string): boolean {
  return useSlides((s) => s.active && s.key === key && s.items.length > 0);
}
