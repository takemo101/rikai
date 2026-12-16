// 窓の幅の境目（px）：画面と、書き出したフローの HTML が、同じ値を使う。store・React を import しない（書き出しのスクリプトの文字列にも、補間される）。

/**
 * 左の一覧を、本文の横に並べる窓の幅：これ以上は並べる（保存した開閉に従う）・未満は、自動で隠し、☰ で、本文の上に重ねて出す（ドロワー）。
 * 半画面（720〜1100px）で、本文が読める幅を残すため（左の一覧 230 と右のコメント 380 を並べると、1100px で本文が 490px・900px で 400px しかなかった。0.28.0 で、隠す境界を、788px 未満から、1100px 以下に上げた）。
 * 画面（`layout/geometry.ts` の `sideAutoHidden`）と、書き出したフローの HTML（`doc/export/exportFlowScript.ts`・`exportFlowStyle.ts`）が、同じ値を読む
 */
export const SIDE_WIDE_MIN = 1101;
