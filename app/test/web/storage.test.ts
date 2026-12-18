// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import {
  DEFAULT_SIDE_FOLD,
  DEFAULT_UI,
  loadSeen,
  loadSendHintSeen,
  loadUi,
  SEEN_KEY,
  SEEN_MAX,
  SEND_HINT_KEY,
  saveSeen,
  saveSendHintSeen,
  saveUi,
  UI_KEY,
} from '../../src/web/lib/storage';

beforeEach(() => localStorage.clear());

test('seen：保存して、読み戻す。新しい 2000 件だけ覚える', () => {
  saveSeen(new Set(['a', 'b']));
  expect([...loadSeen()]).toEqual(['a', 'b']);
  saveSeen(new Set(Array.from({ length: SEEN_MAX + 5 }, (_, i) => `m${i}`)));
  const seen = loadSeen();
  expect(seen.size).toBe(SEEN_MAX);
  expect(seen.has('m4')).toBe(false);
  expect(seen.has(`m${SEEN_MAX + 4}`)).toBe(true);
});

test('seen：壊れていたら、空（配列でない・文字列でない要素）', () => {
  localStorage.setItem(SEEN_KEY, '{oops');
  expect(loadSeen().size).toBe(0);
  localStorage.setItem(SEEN_KEY, '{"a":1}');
  expect(loadSeen().size).toBe(0);
  localStorage.setItem(SEEN_KEY, '["a",1,null,"b"]');
  expect([...loadSeen()]).toEqual(['a', 'b']);
});

test('ui：既定・保存・読み戻し・壊れていたら既定', () => {
  expect(loadUi()).toEqual(DEFAULT_UI);
  expect(DEFAULT_UI).toEqual({
    sideOpen: true,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 380,
    panelUser: false,
    links: true,
    marks: true,
    theme: 'system',
    notify: false,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  saveUi({
    sideOpen: false,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 450,
    panelUser: true,
    links: true,
    marks: false,
    theme: 'system',
    notify: false,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  expect(loadUi()).toEqual({
    sideOpen: false,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 450,
    panelUser: true,
    links: true,
    marks: false, // コメントの印を隠す設定は、保存して、読み戻せる（リロード後も、隠したまま）
    theme: 'system',
    notify: false,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  localStorage.setItem(UI_KEY, 'not json');
  expect(loadUi()).toEqual(DEFAULT_UI);
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: 'yes', panelW: 'abc' }));
  expect(loadUi()).toEqual(DEFAULT_UI);
  localStorage.setItem(UI_KEY, JSON.stringify({ panelW: '420' }));
  expect(loadUi()).toEqual({
    sideOpen: true,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 420,
    panelUser: false,
    links: true,
    marks: true,
    theme: 'system',
    notify: false,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  // コメントの印（marks）：真偽値だけ。古い保存（なし）・壊れた値は、表示（既定）。ほかの設定は、読める
  expect(DEFAULT_UI.marks).toBe(true);
  for (const bad of ['false', 0, null, {}, []]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ marks: bad, panelW: 410 }));
    expect(loadUi()).toMatchObject({ marks: true, panelW: 410 });
  }
  // 旧い名前（0.1.6：regionBoxes。範囲の枠だけを隠す設定）も読む。新しい名前があれば、そちらが先。壊れた旧い値は、表示
  localStorage.setItem(UI_KEY, JSON.stringify({ regionBoxes: false, panelW: 410 }));
  expect(loadUi()).toMatchObject({ marks: false, panelW: 410 });
  localStorage.setItem(UI_KEY, JSON.stringify({ regionBoxes: true }));
  expect(loadUi().marks).toBe(true);
  localStorage.setItem(UI_KEY, JSON.stringify({ marks: true, regionBoxes: false }));
  expect(loadUi().marks).toBe(true);
  localStorage.setItem(UI_KEY, JSON.stringify({ marks: false, regionBoxes: true }));
  expect(loadUi().marks).toBe(false);
  localStorage.setItem(UI_KEY, JSON.stringify({ regionBoxes: 'false' }));
  expect(loadUi().marks).toBe(true);
  saveUi({ ...DEFAULT_UI, marks: false }); // 保存は、新しい名前だけ
  expect(Object.keys(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}'))).not.toContain('regionBoxes');
});

// 古い版が保存した `motion`・`transition`（スライドの動きの量・切り替え：廃止）は、読まずに捨てる。ほかの設定は読む。次に保存した JSON にも、キーはない
test('ui：古い保存の `motion`・`transition` は、読まずに捨てる（返す ui にキーがない・次の保存にも残らない）。ほかの設定は読める', () => {
  localStorage.setItem(UI_KEY, JSON.stringify({ motion: 'full', transition: 'zoom', sideOpen: false }));
  const ui = loadUi();
  expect(ui.sideOpen).toBe(false);
  expect('motion' in ui).toBe(false);
  expect('transition' in ui).toBe(false);
  expect(ui).toEqual({ ...DEFAULT_UI, sideOpen: false });
  saveUi(ui);
  const saved = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as Record<string, unknown>;
  expect(saved.sideOpen).toBe(false);
  expect('motion' in saved).toBe(false);
  expect('transition' in saved).toBe(false);
  expect('motion' in DEFAULT_UI).toBe(false);
  expect('transition' in DEFAULT_UI).toBe(false);
});

// 右の幅を、利用者が決めた印（`panelUser`）：幅の値（380）でなく、印で、「既定のまま」と「わざと 380」を見分ける
test('ui：右の幅を利用者が決めた印（panelUser）は、真偽値だけ。古い保存（印なし）は、既定のまま（380 でも）。幅が読めないときは、印も捨てる', () => {
  expect(DEFAULT_UI.panelUser).toBe(false);
  // 古い保存：印がない → 既定のまま
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: true, panelW: 380 }));
  expect(loadUi()).toMatchObject({ panelW: 380, panelUser: false });
  // 380 を、わざと選んだ：保存して、読み戻せる
  saveUi({ ...DEFAULT_UI, panelW: 380, panelUser: true });
  expect(loadUi()).toMatchObject({ panelW: 380, panelUser: true });
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}')).toMatchObject({ panelW: 380, panelUser: true });
  // 壊れた値（真偽値でない）は、既定（false）。ほかの設定は、読める
  for (const bad of ['true', 1, null, {}, []]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ panelW: 450, panelUser: bad, links: false }));
    expect(loadUi()).toMatchObject({ panelW: 450, panelUser: false, links: false });
  }
  // 幅が読めない（なし・文字・0）：既定の幅。印も、信じない
  for (const bad of [undefined, 'abc', 0, null]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ panelW: bad, panelUser: true }));
    expect(loadUi()).toMatchObject({ panelW: 380, panelUser: false });
  }
});

