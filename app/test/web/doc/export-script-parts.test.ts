// @vitest-environment jsdom
// フロー・ボードの書き出しのスクリプトに共通の部分（`exportScriptParts.ts`）：同じ文字列を実行して、画面の関数と、ランダムな入力・すべてのキーで突き合わせる（食い違えば、落ちる）。
// ZOOM_SOURCE＝`lib/zoom.ts`・LIST_NAV_SOURCE＝`lib/keys.ts`・`layout/cardNav.ts`・THEME_SOURCE＝外観の切り替え（jsdom で実行）。各文書だけの関数（`fitOf`・開いたときの姿勢…）は、`export-{flow,board}-script.test.ts`。
import { afterEach, describe, expect, test } from 'vitest';
import { THEME_KEY } from '../../../src/web/doc/export/exportCommon';
import {
  jsString,
  LIST_NAV_SOURCE,
  SIDE_SOURCE,
  THEME_SOURCE,
  ZOOM_SOURCE,
} from '../../../src/web/doc/export/exportScriptParts';
import { isNavKey, nextRow, stopIndex } from '../../../src/web/layout/cardNav';
import { stepIndex } from '../../../src/web/lib/keys';
import {
  CLICK_SLOP,
  clampPan,
  clampScale,
  FIT_H,
  FIT_W,
  fitPose,
  fitScale,
  frOf,
  fzOf,
  isClickGesture,
  isFitted,
  isZoomWheel,
  type Pose,
  panByWheel,
  resizedPose,
  toggleScale,
  wheelFactor,
  wheelPx,
  ZOOM_MAX,
  ZOOM_STEP,
  zoomAt,
  zoomWheelFactor,
} from '../../../src/web/lib/zoom';

/** 決まった乱数（試験が、毎回同じ入力で走る） */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const R = lcg(23);
const between = (lo: number, hi: number): number => lo + R() * (hi - lo);

type Size = { w: number; h: number };
// `resizedPose` は、各文書の `fitOf` を呼ぶ：ここでは、上限 3 の `fitOf` を、両側に置く
const CAP = 3;
const fitOf = (nat: Size, view: Size): number => Math.min(fitScale(nat, view), CAP);
const Z = new Function(
  `function fitOf(nat, view) {
    if (nat.w <= 0 || nat.h <= 0 || view.w <= 0 || view.h <= 0) return 1;
    return Math.min(Math.min((view.w * FIT_W) / nat.w, (view.h * FIT_H) / nat.h), ${CAP});
  }
  ${ZOOM_SOURCE};
  return { FIT_W, FIT_H, ZOOM_MAX, ZOOM_STEP, CLICK_SLOP, clampPan, clampScale, fitPose, zoomAt, toggleScale, wheelFactor, zoomWheelFactor, wheelPx, isZoomWheel, isFitted, panByWheel, isClickGesture, resizedPose, fzOf, frOf };`,
)() as {
  [k: string]: number;
} & {
  clampPan: typeof clampPan;
  clampScale: typeof clampScale;
  fitPose: typeof fitPose;
  zoomAt: typeof zoomAt;
  toggleScale: typeof toggleScale;
  wheelFactor: typeof wheelFactor;
  zoomWheelFactor: typeof zoomWheelFactor;
  wheelPx: typeof wheelPx;
  isZoomWheel: typeof isZoomWheel;
  isFitted: typeof isFitted;
  panByWheel: typeof panByWheel;
  isClickGesture: typeof isClickGesture;
  resizedPose: (pose: Pose, nat: Size, prev: Size, view: Size) => Pose;
  fzOf: typeof fzOf;
  frOf: typeof frOf;
};

test('ZOOM_SOURCE：定数は、画面の値と同じ', () => {
  expect([Z.FIT_W, Z.FIT_H, Z.ZOOM_MAX, Z.ZOOM_STEP, Z.CLICK_SLOP]).toEqual([
    FIT_W,
    FIT_H,
    ZOOM_MAX,
    ZOOM_STEP,
    CLICK_SLOP,
  ]);
});

