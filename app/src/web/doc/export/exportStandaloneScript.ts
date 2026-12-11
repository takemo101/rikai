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
 * 「全部を縦に並べる」の切り替え（`data-rk-all`：**読み物**）・タッチのスワイプ・矢印キー（1 枚ずつの表示だけ：← →＝◀ ▶）。資料自身のレイアウトは、スクリプトが動かないとき（`data-rk-deck` が付かない）は、そのまま：縦に並んで読める。
 * **縦に並べる（読み物）**：各スライドを、窓の幅に合わせて縮めた 16:9 の「カード」（スライド自身：枠・角丸・影：`overflow:hidden`：最大幅 1100px）にして、**カードの直前に見出し行**（`[data-rk-head]`：「n / N」＋題〔`data-title`・なければ見出し〕＋「1 枚で見る」ボタン）、
 * **直後に解説**（`aside.notes` を、スライドの中から、カードの直後へ**移す**：`data-rk-note`。スライドの中は、固定の高さ 1080 で、解説を入れると、はみ出して、次のスライドに重なったため）を置く。**元の位置には、空のコメントの目印を残し、1 枚ずつの表示へ戻るとき、解説・見出し行を、元どおりにする**（DOM は、縦に並べている間だけ変わる）。
 * ◀ ▶ は、縦に並べているとき、前／次のスライドへスクロールする（現在のスライドは、スクロール位置から決める：窓の上から 4 割の位置〔読む線〕にある見出し行までのスライド）。◀ ▶ で動くとき、見出し行は、窓の上から 52px に置く（右上の外観ボタンの下）。段階の部品は、全部出す・動きは出さない（CSS）。
 * 付けるのは、属性（`data-rk-deck`・`data-rk-all`・`data-rk-cur`・`data-rk-hide`・`data-rk-in`・`data-rk-head`・`data-rk-note`）と、CSS の変数（`--rk-k`：1 枚表示の縮小率・`--rk-h`：舞台の高さ・`--rk-cw`：カードの幅・`--rk-kw`：カードの縮小率）と、縦に並べている間だけの見出し行・コメントの目印だけ。
 * 通信しない・`eval` しない。`auditStandaloneExport` が、この定数と完全に一致する `<script>` を、`<style id="rk-deck">` の次の子として、ちょうど 1 つだけ許す（`exportStandaloneDoc.ts`）。画面の `ui.motion` は持ち込まない（動きの止め方は、読む人の OS の設定：`prefers-reduced-motion`：CSS）。
 * 規則は、画面（`shared/slides.ts` の `SLIDE_RULE`・`nextPos`・`prevPos`・`entryStep`）と同じ：入れ子は外側だけ・200 枚まで・2 枚以上・`data-no-deck` なら動かない・▶ は段階を先に進め、出し終えたら次のスライドへ（最初の段階が出た状態で入る）・◀ は前の段階へ、最初なら前のスライドの出し終えた状態へ。
 * 矢印キーは、`input`・`textarea`・`select`・`contenteditable`・`video`・`audio` の中・修飾キーつき・IME 中は、無視する（縦に並べているときは、何もしない：スクロールの標準を壊さない）。ほかのキー（Space・PageUp/Down・↑ ↓・Home/End）は、持たない。
 */
