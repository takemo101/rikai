// ボード（F78）の試験の道具：画像（実際の画像・寸法だけを偽った画像・SVG）・ボードの JSON・一時のプロジェクトへの画像の置き方。画像・文は、作り物。
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from '../server/helpers';
import { solidPng } from './png';

/** PNG：寸法（IHDR）だけを書き換えた画像（**画素数の爆弾**：小さなファイルが、巨大な大きさを宣言する）。CRC は、合わせない（サーバーは、展開しない） */
export function pngOf(w: number, h: number, fill: [number, number, number] = [200, 220, 250]): Buffer {
  const b = Buffer.from(solidPng(4, 4, fill));
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}

/** JPEG：SOI・（`app` バイトの APP1。EXIF の代わりの詰め物）・SOF（`sof`：既定は baseline の C0。プログレッシブは C2）・EOI */
export function jpegOf(w: number, h: number, opts: { app?: number; sof?: number } = {}): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let left = opts.app ?? 0;
  while (left > 0) {
    const n = Math.min(left, 60000); // 1 つの APP は、65533 バイトまで
    const seg = Buffer.alloc(4 + n);
    seg[0] = 0xff;
    seg[1] = 0xe1;
    seg.writeUInt16BE(2 + n, 2);
    parts.push(seg);
    left -= n;
  }
  const sof = Buffer.alloc(19);
  sof[0] = 0xff;
  sof[1] = opts.sof ?? 0xc0;
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  sof[9] = 3;
  parts.push(sof, Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

/** GIF：署名・論理画面の大きさ・終端 */
export function gifOf(w: number, h: number): Buffer {
  const b = Buffer.alloc(14);
  b.write('GIF89a', 0, 'latin1');
  b.writeUInt16LE(w, 6);
  b.writeUInt16LE(h, 8);
  b[13] = 0x3b;
  return b;
}

function riff(chunk: string, payload: Buffer): Buffer {
  const head = Buffer.alloc(20);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(12 + payload.length, 4);
  head.write('WEBP', 8, 'latin1');
  head.write(chunk, 12, 'latin1');
  head.writeUInt32LE(payload.length, 16);
  return Buffer.concat([head, payload]);
}

/** WebP（失われる圧縮 `VP8 `・可逆 `VP8L`・拡張 `VP8X`）：寸法だけを書いた画像 */
export function webpOf(kind: 'lossy' | 'lossless' | 'ext', w: number, h: number): Buffer {
  if (kind === 'lossy') {
    const p = Buffer.alloc(14);
    p.set([0x10, 0x00, 0x00, 0x9d, 0x01, 0x2a], 0);
    p.writeUInt16LE(w, 6);
    p.writeUInt16LE(h, 8);
    return riff('VP8 ', p);
  }
  if (kind === 'lossless') {
    const p = Buffer.alloc(10);
    p[0] = 0x2f;
    p.writeUInt32LE((w - 1) | ((h - 1) << 14), 1);
    return riff('VP8L', p);
  }
  const p = Buffer.alloc(10);
  p.writeUIntLE(w - 1, 4, 3);
  p.writeUIntLE(h - 1, 7, 3);
  return riff('VP8X', p);
}

/** SVG（スクリプトつき）：拡張子を `.png` にしても、受けない */
export const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><script>alert(1)</script></svg>',
);

/** 一時のプロジェクトの、トピックの `assets/` に、画像を置く（フォルダがなければ作る） */
export function putAsset(p: Project, slug: string, name: string, data: Uint8Array): string {
  const dir = path.join(p.dir, '.rikai', slug, 'assets');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, data);
  return file;
}

/** ボードの 1 つのフレーム（`id`・`image`・`title` だけ） */
export const frame = (id: string, image: string, title = id, extra: Record<string, unknown> = {}) => ({
  id,
  image,
  title,
  ...extra,
});

/** 3 つのフレームのボード（作り物の、アプリの最初の起動） */
export const BOARD3 = {
  aspect: '4:3',
  frames: [
    frame('splash', 's1.png', 'スプラッシュ', { caption: 'ロゴだけを 1.2 秒見せて、自動で次へ。' }),
    frame('account', 'a1.png', 'アカウント作成', { note: '音：なし' }),
    frame('notify', 'n1.png', '通知の許可'),
  ],
};

/** `BOARD3` の画像を、異なる色で置く（`sha` が、フレームごとに違う） */
export function putBoard3Images(p: Project, slug: string): void {
  putAsset(p, slug, 's1.png', solidPng(40, 30, [10, 20, 30]));
  putAsset(p, slug, 'a1.png', solidPng(40, 30, [40, 50, 60]));
  putAsset(p, slug, 'n1.png', solidPng(40, 30, [70, 80, 90]));
}