test('ZOOM_SOURCE：画面の `lib/zoom.ts` と、答えが一致する（ランダムな 500 組：窓・中身・姿勢・カーソル・ホイール）', () => {
  for (let i = 0; i < 500; i++) {
    const nat = { w: between(1, 6000), h: between(1, 6000) };
    const view = { w: between(0, 1800), h: between(0, 1100) };
    const prev = { w: between(0, 1800), h: between(0, 1100) };
    const fit = fitOf(nat, view);
    const pose: Pose = { scale: between(0.05, 9), x: between(-4000, 4000), y: between(-4000, 4000) };
    const cursor = { x: between(-900, 900), y: between(-600, 600) };
    expect(Z.fitPose(fit)).toEqual(fitPose(fit));
    expect(Z.clampPan(pose, nat, view)).toEqual(clampPan(pose, nat, view));
    expect(Z.clampScale(pose.scale, fit)).toBe(clampScale(pose.scale, fit));
    const next = pose.scale * between(0.3, 3);
    expect(Z.zoomAt(pose, nat, view, fit, next, cursor)).toEqual(zoomAt(pose, nat, view, fit, next, cursor));
    expect(Z.toggleScale(pose.scale, fit)).toBe(toggleScale(pose.scale, fit));
    expect(Z.toggleScale(fit, fit)).toBe(toggleScale(fit, fit));
    const dy = between(-900, 900);
    const small = between(-19, 19);
    for (const mode of [0, 1, 2]) {
      expect(Z.wheelFactor(dy, mode)).toBe(wheelFactor(dy, mode));
      expect(Z.zoomWheelFactor(dy, mode)).toBe(zoomWheelFactor(dy, mode));
      expect(Z.zoomWheelFactor(small, mode)).toBe(zoomWheelFactor(small, mode));
      expect(Z.wheelPx(dy, mode, view.w)).toBe(wheelPx(dy, mode, view.w));
    }
    expect(Z.panByWheel(pose, dy, small, nat, view)).toEqual(panByWheel(pose, dy, small, nat, view));
    expect(Z.isFitted(pose, fit)).toBe(isFitted(pose, fit));
    expect(Z.isFitted(fitPose(fit), fit)).toBe(true);
    for (const [ctrlKey, metaKey] of [
      [false, false],
      [true, false],
      [false, true],
    ] as const)
      expect(Z.isZoomWheel({ ctrlKey, metaKey })).toBe(isZoomWheel({ ctrlKey, metaKey }));
    const down = R() < 0.1 ? null : { x: between(0, 20), y: between(0, 20) };
    const up = { x: between(0, 20), y: between(0, 20) };
    expect(Z.isClickGesture(down, up)).toBe(isClickGesture(down, up));
    expect(Z.resizedPose(pose, nat, prev, view)).toEqual(resizedPose(pose, nat, prev, view, fitOf));
    expect(Z.fzOf(pose.scale)).toBe(fzOf(pose.scale));
    expect(Z.frOf(pose.scale)).toBe(frOf(pose.scale));
  }
});

test('ZOOM_SOURCE：resizedPose は、0 の窓（隠れている）を数えない（前の窓が 0 でも、全体表示だったとは見ない）', () => {
  const nat = { w: 4000, h: 3000 };
  const view = { w: 1000, h: 700 };
  const pose: Pose = { scale: 0.9, x: 30, y: -20 }; // 0 の窓の `fitOf`（1）以下で、いまの全体表示（約 0.23）より大きい倍率
  for (const prev of [
    { w: 0, h: 0 },
    { w: view.w, h: 0 },
    { w: 0, h: view.h },
  ]) {
    expect(Z.resizedPose(pose, nat, prev, view)).toEqual(resizedPose(pose, nat, prev, view, fitOf));
    expect(Z.resizedPose(pose, nat, prev, view)).not.toEqual(fitPose(fitOf(nat, view)));
  }
  expect(Z.resizedPose(pose, nat, view, { w: 0, h: 0 })).toBe(pose);
});

const N = new Function(`${LIST_NAV_SOURCE}; return { stepIndex, isNavKey, nextRow, stopIndex };`)() as {
  stepIndex: typeof stepIndex;
  isNavKey: typeof isNavKey;
  nextRow: typeof nextRow;
  stopIndex: typeof stopIndex;
};

