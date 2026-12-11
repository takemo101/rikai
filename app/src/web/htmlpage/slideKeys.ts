// スライド表示（F73）の矢印キー：**← ＝ 前へ・→ ＝ 次へ**（◀ ▶ と同じ `move`：端では何も起きない）。Home／End・↑ ↓・Space・PageUp／PageDown・Enter は、足さない（スクロール・ボタンの標準を壊さない）。
// 利用者の依頼（2026-12-12）：「スライド表示で、← → でスライドを移動できるようにしてほしい」（それまでの「新しいキーボードのショートカットを足さない」を、スライド表示について、利用者が改めた）。
// 入口は 2 つ：**画面（親）の `keydown`**（フォーカスが、本文・ボタン・何もない所にあるとき：`useSlideKeys`）・**枠の中の `keydown`**（舞台をクリックした・文を選んだあと：枠の中のキーは親に届かない：橋が `key` を送る → `pageSlides.ts` が `parseKey` で検査して、ここの `slideKeysBlocked` を通して `move`）。
// 効かない（標準を優先）：入力欄・`select`・動画・音声・編集できる要素・`SLIDE_KEY_ROLES` の `role`（スライダー・タブ・メニュー・リスト…）にフォーカスがあるとき・最大表示の浮かぶカードの中・ダイアログ／ポップオーバー／概観／拡大表示／比べる画面が開いているとき・
// 変換中（IME）・Ctrl／Alt／Meta／Shift つき・ほかの処理が `preventDefault` したあと・スライドが 0 枚・枠が読み込み中。押しっぱなし（`repeat`）は 200ms に 1 回まで・どの経路も 1 秒に 20 回まで（超えた分は捨てる）。
// 最大表示・全画面でも効く。帯（`useIdle`）は、画面のキー入力では、これまでどおり戻る（`keydown` の監視）：枠の中のキーでは、出さない。
import { useEffect } from 'react';
import { SLIDE_KEY_RATE, SLIDE_KEY_REPEAT_MS, SLIDE_KEY_ROLES, SLIDE_KEY_TAGS } from '../../shared/slides';
import { isImeKey } from '../lib/keys';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';

const TAGS: ReadonlySet<string> = new Set(SLIDE_KEY_TAGS);
const ROLES: ReadonlySet<string> = new Set(SLIDE_KEY_ROLES);
/** 開いているダイアログ・ポップオーバー（`<dialog open>`・`role="dialog"`・`aria-modal`・`popover` が開いている：`hidden` のまま置いてある拡大表示の枠〔`#lightbox`〕は、数えない） */
const OPEN_LAYER =
  'dialog[open], [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden]), [aria-modal="true"]:not([hidden]), [popover]:popover-open';
/** 最大表示の浮かぶカード（入力欄・スレッド）：中のボタン（添付・閉じる…）にフォーカスがあるときも、動かさない */
const FLOAT_CARD = '.max-pop';

/** そのキー（← →）の向き。修飾キーつき・変換中・ほかの処理が `preventDefault` 済みのものは null */
export function slideKeyDir(e: KeyboardEvent): 'prev' | 'next' | null {
  if (e.defaultPrevented) return null;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isImeKey(e)) return null;
  if (e.key === 'ArrowLeft') return 'prev';
  if (e.key === 'ArrowRight') return 'next';
  return null;
}

/** フォーカスのある要素が、← → を自分で使う（標準を優先する）か */
export function keyTargetBlocked(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  if (TAGS.has(el.localName)) return true;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  if (['', 'true', 'plaintext-only'].includes(el.getAttribute('contenteditable') ?? 'false')) return true; // `isContentEditable` を持たない環境（jsdom）
  const role = el.getAttribute('role')?.trim().split(/\s+/, 1)[0]?.toLowerCase();
  if (role && ROLES.has(role)) return true;
  return el.closest(FLOAT_CARD) !== null;
}

/** 画面の状態が、スライドを動かしてよいか（動かしてはいけない：スライドがない・読み込み中・概観・ダイアログ・拡大表示・比べる画面・浮かぶスレッド） */
export function slideKeysBlocked(): boolean {
  const s = useSlides.getState();
  if (!s.active || !s.ready || s.items.length === 0 || !s.move) return true;
  const u = useUi.getState();
  if (u.overview || u.dialog !== null || u.compare !== null || u.lightbox !== null || u.pop !== null) return true;
  return document.querySelector(OPEN_LAYER) !== null;
}

/** 頻度の絞り込み：どの経路も 1 秒に `SLIDE_KEY_RATE` 回まで・押しっぱなし（`repeat`）は `SLIDE_KEY_REPEAT_MS` に 1 回まで。通したら true。捨てるときは、数えない */
export function createKeyGate(now: () => number = () => Date.now()): { admit(repeat: boolean): boolean } {
  let times: number[] = [];
  let last = -Infinity;
  return {
    admit(repeat) {
      const t = now();
      if (repeat && t - last < SLIDE_KEY_REPEAT_MS) return false;
      times = times.filter((x) => t - x < 1000);
      if (times.length >= SLIDE_KEY_RATE) return false;
      times.push(t);
      last = t;
      return true;
    },
  };
}

/** `active`（スライド表示の本文）のあいだ、画面の `keydown`（バブリング：入力欄・スライダー・ほかの部品が先に `preventDefault` したら、引く）で、← → を `move` にする */
export function useSlideKeys(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const gate = createKeyGate();
    const onKey = (e: KeyboardEvent): void => {
      const dir = slideKeyDir(e);
      if (!dir || keyTargetBlocked(e.target) || keyTargetBlocked(document.activeElement) || slideKeysBlocked()) return;
      e.preventDefault(); // 横スクロールなどの標準は、ここでは起こさない（捨てる回も同じ）
      if (gate.admit(e.repeat)) useSlides.getState().move?.(dir);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
}
