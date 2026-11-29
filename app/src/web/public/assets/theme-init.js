// 描く前に、保存した外観（rikai-ui の theme）と、本文の見え方（rikai-ui の view：F66）を、<html> に付ける：ちらつき（FOUC）・描いたあとの本文の幅の跳ねを避ける。
// 画面の本体（モジュールのスクリプト）は、遅れて動くので、CSS が効く前に、この小さな普通のスクリプトが、先に走る（CSP：script-src 'self' で許される外部ファイル）。
// 規則は、src/web/lib/theme.ts の parseTheme・src/web/lib/viewPrefs.ts の parseView と同じ：'light'・'dark' だけ付ける（system〔未保存・壊れた値・知らない値〕は、付けない：OS に従う）。
// 本文の見え方は、項目ごとに、既定でない既知の値だけ付ける（`data-view-width`・`data-view-font`・`data-view-size`）。
try {
  var ui = JSON.parse(localStorage.getItem('rikai-ui') || '{}');
  var t = ui.theme;
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  var v = ui.view;
  if (v && typeof v === 'object') {
    var set = function (name, value, known) {
      if (known.indexOf(value) >= 0) document.documentElement.setAttribute('data-view-' + name, value);
    };
    set('width', v.width, ['narrow', 'wide']);
    set('font', v.font, ['mincho']);
    set('size', v.size, ['small', 'large']);
  }
} catch (e) {}
