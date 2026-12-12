// 最大表示（F74）で、**マウスを止めて約 2 秒たつと、下の操作帯・取っ手が、薄くなって消える**（`#app.idle`：`App.tsx` が、このフックの値を、クラスにする）。スライドの操作帯（`DeckBar`：SL1）も、同じ `.max-float`・同じ値を使う。
// 戻る：`pointermove`（マウス・ペン）・`pointerdown`・`keydown`・`focusin`／`focusout`。
// **消えない**：フォーカスが、`.max-float`（操作帯）の中にある間・ポインターが、その上にある間・進み具合の線をつかんで動かしている間（`scrubbing`）・**タッチ**（`pointerType === 'touch'`：指で押した直後は、マウスの動きが来ない。マウスが動くまで、消えない）。
// **解除漏れがない**：`active` が偽になる・アンマウント・タブが隠れる（`visibilitychange`）と、`clearTimeout` と、リスナーの解除を、必ず行う（`test/web/layout/useIdle.test.tsx`）。
import { useEffect, useRef, useState } from 'react';
import { slidesStore } from '../store/slides';

/** 消えるまでの時間（ms） */
export const IDLE_MS = 2000;

/** 既定の「消さない」判定：操作帯（`.max-float`）の上にポインターがある・中にフォーカスがある・**進み具合の線をつかんで動かしている**（ポインターを取り込んでいて、帯の外へ出ても、消さない） */
export function floatKept(): boolean {
  if (slidesStore.getState().scrubbing) return true;
  for (const el of document.querySelectorAll('.max-float')) {
    if (el.matches(':hover') || el.contains(document.activeElement)) return true;
  }
  return false;
}

/**
 * `active`（最大表示のとき）の間、`ms` の間、操作がなければ true。`keep`：その時点で、消さない理由があるか（既定：`floatKept`）。
 * 消さないと決めたあとは、次の操作（ポインターの動き・フォーカスの移動）で、数え直す
 */
export function useIdle(active: boolean, ms: number = IDLE_MS, keep: () => boolean = floatKept): boolean {
  const [idle, setIdle] = useState(false);
  const keepRef = useRef(keep);
  keepRef.current = keep;

  useEffect(() => {
    if (!active) {
      setIdle(false);
      return;
    }
    let timer = 0;
    let touch = false;
    const clear = (): void => {
      window.clearTimeout(timer);
      timer = 0;
    };
    const arm = (): void => {
      clear();
      timer = window.setTimeout(() => {
        timer = 0;
        if (!touch && !keepRef.current()) setIdle(true);
      }, ms);
    };
    const wake = (e?: Event): void => {
      if (e && 'pointerType' in e) touch = e.pointerType === 'touch';
      setIdle(false);
      arm();
    };
    const onVisibility = (): void => {
      if (document.hidden) {
        clear();
        setIdle(false);
      } else wake();
    };

    const events = ['pointermove', 'pointerdown', 'keydown', 'focusin', 'focusout'] as const;
    for (const t of events) document.addEventListener(t, wake, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    arm();
    return () => {
      clear();
      for (const t of events) document.removeEventListener(t, wake);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, ms]);

  return active && idle;
}
