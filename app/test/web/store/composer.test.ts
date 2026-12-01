// @vitest-environment jsdom
// 入力欄・下書きのスライス（`slices/composer.ts`）の、操作ごとの最終状態と、購読者が呼ばれる回数（1 操作 = 1 回の `set`）。
// `closeComposer`・`leaveTopic`・`loseComposerDraft` は、書きかけ・画像・世代・トーストを、1 回の `set` で変える（購読者が、中間の状態を見ない）。
// `createUi` に、偽の `getView` を渡す（`useUi` と同じ合成。グローバルのストア・ハッシュ・取得済みのトピックに触れない）。
import { beforeEach, expect, test } from 'vitest';
import type { StoreApi } from 'zustand';
import type { Anchor } from '../../../src/shared/types';
import { createUi, type UiStore } from '../../../src/web/store/createUi';
import type { ViewRef } from '../../../src/web/store/deps';

let view: ViewRef | null;
const store = () => createUi({ getView: () => view });
type Store = StoreApi<UiStore>;

beforeEach(() => {
  localStorage.clear();
  view = { key: 'demo/root/2', version: 2, latest: 2, isLatest: true, readOnly: false };
});

/** 操作を 1 回行って、購読者が呼ばれた回数と、呼ばれたときの状態を返す */
function observe(s: Store, op: () => void) {
  const seen: UiStore[] = [];
  const off = s.subscribe((st) => void seen.push(st));
  op();
  off();
  return { calls: seen.length, seen };
}

const anchor: Anchor = {
  blockId: 'b1',
  blockHash: 'h',
  blockTag: 'p',
  blockText: 'テキスト',
  quote: 'テキスト',
  prefix: '',
  suffix: '',
  label: 'テキスト',
};

/** 入力欄を開いて、書きかけの文・画像（入力欄と、別の返信欄）を持たせる */
function writing() {
  const s = store();
  s.getState().startComposer(anchor);
  s.getState().setComposerDraft('書きかけ');
  s.getState().addDraftImg('composer', 'a.png');
  s.getState().addDraftImg('reply-t1', 'r.png');
  s.getState().setReplyDraft('t1', '返信の書きかけ');
  return s;
}

// ---- closeComposer ----

test('closeComposer の最終状態：対象・書きかけの文・入力欄の画像を消し、入力欄の画像の世代を進める。返信欄・対象を失った下書き・トーストには、触れない', () => {
  const s = writing();
  const gen = s.getState().imgGen.composer ?? 0;
  s.getState().closeComposer();
  const st = s.getState();
  expect(st.composer).toBeNull();
  expect(st.drafts.composer).toBe('');
  expect(st.drafts.imgs.composer).toEqual([]);
  expect(st.imgGen.composer).toBe(gen + 1);
  expect(st.drafts.imgs['reply-t1']).toEqual(['r.png']);
  expect(st.imgGen['reply-t1']).toBeUndefined();
  expect(st.drafts.reply.t1).toBe('返信の書きかけ');
  expect(st.lostDraft).toBeNull();
  expect(st.toast).toBeNull();
});

test('closeComposer：1 回の set（購読者が、入力欄は閉じたが画像は残っている、という中間の状態を見ない）', () => {
  const s = writing();
  const { calls, seen } = observe(s, () => s.getState().closeComposer());
  expect(calls).toBe(1);
  expect(seen[0]?.composer).toBeNull();
  expect(seen[0]?.drafts.imgs.composer).toEqual([]);
  expect(seen[0]?.imgGen.composer).toBe(1);
});

// ---- leaveTopic ----

test('leaveTopic の最終状態：添付の画像を、すべての入力欄から外す（対象を失った下書きの画像も）。文・入力欄・下書きの文は、残す', () => {
  const s = writing();
  s.getState().loseComposerDraft('別のページにあります'); // 対象を失った下書き（文 + 画像 a.png）を持たせる
  s.getState().startComposer(anchor);
  s.getState().setComposerDraft('新しい書きかけ');
  s.getState().addDraftImg('composer', 'b.png');
  expect(s.getState().lostDraft?.imgs).toEqual(['a.png']);
  s.getState().leaveTopic();
  const st = s.getState();
  expect(st.drafts.imgs).toEqual({});
  expect(st.lostDraft).toMatchObject({ text: '書きかけ', imgs: [], reason: '別のページにあります' });
  expect(st.drafts.composer).toBe('新しい書きかけ');
  expect(st.composer).not.toBeNull();
  expect(st.drafts.reply.t1).toBe('返信の書きかけ');
});

