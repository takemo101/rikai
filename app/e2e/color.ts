// 色の検査の補助：computed の色の文字（`rgb(…)`・`color(srgb …)`）を読み、WCAG の相対輝度とコントラスト比を出す（外側〔Node〕で計算する spec で共通：`page.evaluate` の中では使えない）。
export type Rgb = [number, number, number];

/** `rgb()`・`rgba()` は 0〜255、`color(srgb r g b)`（color-mix の結果）は 0〜1 なので、255 倍して、0〜255 にそろえる。読めない文字は、投げずに NaN になる（`expect.poll` の中で、落ち着くまで待てる） */
export const rgbOf = (s: string): Rgb => {
  const unit = s.startsWith('color(') ? 255 : 1;
  return (s.match(/[\d.]+(?:e-?\d+)?/g) ?? []).slice(0, 3).map((v) => Number(v) * unit) as Rgb;
};

export const lum = ([r, g, b]: Rgb): number => {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

export const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(rgbOf(a)), lum(rgbOf(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