test('ui：外観のモード（theme）は、light・dark・system だけ。壊れた値・知らない値は、system に戻す。ほかの設定は、そのまま', () => {
  for (const t of ['light', 'dark', 'system'] as const) {
    saveUi({
      sideOpen: false,
      sideW: 230,
      sideFold: DEFAULT_SIDE_FOLD,
      panelW: 450,
      panelUser: false,
      links: false,
      marks: true,
      theme: t,
      notify: false,
      view: { width: 'normal', font: 'gothic', size: 'normal' },
      pptxFont: 'page',
      notesH: 0.26,
      boardCapH: null,
    });
    expect(loadUi()).toEqual({
      sideOpen: false,
      sideW: 230,
      sideFold: DEFAULT_SIDE_FOLD,
      panelW: 450,
      panelUser: false,
      links: false,
      marks: true,
      theme: t,
      notify: false,
      view: { width: 'normal', font: 'gothic', size: 'normal' },
      pptxFont: 'page',
      notesH: 0.26,
      boardCapH: null,
    });
  }
  // 古い保存（theme がない）：既定
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, panelW: 420, links: false }));
  expect(loadUi()).toEqual({
    sideOpen: false,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 420,
    panelUser: false,
    links: false,
    marks: true,
    theme: 'system',
    notify: false,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  // 知らない値・型違い：system。ほかの設定は、読める
  for (const bad of ['Dark', 'auto', 1, null, {}, true]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, theme: bad }));
    expect(loadUi()).toMatchObject({ sideOpen: false, theme: 'system', notify: false });
  }
});