test('leaveTopic：対象を失った下書きがないときは、ないまま（null のまま）', () => {
  const s = writing();
  s.getState().leaveTopic();
  expect(s.getState().lostDraft).toBeNull();
  expect(s.getState().drafts.imgs).toEqual({});
});

test('leaveTopic：1 回の set', () => {
  const s = writing();
  s.getState().loseComposerDraft('別のページにあります');
  expect(observe(s, () => s.getState().leaveTopic()).calls).toBe(1);
});

// ---- loseComposerDraft ----

test('loseComposerDraft の最終状態：入力欄を閉じ、書きかけの文・画像を、対象を失った下書きへ移す（入力欄の画像・文は空）。理由つきのトースト（エラーでない）', () => {
  const s = writing();
  const gen = s.getState().imgGen.composer ?? 0;
  s.getState().loseComposerDraft('別のトピックにあります');
  const st = s.getState();
  expect(st.composer).toBeNull();
  expect(st.drafts.composer).toBe('');
  expect(st.drafts.imgs.composer).toEqual([]);
  expect(st.imgGen.composer).toBe(gen + 1);
  expect(st.lostDraft).toEqual({ text: '書きかけ', imgs: ['a.png'], reason: '別のトピックにあります' });
  expect(st.toast).toMatchObject({
    msg: '書きかけのコメントの対象が、別のトピックにあります。文は、下書きとして残しています',
    err: false,
  });
  expect(st.drafts.imgs['reply-t1']).toEqual(['r.png']); // 返信欄は、そのまま
});

test('loseComposerDraft：続けて失ったときは、つなぐ（文は空行で区切る・画像は重複を除く・理由は、あとのもの）', () => {
  const s = writing();
  s.getState().loseComposerDraft('別のページにあります');
  s.getState().startComposer(anchor);
  s.getState().setComposerDraft('二つ目');
  s.getState().addDraftImg('composer', 'a.png');
  s.getState().addDraftImg('composer', 'b.png');
  s.getState().loseComposerDraft('過去の版にあります');
  expect(s.getState().lostDraft).toEqual({
    text: '書きかけ\n\n二つ目',
    imgs: ['a.png', 'b.png'],
    reason: '過去の版にあります',
  });
});

test('loseComposerDraft：文も画像もないとき（空白だけも）は、ただ閉じる（対象を失った下書きも、トーストも、出さない）', () => {
  const s = store();
  s.getState().startComposer(anchor);
  s.getState().setComposerDraft('  \n ');
  s.getState().loseComposerDraft('別のページにあります');
  const st = s.getState();
  expect(st.composer).toBeNull();
  expect(st.drafts.composer).toBe('');
  expect(st.lostDraft).toBeNull();
  expect(st.toast).toBeNull();
});

test('loseComposerDraft：1 回の set（文・画像が、入力欄から対象を失った下書きへ移る途中の状態を、購読者が見ない）', () => {
  const s = writing();
  const { calls, seen } = observe(s, () => s.getState().loseComposerDraft('別のページにあります'));
  expect(calls).toBe(1);
  expect(seen[0]).toMatchObject({ composer: null, lostDraft: { text: '書きかけ', imgs: ['a.png'] } });
  expect(seen[0]?.toast?.msg).toContain('別のページにあります');
  // 何もなく、ただ閉じるときも、1 回
  const t = store();
  t.getState().startComposer(anchor);
  expect(observe(t, () => t.getState().loseComposerDraft('別のページにあります')).calls).toBe(1);
});

test('moveComposer（最新版でない版へ）も、loseComposerDraft と同じ：1 回の set', () => {
  const s = writing();
  const { calls, seen } = observe(s, () => s.getState().moveComposer(false));
  expect(calls).toBe(1);
  expect(seen[0]?.lostDraft?.reason).toBe('過去の版にあります');
});

