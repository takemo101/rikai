// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import type { Anchor } from '../../src/shared/types';
import { topicKey } from '../../src/web/api/queries';
import { queryClient } from '../../src/web/api/queryClient';
import { DEFAULT_SIDE_FOLD, SEEN_KEY, UI_KEY } from '../../src/web/lib/storage';
import { initialUi, useUi } from '../../src/web/store/ui';
import { meta, msg, resetAll, thread, topicState } from './helpers';

const ui = () => useUi.getState();
const anchor: Anchor = {
  blockId: 'b1',
  blockHash: 'h',
  blockTag: 'p',
  blockText: 'テキスト',
  quote: 'テキスト',
  prefix: '',
  suffix: '',
  label: '',
};

beforeEach(resetAll);

/** 見ているトピック（v2 まである）を、ハッシュと、取得済みのデータで用意する */
function openTopic(hash: string): void {
  queryClient.setQueryData(
    topicKey('demo'),
    topicState({
      meta: meta({ pages: { root: { title: 'T', parent: null, versions: 2, createdAt: '' } } }),
    }),
  );
  location.hash = hash;
}

test('初期値：未解決のタブ・差分を表示・左の一覧は開いている・幅 380', () => {
  const s = initialUi();
  expect(s.tab).toBe('live');
  expect(s.showChanges).toBe(true);
  expect(s.ui).toEqual({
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
  expect(s.regMode).toBe('idle');
  expect(s.composer).toBeNull();
  expect(s.solo).toBeNull();
});

test('tab・solo・rowOpen・olderOpen・askOpen', () => {
  ui().setTab('done');
  expect(ui().tab).toBe('done');
  ui().openSolo('t1');
  expect(ui().solo).toBe('t1');
  ui().closeSolo();
  expect(ui().solo).toBeNull();
  ui().setRowOpen('t1', true);
  expect(ui().rowOpen.has('t1')).toBe(true);
  ui().setRowOpen('t1', false);
  expect(ui().rowOpen.has('t1')).toBe(false);
  ui().setOlderOpen('t1:m1', true);
  ui().openAsk('m9');
  expect(ui().olderOpen.has('t1:m1')).toBe(true);
  expect(ui().askOpen.has('m9')).toBe(true);
});

test('変わらない集合の操作は、同じ参照のまま（無駄な再描画をしない）', () => {
  const before = ui().rowOpen;
  ui().setRowOpen('x', false);
  expect(ui().rowOpen).toBe(before);
});

test('下書き：コメント・返信・編集・質問を、別々に持つ。消せる', () => {
  ui().setComposerDraft('下書き');
  ui().setReplyDraft('t1', '返信');
  ui().setEditDraft('m1', '編集');
  ui().setAskDraft('q1', { choice: 'a' });
  expect(ui().drafts).toMatchObject({
    composer: '下書き',
    reply: { t1: '返信' },
    edit: { m1: '編集' },
    ask: { q1: { choice: 'a' } },
  });
  ui().clearEditDraft('m1');
  ui().clearAskDraft('q1');
  expect('m1' in ui().drafts.edit).toBe(false);
  expect('q1' in ui().drafts.ask).toBe(false);
  ui().setAskDraft('q1', null);
  expect(ui().drafts.ask.q1).toBeNull();
});

test('画像：足す（同じ名前は足さない）・外す・空にすると世代が進む・トピックを離れると全部消える', () => {
  expect(ui().addDraftImg('composer', 'a.png')).toBe(true);
  expect(ui().addDraftImg('composer', 'a.png')).toBe(false);
  ui().addDraftImg('composer', 'b.png');
  ui().removeDraftImg('composer', 'a.png');
  expect(ui().drafts.imgs.composer).toEqual(['b.png']);
  ui().closeComposer();
  expect(ui().drafts.imgs.composer).toEqual([]);
  expect(ui().imgGen.composer).toBe(1);
  ui().closeComposer();
  expect(ui().imgGen.composer).toBe(2);
  ui().addDraftImg('reply-t1', 'c.png');
  ui().leaveTopic();
  expect(ui().drafts.imgs).toEqual({});
});

test('アップロードの数：増減・0 より下がらない', () => {
  ui().beginUpload();
  ui().beginUpload();
  expect(ui().uploading).toBe(2);
  ui().endUpload();
  ui().endUpload();
  ui().endUpload();
  expect(ui().uploading).toBe(0);
});

test('seen：AI のメッセージを見たことにして、localStorage に残す。再起動（初期化）でも残る', () => {
  const t = thread({
    resolved: false,
    messages: [
      msg({ id: 'u1' }),
      msg({ id: 'a1', author: 'ai', kind: 'reply' }),
      msg({ id: 'a2', author: 'ai', kind: 'reply' }),
    ],
  });
  ui().focusThread(t);
  expect(ui().active).toBe('t1');
  expect(ui().seen.has('a1') && ui().seen.has('a2')).toBe(true);
  expect(ui().seen.has('u1')).toBe(false);
  expect(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')).toEqual(['a1', 'a2']);
  expect(initialUi().seen.has('a2')).toBe(true);
});

test('focusThread：解決済みを本文から選ぶと、未解決のタブなら「すべて」へ・1 行を開く。solo 中は動かさない', () => {
  const t = thread({ id: 'r1', resolved: true });
  ui().focusThread(t);
  expect(ui().tab).toBe('all');
  expect(ui().rowOpen.has('r1')).toBe(true);
  ui().setTab('done');
  ui().setRowOpen('r1', false);
  ui().focusThread(t);
  expect(ui().tab).toBe('done');
  expect(ui().rowOpen.has('r1')).toBe(true);
  ui().setRowOpen('r1', false);
  ui().openSolo('r1');
  ui().focusThread(t);
  expect(ui().rowOpen.has('r1')).toBe(false);
});

test('startComposer：最新版でないと、断ってトーストを出す。最新版なら開く（書きかけの文は残す）', () => {
  openTopic('#/demo/root/v1');
  ui().setComposerDraft('書きかけ');
  expect(ui().startComposer(anchor)).toBe(false);
  expect(ui().composer).toBeNull();
  expect(ui().toast).toMatchObject({ msg: 'コメントは最新版にだけ付けられます', err: true });

  openTopic('#/demo/root');
  expect(ui().startComposer(anchor)).toBe(true);
  expect(ui().composer?.anchor).toBe(anchor);
  expect(ui().drafts.composer).toBe('書きかけ');
});

test('startComposer：対象を選び直すと、前の範囲の切り出し画像だけを外す（ユーザーの画像は残す）', () => {
  openTopic('#/demo');
  ui().startComposer(anchor);
  const first = ui().composer;
  expect(first).not.toBeNull();
  ui().addDraftImg('composer', 'mine.png');
  ui().addDraftImg('composer', 'crop.png');
  ui().setComposerRegionImg(first?.id ?? -1, 'crop.png');
  ui().startComposer(anchor);
  expect(ui().drafts.imgs.composer).toEqual(['mine.png']);
  expect(ui().composer?.id).not.toBe(first?.id);
  // 古い入力欄の id では、付けられない
  ui().setComposerRegionImg(first?.id ?? -1, 'late.png');
  expect(ui().composer?.regionImg).toBeUndefined();
});

test('closeComposer：対象・書きかけ・画像を消し、世代を進める。dropComposerTarget は、対象だけ', () => {
  openTopic('#/demo');
  ui().startComposer(anchor);
  ui().setComposerDraft('x');
  ui().addDraftImg('composer', 'a.png');
  ui().dropComposerTarget();
  expect(ui().composer).toBeNull();
  expect(ui().drafts.composer).toBe('x');
  ui().startComposer(anchor);
  ui().closeComposer();
  expect(ui().composer).toBeNull();
  expect(ui().drafts.composer).toBe('');
  expect(ui().drafts.imgs.composer).toEqual([]);
  expect(ui().imgGen.composer).toBe(1);
});

test('画面の広さ：開閉・幅を localStorage に保存する。ドラッグ中（save: false）は保存せず、persistUi で保存', () => {
  ui().toggleSide();
  expect(ui().ui.sideOpen).toBe(false);
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}')).toEqual({
    sideOpen: false,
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
  ui().setPanelW(500, { save: false });
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}').panelW).toBe(380);
  ui().persistUi();
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}')).toEqual({
    sideOpen: false,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 500,
    panelUser: true, // 取っ手で決めた幅：印が付く
    links: true,
    marks: true,
    theme: 'system',
    notify: false,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
  ui().setPanelW(410);
  expect(initialUi().ui).toEqual({
    sideOpen: false,
    sideW: 230,
    sideFold: DEFAULT_SIDE_FOLD,
    panelW: 410,
    panelUser: true,
    links: true,
    marks: true,
    theme: 'system',
    notify: false,
    view: { width: 'normal', font: 'gothic', size: 'normal' },
    pptxFont: 'page',
    notesH: 0.26,
    boardCapH: null,
  });
});

