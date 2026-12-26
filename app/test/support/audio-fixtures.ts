// 動画ボードの音楽の試験の素材：mp3・m4a は、**先頭のバイトだけ**の合成（サーバーは、先頭と拡張子の一致だけを見る。再生できる音は `video-fixtures.ts` の `silentWav`）。

/** ID3v2 のタグで始まる mp3 */
export const MP3_ID3 = Buffer.from('ID3\u0004\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000', 'latin1');

/** MPEG の同期（MPEG-1 Layer III）で始まる mp3 */
export const MP3_SYNC = Buffer.from([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0]);

/** `ftyp`（ブランド `M4A `）で始まる m4a */
export const M4A_HEAD = Buffer.from('\u0000\u0000\u0000\u0014ftypM4A \u0000\u0000\u0000\u0000M4A ', 'latin1');
