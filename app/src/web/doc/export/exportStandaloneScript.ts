// 完全な HTML のページ（`PageInfo.kind` が `html`）を、**枠なしの「ページそのもの」**として書き出す文書（F71・F72：`exportStandaloneDoc.ts`）に入れる、**ただ 1 つのスクリプト**。`HOST_SCRIPT`（Markdown の書き出し）とは別の定数。
// **`auditStandaloneExport` が、この定数と完全に一致する 1 つだけを許す**（`<head>` の 3 番目の子・属性なし）。資料自身の `<script>` は、別（資料のもの：検査しない。CSP が、外へ出る道を止める）。**通信しない・`eval` しない・外部の参照なし**。DOM は、属性の読み書きだけ。
// 役目は、外観（ライト／ダーク）だけ（資料が、画面の配色への対応を示したとき〔`followsTheme`〕だけ入る：示さない資料は、いつもライト〔画面と同じ〕で、このスクリプトも入らない）：
//   - **`<head>` の中で、描く前に、資料のスクリプトより前に走る**：`<html data-theme="light|dark">` を付ける（保存した選び → なければ OS の設定〔`prefers-color-scheme`〕）。資料の CSS が `:root[data-theme="dark"] …` で書かれていても、最初の描画から効く。
//     OS の設定が変わったら、利用者が選んでいない間だけ、追従する。
//   - ボタン（`#rk-theme`：右上に固定の小さなアイコン）を押すと、`data-theme` を切り替えて、`localStorage` に保存する（`try/catch`：使えなくても動く）。保存先のキーは、Markdown の書き出しと同じ（1 度選べば、ほかの書き出しにも効く）。
//   - ボタンは、このスクリプトが `data-theme` を付けたあと（＝スクリプトが動くとき）だけ出る（CSS：`exportStandaloneDoc.ts`）。
// ここは、**定数の文字列 1 か所**：単体テスト（`test/web/doc/export-standalone.test.ts`）が、同じ文字列を実行して検証する。
import { THEME_BUTTON_ID, THEME_KEY } from './exportCommon';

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

/**
 * スライドのあるページ（`hasDeck`）の書き出しに、**もう 1 つだけ**入れる、実行部（F73・SL5）：現在の 1 枚だけを出す（`data-rk-cur`）・段階表示（`data-step`：まだ出ていない部品に `data-rk-hide`）・◀ ▶ のボタン・「n / N」・
 * 「全部を縦に並べる」の切り替え（`data-rk-all`）・タッチのスワイプ。**キーボードのショートカットは、持たない**。資料自身のレイアウトは、スクリプトが動かないとき（`data-rk-deck` が付かない）は、そのまま：縦に並んで読める。
 * 付けるのは、属性（`data-rk-deck`・`data-rk-all`・`data-rk-cur`・`data-rk-hide`・`data-rk-in`）と、CSS の変数（`--rk-k`：1 枚表示の縮小率・`--rk-h`：舞台の高さ・`--rk-kw`：縦に並べるときの、幅に合わせた縮小率）だけ。要素・文字は、操作帯の数（`#rk-deck-count`）以外、足さない。通信しない・`eval` しない。
 * `auditStandaloneExport` が、この定数と完全に一致する `<script>` を、`<style id="rk-deck">` の次の子として、ちょうど 1 つだけ許す（`exportStandaloneDoc.ts`）。画面の `ui.motion` は持ち込まない（動きの止め方は、読む人の OS の設定：`prefers-reduced-motion`：CSS）。
 * 規則は、画面（`shared/slides.ts` の `SLIDE_RULE`・`nextPos`・`prevPos`・`entryStep`）と同じ：入れ子は外側だけ・200 枚まで・2 枚以上・`data-no-deck` なら動かない・▶ は段階を先に進め、出し終えたら次のスライドへ（最初の段階が出た状態で入る）・◀ は前の段階へ、最初なら前のスライドの出し終えた状態へ。
 */
