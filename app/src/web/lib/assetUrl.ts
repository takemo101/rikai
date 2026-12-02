// 画像（`assets/` の下）の URL：本文の描画が付ける `/asset/<トピック>/<パス>` と、書き出し・zip が、その URL から名前を戻す処理の、対（F71）。
//
// 資料の画像の参照（`![図](assets/設計%20図.png)`）は、marked を通ったあとの `src` では、**すでに URL の形**（`encodeURI` 済み：日本語・空白は `%XX`）。
// これを、もう一度エンコードすると、`%` が `%25` になり、サーバーが 1 度だけ戻しても、ファイルの名前にならない（404：本文にも、書き出しにも、zip にも、画像が入らなかった）。
// そこで、**区切りごとに、いったん戻してから、エンコードし直す**：すでにエンコード済みの参照も、生の文字の参照（資料の生の HTML の `<img src>`）も、同じ URL になる（べき等）。
// 戻せない符号（`100%.png` の `%` 単独）は、生の文字として扱う。

/** `decodeURIComponent`。壊れた符号（`%` の後が 16 進でない）は、戻さず、そのまま（生の文字として、あとでエンコードされる） */
function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * 資料の画像の参照（`assets/…`・`./…`・名前だけ）→ `/asset/<トピック>/<パス>`（区切りごとに、1 度だけエンコードした URL）。
 * `..` の区切りは、そのまま残る（`%2E%2E` にしても、URL の規則で、ブラウザが畳む）：`/asset/` の入口の検査（`assets/` の外・別のトピックは、配らない）と、書き出しの名前の検査（`..` を拒否）が、受ける。
 */
export function assetSrcOfRef(topic: string, ref: string): string {
  const parts = ref
    .replace(/^\.\//, '')
    .replace(/^assets\//, '')
    .split('/')
    .map((part) => encodeURIComponent(decodePart(part)));
  return `/asset/${encodeURIComponent(topic)}/${parts.join('/')}`;
}

/** `/asset/<トピック>/<パス>` の、`<パス>`（`assets/` の下の名前。デコード済み）。読めなければ null（`assetSrcOfRef` の逆） */
export function assetPathOfSrc(src: string): string | null {
  try {
    return (src.split('?')[0] ?? '')
      .split('/')
      .slice(3)
      .map((part) => decodeURIComponent(part))
      .join('/');
  } catch {
    return null;
  }
}
