// ファイルの保存（ダウンロード：Markdown・HTML・フロー〔JSON〕・ボード〔JSON〕・PowerPoint・PDF）：ブラウザの中で完結する（サーバー・外への通信は、使わない）。画面がすでに持っている本文（`usePage` の Markdown。コメントは含まない・差分の装飾も入らない元の文字列）を、そのままファイルにする。
// 内容は、文字列を UTF-8 にしただけ（改行・BOM を変えない）。`Blob` の URL は、`click()` の直後に解く（リークさせない）。DOM は、非表示の `<a download>` を 1 つ、ごく短く足すだけ（`innerHTML` を使わない）。

/**
 * 保存するファイルの名前の語幹：`<トピック>-<ページ>-v<版>`（root ページは、ページ名を省く：`<トピック>-v<版>`）。名前の規則は、これ 1 つ（各 `*FileName` は、拡張子を足すだけ）。
 * トピック名・ページ ID は、サーバーが `checkSlug`（英小文字・数字・ハイフン）で検査済み。それでも、ファイル名に使うので、英数字以外（パス区切り・`.`・制御文字・空白・非 ASCII）は、連続をまとめて `-` にして、前後の `-` を落とす
 * （先頭の `.` で隠しファイルになる・`/` `\` で保存先が変わる・OS が嫌う文字、を作らない）。残らなければ、`topic`・`page` に置き換える。
 * PDF は、ファイルをブラウザの印刷の画面が作るので、名前は付けない：**印刷する文書の `<title>` を、この語幹にして、既定のファイル名にさせる**（実際の既定の名前は、ブラウザ次第：自動では確かめられない）
 */
export function fileStem(slug: string, page: string, version: number): string {
  const part = (s: string, fallback: string): string =>
    s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
  const parts = [part(slug, 'topic')];
  if (page !== 'root') parts.push(part(page, 'page'));
  parts.push(`v${version}`);
  return parts.join('-');
}

/** Markdown の保存の名前：`<トピック>-<ページ>-v<版>.md` */
export const markdownFileName = (slug: string, page: string, version: number): string =>
  `${fileStem(slug, page, version)}.md`;

/** `.html` の保存の名前：`<トピック>-<ページ>-v<版>.html`（規則は、`markdownFileName` と同じ）。使い道は 2 つ：Markdown のページを書き出した HTML（「HTML を保存」）と、HTML のページの元のソース（「HTML のソースを保存」） */
export const htmlFileName = (slug: string, page: string, version: number): string =>
  `${fileStem(slug, page, version)}.html`;

/** 完全な HTML のページを、**枠なしの「ページそのもの」**で書き出したもの（F71・F72）の名前：`<トピック>-<ページ>-v<版>-page.html`。元のソースの保存（`htmlFileName`）と、名前が重ならない */
export const standaloneFileName = (slug: string, page: string, version: number): string =>
  `${fileStem(slug, page, version)}-page.html`;

/** フローの原本（JSON）の保存の名前：`<トピック>-<ページ>-v<版>.flow.json`（規則は、`markdownFileName` と同じ）。フローの HTML の書き出しは、`htmlFileName` を使う */
export const flowFileName = (slug: string, page: string, version: number): string =>
  `${fileStem(slug, page, version)}.flow.json`;

/** ボードの原本（JSON）の保存の名前：`<トピック>-<ページ>-v<版>.board.json`（規則は、`markdownFileName` と同じ）。ボードの HTML の書き出しは、`htmlFileName` を使う */
export const boardFileName = (slug: string, page: string, version: number): string =>
  `${fileStem(slug, page, version)}.board.json`;

/** PowerPoint の保存の名前：`<トピック>-<ページ>-v<版>.pptx`（規則は、`markdownFileName` と同じ） */
export const pptxFileName = (slug: string, page: string, version: number): string =>
  `${fileStem(slug, page, version)}.pptx`;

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
