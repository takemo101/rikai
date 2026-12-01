// HTML の書き出しに入れる、**ただ 1 つのスクリプト**（F71）。ホストの文書に入れてよいのは、これだけ（`auditExport` が、この定数と完全に一致する 1 つだけを許す）。
// 役目は 4 つ：(D) **元の Markdown のダウンロード**・(A) 枠（html-app）の**自動の高さ**の追従・(B) **ライト／ダークの切り替え**（ボタンの動作・保存・枠への伝達）・(C) **左サイドバーの目次**（読んでいる見出しの強調・開閉・ドロワー・保存）。
// **通信しない・`eval` しない・外部の参照なし**。DOM は、属性・class（`data-theme`・`height`・`aria-*`・`<html>` の class）の読み書きだけ（HTML を組み立てない：`innerHTML` を使わない）。
// ここは、**定数の文字列 1 か所**：単体テスト（`test/web/doc/export-script.test.ts`）が、同じ文字列を実行して検証する（`toString` で関数から作らない：書き出すものと、試すものが、同じ文字）。
//
// ## (D) ダウンロード（Markdown／Markdown ＋ 画像の zip）
//   元の Markdown（F50「Markdown を保存」と同じ中身：コメントなし）は、`<template id="rk-md">` の中に、**base64 の文字**として入っている（書き出し側が作る：`exportHtml.ts`）。ファイル名は `data-filename`（書き出し時に決めた：`markdownFileName`）。
//   **画像がない資料**：ボタンを押すと、base64 を `atob` → バイト列 → `Blob`（`text/markdown;charset=utf-8`）→ 一時の `<a download>` を押す → `URL.revokeObjectURL`（少し遅らせて）。**バイト単位で、元の Markdown と一致**（CR・CRLF・BOM・NUL・絵文字・`</script>` も）。
//   **画像がある資料**（`data-zipname` がある）：`<name>.zip`。中身は、`<name>.md` と `assets/<ファイル名>`。画像のバイト列は、本文にすでに埋め込まれている `data:` の画像（`img[data-rk-asset]`：元の `assets/` のファイル名を持つ）から取り出す（**画像を二重に埋め込まない**）。
//   同じ名前は 1 つにまとめる。**名前が安全でない（`isSafeAssetName`）画像・`data:` の形でない画像は、入れない**（zip slip：展開で、外へ書かれない）。zip は、圧縮なし（STORE）で、ここで作る（`exportZip.ts`）。
//   通信しない（`Blob` の URL は、この文書の中だけ）。失敗したら、ボタンの `title` で知らせる。ボタンは、スクリプトが動くとき（`rk-js`）だけ出す：動かないときは、押しても何も起きないので、出さない。
// ## このスクリプトの構成：定数 → zip の部品 → 外観の小道具 → 目次の保存 → `boot`（描く前）→ `initFrames`（(A)）→ `initTheme`（(B)）→ `initDownload`（(D)）→ `initToc`（(C)）→ `init`
// ## (A) 枠の高さ
//   画面では、枠の中の橋が `{ __rikai: 1, type: 'resize', height }` を親へ送り、親（`htmlapp/frameBridge.ts`）が、枠の高さを変える。書き出した文書にも、同じ橋が枠の中にある（`/appframe` の文書をそのまま入れる）ので、
//   ここが、同じ知らせを受ける。**`event.source` が、この文書の枠（`iframe[data-auto]`）の `contentWindow` と一致するものだけ**（枠は sandbox で、`origin` は `"null"`：origin では判定できない）。
//   高さは、数（有限・正）だけ。整数に丸めて、`shared/htmlapp-resize.ts` と同じ上下限に収める（画面の規則と同じ）。固定の高さの枠（`data-auto` がない）は、知らせを無視する。
//   書き出し時に測った高さは、`height` 属性に残る（このスクリプトが動かない環境の、初期値）。
// ## (B) 外観
//   既定は、OS の設定（`prefers-color-scheme`）に従う（`<html>` に `data-theme` なし）。ボタンを押すと、`<html data-theme="light|dark">` を切り替える（CSS が、OS の設定より優先する）。
//   選びは、`localStorage` に保存（`try/catch`：使えなくても動く）。枠の中へは、画面と同じ知らせ `{ __rikai: 1, type: 'theme', mode, by: 'auto' }` を、枠へ送る
//   （`/appframe` の橋が受けて、**画面の配色への対応を示した枠だけ**が、従う〔`data-follow`〕：示さない従来の枠は、常にライト：画面と同じ）。枠が読み込まれた時にも、送り直す。
// ## (C) 目次（サイドバーの HTML は、書き出し側が作る：`exportHtml.ts`。スクリプトは、**あるものを動かす**だけ。**スクリプトがなくても、リンクでの移動・広い窓のサイドバーは、動く**）
//   読んでいる見出し：画面の目次（F61）の `activeHeading` と同じ規則（`layout/outlineHeadings.ts`：線より上にある、最後の見出し・いちばん下までスクロールしたときは、最後の見出し・最初の見出しの手前は、最初の見出し）。
//   強調は、`aria-current="location"`（CSS が、太字＋左の線にする：色だけにしない）。強調された項目が、サイドバーの外なら、サイドバーの中だけをスクロールして見せる（ページは、動かさない）。
//   開閉：`<html>` の class で切り替える。広い窓（`WIDE_MIN` 以上）は、既定で開き、閉じた状態を `localStorage` に保つ（`rk-toc-closed`）。狭い窓は、既定で閉じた**ドロワー**（`rk-toc-open`：保たない）。
//   ドロワー：開くと、焦点が、強調している項目へ移る。Esc・背景を押す・項目を選ぶ・焦点が外へ出る、で閉じる（Esc・背景は、開いたボタンへ焦点を戻す：項目を選んだときは、見出しへ）。**本文のスクロールは止めない**。
//   押した項目は、移動（なめらかなスクロール）が終わる（`scrollend`）まで、強調を固定する（途中の見出しを、強調が、通り過ぎない）。利用者が操作したとき・3 秒たったときも、解く。
//   項目を押す：**履歴を積まず**（`history.replaceState`）見出しへ移る（項目を押すたびに「戻る」が増えない。ハッシュは更新される：リロード・共有で、同じ見出しへ）。見出しへ焦点を移す（次の Tab が、その先から始まる）。
//   ハッシュつきで開いたとき：画像・枠の高さが落ち着いたあと（`load`・枠の高さの変化）に、利用者が操作するまで、見出しへ合わせ直す（読み込みで、位置がずれない）。
import { MAX_HEIGHT, MIN_HEIGHT } from '../../../shared/htmlapp-resize';
import { ZIP_SOURCE } from './exportZip';

