// 右のコメント欄：AI の返信に、長い 1 行のコードブロック・空白のない長いインラインコード・長い URL・幅の広い表があっても、欄の幅は変わらない
// （欄が横に広がらない・左端・上のタブが切れない・下に横スクロールバーが出ない）。コードブロックは、そのブロックの中だけで横にスクロールする。
// （Issue #94）実際の Chrome・本物のサーバー。資料・返信は、作り物。
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addTextComment, submitAll, ui } from './ui';

const BT = '```';
const DOC = '# 設定\n\n設定の例を、確かめたいです。\n';
const LONG_LINE =
  "$config = ['providers' => [App\\Providers\\SomeVeryLongProviderNameForTheFrameworkConfiguration::class, App\\Providers\\AnotherVeryLongProviderName::class], 'timeout' => 30, 'endpoint' => 'https://example.invalid/api/v1/something/very/long/path'];";
const REPLY = [
  '設定例です。',
  '',
  `${BT}php`,
  '<?php',
  LONG_LINE,
  BT,
  '',
  'クラスは `SomeLongClassNameProvider::someMethod(argAVeryLongName, argBVeryLongName, argCVeryLongName)` を使います。',
  '',
  '詳しくは https://example.invalid/documentation/very/long/path/without/any/break/that/keeps/going/and/going/forever を見てください。',
  '',
  '| 名前 | 説明 | 既定 | 備考 |',
  '| --- | --- | --- | --- |',
  '| `someVeryLongOptionNameForTheConfiguration` | とても長い説明の文がここに入ります | `AnotherVeryLongDefaultValueName` | 備考の長い文がここに入ります |',
].join('\n');

/** 欄（`#threads`）の寸法と、欄の中の主な部品の右端 */
async function measure(page: Page) {
  return page.evaluate(() => {
    const th = document.querySelector('#threads') as HTMLElement;
    const box = th.getBoundingClientRect();
    const right = (sel: string): number | null => {
      const e = document.querySelector(sel);
      return e ? e.getBoundingClientRect().right : null;
    };
    const pre = document.querySelector('#threads .msg.ai .body pre') as HTMLElement | null;
    return {
      client: th.clientWidth,
      scroll: th.scrollWidth,
      scrollLeft: th.scrollLeft,
      colRight: box.right,
      tabsLeft: (document.querySelector('#threads .panel-top') as HTMLElement).getBoundingClientRect().left - box.left,
      cardRight: right('#threads .thread'),
      codeRight: right('#threads .msg.ai .body p code'),
      linkRight: right('#threads .msg.ai .body a'),
      tableRight: right('#threads .msg.ai .body table'),
      preRight: pre ? pre.getBoundingClientRect().right : null,
      preScrolls: pre ? pre.scrollWidth > pre.clientWidth : null,
    };
  });
}

test.describe('右のコメント欄：長い返信の本文（Issue #94）', () => {
  for (const [w, h] of [
    [1360, 900],
    [1100, 800],
    [760, 800],
  ] as const) {
    test(`${w}px：欄が横に広がらず、左端・タブが切れない。コードブロックだけが、その中で横にスクロールする`, async ({
      page,
      app,
    }) => {
      await page.setViewportSize({ width: w, height: h });
      await app.switchTopic(page, 'cfg', '設定', DOC);
      await addTextComment(page, '設定の例を、確かめたいです。', '設定は、どう書きますか？');
      await submitAll(page);
      const r = await app.nextRound();
      await app.apply({ round: r.round, replies: [{ thread: r.items[0].thread, body: REPLY }] });
      await expect(ui(page).panel.locator('.msg.ai .body pre')).toHaveCount(1);
      await expect(ui(page).panel.locator('.msg.ai .body table')).toHaveCount(1);

      const m = await measure(page);
      // 欄は、横に広がらない（横スクロールバーが出ない）・左端・上のタブが切れない
      expect(m.scroll, `欄の中身の幅 ${m.scroll} が、欄の幅 ${m.client} を超えている`).toBeLessThanOrEqual(m.client);
      expect(m.scrollLeft).toBe(0);
      expect(m.tabsLeft).toBeGreaterThanOrEqual(0);
      // 返信の部品は、どれも、欄の右端に収まる（2px の誤差まで）
      for (const [name, v] of Object.entries({
        card: m.cardRight,
        code: m.codeRight,
        link: m.linkRight,
        table: m.tableRight,
        pre: m.preRight,
      })) {
        expect(v, `${name} が、欄の右端 ${m.colRight} を超えている`).not.toBeNull();
        expect(v as number).toBeLessThanOrEqual(m.colRight + 2);
      }
      // コードブロックは、その中だけで、横にスクロールする
      expect(m.preScrolls).toBe(true);
    });
  }

  test('コードブロックの中で、横にスクロールしても、欄は動かない。長いインラインコードは折り返す（読める：2 行以上になる）', async ({
    page,
    app,
  }) => {
    await app.switchTopic(page, 'cfg2', '設定', DOC);
    await addTextComment(page, '設定の例を、確かめたいです。', '設定は？');
    await submitAll(page);
    const r = await app.nextRound();
    await app.apply({ round: r.round, replies: [{ thread: r.items[0].thread, body: REPLY }] });
    const pre = ui(page).panel.locator('.msg.ai .body pre');
    await expect(pre).toHaveCount(1);
    await pre.evaluate((e) => {
      e.scrollLeft = 200;
    });
    const m = await measure(page);
    expect(m.scrollLeft).toBe(0);
    expect(m.scroll).toBeLessThanOrEqual(m.client);
    // 長いインラインコードは、折り返す（1 行の高さより高い）
    const lines = await ui(page)
      .panel.locator('.msg.ai .body p code')
      .evaluate((e) => {
        const rects = e.getClientRects();
        return rects.length;
      });
    expect(lines).toBeGreaterThan(1);
  });
});
