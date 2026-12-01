// 完全な HTML のページ（`PageInfo.kind` が `html`）を、**枠なしの「ページそのもの」**として書き出す文書（F71・F72：`exportStandaloneDoc.ts`）に入れる、**ただ 1 つのスクリプト**。`PAGE_HOST_SCRIPT`（隔離した枠の書き出し）・`HOST_SCRIPT`（Markdown の書き出し）とは別の定数。
// **`auditStandaloneExport` が、この定数と完全に一致する 1 つだけを許す**（`<head>` の 3 番目の子・属性なし）。資料自身の `<script>` は、別（資料のもの：検査しない。CSP が、外へ出る道を止める）。**通信しない・`eval` しない・外部の参照なし**。DOM は、属性の読み書きだけ。
// 役目は、外観（ライト／ダーク）だけ（資料が、画面の配色への対応を示したとき〔`followsTheme`〕だけ入る：示さない資料は、いつもライト〔画面と同じ〕で、このスクリプトも入らない）：
//   - **`<head>` の中で、描く前に、資料のスクリプトより前に走る**：`<html data-theme="light|dark">` を付ける（保存した選び → なければ OS の設定〔`prefers-color-scheme`〕）。資料の CSS が `:root[data-theme="dark"] …` で書かれていても、最初の描画から効く。
//     OS の設定が変わったら、利用者が選んでいない間だけ、追従する。
//   - ボタン（`#rk-theme`：右上に固定の小さなアイコン）を押すと、`data-theme` を切り替えて、`localStorage` に保存する（`try/catch`：使えなくても動く）。保存先のキーは、Markdown・隔離した枠の書き出しと同じ（1 度選べば、ほかの書き出しにも効く）。
//   - ボタンは、このスクリプトが `data-theme` を付けたあと（＝スクリプトが動くとき）だけ出る（CSS：`exportStandaloneDoc.ts`）。
// ここは、**定数の文字列 1 か所**：単体テスト（`test/web/doc/export-standalone.test.ts`）が、同じ文字列を実行して検証する。
import { THEME_BUTTON_ID, THEME_KEY } from './exportScript';

export const STANDALONE_HOST_SCRIPT = `(function () {
  'use strict';
  var KEY = '${THEME_KEY}';
  var root = document.documentElement;
  var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var chosen = null;
  try {
    var saved = window.localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') chosen = saved;
  } catch (e) {}
  function system() {
    return dark && dark.matches ? 'dark' : 'light';
  }
  root.setAttribute('data-theme', chosen || system());
  if (dark && dark.addEventListener)
    dark.addEventListener('change', function () {
      if (!chosen) root.setAttribute('data-theme', system());
    });
  function init() {
    var button = document.getElementById('${THEME_BUTTON_ID}');
    if (!button) return;
    button.addEventListener('click', function () {
      chosen = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', chosen);
      try {
        window.localStorage.setItem(KEY, chosen);
      } catch (e) {}
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;