// コメントの印を隠す（marks）：既定は表示。切り替えると、保存される（リロード後も、そのまま）
test('ボードの説明欄の高さ（setBoardCapH）：px を、保存してよい範囲（64〜1000）に収めて持つ。省くと null（CSS の高さ）。ドラッグ中（save: false）は保存せず、persistUi で保存。解説欄の高さ（notesH）は、動かさない', () => {
  const saved = (): { boardCapH?: number | null; notesH?: number } =>
    JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { boardCapH?: number | null; notesH?: number };
  expect(ui().ui.boardCapH).toBeNull();
  ui().setBoardCapH(150.4);
  expect(ui().ui.boardCapH).toBe(150);
  expect(saved().boardCapH).toBe(150);
  ui().setBoardCapH(10);
  expect(ui().ui.boardCapH).toBe(64);
  ui().setBoardCapH(5000);
  expect(ui().ui.boardCapH).toBe(1000);
  ui().setBoardCapH(Number.NaN);
  expect(ui().ui.boardCapH).toBeNull();
  ui().setBoardCapH(200, { save: false });
  expect(ui().ui.boardCapH).toBe(200);
  expect(saved().boardCapH).toBeNull(); // 途中は、保存しない（直前に保存した null のまま）
  ui().persistUi();
  expect(saved().boardCapH).toBe(200);
  ui().setBoardCapH();
  expect(ui().ui.boardCapH).toBeNull();
  expect(saved().boardCapH).toBeNull();
  expect(ui().ui.notesH).toBe(0.26);
  ui().setNotesH(0.4);
  ui().setBoardCapH(120);
  expect(ui().ui.notesH).toBe(0.4); // 別の項目
  ui().setBoardCapH();
  expect(ui().ui.notesH).toBe(0.4);
});

