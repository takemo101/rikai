// 「HTML を保存」の e2e・見本で使う、作り物の資料（実際の資料ではない。SPEC N6）。本文・表・コード・アラート・タスクリスト・画像・Mermaid・draw.io・インライン SVG・数式・html-app（固定・自動の高さ・外へ出ようとする枠・状態で高さが変わる枠）。
import { BT, HOTEL } from './drawio-samples';

export const EXPORT_TITLE = '書き出しの見本';
export const IMG_ALT = '縞の画像';
export const IMG_TITLE = '縞のタイトル';
/** 資料に書く、`assets/` にない画像（取得に失敗する） */
export const MISSING_ALT = 'ない画像';

/** 枠の中から、外へ出ようとする試み（すべて、止まる）。結果は、枠の中の `#probe` の `data-result` に、JSON で入る */
const PROBE = (origin: string): string => `<script>
(function () {
  var r = {};
  var done = 0;
  function fin(k, v) { r[k] = v; if (++done === 6) setTimeout(function () { document.getElementById('probe').setAttribute('data-result', JSON.stringify(r)); }, 200); }
  try { fetch('${origin}/probe-fetch').then(function () { fin('fetch', 'LEAK'); }, function () { fin('fetch', 'blocked'); }); } catch (e) { fin('fetch', 'threw'); }
  try { var x = new XMLHttpRequest(); x.open('GET', '${origin}/probe-xhr'); x.onload = function () { fin('xhr', 'LEAK'); }; x.onerror = function () { fin('xhr', 'blocked'); }; x.send(); } catch (e) { fin('xhr', 'threw'); }
  try { var i = new Image(); i.onload = function () { fin('img', 'LEAK'); }; i.onerror = function () { fin('img', 'blocked'); }; i.src = '${origin}/probe-img'; } catch (e) { fin('img', 'threw'); }
  try { window.parent.document.title = 'pwn'; fin('parentDoc', 'LEAK'); } catch (e) { fin('parentDoc', 'blocked'); }
  try { top.location = '${origin}/probe-top'; fin('top', 'no-error'); } catch (e) { fin('top', 'blocked'); }
  try { var w = window.open('${origin}/probe-open'); fin('open', w ? 'LEAK' : 'blocked'); } catch (e) { fin('open', 'blocked'); }
})();
</script>`;

export const exportDoc = (origin: string): string => `# ${EXPORT_TITLE}

導入の段落です。猫は朝によく鳴きます。**太字**と*斜体*と\`code\`。[子ページ](page:child) と [外部のページ](https://example.com/x) と [メール](mailto:a@example.com)。

## 表・コード・アラート・タスク

| 時間 | 内容 | 備考 |
| --- | --- | --- |
| 朝 | カリカリ | とても長い備考の文章がここに入ります。とても長い備考の文章がここに入ります。とても長い備考の文章がここに入ります。 |
| 夜 | ウェット | なし |

${BT}js
const meals = 3; // とても長い行：${'あ'.repeat(120)}
${BT}

> [!NOTE]
> 注意書きの本文です。

> [!WARNING]
> 警告の本文です。

- [x] 済んだこと
- [ ] まだのこと

## 画像

![${IMG_ALT}](assets/sample.png "${IMG_TITLE}")

![${MISSING_ALT}](assets/missing.png)

![外部](https://example.com/x.png)

## 図・数式

${BT}mermaid
graph TD
  A[開始] --> B[終了]
${BT}

${BT}mermaid
this is not a diagram
${BT}

${BT}drawio
${HOTEL.trim()}
${BT}

<svg width="120" height="60" xmlns="http://www.w3.org/2000/svg"><rect width="120" height="60" fill="#2563eb"/><circle cx="60" cy="30" r="20" fill="#fbbf24"/><text x="60" y="35" text-anchor="middle" font-size="12" fill="#fff">SVG</text></svg>

文中の数式 $E = mc^2$ と、別行の数式：

$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$

## 実行できる枠

${BT}html-app height=200
<div id="app"><button id="go" type="button">押す</button> <span id="out">未</span> <span id="probe">確認中</span></div>
<script>
  document.getElementById('go').addEventListener('click', function () { document.getElementById('out').textContent = '押した'; });
  try { if (typeof rikai !== 'undefined') rikai.state({ clicks: 0 }); document.getElementById('app').setAttribute('data-bridge', typeof rikai); } catch (e) { document.getElementById('app').setAttribute('data-bridge', 'error'); }
</script>
${PROBE(origin)}
${BT}

${BT}html-app
<meta name="color-scheme" content="light dark">
<p id="auto">自動の高さの枠</p>
<div style="height:260px;background:var(--color-surface)">背の高い中身</div>
${BT}

${BT}html-app
<meta name="color-scheme" content="light dark">
<style>
  body { margin: 0; padding: 4px; background: var(--color-bg); color: var(--color-ink); font-family: var(--font-sans); }
  .row { height: 60px; border-bottom: 1px solid var(--color-line); }
  #note { margin: 4px 0; color: var(--color-ink-2); }
</style>
<button id="grow" type="button">増やす</button> <button id="shrink" type="button">減らす</button>
<p id="note">状態で高さが変わる枠です。行を増やすと高くなり、減らすと低くなります。この文は、窓の幅が狭いと、折り返して、高さが変わります。この文は、窓の幅が狭いと、折り返して、高さが変わります。</p>
<div id="rows"></div>
<script>
  var n = 3;
  function draw() {
    var r = document.getElementById('rows');
    r.textContent = '';
    for (var i = 0; i < n; i++) { var d = document.createElement('div'); d.className = 'row'; d.textContent = '行 ' + (i + 1); r.appendChild(d); }
  }
  document.getElementById('grow').onclick = function () { n += 3; draw(); };
  document.getElementById('shrink').onclick = function () { n = Math.max(3, n - 3); draw(); };
  draw();
</script>
${BT}

## 終わり

最後の段落です。
`;

/** 子ページ（`page:child` のリンク先） */
export const CHILD_MD = '# 子ページ\n\n子ページの本文です。\n';