/** 実際の画像（ツールで書き出した小さなもの：40×30） */
export const REAL_PNG = {
  w: 40,
  h: 30,
  data: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAACXBIWXMAAAABAAAAAQBPJcTWAAABEElEQVR4nO2XSwrCMBCG/xFBEJduRHDZvZ7BK3kDD+MtvIYIbryAGxFXjubRtKl5EVso2J9BkmZmvs5ISUKwxfaUyjnLETWc2XpgJtrZztXIPEZM3EiQINIvFAqMgDOotVgi9oZ7wSqGybeeyjapUsFdyw0OtChDzp47wO1SDRt22t60uotydWbR7yp5Pypm/vHziahedD8qHsADeAAP4GwwfW1e7craJMSwqNmRPr+PJc4Qtmc9+NgNc9u1IDxxnVQe0kYXvbyruS5wF5noYPz60er/AIsNWLVdSv37U2DtOt46bhIrCNtWqy/gJM3EylPNjLGBsBLcdiWp8oLVWTx8DYkq5yZRRlL2LSZ8bnwDIDtlV2+qXQMAAAAASUVORK5CYII=',
    'base64',
  ),
};

/** 実際の画像（ツールで書き出した小さなもの：40×30） */
export const REAL_JPEG_EXIF = {
  w: 40,
  h: 30,
  data: Buffer.from(
    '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',
    'base64',
  ),
};

/** 実際の画像（ツールで書き出した小さなもの：37×23） */
export const REAL_JPEG_ODD = {
  w: 37,
  h: 23,
  data: Buffer.from(
    '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAgGBgcGBwgICAgICAkJCQoKCgkJCQkKCgoKCgoMDAwKCgoKCgoKDAwMDA0ODQ0NDA0ODg8PDxISEREVFRUZGR//xACJAAEAAwEBAAAAAAAAAAAAAAAGBAMHCAUBAAMBAQAAAAAAAAAAAAAAAAUGBAIHEAABAgUBBAgCCwEBAAAAAAABAgMEEQUAEgYhBxMxNnS0dbPDNIRFFRQyF1a1kYNEIkE11SMRAAICAgICAQQDAQEAAAAAAAECAwQRBQYAIRITcTEiUWJSQSMH/8AAEQgAFwAlAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AzDdpSxVq6plRAbbhVPOg5TW2h5kFCcSDNRUBOYkJnmJW216hLaI9CEhCUiFSlKQAlKRwAAANgAHIC69x/odSdYo/h1O7t4HxH23k22cJrotoTBf+kjBWb+KOuAP0POfr3PHtrcscpva15SalPjGylhhHhRLYMJkkb+zHAUE/ZRgdX7kejUZ3s92SEvw61UHqZFU+JaJ/iXc0gyDjc2sm1bFCSh/cjIyI2gX7m5Ho1Gd7PdkhLMat/Z/reXfKObOY/wD03esrFWWxWIIOCCKkWCO4oQx2N/wuGaNJYpblyOSORQyOj1JAyspyCCDgg96Aor6YqlU59AIS7BQziQqWQStlChORInI7ZE3OsTuk6FU7rFV/GIy21tMcrTosrnLSKHYjwMsMnx9e1W6UGqsz0awKwVJZK8Ks3swihYogLHySFAGT9+8q7vtbUuBjg38hhGiWsXItCmwsNFxsKmEQmagNi8ctpSLWawrMHBrilO0uHig3wskr4cnM+HLLJhf1chKYPK8b0r653q6vEbvTN4HxH23k2R4fxqvsNrMJLu3QJ8LKsOytRKC7efxRwP8AO1Nra+7uQTSg1JbOk30ssmvxSkY0ZKghQyQBH+LEre8ft6N4yPHVeim1aqoT7tMWdOJRGuMlqCmUrWGGFF48EwgyIWE8iZJG2yfyCMRHQUO7HvVD6Q45LjBX/ihOKlqAceWDJG2QKZ4yFsNyPRqM72e7JCXCP+3SPedntc5DyOzqOd7TUxVNXPClisnz3NfVs3GDV4iS9uVGmdvywCzHAwOgdRWXT7fjJheaUzzXWJsyyTlDDUkkX4Wc+0WSuGKEEjx1dCaCra4WGLOrqlDN8BvBltMSENowGLaAmPSkJSNgAAEhyu77P9QffWq/lFf9G29O9DCdXZ8NNybMWsGxLhVQe7AKgCqADgAKMADH66a1vMdheo1LU9bVvNYrxTSOdfWy0kiBmY5XPkknv//Z',
    'base64',
  ),
};

