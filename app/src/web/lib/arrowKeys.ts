// ← → のキー（スライド表示：`htmlpage/slideKeys.ts`・ボード：`board/boardNav.ts`）で、「標準を優先して、効かせない」規則：**純粋**（画面の状態〔どの画面が動かしてよいか〕・頻度の絞り込みは、各自）。
// 書き出しのボードのスクリプト（`exportBoardScript.ts` の `BOARD_NAV_SOURCE`）は、`arrowDir`・`keyTargetBlocked` と同じ式を、別に持つ（単体テストが、画面の関数と突き合わせる）。
import { SLIDE_KEY_ROLES, SLIDE_KEY_TAGS } from '../../shared/slides';
import { isImeKey } from './keys';

const TAGS: ReadonlySet<string> = new Set(SLIDE_KEY_TAGS);
const ROLES: ReadonlySet<string> = new Set(SLIDE_KEY_ROLES);
/** 開いているダイアログ・ポップオーバー（`<dialog open>`・`role="dialog"`・`aria-modal`・`popover` が開いている：`hidden` のまま置いてある拡大表示の枠〔`#lightbox`〕は、数えない） */
const OPEN_LAYER =
  'dialog[open], [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden]), [aria-modal="true"]:not([hidden]), [popover]:popover-open';
/** 最大表示の浮かぶカード（入力欄・スレッド）：中のボタン（添付・閉じる…）にフォーカスがあるときも、動かさない */
const FLOAT_CARD = '.max-pop';

/** そのキー（← →）の向き。修飾キーつき・変換中・ほかの処理が `preventDefault` 済みのものは null */
export function arrowDir(
  e: Pick<
    KeyboardEvent,
    'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'keyCode' | 'defaultPrevented'
  >,
): 'prev' | 'next' | null {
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

/** ダイアログ・ポップオーバーが、いま開いているか */
export const openLayerPresent = (): boolean => document.querySelector(OPEN_LAYER) !== null;