/** 目次の開閉の保存先（`localStorage` のキー）：広い窓のサイドバーの、閉じた／開いた */
export const TOC_KEY = 'rikai-html-toc';
export const TOC_ID = 'rk-toc';
export const TOC_BUTTON_ID = 'rk-toc-toggle';
export const BACKDROP_ID = 'rk-backdrop';
/** 「Markdown をダウンロード」のボタンと、元の Markdown を持つ `<template>` の `id`（ファイル名は、`<template>` の `data-filename`） */
export const MD_BUTTON_ID = 'rk-md-btn';
export const MD_TEMPLATE_ID = 'rk-md';
/** 画像（`<img>`）が持つ、元の `assets/` のファイル名（zip の中の名前）の属性 */
export const ASSET_ATTR = 'data-rk-asset';
/** 本文（`<main>`）の `id`：「本文へ移動」の行き先 */
export const MAIN_ID = 'rk-main';
/** サイドバーを左に固定する、窓の幅（px）。これ未満は、ドロワー。CSS（`exportCss.ts`）と同じ値 */
export const WIDE_MIN = 1100;
/** 読んでいる位置の線（窓の上端からの距離 px）。見出しへ移ったとき、見出しは、`scroll-margin-top`（CSS）で、この線の少し上に着く */
export const READ_LINE = 80;

/** 保存先（`localStorage` のキー）。どの書き出しでも同じ：1 度選べば、ほかの書き出しにも効く */
export const THEME_KEY = 'rikai-html-theme';
/** ボタンの `id` */
export const THEME_BUTTON_ID = 'rk-theme';

