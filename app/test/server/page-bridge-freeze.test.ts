// 凍結：スライドモード（F73）が `pageBridgeSource(deck)` に作り直しても、**deck でない出力は、1 バイトも変わらない**ことを守る（規約のない HTML ページの、枠の文書・橋の文字列）。
// 値は、F73 の前（`main` 0.2.5）のビルドから計算した SHA-256。橋のソース（`PAGE_BRIDGE_SOURCE`）・枠の文書（`frameDocument`：土台のスタイル・html-app の橋・ページの橋・並び）の、どれか 1 文字でも変えると落ちる。
// **橋を、意図して変えるとき（F72 の続きの機能・不具合の修正）だけ、値を更新する**（deck の断片が、deck でない出力に混ざったときは、更新せず、直す）。
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { frameDocument } from '../../src/server/appframe-bridge';
import { PAGE_BRIDGE_SOURCE } from '../../src/server/appframe-page-bridge';

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

const THEMED = '<style>body{color:var(--color-ink)}</style><h1>見出し</h1><p>本文</p>';
const PLAIN = '<h1>見出し</h1><p>本文</p>';

test('PAGE_BRIDGE_SOURCE（ページの橋の文字列）は、凍結した値と、1 バイトも違わない', () => {
  expect(PAGE_BRIDGE_SOURCE.length).toBe(30127);
  expect(sha(PAGE_BRIDGE_SOURCE)).toBe('44bd2984af98289a605148492b7d39217096f8ac4888427f7aedf7a72144ca42');
});

test.each([
  // ページの枠（`page: true`）：配色に対応する中身（mode の 3 通り）・対応しない中身（mode を使わない）
  ['page・対応・light', THEMED, 'light', true, '29440f811f7e522c1704416c9f8f15715416f461c2acae9472c859c66a2e46a4'],
  ['page・対応・dark', THEMED, 'dark', true, 'cf60f9dec1366831ebe3dbab2afcad5df6497f3a23f3d853f1022a15102009c9'],
  ['page・対応・mode なし', THEMED, null, true, 'da033883cb9578afcc71b4f23057ee4d558dfe7a0e1d63340142ccdeb72edd39'],
  ['page・対応しない', PLAIN, 'light', true, '60d933724440b7fdbbd116985e6323b7ce5819e2092d79dee9b4a6c927635c1f'],
  // html-app の枠（`page` なし）も、変えない
  ['app・対応・light', THEMED, 'light', false, '42f6f923805d55d0cc7fe9112ced67f00ecd44742db8eb96df34adae296e32d5'],
  ['app・対応しない', PLAIN, null, false, '9397dc6126031ae8745ef869b2b33a7b3715ef22d9fdac2e72cb1b39e545bf6a'],
] as const)('frameDocument：%s は、凍結した値と同じ', (_name, content, mode, page, hash) => {
  expect(sha(frameDocument(content, mode, { page }))).toBe(hash);
});