test('LIST_NAV_SOURCE：画面の stepIndex・cardNav.ts と、すべてのキー・修飾キー・変換中・範囲で、答えが一致する', () => {
  const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', 'Tab', 'a', 'Escape', ' '];
  const mods = [
    {},
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ];
  for (const key of keys) {
    for (const count of [0, 1, 2, 5]) {
      for (let i = -1; i <= count; i++) {
        expect(N.stepIndex(key, i, count), `${key} ${i}/${count}`).toBe(stepIndex(key, i, count));
        expect(N.nextRow(key, i, count), `${key} ${i}/${count}`).toBe(nextRow(key, i, count));
      }
      for (const focused of [null, 0, 1, 9])
        for (const selected of [-1, 0, 3, 9])
          expect(N.stopIndex(focused, selected, count)).toBe(stopIndex(focused, selected, count));
    }
    for (const m of mods) {
      const e = {
        key,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        isComposing: false,
        keyCode: 0,
        ...m,
      };
      expect(N.isNavKey(e), `${key} ${JSON.stringify(m)}`).toBe(isNavKey(e));
    }
  }
});

describe('THEME_SOURCE：外観の切り替え（jsdom で実行）', () => {
  const NOTE = '保存できません：この環境では';
  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    document.body.innerHTML = '';
  });
  const run = (storage: Storage | 'throws', osDark = false): HTMLButtonElement => {
    const win = {
      matchMedia: () => ({ matches: osDark }),
      localStorage:
        storage === 'throws'
          ? {
              getItem: () => {
                throw new Error('denied');
              },
              setItem: () => {
                throw new Error('denied');
              },
            }
          : storage,
    };
    const button = document.createElement('button');
    button.setAttribute('title', NOTE);
    document.body.append(button);
    new Function('window', 'document', `${THEME_SOURCE}; wireTheme(document.querySelector('button'));`)(win, document);
    return button;
  };

  test('保存できるとき：押すたびに、見えている外観の反対を `data-theme` に明示し、保存する。`data-unsaved` は付かない', () => {
    const store: Record<string, string> = {};
    const storage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    } as unknown as Storage;
    const button = run(storage);
    button.click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    button.click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(Object.values(store)).toEqual(['light']);
    expect(button.hasAttribute('data-unsaved')).toBe(false);
    expect(button.getAttribute('title')).toBe(NOTE);
  });

  const memory = (init: Record<string, string> = {}): { store: Record<string, string>; storage: Storage } => {
    const store = { ...init };
    const storage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    } as unknown as Storage;
    return { store, storage };
  };
  const theme = (): string | null => document.documentElement.getAttribute('data-theme');

  test('既定は OS に従う（`data-theme` なし）。最初の一押しは、いま見えている外観の反対（OS がライトならダーク・ダークならライト）で、次はその反対', () => {
    const light = run(memory().storage, false);
    expect(theme()).toBeNull();
    light.click();
    expect(theme()).toBe('dark');
    document.documentElement.removeAttribute('data-theme');
    document.body.innerHTML = '';
    const dark = run(memory().storage, true);
    expect(theme()).toBeNull();
    dark.click();
    expect(theme()).toBe('light');
    dark.click();
    expect(theme()).toBe('dark');
  });

  test('保存した選びは、読み込み時（`wireTheme` の前）に付く。不正な値は付けない（OS に従う）。押すと、保存した選びの反対', () => {
    const key = THEME_KEY;
    const saved = memory({ [key]: 'dark' });
    const button = run(saved.storage);
    expect(theme()).toBe('dark');
    button.click();
    expect(theme()).toBe('light');
    for (const bad of ['auto', 'DARK', '<x>', '']) {
      document.documentElement.removeAttribute('data-theme');
      run(memory({ [key]: bad }).storage);
      expect(theme(), bad).toBeNull();
    }
  });

  test('保存できなかったあと、保存できれば、`data-unsaved` は消え、説明は元に戻る', () => {
    let fail = true;
    const storage = {
      getItem: () => null,
      setItem: () => {
        if (fail) throw new Error('denied');
      },
    } as unknown as Storage;
    const button = run(storage);
    button.click();
    expect(button.hasAttribute('data-unsaved')).toBe(true);
    fail = false;
    button.click();
    expect(button.hasAttribute('data-unsaved')).toBe(false);
    expect(button.getAttribute('title')).toBe(NOTE);
  });

  test('保存できないとき（`file://` など）：選びは効き、`data-unsaved` と説明（日本語）が付く。説明の文字は、`jsString` の 1 通り', () => {
    const button = run('throws');
    button.click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(button.hasAttribute('data-unsaved')).toBe(true);
    expect(button.getAttribute('title')).toBe(`${NOTE}（この環境では、選びを保存できません）`);
    expect(THEME_SOURCE).toContain(jsString('（この環境では、選びを保存できません）'));
    expect(/[^\x20-\x7e\n]/.test(THEME_SOURCE)).toBe(false); // ASCII だけ
  });
});