export const HOST_SCRIPT = `(function () {
  'use strict';
  var KEY = '${THEME_KEY}';
  var TOC_KEY = '${TOC_KEY}';
  var WIDE = '(min-width: ${WIDE_MIN}px)';
  var LINE = ${READ_LINE};
  var MIN = ${MIN_HEIGHT};
  var MAX = ${MAX_HEIGHT};
  var root = document.documentElement;
  // ---- zip の部品（crc32・buildZip・isSafeAssetName・dataUrlBytes：exportZip.ts。同じ文字を、単体テストが実行する） ----
  ${ZIP_SOURCE}
  var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  // ---- 外観（ライト／ダーク）：状態・保存・枠への伝達。ボタンの配線は initTheme ----
  function explicit() {
    var t = root.getAttribute('data-theme');
    return t === 'light' || t === 'dark' ? t : null;
  }
  function effective() {
    return explicit() || (dark && dark.matches ? 'dark' : 'light');
  }
  function load() {
    try {
      var v = window.localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch (e) {
      return null;
    }
  }
  function save(v) {
    try {
      window.localStorage.setItem(KEY, v);
    } catch (e) {}
  }
  function tell(frame) {
    var mode = explicit();
    if (!mode || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ __rikai: 1, type: 'theme', mode: mode, by: 'auto' }, '*');
    } catch (e) {}
  }
  function tellAll() {
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) tell(frames[i]);
  }
  // ---- 目次の開閉の保存（広い窓の選びだけ） ----
  function tocLoad() {
    try {
      var v = window.localStorage.getItem(TOC_KEY);
      return v === 'closed' || v === 'open' ? v : null;
    } catch (e) {
      return null;
    }
  }
  function tocSave(v) {
    try {
      window.localStorage.setItem(TOC_KEY, v);
    } catch (e) {}
  }
  // ---- 起動（<head> の中で、描く前に）：保存した外観・目次の閉じた状態を付ける。rk-js：スクリプトが動いている印（CSS が、動くときだけ要るボタンを出す） ----
  var onLayout = function () {};
  function boot() {
    var saved = load();
    if (saved) root.setAttribute('data-theme', saved);
    root.classList.add('rk-js');
    if (tocLoad() === 'closed') root.classList.add('rk-toc-closed');
  }
  // ---- 枠（html-app）の自動の高さ ----
  function initFrames() {
    window.addEventListener('message', function (e) {
      var d = e.data;
      if (!e.source || !d || typeof d !== 'object' || d.__rikai !== 1 || d.type !== 'resize') return;
      var h = d.height;
      if (typeof h !== 'number' || !isFinite(h) || h <= 0) return;
      h = Math.min(MAX, Math.max(MIN, Math.round(h)));
      var frames = document.querySelectorAll('iframe[data-auto]');
      for (var i = 0; i < frames.length; i++) {
        if (frames[i].contentWindow !== e.source) continue;
        if (frames[i].getAttribute('height') !== String(h)) {
          frames[i].setAttribute('height', String(h));
          onLayout();
        }
        return;
      }
    });
  }
  // ---- 外観のボタン・枠への伝達 ----
  function initTheme() {
    var button = document.getElementById('${THEME_BUTTON_ID}');
    if (button)
      button.addEventListener('click', function () {
        var next = effective() === 'dark' ? 'light' : 'dark';
        root.setAttribute('data-theme', next);
        save(next);
        tellAll();
      });
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++)
      frames[i].addEventListener('load', function (e) {
        tell(e.target);
      });
    tellAll();
  }
  // ---- ダウンロード：元の Markdown（画像がない資料）／Markdown ＋ assets の画像（画像がある資料：zip） ----
  function bytesOfBase64(text) {
    var bin = atob(text);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  // zip の中身：<名前>.md（元の Markdown）と、assets/<ファイル名>（書き出した文書に埋め込まれた画像のバイト列を、取り出す。同じ名前は 1 つ・安全でない名前は入れない）
  function zipEntries(mdName, md) {
    var entries = [{ name: mdName, data: md }];
    var seen = {};
    var imgs = document.querySelectorAll('img[data-rk-asset]');
    for (var i = 0; i < imgs.length; i++) {
      var name = imgs[i].getAttribute('data-rk-asset');
      if (!isSafeAssetName(name) || seen['n:' + name]) continue;
      var data = dataUrlBytes(imgs[i].getAttribute('src'));
      if (!data) continue;
      seen['n:' + name] = true;
      entries.push({ name: 'assets/' + name, data: data });
    }
    return entries;
  }
  function saveBlob(blob, name) {
    var url = window.URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () {
      window.URL.revokeObjectURL(url);
    }, 1000);
  }
  function initDownload() {
    var button = document.getElementById('${MD_BUTTON_ID}');
    var tpl = document.getElementById('${MD_TEMPLATE_ID}');
    if (!button || !tpl) return;
    button.addEventListener('click', function () {
      try {
        var mdName = tpl.getAttribute('data-filename') || 'document.md';
        var zipName = tpl.getAttribute('data-zipname');
        var md = bytesOfBase64(tpl.content.textContent || '');
        if (zipName) saveBlob(new Blob([buildZip(zipEntries(mdName, md))], { type: 'application/zip' }), zipName);
        else saveBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), mdName);
      } catch (e) {
        button.setAttribute('title', 'ダウンロードできませんでした');
      }
    });
  }
  function initToc() {
    var nav = document.getElementById('${TOC_ID}');
    var btn = document.getElementById('${TOC_BUTTON_ID}');
    var back = document.getElementById('${BACKDROP_ID}');
    if (!nav || !btn) return;
    var links = nav.querySelectorAll('a[href^="#"]');
    var heads = [];
    for (var i = 0; i < links.length; i++) heads.push(document.getElementById(links[i].getAttribute('href').slice(1)));
    var wide = window.matchMedia ? window.matchMedia(WIDE) : null;
    function isWide() {
      return !wide || wide.matches;
    }
    function drawerOpen() {
      return root.classList.contains('rk-toc-open');
    }
    function sync() {
      var open = isWide() ? !root.classList.contains('rk-toc-closed') : drawerOpen();
      var label = open ? '目次を閉じる' : '目次を開く';
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
    function closeDrawer(focusButton) {
      root.classList.remove('rk-toc-open');
      sync();
      if (focusButton) btn.focus();
    }
    var cur = -2;
    var lock = -1;
    var lockUntil = 0;
    var raf = 0;
    function reveal(a) {
      if (nav.contains(document.activeElement)) return;
      var n = nav.getBoundingClientRect();
      var r = a.getBoundingClientRect();
      if (!n.height || nav.scrollHeight <= nav.clientHeight) return;
      if (r.top < n.top + 8 || r.bottom > n.bottom - 8) nav.scrollTop += r.top - n.top - n.height / 3;
    }
    function setActive(k) {
      if (k < 0) k = 0;
      if (k === cur || !links[k]) return;
      cur = k;
      for (var j = 0; j < links.length; j++) {
        if (j === k) links[j].setAttribute('aria-current', 'location');
        else links[j].removeAttribute('aria-current');
      }
      reveal(links[k]);
    }
    function measure() {
      raf = 0;
      var tops = [];
      for (var j = 0; j < heads.length; j++) tops.push(heads[j] ? heads[j].getBoundingClientRect().top : Infinity);
      var at = -1;
      for (j = 0; j < tops.length; j++) if (tops[j] <= LINE) at = j;
      var y = window.pageYOffset;
      if (y > 0 && window.innerHeight + y >= document.documentElement.scrollHeight - 2)
        for (j = tops.length - 1; j > at; j--)
          if (tops[j] < window.innerHeight) {
            at = j;
            break;
          }
      if (lock >= 0 && Date.now() < lockUntil) at = lock;
      else lock = -1;
      setActive(at);
    }
    function schedule() {
      if (raf) return;
      if (window.requestAnimationFrame) raf = window.requestAnimationFrame(measure);
      else raf = window.setTimeout(measure, 16);
    }
    var target = null;
    var settling = false;
    var id = decodeId(window.location.hash.slice(1));
    if (id) {
      target = document.getElementById(id);
      settling = !!target && heads.indexOf(target) >= 0;
    }
    function decodeId(s) {
      try {
        return decodeURIComponent(s);
      } catch (e) {
        return s;
      }
    }
    function align() {
      try {
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
      } catch (e) {
        target.scrollIntoView();
      }
    }
    onLayout = function () {
      if (settling && target) align();
      schedule();
    };
    var stop = function () {
      lock = -1;
      settling = false;
    };
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (t) {
      document.addEventListener(t, stop, true);
    });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('scrollend', function () {
      if (lock < 0) return;
      lock = -1;
      schedule();
    });
    window.addEventListener('resize', schedule);
    window.addEventListener('load', function () {
      onLayout();
      window.setTimeout(function () {
        settling = false;
      }, 3000);
    });
    btn.addEventListener('click', function () {
      if (isWide()) {
        tocSave(root.classList.toggle('rk-toc-closed') ? 'closed' : 'open');
        sync();
        onLayout();
      } else if (drawerOpen()) closeDrawer(false);
      else {
        root.classList.add('rk-toc-open');
        sync();
        var a = nav.querySelector('a[aria-current]') || links[0];
        if (a) a.focus();
      }
    });
    nav.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target;
      while (a && a !== nav && a.tagName !== 'A') a = a.parentNode;
      if (!a || a === nav) return;
      var k = Array.prototype.indexOf.call(links, a);
      var t = k >= 0 ? heads[k] : null;
      if (!t) return;
      e.preventDefault();
      try {
        window.history.replaceState(null, '', '#' + a.getAttribute('href').slice(1));
      } catch (x) {}
      t.setAttribute('tabindex', '-1');
      t.focus({ preventScroll: true });
      t.scrollIntoView();
      lock = k;
      lockUntil = Date.now() + 3000;
      setActive(k);
      window.setTimeout(schedule, 3050);
      if (!isWide()) closeDrawer(false);
    });
    if (back)
      back.addEventListener('click', function () {
        closeDrawer(true);
      });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229 && !isWide() && drawerOpen()) closeDrawer(true);
    });
    document.addEventListener('focusin', function (e) {
      if (!isWide() && drawerOpen() && !nav.contains(e.target) && e.target !== btn) closeDrawer(false);
    });
    if (wide && wide.addEventListener)
      wide.addEventListener('change', function () {
        root.classList.remove('rk-toc-open');
        sync();
        schedule();
      });
    sync();
    measure();
  }
  function init() {
    initTheme();
    initDownload();
    initToc();
  }
  boot();
  initFrames();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;
