// HTML の書き出し：Markdown ＋ 画像（assets）を、zip 1 つにまとめてダウンロードするための、**zip を作る純粋な関数**と、**画像のファイル名の規則**（F71）。
// 画像がある資料は、ダウンロードが `<トピック>-<ページ>-v<版>.zip`（中身：`<トピック>-<ページ>-v<版>.md` と `assets/<ファイル名>`）：展開すると、Markdown の `assets/…` の参照が、そのまま効く。
//
// ## ここは、書き出す文書のスクリプト（`HOST_SCRIPT`）の一部になる**文字列**（`ZIP_SOURCE`）
//   zip を作る処理は、書き出した HTML の中で動く（ブラウザの中だけ・外部の依存なし）。そのコードは、`HOST_SCRIPT` に、この文字列のまま入る。
//   単体テスト（`test/web/doc/export-zip.test.ts`）は、**同じ文字列を実行して**（`new Function`）、zip のバイト列を作り、実際の `unzip -t`・Python の `zipfile` で、壊れていない・中身が元と一致することを確かめる
//   （関数から `toString` で作らない：書き出すものと、試すものが、同じ文字）。
//   アプリの中（`pptx.ts`）で使う、バイト単位で同じ zip を作る TypeScript 版が `zipStore.ts`（アプリの CSP は、この文字列を実行できない：だから 2 つ持つ）。同じ入力で出力を比べる `test/web/doc/zip-store.test.ts` が、ずれを見張る。
//
// ## zip の作り（圧縮なし：STORE）
//   ローカルファイルヘッダー（`PK\x03\x04`）・データ・セントラルディレクトリ（`PK\x01\x02`）・終端レコード（`PK\x05\x06`）。CRC-32 は、自前（標準の多項式 0xEDB88320）。
//   ファイル名は UTF-8（汎用ビット 11）。**更新日時は、固定（1980-01-01 00:00:00：MS-DOS 日時の最小）**：書き出した日時を入れない（N6）。ZIP64 は使わない（ファイル数 65535・各 4GB 未満：書き出しの上限 50MB で収まるので、`ZIP_SOURCE` は件数・大きさを検査しない。`zipStore.ts` は、上限を超えれば `RangeError`）。
//   「ファイル名」は、zip の中のパス。**zip slip（展開で、外へ書かれる）を、作る側で守る**：`isSafeAssetName` を通らない画像は、入れない。
//
// ## 画像のファイル名（`assets/` の名前）の規則：`shared/assetName.ts` の `isSafeAssetName`（許可リストは、そこだけ。スクリプトの同名の関数も、そこから入る）
//   日本語・空白を含む、ふつうの名前は、通る。`..`・区切り・制御文字・Windows の予約名などは、通らない。

import { ASSET_NAME_SCRIPT } from '../../../shared/assetName';

/** 画像の `src`（`data:image/<種類>;base64,<本体>`）の形 */
export const IMAGE_DATA_URL = /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]*={0,2}$/i;

/**
 * スクリプトの、zip の部品：`crc32(bytes)`・`buildZip(entries)`（`entries`：`{ name: string, data: Uint8Array }` の並び → zip の `Uint8Array`）・`isSafeAssetName(name)`・`dataUrlBytes(src)`（画像の `data:` の URL → バイト列・形が違えば null）。
 * 関数の宣言だけ（`HOST_SCRIPT` の中に、そのまま入る）。通信・`eval`・DOM は、使わない。
 */
export const ZIP_SOURCE = `var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function buildZip(entries) {
    var encoder = new TextEncoder();
    var names = [];
    var total = 22;
    for (var i = 0; i < entries.length; i++) {
      var nm = encoder.encode(entries[i].name);
      names.push(nm);
      total += 30 + nm.length + entries[i].data.length + 46 + nm.length;
    }
    var out = new Uint8Array(total);
    var view = new DataView(out.buffer);
    var at = 0;
    var offsets = [];
    var crcs = [];
    for (i = 0; i < entries.length; i++) {
      var data = entries[i].data;
      var crc = crc32(data);
      crcs.push(crc);
      offsets.push(at);
      view.setUint32(at, 0x04034b50, true);
      view.setUint16(at + 4, 20, true);
      view.setUint16(at + 6, 0x0800, true);
      view.setUint16(at + 8, 0, true);
      view.setUint16(at + 10, 0, true);
      view.setUint16(at + 12, 0x0021, true);
      view.setUint32(at + 14, crc, true);
      view.setUint32(at + 18, data.length, true);
      view.setUint32(at + 22, data.length, true);
      view.setUint16(at + 26, names[i].length, true);
      view.setUint16(at + 28, 0, true);
      out.set(names[i], at + 30);
      out.set(data, at + 30 + names[i].length);
      at += 30 + names[i].length + data.length;
    }
    var start = at;
    for (i = 0; i < entries.length; i++) {
      view.setUint32(at, 0x02014b50, true);
      view.setUint16(at + 4, 20, true);
      view.setUint16(at + 6, 20, true);
      view.setUint16(at + 8, 0x0800, true);
      view.setUint16(at + 10, 0, true);
      view.setUint16(at + 12, 0, true);
      view.setUint16(at + 14, 0x0021, true);
      view.setUint32(at + 16, crcs[i], true);
      view.setUint32(at + 20, entries[i].data.length, true);
      view.setUint32(at + 24, entries[i].data.length, true);
      view.setUint16(at + 28, names[i].length, true);
      view.setUint16(at + 30, 0, true);
      view.setUint16(at + 32, 0, true);
      view.setUint16(at + 34, 0, true);
      view.setUint16(at + 36, 0, true);
      view.setUint32(at + 38, 0, true);
      view.setUint32(at + 42, offsets[i], true);
      out.set(names[i], at + 46);
      at += 46 + names[i].length;
    }
    view.setUint32(at, 0x06054b50, true);
    view.setUint16(at + 4, 0, true);
    view.setUint16(at + 6, 0, true);
    view.setUint16(at + 8, entries.length, true);
    view.setUint16(at + 10, entries.length, true);
    view.setUint32(at + 12, at - start, true);
    view.setUint32(at + 16, start, true);
    view.setUint16(at + 20, 0, true);
    return out;
  }
  ${ASSET_NAME_SCRIPT}
  function dataUrlBytes(src) {
    var head = /^data:image\\/[a-z0-9.+-]+;base64,/i.exec(src || '');
    if (!head) return null;
    try {
      var bin = atob(src.slice(head[0].length));
    } catch (e) {
      return null;
    }
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }`;
