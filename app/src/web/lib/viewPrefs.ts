// 本文の見え方（F66）：幅・書体・文字サイズ。選んだ値は、`rikai-ui` の `view` に保存する（lib/storage.ts。サーバーには送らない）。
// 効かせ方は、外観（lib/theme.ts）と同じ：`<html>` の `data-view-width`・`data-view-font`・`data-view-size` を付け外しするだけで、見た目は CSS（styles/app.css）が決める。
//   既定（ふつう・ゴシック）は、属性なし＝従来の見た目。印刷・Markdown の保存には、影響しない（本文の画面表示だけ）。
// 保存した値の検査は、項目ごと：知らない値・型違いの項目は既定に戻り、ほかの項目は保たれる（`parseView`）。
// 書体は、システムのフォントだけ（フォントのダウンロード・埋め込みをしない：N1）。

export type ViewWidth = 'narrow' | 'normal' | 'wide';
export type ViewFont = 'gothic' | 'mincho';
export type ViewSize = 'small' | 'normal' | 'large';

export interface ViewPrefs {
  width: ViewWidth;
  font: ViewFont;
  size: ViewSize;
}

export const DEFAULT_VIEW: ViewPrefs = { width: 'normal', font: 'gothic', size: 'normal' };

/** 項目ごとの、選べる値（表示の順）と、表示名 */
export const VIEW_CHOICES = {
  width: [
    ['narrow', '狭い'],
    ['normal', 'ふつう'],
    ['wide', '広い'],
  ],
  font: [
    ['gothic', 'ゴシック'],
    ['mincho', '明朝'],
  ],
  size: [
    ['small', '小'],
    ['normal', 'ふつう'],
    ['large', '大'],
  ],
} as const satisfies { [K in keyof ViewPrefs]: readonly (readonly [ViewPrefs[K], string])[] };

export const VIEW_LABEL: Record<keyof ViewPrefs, string> = { width: '本文の幅', font: '書体', size: '文字サイズ' };

const allowed = <K extends keyof ViewPrefs>(key: K, v: unknown): ViewPrefs[K] =>
  VIEW_CHOICES[key].some(([id]) => id === v) ? (v as ViewPrefs[K]) : DEFAULT_VIEW[key];

/** 保存した値（項目ごとに検査：知らない値は、その項目だけ既定に戻す。オブジェクトでなければ、すべて既定） */
export function parseView(v: unknown): ViewPrefs {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return { width: allowed('width', o.width), font: allowed('font', o.font), size: allowed('size', o.size) };
}

/** `<html>` に反映する（既定の値は、属性なし） */
export function applyViewPrefs(v: ViewPrefs, root: HTMLElement = document.documentElement): void {
  const set = (name: string, value: string, base: string): void => {
    if (value === base) root.removeAttribute(name);
    else root.setAttribute(name, value);
  };
  set('data-view-width', v.width, DEFAULT_VIEW.width);
  set('data-view-font', v.font, DEFAULT_VIEW.font);
  set('data-view-size', v.size, DEFAULT_VIEW.size);
}