// ---- 拡大表示（D）：ページを移ったときの、重ねた添付の戻る先の解除 ----

test('dropLightboxBack：重ねて開いた添付の、戻る先だけを捨てる（添付の拡大表示は、そのまま）。閉じると、すべて閉じる。1 回の set。戻る先がなければ、何もしない（購読者を呼ばない）', () => {
  const s = store();
  const focus = { id: 'b1', hash: 'h', src: null, base: true };
  const dock = { kind: 'img', src: 'a.png', alt: 'a', focus } as const;
  const attached = { kind: 'img', src: 'b.png', alt: 'b' } as const;
  s.getState().openZoom(dock);
  s.getState().openZoom(attached);
  expect(s.getState().lightboxBack).toBe(dock);
  expect(observe(s, () => s.getState().dropLightboxBack()).calls).toBe(1);
  expect(s.getState().lightbox).toBe(attached);
  expect(s.getState().lightboxBack).toBeNull();
  s.getState().closeLightbox();
  expect(s.getState().lightbox).toBeNull();
  expect(observe(s, () => s.getState().dropLightboxBack()).calls).toBe(0);
});

// ---- 保存できたあと：送った分だけを取り除く ----

test('settleComposerSend：足していなければ、全部を空にして、世代を進める（従来と同じ）。1 回の set', () => {
  const s = writing();
  const id = s.getState().composer?.id as number;
  const gen = s.getState().imgGen.composer ?? 0;
  const { calls, seen } = observe(s, () => s.getState().settleComposerSend(id, { text: '書きかけ', imgs: ['a.png'] }));
  expect(calls).toBe(1);
  expect(seen[0]?.drafts.composer).toBe('');
  expect(seen[0]?.drafts.imgs.composer).toEqual([]);
  expect(seen[0]?.imgGen.composer).toBe(gen + 1);
  expect(s.getState().composer).not.toBeNull(); // 入力欄は、閉じない（追加したカードが届いてから：`closeDrainedComposer`）
  expect(s.getState().drafts.imgs['reply-t1']).toEqual(['r.png']); // 返信欄は、そのまま
});

test('settleComposerSend：送っている間に続けて打った文は、残す（送った文の続きだけ）。足した画像は残し、送った画像だけを外す。世代は進めない', () => {
  const s = writing();
  const id = s.getState().composer?.id as number;
  const sent = { text: '書きかけ', imgs: ['a.png'] };
  s.getState().setComposerDraft('書きかけ、続き');
  s.getState().addDraftImg('composer', 'b.png');
  const gen = s.getState().imgGen.composer ?? 0;
  s.getState().settleComposerSend(id, sent);
  expect(s.getState().drafts.composer).toBe('、続き');
  expect(s.getState().drafts.imgs.composer).toEqual(['b.png']);
  expect(s.getState().imgGen.composer ?? 0).toBe(gen);
});

test('settleComposerSend：先頭が、送った文のままでない（途中を直した）ときは、いまの文を、そのまま残す。短くした・空にしたときも、残る分だけ', () => {
  const s = writing();
  const id = s.getState().composer?.id as number;
  s.getState().setComposerDraft('先に足した書きかけ');
  s.getState().settleComposerSend(id, { text: '書きかけ', imgs: ['a.png'] });
  expect(s.getState().drafts.composer).toBe('先に足した書きかけ');
  s.getState().setComposerDraft('');
  s.getState().settleComposerSend(id, { text: '書きかけ', imgs: ['a.png'] });
  expect(s.getState().drafts.composer).toBe('');
});

test('settleComposerSend：空白だけの続きは、足したことにしない（空にして、世代を進める）。付け始めたアップロードは、足したことにする（残す・世代を進めない）', () => {
  const s = writing();
  const id = s.getState().composer?.id as number;
  const sent = { text: '書きかけ', imgs: ['a.png'] };
  s.getState().setComposerDraft('書きかけ \n');
  const gen = s.getState().imgGen.composer ?? 0;
  s.getState().settleComposerSend(id, sent);
  expect(s.getState().drafts.composer).toBe('');
  expect(s.getState().imgGen.composer).toBe(gen + 1);

  s.getState().beginUpload('composer'); // 送っている間に、画像を付け始めた
  s.getState().settleComposerSend(id, sent);
  expect(s.getState().imgGen.composer).toBe(gen + 1); // 進めない：終わったとき、付けられる
  s.getState().endUpload('composer');
});

