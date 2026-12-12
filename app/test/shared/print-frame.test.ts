// 「PDF で保存」（F76）の印刷用の枠の契約（`shared/print-frame.ts`・`shared/htmlapp-csp.ts`）：`sandbox` は**ちょうど** `allow-scripts allow-modals`（`allow-same-origin`・ポップアップ・移動・フォーム・ダウンロードなし）・
// 表示用の枠・比べる枠の `sandbox`（`FRAME_SANDBOX`）と、その CSP（`APP_CSP`）は、変えない・枠からの知らせの形（余分なキーは捨てる）。
import { describe, expect, test } from 'vitest';
import { APP_CSP, FRAME_SANDBOX, PRINT_CSP, PRINT_SANDBOX } from '../../src/shared/htmlapp-csp';
import {
  PRINT_DOC_TYPE,
  PRINT_EVENTS,
  PRINT_FRAME_PATH,
  parsePrintEvent,
  printDocMessage,
} from '../../src/shared/print-frame';

describe('sandbox', () => {
  test('印刷の枠は、ちょうど `allow-scripts allow-modals`。危ない許可は、1 つも足さない', () => {
    expect(PRINT_SANDBOX).toBe('allow-scripts allow-modals');
    const tokens = PRINT_SANDBOX.split(' ');
    for (const bad of [
      'allow-same-origin',
      'allow-popups',
      'allow-popups-to-escape-sandbox',
      'allow-top-navigation',
      'allow-top-navigation-by-user-activation',
      'allow-forms',
      'allow-downloads',
      'allow-pointer-lock',
      'allow-presentation',
      'allow-orientation-lock',
    ])
      expect(tokens).not.toContain(bad);
  });

  test('ほかの枠（表示用・比べる・書き出し）の sandbox と CSP は、変わらない（`allow-modals` を足さない）', () => {
    expect(FRAME_SANDBOX).toBe('allow-scripts');
    expect(APP_CSP).toBe(
      "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    );
    expect(APP_CSP).not.toContain('allow-modals');
  });

  test('印刷の枠の CSP は、`sandbox` だけが `APP_CSP` と違う（通信・読み込みを止める指示は、同じ）', () => {
    expect(PRINT_CSP).toBe(APP_CSP.replace(`sandbox ${FRAME_SANDBOX};`, `sandbox ${PRINT_SANDBOX};`));
    expect(PRINT_CSP.startsWith(`sandbox ${PRINT_SANDBOX}; `)).toBe(true);
    expect(PRINT_CSP).toContain("connect-src 'none'");
    expect(PRINT_CSP).toContain("default-src 'none'");
  });
});

describe('枠からの知らせ', () => {
  test('5 つの知らせだけを受ける（`{__rikai:1, type}` の 2 つのキーだけ）', () => {
    for (const type of PRINT_EVENTS) expect(parsePrintEvent({ __rikai: 1, type })).toBe(type);
    expect([...PRINT_EVENTS]).toEqual(['print-ready', 'print-call', 'print-begin', 'print-end', 'print-returned']);
  });

  test('余分なキー・別の型・値・配列・null・継承したキーは、捨てる', () => {
    expect(parsePrintEvent({ __rikai: 1, type: 'print-end', x: 1 })).toBeNull();
    expect(parsePrintEvent({ __rikai: 2, type: 'print-end' })).toBeNull();
    expect(parsePrintEvent({ __rikai: true, type: 'print-end' })).toBeNull();
    expect(parsePrintEvent({ __rikai: 1, type: 'print-doc' })).toBeNull();
    expect(parsePrintEvent({ __rikai: 1, type: 'toString' })).toBeNull();
    expect(parsePrintEvent({ __rikai: 1, type: ['print-end'] })).toBeNull();
    expect(parsePrintEvent({ __rikai: 1 })).toBeNull();
    expect(parsePrintEvent(Object.create({ __rikai: 1, type: 'print-end' }))).toBeNull();
    for (const v of [null, undefined, 'print-end', 1, [], [{ __rikai: 1, type: 'print-end' }]])
      expect(parsePrintEvent(v)).toBeNull();
  });

  test('画面 → 枠の知らせ：書き出した HTML を、1 つだけ運ぶ', () => {
    expect(printDocMessage('<p>x</p>')).toEqual({ __rikai: 1, type: PRINT_DOC_TYPE, html: '<p>x</p>' });
    expect(PRINT_FRAME_PATH).toBe('/appframe/print');
  });
});
