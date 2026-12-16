// モーダル（`role="dialog"`・`aria-modal`）の、DOM を触る小道具：窓の中で Tab の届く要素・窓の後ろを `inert` に・Tab を窓の中に留める。
// 3 つのモーダル（拡大表示 `focus/ZoomModal.tsx`・フローの詳細 `flow/FlowModal.tsx`・スライドの概観 `layout/SlideOverview.tsx`）が使う。
// 開く前の要素へフォーカスを戻す処理は、ここに置かない：戻す先の決め方が、それぞれ違う（本文の入口・そのカード・開いたボタン）。

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** 拡大表示だけが、窓の中に持つもの（枠・書きかけの欄） */
export const EMBEDDED_FOCUSABLE = 'iframe, [contenteditable=""], [contenteditable="true"]';

/** Tab の届く要素を、DOM の順に返す（使えない・隠れている・窓の後ろ〔`[hidden]`・`[inert]` の中〕のものは、除く）。`extra`：足す選択子 */
export function tabbablesOf(root: HTMLElement, extra?: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(extra ? `${FOCUSABLE}, ${extra}` : FOCUSABLE)].filter(
    (el) => !el.hasAttribute('disabled') && el.tabIndex >= 0 && !el.closest('[hidden], [inert]'),
  );
}

/** `root` の兄弟を `inert` にして（キーボード・マウス・読み上げの、どれも届かない）、戻す関数を返す。すでに `inert` のものは、触らない（戻さない） */
export function inertSiblings(root: HTMLElement): () => void {
  const dimmed: Element[] = [];
  for (const el of root.parentElement?.children ?? []) {
    if (el === root || el.hasAttribute('inert')) continue;
    el.setAttribute('inert', '');
    dimmed.push(el);
  }
  return () => {
    for (const el of dimmed) el.removeAttribute('inert');
  };
}

/**
 * Tab を、窓（`root`）の中に留める。Tab 以外のキーは、何もしない。変換中（IME）の判定は、呼ぶ側が先に。
 * - `cycle`：いつも自分で回す（DOM の順。窓の外・窓自身にフォーカスがあれば、先頭〔Shift なら末尾〕へ）
 * - `contain`：端（末尾の次・先頭の前）と、窓の外・窓自身にいるときだけ、自分で動かす。途中は、ブラウザに任せる
 * - `ends`：端だけ、自分で折り返す（窓の外にいるときは、触らない）
 * `start`：窓の中の、先頭の位置にある、Tab の届かない要素（フォーカスを受ける見出し）。`contain` の Shift+Tab で、先頭と同じに扱う
 */
export function trapTab(
  e: { key: string; shiftKey: boolean; preventDefault: () => void },
  root: HTMLElement,
  mode: 'cycle' | 'contain' | 'ends',
  opts: { extra?: string; start?: Element | null } = {},
): void {
  if (e.key !== 'Tab') return;
  if (mode === 'cycle') e.preventDefault();
  const els = tabbablesOf(root, opts.extra);
  const first = els[0];
  const last = els[els.length - 1];
  if (!first || !last) return;
  const at = document.activeElement;
  if (mode === 'cycle') {
    const i = els.indexOf(at as HTMLElement);
    const next = i < 0 ? (e.shiftKey ? last : first) : els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length];
    next?.focus();
    return;
  }
  if (mode === 'contain' && (!root.contains(at) || at === root)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && (at === first || (mode === 'contain' && at === opts.start))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}