export const STANDALONE_DECK_SCRIPT = `(function () {
  'use strict';
  var root = document.documentElement;
  var W = 1920;
  var H = 1080;
  var BAR = 44;
  var ANIMS = ' fade-up fade-right fade-left zoom blur-in ';
  function init() {
    if (root.hasAttribute('data-no-deck') || (document.body && document.body.hasAttribute('data-no-deck'))) return;
    var found = document.querySelectorAll('section.slide');
    var slides = [];
    var i;
    for (i = 0; i < found.length && slides.length < 200; i++) {
      var p = found[i].parentElement;
      if (!(p && p.closest('section.slide'))) slides.push(found[i]);
    }
    var bar = document.getElementById('rk-deck-bar');
    var prev = document.getElementById('rk-deck-prev');
    var next = document.getElementById('rk-deck-next');
    var count = document.getElementById('rk-deck-count');
    var all = document.getElementById('rk-deck-all');
    if (slides.length < 2 || !bar || !prev || !next || !count || !all) return;
    function stepOf(el) {
      var n = parseInt(el.getAttribute('data-step'), 10);
      return n >= 1 && n <= 50 ? n : 0;
    }
    var steps = [];
    for (i = 0; i < slides.length; i++) {
      var list = slides[i].querySelectorAll('[data-step]');
      var m = 0;
      for (var j = 0; j < list.length; j++) m = Math.max(m, stepOf(list[j]));
      steps.push(m);
    }
    var cur = 0;
    var step = steps[0] > 0 ? 1 : 0;
    var vertical = false;
    function enter(el) {
      if (el.closest('[data-no-anim]')) return;
      var a = el.getAttribute('data-anim');
      if (!a || ANIMS.indexOf(' ' + a + ' ') < 0) a = 'fade-up';
      el.setAttribute('data-rk-in', a);
    }
    function render(from) {
      var k;
      for (k = 0; k < slides.length; k++) {
        if (!vertical && k === cur) slides[k].setAttribute('data-rk-cur', '');
        else slides[k].removeAttribute('data-rk-cur');
      }
      var items = document.querySelectorAll('[data-step]');
      for (k = 0; k < items.length; k++) {
        var n = stepOf(items[k]);
        if (!n) continue;
        var inCur = slides[cur].contains(items[k]);
        if (!vertical && inCur && n > step) {
          items[k].setAttribute('data-rk-hide', '');
          items[k].removeAttribute('data-rk-in');
        } else if (items[k].hasAttribute('data-rk-hide') && (vertical || inCur)) {
          items[k].removeAttribute('data-rk-hide');
          if (!vertical && from >= 0 && n > from) enter(items[k]);
        }
      }
      count.textContent = cur + 1 + ' / ' + slides.length + (steps[cur] ? '（段階 ' + step + '/' + steps[cur] + '）' : '');
      prev.disabled = cur === 0 && !(steps[0] > 0 && step > 1);
      next.disabled = cur === slides.length - 1 && step >= steps[cur];
      all.setAttribute('aria-pressed', vertical ? 'true' : 'false');
      fit();
    }
    function fit() {
      var h = Math.max(1, window.innerHeight - BAR);
      root.style.setProperty('--rk-k', String(Math.max(0.05, Math.min(window.innerWidth / W, h / H))));
      root.style.setProperty('--rk-h', h + 'px');
      root.style.setProperty('--rk-kw', String(Math.max(0.05, Math.min(1, root.clientWidth / W))));
    }
    function go(dir) {
      var from = step;
      if (dir > 0) {
        if (step < steps[cur]) {
          step++;
          render(from);
          return;
        }
        if (cur + 1 >= slides.length) return;
        cur++;
        step = steps[cur] > 0 ? 1 : 0;
        render(-1);
      } else {
        if (steps[cur] > 0 && step > 1) {
          step--;
          render(-1);
          return;
        }
        if (cur === 0) return;
        cur--;
        step = steps[cur];
        render(-1);
      }
    }
    prev.addEventListener('click', function () {
      go(-1);
    });
    next.addEventListener('click', function () {
      go(1);
    });
    all.addEventListener('click', function () {
      vertical = !vertical;
      if (vertical) root.setAttribute('data-rk-all', '');
      else root.removeAttribute('data-rk-all');
      render(-1);
      window.scrollTo(0, 0);
    });
    document.addEventListener(
      'animationend',
      function (e) {
        if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-rk-in')) e.target.removeAttribute('data-rk-in');
      },
      true
    );
    var sx = 0;
    var sy = 0;
    var tracking = false;
    document.addEventListener(
      'touchstart',
      function (e) {
        tracking = !vertical && e.touches.length === 1;
        if (tracking) {
          sx = e.touches[0].clientX;
          sy = e.touches[0].clientY;
        }
      },
      { passive: true }
    );
    document.addEventListener(
      'touchend',
      function (e) {
        if (!tracking || !e.changedTouches.length) return;
        tracking = false;
        var dx = e.changedTouches[0].clientX - sx;
        var dy = e.changedTouches[0].clientY - sy;
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
      },
      { passive: true }
    );
    window.addEventListener('resize', fit);
    root.setAttribute('data-rk-deck', '');
    render(-1);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;