test('コメントの印：既定は表示。toggleMarks で、隠す・出す。そのつど localStorage に保存する', () => {
  expect(ui().ui.marks).toBe(true);
  ui().toggleMarks();
  expect(ui().ui.marks).toBe(false);
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}').marks).toBe(false);
  expect(initialUi().ui.marks).toBe(false); // 読み戻し（リロード）
  ui().toggleMarks();
  expect(ui().ui.marks).toBe(true);
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}').marks).toBe(true);
});

test('トースト：出すたびに id が変わる。古い id では消えない', () => {
  ui().showToast('a');
  const first = ui().toast;
  ui().showToast('b', true);
  expect(ui().toast).toMatchObject({ msg: 'b', err: true });
  ui().clearToast(first?.id ?? -1);
  expect(ui().toast?.msg).toBe('b');
  ui().clearToast(ui().toast?.id ?? -1);
  expect(ui().toast).toBeNull();
});

test('ダイアログ・拡大表示・範囲の状態', () => {
  ui().openDialog('submit');
  expect(ui().dialog).toBe('submit');
  ui().closeDialog();
  expect(ui().dialog).toBeNull();
  ui().openZoom({ kind: 'img', src: '/asset/x/a.png', alt: '添付の画像（大きく）' });
  expect(ui().lightbox).toEqual({ kind: 'img', src: '/asset/x/a.png', alt: '添付の画像（大きく）' }); // F37：型つき
  ui().closeLightbox();
  expect(ui().lightbox).toBeNull();
  ui().setRegMode('selecting');
  ui().setRegDrag(true);
  expect(ui().regMode).toBe('selecting');
  expect(ui().regDrag).toBe(true);
});