export const STANDALONE_DECK_SCRIPT = `(function () {
  'use strict';
  var root = document.documentElement;
  var W = 1920;
  var H = 1080;
  var BAR = 44;
  var CARD_MAX = 1100;
  var HEAD_TOP = 52;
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
    var enteredAt = 0;
    var lockY = -1;
    var heads = [];
    var moved = [];
    function enter(el) {
      if (el.closest('[data-no-anim]')) return;
      var a = el.getAttribute('data-anim');
      if (!a || ANIMS.indexOf(' ' + a + ' ') < 0) a = 'fade-up';
      el.setAttribute('data-rk-in', a);
    }
    function paint() {
      all.setAttribute('aria-pressed', vertical ? 'true' : 'false');
      if (vertical) {
        count.textContent = cur + 1 + ' / ' + slides.length;
        prev.disabled = cur === 0;
        next.disabled = cur === slides.length - 1;
      } else {
        count.textContent = cur + 1 + ' / ' + slides.length + (steps[cur] ? '（段階 ' + step + '/' + steps[cur] + '）' : '');
        prev.disabled = cur === 0 && !(steps[0] > 0 && step > 1);
        next.disabled = cur === slides.length - 1 && step >= steps[cur];
      }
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
      paint();
      fit();
    }
    function fit() {
      var h = Math.max(1, window.innerHeight - BAR);
      root.style.setProperty('--rk-k', String(Math.max(0.05, Math.min(window.innerWidth / W, h / H))));
      root.style.setProperty('--rk-h', h + 'px');
      var room = root.clientWidth;
      var card = Math.max(120, Math.min(CARD_MAX, room - 2 * (room < 640 ? 12 : 24)));
      root.style.setProperty('--rk-cw', card + 'px');
      root.style.setProperty('--rk-kw', String(card / W));
    }
    function norm(t) {
      return (t || '').replace(/\\s+/g, ' ').replace(/^ | $/g, '');
    }
    function titleOf(el) {
      var t = norm(el.getAttribute('data-title'));
      if (!t) {
        var h = el.querySelector('h1,h2,h3,[role="heading"]');
        t = h ? norm(h.textContent) : '';
      }
      return t.length > 120 ? t.slice(0, 120) : t;
    }
    function open(k) {
      cur = k;
      setVertical(false);
    }
    function build() {
      var k;
      for (k = 0; k < slides.length; k++) {
        var s = slides[k];
        var at = s.parentNode;
        var head = document.createElement('div');
        head.setAttribute('data-rk-head', '');
        var no = document.createElement('b');
        no.textContent = k + 1 + ' / ' + slides.length;
        var title = document.createElement('span');
        title.textContent = titleOf(s);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '1 枚で見る';
        btn.setAttribute('aria-label', k + 1 + ' 枚目を 1 枚ずつの表示で見る');
        head.appendChild(no);
        head.appendChild(title);
        head.appendChild(btn);
        head.addEventListener('click', function (n) {
          return function () {
            open(n);
          };
        }(k));
        at.insertBefore(head, s);
        heads.push(head);
        var notes = s.querySelectorAll('aside.notes');
        for (var j = 0; j < notes.length; j++) {
          if (!/[^ \\t\\r\\n]/.test(notes[j].textContent || '')) continue;
          var mark = document.createComment('');
          notes[j].parentNode.insertBefore(mark, notes[j]);
          notes[j].setAttribute('data-rk-note', '');
          at.insertBefore(notes[j], s.nextSibling);
          moved.push({ note: notes[j], mark: mark });
          break;
        }
      }
    }
    function unbuild() {
      var k;
      for (k = 0; k < heads.length; k++) heads[k].parentNode.removeChild(heads[k]);
      for (k = 0; k < moved.length; k++) {
        var mv = moved[k];
        mv.note.removeAttribute('data-rk-note');
        mv.mark.parentNode.insertBefore(mv.note, mv.mark);
        mv.mark.parentNode.removeChild(mv.mark);
      }
      heads = [];
      moved = [];
    }
    function scrollToSlide(k) {
      var y = heads[k].getBoundingClientRect().top + (window.pageYOffset || root.scrollTop) - HEAD_TOP;
      window.scrollTo(0, Math.max(0, y));
      lockY = window.pageYOffset || root.scrollTop;
    }
    function setVertical(on) {
      if (on === vertical) return;
      vertical = on;
      if (on) {
        enteredAt = cur;
        build();
        root.setAttribute('data-rk-all', '');
        all.textContent = '1 枚ずつ見る';
        all.setAttribute('aria-label', '1 枚ずつ見る（縦に並べるのをやめる）');
        all.setAttribute('aria-pressed', 'true');
        count.setAttribute('aria-live', 'off');
        render(-1);
        scrollToSlide(cur);
      } else {
        root.removeAttribute('data-rk-all');
        unbuild();
        if (cur !== enteredAt) step = steps[cur] > 0 ? 1 : 0;
        all.textContent = '全部を縦に並べる';
        all.setAttribute('aria-label', '全部のスライドを縦に並べる');
        all.setAttribute('aria-pressed', 'false');
        count.setAttribute('aria-live', 'polite');
        render(-1);
        window.scrollTo(0, 0);
      }
    }
    function go(dir) {
      if (vertical) {
        var to = cur + dir;
        if (to < 0 || to >= slides.length) return;
        cur = to;
        scrollToSlide(cur);
        paint();
        return;
      }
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
    function pick() {
      var vh = window.innerHeight;
      var line = vh * 0.4;
      var n = 0;
      var k;
      for (k = 0; k < heads.length; k++) {
        if (heads[k].getBoundingClientRect().top <= line) n = k;
        else break;
      }
      if ((window.pageYOffset || root.scrollTop) + vh >= root.scrollHeight - 2) {
        for (k = heads.length - 1; k > n; k--) {
          if (heads[k].getBoundingClientRect().top < vh - 60) {
            n = k;
            break;
          }
        }
      }
      return n;
    }
    var ticking = false;
    function onScroll() {
      if (!vertical || ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        ticking = false;
        if (!vertical || (window.pageYOffset || root.scrollTop) === lockY) return;
        lockY = -1;
        var n = pick();
        if (n !== cur) {
          cur = n;
          paint();
        }
      });
    }
    prev.addEventListener('click', function () {
      go(-1);
    });
    next.addEventListener('click', function () {
      go(1);
    });
    all.addEventListener('click', function () {
      setVertical(!vertical);
    });
    document.addEventListener(
      'animationend',
      function (e) {
        if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-rk-in')) e.target.removeAttribute('data-rk-in');
      },
      true
    );
    document.addEventListener('keydown', function (e) {
      if (vertical || e.defaultPrevented) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      if (e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var t = e.target;
      if (t && (t.isContentEditable || (t.closest && t.closest('input,textarea,select,video,audio,[contenteditable]:not([contenteditable="false"])')))) return;
      e.preventDefault();
      go(e.key === 'ArrowRight' ? 1 : -1);
    });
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
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () {
      if (!vertical) {
        fit();
        return;
      }
      var at = heads[cur].getBoundingClientRect().top;
      fit();
      window.scrollBy(0, heads[cur].getBoundingClientRect().top - at);
      lockY = window.pageYOffset || root.scrollTop;
    });
    root.setAttribute('data-rk-deck', '');
    render(-1);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;
