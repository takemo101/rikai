import { useEffect } from 'react';

/** `on` の間、`document.body` にクラスを付ける（取っ手のドラッグ中に、全体を、選択できない・リサイズのカーソルにする：`body.resizing`・`body.resizing-row`）。外れる・`on` が偽になるとき、外す */
export function useBodyClass(name: string, on: boolean): void {
  useEffect(() => {
    document.body.classList.toggle(name, on);
    return () => document.body.classList.remove(name);
  }, [name, on]);
}
