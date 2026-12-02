// 画像のファイル名（`assets/` の下の名前）の、安全な形：**書き出し（HTML・zip）が、画像を `assets/<名前>` として入れてよい名前の、許可リスト**（F71）。
// 画面の `/asset/…` の入口の検査（サーバーの `path.resolve` と `startsWith`）とは、別の層：あちらは「`assets/` の外へ出ない」、こちらは「展開して、外へ書かれない・どの OS でも、そのまま作れる名前」。**文字の許可リストは、ここだけ**。
//
// ## 許す名前（日本語・空白・記号を含む、ふつうの名前）
//   Unicode の分類で許す：文字（`\p{L}`）・数字（`\p{N}`）・結合文字（`\p{M}`：濁点・異体字選択子）・句読点（`\p{P}`：`（」`・`'#%` など）・記号（`\p{S}`：絵文字など）・空白（`\p{Zs}`：スペース・全角スペース・macOS のスクリーンショットの名前が持つ U+202F）・ZWJ（絵文字の連結）。
//   そこから、**区切りと、Windows が嫌う文字（`/` `\` `:` `*` `?` `"` `<` `>` `|`）を除く**。長さは 128 文字・UTF-8 で 200 バイトまで（ファイル名の上限 255 バイトの内側）。
// ## 通さない名前
//   上の分類の外（制御文字・NUL・書式文字〔U+202E などの向きの制御・ZWSP〕・行区切り・私用領域・割り当てのない文字）・空・`..` を含む・先頭が `.` `-` 空白 結合文字・`.` か空白で終わる・
//   Windows の予約名（CON・PRN・AUX・NUL・COM0〜9・LPT0〜9：拡張子つき・名前の後ろの空白つきも）。サブディレクトリ（`assets/a/b.png`）は、入れない：名前は、1 つの部品に限る。
//   通らない名前の画像は、書き出した HTML には入る（`data:`）が、zip には入らない（zip slip・展開できない名前を、作らない）。
//
// ## 同じ規則が、2 か所にある（書き出した HTML の中で動く、zip を作るスクリプトにも要る）
//   TypeScript の `isSafeAssetName`（書き出し側）と、スクリプトの文字列 `ASSET_NAME_SCRIPT`（`exportZip.ts` の `ZIP_SOURCE` に入る）。**文字の許可と上限は、定数（`NAME_PATTERN` ほか）1 組から、両方が作る**。
//   判定の手順（数行）は、2 通りに書く（スクリプトは、型・リントの外：ブラウザの中で、`eval` を使わずに動かす）：単体テストが、同じ名前の一覧で、同じ結果になることを確かめる。

const MAX_CHARS = 128;
const MAX_BYTES = 200;
/** 許す文字（`u` フラグ）：先頭の 1 文字だけ、`.` `-` 空白 結合文字は不可（先頭の `.` は隠しファイル・`-` はコマンドのオプションに見える） */
const NAME_PATTERN = `^(?![.\\-\\p{Zs}\\p{M}\\u200D])(?:(?![/\\\\:*?"<>|])[\\p{L}\\p{N}\\p{M}\\p{P}\\p{S}\\p{Zs}\\u200D]){1,${MAX_CHARS}}$`;
/** Windows の予約名（名前の、最初の `.` より前。大文字にして比べる） */
const RESERVED_PATTERN = '^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])$';
/** `.` か空白で終わる（Windows は、末尾の `.`・空白を落とす） */
const TRAILING_PATTERN = '[.\\p{Zs}]$';

const NAME_RE = new RegExp(NAME_PATTERN, 'u');
const RESERVED_RE = new RegExp(RESERVED_PATTERN);
const TRAILING_RE = new RegExp(TRAILING_PATTERN, 'u');
const encoder = new TextEncoder();

/** 画像のファイル名として、安全か（書き出し側の規則：`ASSET_NAME_SCRIPT` の `isSafeAssetName` と同じ） */
export function isSafeAssetName(name: unknown): name is string {
  if (typeof name !== 'string' || !NAME_RE.test(name)) return false;
  if (name.includes('..') || TRAILING_RE.test(name) || encoder.encode(name).length > MAX_BYTES) return false;
  return !RESERVED_RE.test((name.split('.')[0] ?? '').trimEnd().toUpperCase());
}

/** スクリプトの `isSafeAssetName(name)`（関数の宣言だけ。`HOST_SCRIPT` に、そのまま入る。許可リストは、上の定数から作る） */
export const ASSET_NAME_SCRIPT = `function isSafeAssetName(name) {
    if (typeof name !== 'string' || !new RegExp(${JSON.stringify(NAME_PATTERN)}, 'u').test(name)) return false;
    if (name.indexOf('..') >= 0 || new RegExp(${JSON.stringify(TRAILING_PATTERN)}, 'u').test(name) || new TextEncoder().encode(name).length > ${MAX_BYTES}) return false;
    return !new RegExp(${JSON.stringify(RESERVED_PATTERN)}).test(name.split('.')[0].replace(/\\s+$/, '').toUpperCase());
  }`;