test('settleComposerSend：入力欄が、送ったもの（id）でなければ、何もしない（開き直した新しい入力欄の書きかけに、触れない）。購読者も呼ばない', () => {
  const s = writing();
  const id = s.getState().composer?.id as number;
  s.getState().startComposer(anchor); // 開き直した（id が変わる）
  s.getState().setComposerDraft('新しい入力欄の文');
  expect(observe(s, () => s.getState().settleComposerSend(id, { text: '書きかけ', imgs: [] })).calls).toBe(0);
  expect(s.getState().drafts.composer).toBe('新しい入力欄の文');
  s.getState().closeComposer();
  expect(observe(s, () => s.getState().settleComposerSend(id, { text: '', imgs: [] })).calls).toBe(0);
});

test('settleReplySend：返信欄 tid の分だけ。足していなければ、空にして世代を進める（ほかの返信欄・入力欄は、そのまま）。足した文・画像は、残す', () => {
  const s = writing();
  s.getState().setReplyDraft('t2', '別の返信');
  const gen = s.getState().imgGen['reply-t1'] ?? 0;
  const { calls } = observe(s, () => s.getState().settleReplySend('t1', { text: '返信の書きかけ', imgs: ['r.png'] }));
  expect(calls).toBe(1);
  expect(s.getState().drafts.reply).toEqual({ t1: '', t2: '別の返信' });
  expect(s.getState().drafts.imgs['reply-t1']).toEqual([]);
  expect(s.getState().imgGen['reply-t1']).toBe(gen + 1);
  expect(s.getState().drafts.composer).toBe('書きかけ');
  expect(s.getState().drafts.imgs.composer).toEqual(['a.png']);

  s.getState().setReplyDraft('t1', '返信の書きかけ、続き');
  s.getState().addDraftImg('reply-t1', 'r2.png');
  s.getState().settleReplySend('t1', { text: '返信の書きかけ', imgs: [] });
  expect(s.getState().drafts.reply.t1).toBe('、続き');
  expect(s.getState().drafts.imgs['reply-t1']).toEqual(['r2.png']);
});

test('closeDrainedComposer：書きかけ（文・画像・アップロード中）が、何もなければ閉じる（従来の closeComposer と同じ）。残っていれば、閉じない', () => {
  const s = store();
  s.getState().startComposer(anchor);
  s.getState().setComposerDraft('  ');
  const gen = s.getState().imgGen.composer ?? 0;
  expect(observe(s, () => s.getState().closeDrainedComposer()).calls).toBe(1);
  expect(s.getState().composer).toBeNull();
  expect(s.getState().drafts.composer).toBe('');
  expect(s.getState().imgGen.composer).toBe(gen + 1);

  for (const keep of ['文', '画像', 'アップロード中'] as const) {
    s.getState().startComposer(anchor);
    if (keep === '文') s.getState().setComposerDraft('続き');
    if (keep === '画像') s.getState().addDraftImg('composer', 'b.png');
    if (keep === 'アップロード中') s.getState().beginUpload('composer');
    expect(observe(s, () => s.getState().closeDrainedComposer()).calls).toBe(0);
    expect(s.getState().composer).not.toBeNull();
    s.getState().closeComposer();
    if (keep === 'アップロード中') s.getState().endUpload('composer');
  }
});

test('leaveTopic：アップロードの最中の入力欄の世代を進める（出ていって、終わる前に戻ってきても、遅れて終わった画像を、付けない）。ほかの入力欄の世代は、進めない', () => {
  const s = writing();
  s.getState().beginUpload('reply-t1');
  s.getState().leaveTopic();
  expect(s.getState().imgGen['reply-t1']).toBe(1);
  expect(s.getState().imgGen.composer).toBeUndefined();
  s.getState().endUpload('reply-t1');
});