test('拡大表示の重ね：ドックつき（focus あり）の上に、ドックなし（添付の画像）を開くと、閉じたら、ドックつきへ戻る。重ねるのは 1 段だけ・ドックなしの上には、重ねない', () => {
  const focus = { id: 'b0', hash: 'h', src: null, base: true };
  const base = { kind: 'img', src: '/asset/x/a.png', alt: '図', focus } as const;
  const att = { kind: 'img', src: '/asset/x/c.png', alt: '添付の画像（大きく）' } as const;
  ui().openZoom(base);
  ui().openZoom(att);
  expect(ui().lightbox).toBe(att);
  expect(ui().lightboxBack).toBe(base);
  ui().closeLightbox();
  expect(ui().lightbox).toBe(base);
  expect(ui().lightboxBack).toBeNull();
  ui().closeLightbox();
  expect(ui().lightbox).toBeNull();
  // ドックなしの上に、ドックなしを開いても、戻る先は、持たない（閉じたら、すべて閉じる）
  ui().openZoom(att);
  ui().openZoom({ ...att, src: '/asset/x/d.png' });
  expect(ui().lightboxBack).toBeNull();
  ui().closeLightbox();
  expect(ui().lightbox).toBeNull();
});

test('外観：setTheme は、<html data-theme> に反映し（system は外す）、rikai-ui に保存する。ほかの設定は、壊さない', () => {
  const root = document.documentElement;
  root.removeAttribute('data-theme');
  ui().setPanelW(410);
  ui().setTheme('dark');
  expect(ui().ui.theme).toBe('dark');
  expect(root.getAttribute('data-theme')).toBe('dark');
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}')).toMatchObject({ theme: 'dark', panelW: 410 });
  ui().setTheme('light');
  expect(root.getAttribute('data-theme')).toBe('light');
  ui().setTheme('system');
  expect(root.hasAttribute('data-theme')).toBe(false);
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}')).toMatchObject({ theme: 'system', notify: false });
  expect(initialUi().ui.theme).toBe('system');
});

test('自動で隠す窓の「しまう／出す」：重ねて出す・しまうだけ。保存した開閉（sideOpen）は、書き換えない。localStorage にも書かない', () => {
  expect(ui().narrowSideOpen).toBe(false);
  ui().toggleSide(true);
  expect(ui().narrowSideOpen).toBe(true);
  expect(ui().ui.sideOpen).toBe(true);
  expect(localStorage.getItem(UI_KEY)).toBeNull();
  ui().toggleSide(true);
  expect(ui().narrowSideOpen).toBe(false);
  ui().toggleSide(true);
  ui().closeSideDrawer();
  expect(ui().narrowSideOpen).toBe(false);
});

test('広い窓の開閉（保存）は、重ねて出した左の一覧を、しまう：あとで、狭い窓に戻ったとき、勝手に出てこない', () => {
  ui().toggleSide(true); // 狭い窓で、重ねて出す
  expect(ui().narrowSideOpen).toBe(true);
  ui().toggleSide(); // 広い窓の開閉（保存）
  expect(ui().ui.sideOpen).toBe(false);
  expect(ui().narrowSideOpen).toBe(false);
});

test('狭い窓の取っ手の幅は、保存した幅（ui.panelW）と別：書き換えない・localStorage に書かない。null で、保存した幅に戻る', () => {
  ui().setPanelWNarrow(232);
  expect(ui().panelWNarrow).toBe(232);
  expect(ui().ui.panelW).toBe(380);
  expect(localStorage.getItem(UI_KEY)).toBeNull();
  ui().setPanelWNarrow(null);
  expect(ui().panelWNarrow).toBeNull();
});

const frameAnchor = (label: string) => ({
  blockId: 'b0',
  blockHash: '',
  blockTag: 'DIV',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label,
});
const PICK_META = {
  pick: {
    selector: 'button.primary',
    tag: 'button',
    text: 'ログイン',
    rect: { x: 24, y: 312, w: 320, h: 40 },
    styles: { color: 'red' },
    frame: { w: 634, h: 400 },
  },
};