// F41：ブラウザの通知の設定（既定はオフ）。壊れた値は、オフ。ほかの設定は、そのまま
test('ui：通知（notify）は、真偽値だけ。既定・古い保存・壊れた値は、オフ。ほかの設定は、そのまま', () => {
  expect(DEFAULT_UI.notify).toBe(false);
  saveUi({
    sideOpen: false,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 450,
    panelUser: false,
    links: false,
    marks: true,
    theme: 'dark',
    notify: true,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  expect(loadUi()).toEqual({
    sideOpen: false,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 450,
    panelUser: false,
    links: false,
    marks: true,
    theme: 'dark',
    notify: true,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, panelW: 420 })); // 古い保存
  expect(loadUi().notify).toBe(false);
  for (const bad of ['true', 1, null, {}, []]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ notify: bad, panelW: 410 }));
    expect(loadUi()).toMatchObject({ notify: false, panelW: 410 });
  }
});

test('送信後の案内（Claude Code 以外）：見せたかを覚える。既定は「まだ」・壊れた値も「まだ」', () => {
  expect(loadSendHintSeen()).toBe(false);
  saveSendHintSeen();
  expect(loadSendHintSeen()).toBe(true);
  localStorage.setItem(SEND_HINT_KEY, 'oops');
  expect(loadSendHintSeen()).toBe(false);
});

// F23(7)：左の一覧の幅。数で、200〜480 の中だけ。壊れた値・範囲外・知らない型は、既定（230）。ほかの設定は、そのまま
test('ui：左の幅（sideW）は、200〜480 の数だけ。壊れた値・範囲外・文字・NaN は既定の 230。小数は丸める。ほかの設定は、そのまま', () => {
  expect(DEFAULT_UI.sideW).toBe(230);
  for (const ok of [200, 230, 333, 480]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ sideW: ok, panelW: 410 }));
    expect(loadUi()).toMatchObject({ sideW: ok, panelW: 410 });
  }
  localStorage.setItem(UI_KEY, JSON.stringify({ sideW: 300.6 }));
  expect(loadUi().sideW).toBe(301);
  for (const bad of [199, 481, 0, -230, 1e9, '300', null, {}, [], true, 'abc']) {
    localStorage.setItem(UI_KEY, JSON.stringify({ sideW: bad, panelW: 410 }));
    expect(loadUi(), String(JSON.stringify(bad))).toMatchObject({ sideW: 230, panelW: 410 });
  }
  localStorage.setItem(UI_KEY, '{"sideW": NaN}'); // JSON として壊れている
  expect(loadUi().sideW).toBe(230);
  localStorage.setItem(UI_KEY, JSON.stringify({ panelW: 410 })); // 古い保存（項目なし）
  expect(loadUi().sideW).toBe(230);
  saveUi({ ...DEFAULT_UI, sideW: 321 });
  expect(loadUi().sideW).toBe(321);
});

test('ui：左の一覧の折りたたみ・展開（sideFold）は、項目ごとに boolean だけ。壊れた項目は、その項目だけ既定。知らない項目は、捨てる', () => {
  expect(DEFAULT_UI.sideFold).toEqual(DEFAULT_SIDE_FOLD);
  expect(Object.values(DEFAULT_SIDE_FOLD).every((v) => v === false)).toBe(true); // 既定は、これまでの見え方
  localStorage.setItem(UI_KEY, JSON.stringify({ sideFold: { closedOpen: true, tocFolded: true, activeMore: true } }));
  expect(loadUi().sideFold).toEqual({ ...DEFAULT_SIDE_FOLD, closedOpen: true, tocFolded: true, activeMore: true });
  localStorage.setItem(
    UI_KEY,
    JSON.stringify({
      sideFold: { closedOpen: 'yes', tocFolded: true, topicsFolded: 1, pagesMore: null, unknown: true },
    }),
  );
  const f = loadUi().sideFold;
  expect(f).toEqual({ ...DEFAULT_SIDE_FOLD, tocFolded: true });
  expect('unknown' in f).toBe(false);
  for (const bad of ['x', 1, null, [], true]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ sideFold: bad, sideOpen: false }));
    expect(loadUi(), JSON.stringify(bad)).toMatchObject({ sideFold: DEFAULT_SIDE_FOLD, sideOpen: false });
  }
  saveUi({ ...DEFAULT_UI, sideFold: { ...DEFAULT_SIDE_FOLD, closedOpen: true } });
  expect(loadUi().sideFold.closedOpen).toBe(true);
});

