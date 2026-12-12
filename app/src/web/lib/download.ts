// ファイルの保存（ダウンロード：Markdown・HTML）：ブラウザの中で完結する（サーバー・外への通信は、使わない）。画面がすでに持っている本文（`usePage` の Markdown。コメントは含まない・差分の装飾も入らない元の文字列）を、そのままファイルにする。
// 内容は、文字列を UTF-8 にしただけ（改行・BOM を変えない）。`Blob` の URL は、`click()` の直後に解く（リークさせない）。DOM は、非表示の `<a download>` を 1 つ、ごく短く足すだけ（`innerHTML` を使わない）。

/**
 * 保存するファイルの名前：`<トピック>-<ページ>-v<版>.<拡張子>`（root ページは、ページ名を省く：`<トピック>-v<版>.<拡張子>`）。
 * トピック名・ページ ID は、サーバーが `checkSlug`（英小文字・数字・ハイフン）で検査済み。それでも、ファイル名に使うので、英数字以外（パス区切り・`.`・制御文字・空白・非 ASCII）は、連続をまとめて `-` にして、前後の `-` を落とす
 * （先頭の `.` で隠しファイルになる・`/` `\` で保存先が変わる・OS が嫌う文字、を作らない）。残らなければ、`topic`・`page` に置き換える。
 */
function fileName(slug: string, page: string, version: number, ext: 'md' | 'html' | 'pptx' | 'pdf'): string {
  const part = (s: string, fallback: string): string =>
    s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
  const parts = [part(slug, 'topic')];
  if (page !== 'root') parts.push(part(page, 'page'));
  parts.push(`v${version}`);
  return `${parts.join('-')}.${ext}`;
}

/** Markdown の保存の名前：`<トピック>-<ページ>-v<版>.md` */
export const markdownFileName = (slug: string, page: string, version: number): string =>
  fileName(slug, page, version, 'md');

/** `.html` の保存の名前：`<トピック>-<ページ>-v<版>.html`（規則は、`markdownFileName` と同じ）。使い道は 2 つ：Markdown のページを書き出した HTML（「HTML を保存」）と、HTML のページの元のソース（「HTML のソースを保存」） */
export const htmlFileName = (slug: string, page: string, version: number): string =>
  fileName(slug, page, version, 'html');

/** 完全な HTML のページを、**枠なしの「ページそのもの」**で書き出したもの（F71・F72）の名前：`<トピック>-<ページ>-v<版>-page.html`。元のソースの保存（`htmlFileName`）と、名前が重ならない */
export const standaloneFileName = (slug: string, page: string, version: number): string =>
  htmlFileName(slug, page, version).replace(/\.html$/, '-page.html');

/** PowerPoint の保存の名前：`<トピック>-<ページ>-v<版>.pptx`（規則は、`markdownFileName` と同じ） */
export const pptxFileName = (slug: string, page: string, version: number): string =>
  fileName(slug, page, version, 'pptx');

/**
 * 「PDF で保存」（F76）の名前：`<トピック>-<ページ>-v<版>.pdf`（規則は、`markdownFileName` と同じ）。ファイルは、ブラウザの印刷の画面が作る：**印刷する文書の `<title>` を、ここから拡張子を除いたものにして、既定のファイル名にさせる**
 * （`pdfTitle`。実際の既定の名前は、ブラウザ次第：自動では確かめられない）
 */
export const pdfFileName = (slug: string, page: string, version: number): string =>
  fileName(slug, page, version, 'pdf');

/** 印刷する文書の `<title>`：`pdfFileName` の拡張子なし */
export const pdfTitle = (slug: string, page: string, version: number): string =>
  pdfFileName(slug, page, version).replace(/\.pdf$/, '');

/** `Blob` を、`name` のファイルとして、ブラウザに保存させる（ダウンロード）。作れなければ投げる（呼ぶ側が、失敗を知らせる） */
export function saveBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  try {
    a.click();
  } finally {
    a.remove();
    URL.revokeObjectURL(url);
  }
}

/** 文字列（Markdown）を、`name` のファイルとして、ブラウザに保存させる（ダウンロード）。作れなければ投げる（呼ぶ側が、失敗を知らせる） */
export const saveText = (name: string, text: string): void =>
  saveBlob(name, new Blob([text], { type: 'text/markdown;charset=utf-8' }));