test('startComposer(anchor, frameMeta)：枠から取った情報は、入力欄（対象）が持つ。本文（書きかけ）には、書かない・足さない。空なら、空のまま', () => {
  location.hash = '#/demo/root';
  queryClient.setQueryData(topicKey('demo'), topicState());
  expect(useUi.getState().startComposer(frameAnchor('枠から：button'), PICK_META)).toBe(true);
  expect(useUi.getState().drafts.composer).toBe(''); // 入力欄は、空で開く
  expect(useUi.getState().composer?.frameMeta).toEqual(PICK_META);
  useUi.getState().setComposerDraft('私の一言');
  useUi.getState().startComposer(frameAnchor('枠から：button'), { state: '{"step":2}' }); // 別の情報で開き直す
  expect(useUi.getState().drafts.composer).toBe('私の一言'); // 書きかけは、そのまま（追記しない）
  expect(useUi.getState().composer?.frameMeta).toEqual({ state: '{"step":2}' });
});

test('新しい情報は、古い情報を置き換える（1 つの下書きに 1 組）：トーストで知らせる。情報のない対象へ移ったときも、外れたことを知らせる。前に情報がなければ、知らせない', () => {
  location.hash = '#/demo/root';
  queryClient.setQueryData(topicKey('demo'), topicState());
  useUi.getState().startComposer(frameAnchor('枠から：button'), PICK_META);
  expect(useUi.getState().toast).toBeNull(); // 前の情報がなかった
  const other = { pick: { ...PICK_META.pick, selector: 'a.link', tag: 'a' } };
  useUi.getState().startComposer(frameAnchor('枠から：a'), other);
  expect(useUi.getState().composer?.frameMeta).toEqual(other); // 置き換わる（古い pick は、残らない）
  expect(useUi.getState().toast?.msg).toContain('置き換えました');
  useUi.getState().showToast('x');
  useUi.getState().startComposer(frameAnchor('普通'));
  expect(useUi.getState().composer?.frameMeta).toBeUndefined(); // 前の対象の情報は、持ち越さない
  expect(useUi.getState().toast?.msg).toContain('外しました');
  useUi.getState().showToast('y');
  useUi.getState().startComposer(frameAnchor('普通 2'));
  expect(useUi.getState().toast?.msg).toBe('y'); // 情報のなかった入力欄からは、知らせない
});

test('removeFrameMeta：枠から取った情報だけを外す（錨・本文は残る）。トーストで知らせる。何もなければ、何もしない', () => {
  location.hash = '#/demo/root';
  queryClient.setQueryData(topicKey('demo'), topicState());
  useUi.getState().startComposer(frameAnchor('枠から：button'), PICK_META);
  useUi.getState().setComposerDraft('書きかけ');
  useUi.getState().removeFrameMeta();
  expect(useUi.getState().composer?.frameMeta).toBeUndefined();
  expect(useUi.getState().composer?.anchor.label).toBe('枠から：button');
  expect(useUi.getState().drafts.composer).toBe('書きかけ');
  expect(useUi.getState().toast?.msg).toContain('元には戻せません');
  useUi.getState().showToast('z');
  useUi.getState().removeFrameMeta();
  expect(useUi.getState().toast?.msg).toBe('z');
});

test('moveComposer：最新版へ（新しい版が届いた）なら、入力欄と本文を残して、対象の確かめの印（verify）を付ける。最新版でない版へなら、「対象を失った下書き」へ（トースト）。入力欄がなければ、何もしない', () => {
  location.hash = '#/demo/root';
  queryClient.setQueryData(topicKey('demo'), topicState());
  useUi.getState().moveComposer(false);
  expect(useUi.getState().lostDraft).toBeNull();
  useUi.getState().startComposer(frameAnchor('枠から：a'));
  useUi.getState().setComposerDraft('書きかけ');
  useUi.getState().moveComposer(true);
  expect(useUi.getState().composer?.verify).toBe(true);
  expect(useUi.getState().drafts.composer).toBe('書きかけ');
  expect(useUi.getState().lostDraft).toBeNull();
  useUi.getState().moveComposer(false);
  expect(useUi.getState().composer).toBeNull();
  expect(useUi.getState().drafts.composer).toBe('');
  expect(useUi.getState().lostDraft).toMatchObject({ text: '書きかけ', reason: '過去の版にあります' });
  expect(useUi.getState().toast?.msg).toContain('下書きとして残しています');
});
