// 動きの量（F73・SL4）：スライド表示の動き（入場・切り替え・強調・流れ）の量と、切り替えの種類。選んだ値は、`rikai-ui` の `motion`・`transition` に保存する（lib/storage.ts。サーバーには送らない）。
//   `auto`（既定）：OS の「視差効果を減らす」（`prefers-reduced-motion: reduce`）なら `none`・そうでなければ `full`。**実行中に OS の設定が変わったら、追従する**（`subscribeReduced`）。
//   `full`（標準）＝すべて／`calm`（控えめ）＝フェードだけ／`none`＝何も動かさない。画面の既存の動き（スクロール・削除の帯）は、この設定の対象にしない（スライド表示の枠の中の動きだけ）。
// 保存した値の検査は、項目ごと：知らない値・型違いの項目は既定に戻り、ほかの項目は保たれる（`parseMotion`・`parseTransition`）。枠へ送るのは、解決した値（`resolveMotion`）だけ。
import type { FxMotion, FxTransition } from '../../shared/htmlpage-bridge';

export type MotionPref = 'auto' | FxMotion;
export type TransitionPref = FxTransition;

export const DEFAULT_MOTION: MotionPref = 'auto';
export const DEFAULT_TRANSITION: TransitionPref = 'slide';

/** 選べる値（表示の順）と、表示名 */
export const MOTION_CHOICES: readonly (readonly [MotionPref, string])[] = [
  ['auto', '自動（OS に合わせる）'],
  ['full', '標準'],
  ['calm', '控えめ'],
  ['none', 'なし'],
];
export const TRANSITION_CHOICES: readonly (readonly [TransitionPref, string])[] = [
  ['slide', 'スライド'],
  ['fade', 'フェード'],
  ['zoom', 'ズーム'],
  ['none', 'なし'],
];

/** 保存した値（知らない値・型違いは、既定に戻す） */
export const parseMotion = (v: unknown): MotionPref =>
  MOTION_CHOICES.some(([id]) => id === v) ? (v as MotionPref) : DEFAULT_MOTION;
export const parseTransition = (v: unknown): TransitionPref =>
  TRANSITION_CHOICES.some(([id]) => id === v) ? (v as TransitionPref) : DEFAULT_TRANSITION;

/** `auto` を、OS の設定で決める（`reduced`：「視差効果を減らす」が有効か） */
export const resolveMotion = (pref: MotionPref, reduced: boolean): FxMotion =>
  pref === 'auto' ? (reduced ? 'none' : 'full') : pref;

const REDUCED = '(prefers-reduced-motion: reduce)';
const query = (): MediaQueryList | null => (typeof matchMedia === 'function' ? matchMedia(REDUCED) : null);

/** いま、OS が「視差効果を減らす」か */
export const prefersReduced = (): boolean => query()?.matches === true;

/** OS の「視差効果を減らす」が変わったとき（実行中の変更）に、呼ぶ。返す関数で、監視をやめる */
export function subscribeReduced(cb: () => void): () => void {
  const mq = query();
  mq?.addEventListener('change', cb);
  return () => mq?.removeEventListener('change', cb);
}