/** 実際の画像（ツールで書き出した小さなもの：40×30） */
export const REAL_GIF = {
  w: 40,
  h: 30,
  data: Buffer.from(
    'R0lGODdhKAAeANUAAAAAAAAA/ygA/04A/3QA/5oA/8AA/+YA//8AAP8ANf8AW/8Agf8Ap/8Azf8A8/8A/wAj//8mAABJ//9MAABv//9yAACV//+YAAC7//++AADh///kAAD/AAD/FAD/OgD/YAD/hgD/rAD/0gD//xH/ADf/AF3/AIP/AKn/AM//APX/AP//AP///wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACH5BAQAAAAALAAAAAAoAB4AAAb/QIBQiCgWOcjHI8Bkrp5PJEc5qlZZWOyQaERMlctmABqVcqzXLGsL6CLASvGYbOYg0Or11liFh5tkK3V8I3lshH5ygYNFaVmHd31winRmXYVqh2iJYouWXYZ7m5OdlVJuoUNoI5yApkhuAJlbq61Or3Zdso9DLLWkrlCMRkK8xb9glMKfxLt6x6PJpcunus5bvtFx02XVzcayyNvB3bDW4NlWtnPU5t9aveJ/t+2578/h2vPs5fZFxfCgqQNGr1+sa/H0KTN4LmC+gdLICWL2D6EqhdwmevunBkGECRUuZNigIgWKEyZKkOjg4QOIECJGaMBggYIECAEEDCBQwMABZgcNGCxQkMAjSJEkTaJUydIlTJk0beLUydMnUKFEjYYcWfJkypUtX8acWfNmzp09fwYdWvTj1qRemYZ9Slbq2apqsSaAFGmdJ2+OHLZpxIogP43uAuMbbMQvrkiK+R4x/BfJqjxBAAA7',
    'base64',
  ),
};

/** 実際の画像（ツールで書き出した小さなもの：40×30） */
export const REAL_WEBP_LOSSY = {
  w: 40,
  h: 30,
  data: Buffer.from(
    'UklGRkwCAABXRUJQVlA4IEACAADwDgCdASooAB4APtFapE2oJSMiKqoBABoJbACdM3a4T7XyJnF2IDoEiBdRn5H7jvcB4M3qPfpXvAP4B/Ff9l/YPeA6QD+q/4DrKPQY/WD0hP2A+Df9rP2K9nL/3GE+mVeTBMAMW+TJo5LCLSUVZw+4MwDzYq4KpVTer/teE9CSAAD+/Ep/y3WBsX7myWHa4yx7UP8u31ETlGwBbIrooi4dejqIHs6B6E2uVzL+xjbi+UuQru4sXeP6xqKnvjgrsQAMWlvSPjy6pkHBnZyz9DS2Bf4vWe/5mkxQucoyytOyAUIlYSBTKes//Vaa+4c/pwrrAa8fkf//qtNfcOeNGhw3tC9anFD+I8B/POIr3knmMpX/COr/Jln+/l5SgyxeQhI3Ji9L7jBh7UvuMwt2nW9jjiQvrRa7jPbRnVCjgmnnV5hxSjjavPPGULXH/ACUBeYuHwjVCVVxJ1l6WpBLwNHLXdF6Xa7l0FyE4JW31SRKS96Saf/EvtpKYr2SWLuEMsVq+yJrfPvN1Ce6mKLf96nLLqtz2lvymLSiUOyhWLe+vNNczhcCqC8TwiIBB+D2mJ6AlMnY/8LmpQjnI/b7ymkLTtvYfjB4/0tfgP0LfMlPKpKMPOg+JExZu0qUrpXJIJvAIEiaAa3cVSM1nZmt/K/BlmtFs6k+l2/0vJ3Tr4xnTIWJ3zQl9m5tplNNRzIRXxMO9ZBk6v5I+oVpA8Cdk83YNgRmTKFyZofGljpTDxTwT/BT5ceIuFe8trvV7dQAAAA=',
    'base64',
  ),
};

/** 実際の画像（ツールで書き出した小さなもの：40×30） */
export const REAL_WEBP_LOSSLESS = {
  w: 40,
  h: 30,
  data: Buffer.from(
    'UklGRs4AAABXRUJQVlA4TMEAAAAvJ0AHAHAU2bYaHS8BL+QlmfFCXsgL+TiLMCc71rBtC9nzDJ5FBllkkEUGWWSQRQZZZND3chVJkmKViLPCVtgKW2Erdw+s8F/1X2Hbtg31QDqPIKpAlWEYEJJVoqo2hlklq1pB2KGqH9gL6ME0ewJgKuYAoJ05CJiCORAxPjkYcTyMeq9AjBxn3PHGH/744o0n7rjixALLrLHJDnva/5OPvGSRSQbJkEU2OeSSRz7xwokZLXKEyzWj/2Csf2j8f00CAA==',
    'base64',
  ),
};

/** 実際の画像（ツールで書き出した小さなもの：40×30） */
export const REAL_WEBP_ALPHA = {
  w: 40,
  h: 30,
  data: Buffer.from(
    'UklGRnAAAABXRUJQVlA4WAoAAAAQAAAAJwAAHQAAQUxQSAoAAAABB9C/iAhERP8DVlA4IEAAAABQAwCdASooAB4APtFmrFCoJaQipWgBABoJZwDO3oAAK/fDcAD+6zb/7oAFP2f/+hJ/8TZ/xNnwcw1BONYUAAAA',
    'base64',
  ),
};
