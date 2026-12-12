// 最大表示（F74）の部品：左右の端の取っ手（押すと、その欄が、本文の上に重なって開く）・小さな帯（`MaxBar`）。欄そのもの（`#side`・`#threads`）は、**移さない・複製しない**（状態を 2 つにしない）：
// `styles/app.css` の最大表示のブロックが、`position: fixed`・画面の端・`transform` で重ねる（本文の幅は、欄の開閉で変わらない＝印の位置がずれない）。開閉の状態は `stage.drawer`（同時に開くのは 1 つ）。
// 閉じる：欄の外を押す・Esc（`lib/escape.ts` の段）・取っ手をもう一度押す・左の欄の中のリンク（ページへ移る）。開いたら、フォーカスを欄の中へ移し、閉じたら、開いたボタンへ戻す（`App.tsx` の `useLayoutReset` の流儀）。
// 拡大表示（`#lightbox`：50）が開いている間は、取っ手・欄・帯を隠す（CSS：`visibility: hidden`。F56 の規則：押せないものを、上に残さない）。
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { View } from '../lib/view';
import type { MaxDrawer } from '../store/slices/stage';
import { useUi } from '../store/ui';
import { MaxBar } from './MaxBar';

const DRAWER_ID: Record<MaxDrawer, string> = { side: 'side', panel: 'threads' };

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
export function MaxChrome({ view }: { view: View | null }) {
  const max = useUi((s) => s.max);
  const drawer = useUi((s) => s.drawer);
  useDrawerClose(max ? drawer : null);
  if (!max) return null;
  return (
    <>
      <Handle side="side" open={drawer === 'side'} />
      <Handle side="panel" open={drawer === 'panel'} />
      <MaxBar view={view} />
    </>
  );
}

/** 左右の端の取っ手。欄が開いている間は、欄の縁に付いてくる（欄の下に隠れない：もう一度押して、閉じられる） */
function Handle({ side, open }: { side: MaxDrawer; open: boolean }) {
  const left = side === 'side';
  const name = left ? '左の一覧' : '右のコメント欄';
  const Icon = left === open ? ChevronLeft : ChevronRight; // 左：閉じていれば ›・開いていれば ‹／右：閉じていれば ‹・開いていれば ›
  return (
    <button
      type="button"
      className={`max-handle max-handle-${left ? 'l' : 'r'}${open ? ' open' : ''}`}
      aria-label={`${name}を${open ? '閉じる' : '開く'}`}
      aria-expanded={open}
      aria-controls={DRAWER_ID[side]}
      title={`${name}を${open ? '閉じる' : '、本文の上に重ねて開く'}`}
      onClick={() => useUi.getState().toggleDrawer(side)}
    >
      <Icon aria-hidden="true" focusable="false" />
    </button>
  );
}

/**
 * 重ねて開いた欄（`drawer`）の閉じ方と、フォーカス。欄の外を押す・左の欄の中のリンクを押す：閉じる。
 * 開いたとき、フォーカスが開いたボタン（取っ手・帯のボタン）にあれば、欄の中へ移す（欄の最初の押せるもの。左は、いまのトピック）。閉じたとき、フォーカスが欄の中（か、失われた）なら、開いたボタンへ戻す
 */
function useDrawerClose(drawer: MaxDrawer | null): void {
  const opener = useRef<HTMLElement | null>(null);
  const was = useRef<MaxDrawer | null>(null);

  useEffect(() => {
    const before = was.current;
    was.current = drawer;
    if (drawer && !before) {
      const from = document.activeElement;
      opener.current = from instanceof HTMLButtonElement ? from : null;
      const box = document.getElementById(DRAWER_ID[drawer]);
      if (opener.current && box)
        (
          box.querySelector<HTMLElement>('li.cur > a') ?? box.querySelector<HTMLElement>('a, button, textarea, input')
        )?.focus({ preventScroll: true });
    } else if (!drawer && before) {
      const box = document.getElementById(DRAWER_ID[before]);
      const lost = document.activeElement === document.body || !!box?.contains(document.activeElement);
      if (lost) opener.current?.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [drawer]);

  useEffect(() => {
    if (!drawer) return;
    const close = (): void => useUi.getState().closeDrawer();
    const onDown = (e: PointerEvent): void => {
      if (!(e.target instanceof Element)) return;
      // 欄の中・取っ手・帯・浮かぶカードは、外ではない（取っ手は、自分で開閉する）
      if (e.target.closest(`#${DRAWER_ID[drawer]}, .max-handle, .max-bar, .max-pop`)) return;
      close();
    };
    const onClick = (e: MouseEvent): void => {
      if (drawer === 'side' && e.target instanceof Element && e.target.closest('#side a')) close();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('click', onClick);
    };
  }, [drawer]);
}