describe('SIDE_SOURCE：左の一覧の開閉・見出しの畳み（jsdom で実行）', () => {
  const setup = (width: number) => {
    document.body.innerHTML = `<div id="app"><button id="btn"></button><aside><nav><button class="side-hb" aria-expanded="true" title="畳む" data-alt="開く"><span class="side-hn"></span><svg data-fold="open"></svg><svg data-fold="closed" hidden></svg></button><ul><li></li></ul></nav></aside></div>`;
    const app = document.getElementById('app') as HTMLElement;
    const sideBtn = document.getElementById('btn') as HTMLElement;
    const list = document.querySelector('nav') as HTMLElement;
    const foldBtn = list.querySelector('.side-hb') as HTMLElement;
    const run = new Function(
      'app',
      'sideBtn',
      'list',
      'foldBtn',
      'window',
      `var SIDE_WIDE_MIN = 1101; var wideClosed = false; var drawer = false;
       ${SIDE_SOURCE}
       sideBtn.addEventListener('click', function () { if (wide()) wideClosed = !wideClosed; else drawer = !drawer; syncSide(); });
       syncSide(); wireFold();
       return { closeDrawer: closeDrawer };`,
    );
    const api = run(app, sideBtn, list, foldBtn, { innerWidth: width, addEventListener: () => {} }) as {
      closeDrawer: () => void;
    };
    return { app, sideBtn, list, foldBtn, api };
  };
  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('広い窓：☰ で、並べて出す ↔ 閉じる（`data-side`）。狭い窓：重ねて出す（`data-drawer`）・`closeDrawer` で閉じる', () => {
    const wide = setup(1200);
    expect(wide.sideBtn.getAttribute('aria-expanded')).toBe('true');
    wide.sideBtn.click();
    expect(wide.app.getAttribute('data-side')).toBe('closed');
    expect(wide.sideBtn.getAttribute('aria-expanded')).toBe('false');
    wide.sideBtn.click();
    expect(wide.app.hasAttribute('data-side')).toBe(false);
    const narrow = setup(900);
    expect(narrow.sideBtn.getAttribute('aria-expanded')).toBe('false');
    narrow.sideBtn.click();
    expect(narrow.app.getAttribute('data-drawer')).toBe('open');
    expect(narrow.sideBtn.getAttribute('aria-expanded')).toBe('true');
    narrow.api.closeDrawer();
    expect(narrow.app.hasAttribute('data-drawer')).toBe(false);
  });

  test('見出しの畳み：押すと、一覧を隠し・件数を出し・向きの絵と説明を入れ替える。もう一度で戻る', () => {
    const s = setup(1200);
    const ul = s.list.querySelector('ul') as HTMLElement;
    const count = s.list.querySelector('.side-hn') as HTMLElement;
    s.foldBtn.click();
    expect(s.foldBtn.getAttribute('aria-expanded')).toBe('false');
    expect(ul.hidden).toBe(true);
    expect(count.hidden).toBe(false);
    expect(s.foldBtn.getAttribute('title')).toBe('開く');
    s.foldBtn.click();
    expect(s.foldBtn.getAttribute('aria-expanded')).toBe('true');
    expect(ul.hidden).toBe(false);
    expect(s.foldBtn.getAttribute('title')).toBe('畳む');
  });
});