// スライド表示の解説欄の高さ（`notesH`：本文の領域に対する割合）：既定 0.26・保存・読み戻し。範囲外・数でない値は、既定（ほかの項目は、そのまま）。古い保存（キーなし）は、既定
test('ui：解説欄の高さ（notesH）は、割合。範囲（0.03〜0.6）の数だけ読む。範囲外・数でない値・キーなしは、既定（0.26）。ほかの設定は、そのまま', () => {
  expect(DEFAULT_UI.notesH).toBe(0.26);
  for (const ok of [0.03, 0.1, 0.26, 0.4, 0.6]) {
    saveUi({ ...DEFAULT_UI, sideOpen: false, notesH: ok });
    expect(loadUi()).toMatchObject({ sideOpen: false, notesH: ok });
  }
  for (const bad of [0.02, 0, -1, 0.61, 1, 120, '0.4', 'abc', null, true, {}, [], Number.NaN]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, notesH: bad }));
    expect(loadUi(), JSON.stringify(bad)).toMatchObject({ sideOpen: false, notesH: 0.26 });
  }
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false })); // 古い保存：キーなし
  expect(loadUi()).toMatchObject({ sideOpen: false, notesH: 0.26 });
  localStorage.setItem(UI_KEY, '{oops'); // 壊れている
  expect(loadUi().notesH).toBe(0.26);
});

// ボードの説明欄の高さ（`boardCapH`：px）：既定 null（CSS の高さのまま）・保存・読み戻し。範囲外・数でない値は、null（ほかの項目は、そのまま）。スライドの解説欄の高さ（`notesH`）とは、別の項目
test('ui：ボードの説明欄の高さ（boardCapH）は、px。64〜1000 の数だけ読む。範囲外・数でない値・キーなしは、null。ほかの設定は、そのまま。解説欄の高さ（notesH）とは別', () => {
  expect(DEFAULT_UI.boardCapH).toBeNull();
  for (const ok of [64, 104, 300, 1000]) {
    saveUi({ ...DEFAULT_UI, sideOpen: false, boardCapH: ok, notesH: 0.4 });
    expect(loadUi()).toMatchObject({ sideOpen: false, boardCapH: ok, notesH: 0.4 });
  }
  for (const bad of [63, 0, -1, 1001, 0.26, '120', 'abc', null, true, {}, [], Number.NaN]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, notesH: 0.4, boardCapH: bad }));
    expect(loadUi(), JSON.stringify(bad)).toMatchObject({ sideOpen: false, notesH: 0.4, boardCapH: null });
  }
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, notesH: 0.4 })); // 古い保存：キーなし
  expect(loadUi()).toMatchObject({ sideOpen: false, notesH: 0.4, boardCapH: null });
  localStorage.setItem(UI_KEY, '{oops'); // 壊れている
  expect(loadUi().boardCapH).toBeNull();
});

// 「PowerPoint で保存」の書体（`pptxFont`）：既定は `page`（ページのまま）。`google` は保存して読み戻せる。知らない値・型違い・キーなし（古い保存）は、既定（ほかの設定は、そのまま）
test('ui：PowerPoint の書体（pptxFont）は、page・google だけ。知らない値・キーなしは、page。ほかの設定は、そのまま', () => {
  expect(DEFAULT_UI.pptxFont).toBe('page');
  saveUi({ ...DEFAULT_UI, sideOpen: false, pptxFont: 'google' });
  expect(loadUi()).toMatchObject({ sideOpen: false, pptxFont: 'google' });
  for (const bad of ['Google', 'noto', '', 1, null, true, {}, []]) {
    localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, pptxFont: bad }));
    expect(loadUi(), JSON.stringify(bad)).toMatchObject({ sideOpen: false, pptxFont: 'page' });
  }
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false })); // 古い保存：キーなし
  expect(loadUi()).toMatchObject({ sideOpen: false, pptxFont: 'page' });
});
