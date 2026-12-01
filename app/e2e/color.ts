// 色の検査の補助：computed の色の文字（`rgb(…)`）を読み、WCAG の相対輝度とコントラスト比を出す（density・inline-md・theme の spec で共通）。
export type Rgb = [number, number, number];

export const rgbOf = (s: string): Rgb => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as Rgb;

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
