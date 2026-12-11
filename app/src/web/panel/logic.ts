// 右のパネルの、純粋な判定（React・ストアに触れない）：threadStatus・askDraftValid・askStale・折りたたみ・composerSlot・renderDoneRow・画像の検査。
import { answerOf, askStale, awaitsAnswer } from '../../shared/fresh';
import { LABELS, type LabelId } from '../../shared/slides';
import type { Anchor, Ask, Message, SlideRef, Thread } from '../../shared/types';
import { stripAppNotice } from '../htmlapp/appName';
import { trunc } from '../lib/dom';
import type { AskDraft } from '../store/ui';

type Msgs = Pick<Thread, 'messages'>;

/** 回答（kind が answer）は、質問の下の入力欄で見せるので、メッセージの列からは除く */
export const shownMessages = (t: Msgs): Message[] => t.messages.filter((m) => m.kind !== 'answer');

export const hasUnsent = (t: Msgs): boolean => t.messages.some((m) => m.author === 'user' && !m.sent);

/**
 * 「資料を vN に更新」を、**文字つきで出す**発言の ID：資料の更新（`revision`）を持つ AI の発言のうち、いちばん新しいもの（なければ null）。
 * 古い更新は、`↻vN` の小さなリンクにする（同じ緑の札と「v2 を見る」が、返信のたびに並ばない：P5）
 */
export const latestRevisionId = (t: Msgs): string | null =>
  t.messages.findLast((m) => m.author === 'ai' && m.revision !== undefined)?.id ?? null;

/**
 * 返信欄を開いて見せるか（P5。閉じたときは、1 行の「返信…」）：カードを選んでいる（欄にフォーカスしても選ぶ）・書きかけの文・付けた画像・アップロード中。
 * **書きかけがあるカードは、いつも開く**（書いた文が、見えなくならない）
 */
export const replyExpanded = (s: { active: boolean; draft: string; imgs: number; uploading: boolean }): boolean =>
  s.active || s.draft !== '' || s.imgs > 0 || s.uploading;

/**
 * カードの札の種類。色は、上のバーの `#turn` と同じ意味：
 * ok＝解決（緑）・draft＝未送信（琥珀）・new／yours＝あなたの番（青：AI の返信／未回答の質問）・aiwait＝AI の番（灰色：AI の返信待ち）・wait＝札なし
 */
export type StatusClass = 'ok' | 'draft' | 'new' | 'wait' | 'yours' | 'aiwait';

/**
 * カードの上の札：[文言, クラス]。既定の `wait`（AI の確認待ち：送った発言を、AI が処理したが、返信がない）は、札を出さない（呼ぶ側）。
 * `pending`：AI に送って、AI が未処理の round の番号（`meta.pending`）。最後の発言が、その round のものなら「AI の返信待ち」。
 * AI の新着返信と、未回答の質問が重なるときは、「未回答の質問」の 1 つ（あなたの番）
 */
export function threadStatus(
  t: Pick<Thread, 'resolved' | 'messages'>,
  pending: readonly number[] = [],
): [string, StatusClass] {
  if (t.resolved) return ['解決済み', 'ok'];
  if (hasUnsent(t)) return ['未送信', 'draft'];
  const m = t.messages[t.messages.length - 1];
  if (m && m.author === 'ai')
    return t.messages.some((q) => !t.resolved && q.ask && !answerOf(t, q) && !askStale(t, q))
      ? ['未回答の質問', 'yours']
      : ['AI の返信', 'new'];
  if (m && m.author === 'user' && m.round !== undefined && pending.includes(m.round))
    return ['AI の返信待ち', 'aiwait'];
  return ['AI の返信待ち', 'wait'];
}

/** 回答の下書きが、保存してよい形か（サーバーの normAnswer の、手前の目安） */
export function askDraftValid(ask: Ask, d: AskDraft | null | undefined): boolean {
  if (!d) return false;
  const other = (d.other ?? '').trim();
  switch (ask.type) {
    case 'single_choice':
      return !!(d.choice || (ask.allowOther && other));
    case 'multi_choice':
      return !!(d.choices?.length || (ask.allowOther && other));
    case 'yes_no':
      return typeof d.value === 'boolean';
    case 'scale':
      return Number.isInteger(d.value);
    default:
      return !!(d.text ?? '').trim();
  }
}

// ---- 回答の下書きの更新（保存した回答や、前の下書きを、書き換えず、作り直す） ----

/** 選択肢を、選ぶ・外す。単一は、選ぶと「その他」を消す。複数は、選んだ順を保つ */
export function pickOption(d: AskDraft | null, multi: boolean, id: string, on: boolean): AskDraft {
  const cur = d ?? {};
  if (multi) {
    const set = new Set(cur.choices ?? []);
    if (on) set.add(id);
    else set.delete(id);
    return { ...cur, choices: [...set] };
  }
  const { other: _drop, ...rest } = cur;
  return { ...rest, choice: id };
}

/** 「その他」の自由入力。単一は、書き始めると、選択肢を外す */
export function typeOther(d: AskDraft | null, multi: boolean, text: string): AskDraft {
  const cur = d ?? {};
  if (!multi && text) {
    const { choice: _drop, ...rest } = cur;
    return { ...rest, other: text };
  }
  return { ...cur, other: text };
}

// ---- スレッドの会話の折りたたみ（F29） ----

export type Segment =
  | { kind: 'msg'; m: Message }
  /** 「これまでのやり取り（N 件）」。key：開いた状態の鍵（スレッドと、その続きの、最初のメッセージ） */
  | { kind: 'older'; key: string; items: Message[] };

export interface FoldOptions {
  /** 番号を押して、そのカードだけを見るとき：古いやり取りも、たたまない */
  full: boolean;
  seen: ReadonlySet<string>;
  /** 編集中のメッセージ ID */
  editing: string | null;
}

/**
 * 会話が長くなっても、最新のやり取りが、すぐ見えるように、古いやり取りを折りたたむ。
 * **たたまないもの**：最新の 2 件・最新の AI の発言・最新のユーザーの発言・未送信・編集中・答えていない質問（会話が進んでいないもの）・
 * まだ見ていない AI の返信（最新の 4 件の中のもの）。**そのあいだの、続く 2 件以上**を、それぞれ「これまでのやり取り」にたたむ（たたみが、複数、出ることがある）。1 件だけなら、たたまない
 */
export function foldMessages(t: Pick<Thread, 'id' | 'resolved' | 'messages'>, o: FoldOptions): Segment[] {
  const shown = shownMessages(t);
  const authors = shown.map((m) => m.author);
  const lastAi = authors.lastIndexOf('ai');
  const lastUser = authors.lastIndexOf('user');
  const keep = (m: Message, i: number): boolean =>
    o.full ||
    i >= shown.length - 2 ||
    i === lastAi ||
    i === lastUser ||
    (m.author === 'user' && !m.sent) ||
    (m.author === 'ai' && !o.seen.has(m.id) && i >= shown.length - 4) ||
    o.editing === m.id ||
    !!(m.ask && !answerOf(t, m) && !askStale(t, m));

  const out: Segment[] = [];
  let run: Message[] = [];
  const flush = (): void => {
    const first = run[0];
    if (first && run.length >= 2) out.push({ kind: 'older', key: `${t.id}:${first.id}`, items: run });
    else for (const m of run) out.push({ kind: 'msg', m });
    run = [];
  };
  shown.forEach((m, i) => {
    if (keep(m, i)) {
      flush();
      out.push({ kind: 'msg', m });
    } else run.push(m);
  });
  flush();
  return out;
}

// ---- 入力欄を入れる位置（F22） ----

/**
 * 入力欄を入れる位置（進行中の何番目の前か）。入力欄がなければ -1・対象が本文の中で見つからないときは、先頭 0。
 * 対象（`pending`）の後ろにある、最初のスレッドの前。後ろがなければ、位置のあるスレッドの数（＝位置のないものの前）
 */
export function composerSlot(
  live: readonly Pick<Thread, 'id'>[],
  hasComposer: boolean,
  pending: Element | null,
  locOf: (tid: string) => Element | null,
): number {
  if (!hasComposer) return -1;
  if (!pending) return 0;
  const i = live.findIndex((t) => {
    const e = locOf(t.id);
    return !!e && !!(pending.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  return i >= 0 ? i : live.filter((t) => locOf(t.id)).length;
}

/**
 * 入力欄を入れる位置：枠の中（完全な HTML のページ）の対象版。位置は、要素ではなく、文書の中の順（`at`：対象の位置。`orderOf`：スレッドの位置。位置のないものは null）。
 * 対象の位置がない（`at` が null）ときは、先頭 0・入力欄がなければ -1・対象より後ろにスレッドがなければ、位置のあるスレッドの数
 */
export function composerSlotAt(
  live: readonly Pick<Thread, 'id'>[],
  hasComposer: boolean,
  at: number | null,
  orderOf: (tid: string) => number | null,
): number {
  if (!hasComposer) return -1;
  if (at === null) return 0;
  const i = live.findIndex((t) => {
    const o = orderOf(t.id);
    return o !== null && o > at;
  });
  return i >= 0 ? i : live.filter((t) => orderOf(t.id) !== null).length;
}

// ---- 解決済みの 1 行（F33） ----

/** AI の発言は Markdown：コード・図を略し、記号を外した文字にする */
export function plainText(s: string | undefined): string {
  return String(s ?? '')
    .replace(/```[\s\S]*?```/g, ' （コード・図） ')
    .replace(/[`*_#>|~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 1 行の「最後の発言」：`AI：…`・`あなた：…`。画像だけの発言は「（画像）」。発言がなければ空 */
export function lastSpeech(t: Msgs): string {
  const m = shownMessages(t).pop();
  if (!m) return '';
  const text = plainText(m.text) || (m.images?.length ? '（画像）' : '');
  return text ? `${m.author === 'ai' ? 'AI' : 'あなた'}：${trunc(text, 48)}` : '';
}

/** 対象の文字（カードの引用）。AI 起点で、位置のないスレッドは「AIからの質問」。位置の名前（`label`）は、旧い版が書き込んだ、枠の見出しの注意を除く（表示だけ：保存したデータは、書き換えない） */
export const quoteOf = (t: Pick<Thread, 'anchor'>): string =>
  t.anchor ? t.anchor.quote || stripAppNotice(t.anchor.label) : 'AI からの質問';

/** 添付の画像の URL（トピックの assets/） */
export const imgUrl = (slug: string, name: string): string =>
  `/asset/${encodeURIComponent(slug)}/${encodeURIComponent(name)}`;

// ---- クイックラベル（新しいコメントの入力欄の、1 押しの問い） ----

/** 入力欄に入れる、理解のための問い（`label`：チップの文字・`text`：入る文）。ラベル名は保存しない：文が、そのままコメントの本文になる */
export const QUICK_LABELS = [
  { label: '例で', text: '具体例で説明してください' },
  { label: '前提', text: 'この前提を教えてください' },
  { label: 'なぜ', text: 'なぜそうなっているのか、理由を教えてください' },
  { label: '代案', text: 'ほかの案はありますか' },
  { label: '用語', text: 'この言葉の意味を教えてください' },
  { label: '深掘りして', text: 'もっと深掘りして説明してください' },
] as const;

/** 書きかけの文に、問いを足す：空（空白だけを含む）なら問いだけ・入力済みなら、末尾に改行して足す（上書きしない。末尾が改行なら、空行を増やさない） */
export const addQuickLabel = (draft: string, text: string): string =>
  draft.trim() === '' ? text : `${draft}${draft.endsWith('\n') ? '' : '\n'}${text}`;

/** 問いが、欄に、1 行として入っているか（チップの「入っている」状態の元。直して、文が変わった行は、入っていないものとして扱う） */
export const hasQuickLabel = (draft: string, text: string): boolean => draft.split('\n').includes(text);

/** チップを押したときの、欄の文：入っていなければ足す（`addQuickLabel`）・すでに 1 行として入っていれば、その行を取り除く（もう一度押すと戻る。同じ問いが、重ならない） */
export const toggleQuickLabel = (draft: string, text: string): string =>
  hasQuickLabel(draft, text)
    ? draft
        .split('\n')
        .filter((line) => line !== text)
        .join('\n')
    : addQuickLabel(draft, text);

// ---- スライドのラベル（F73：ワンクリックのコメント。`LABELS`：`shared/slides.ts`） ----

/** スライド全体だけを指す位置（ラベル・確認問題）：`slide` があり、文・要素・範囲を持たない */
export const isSlideWide = (a: Anchor | null | undefined): boolean =>
  !!a?.slide && !a.quote && !a.sel && !a.rect && !a.blockId && !a.blockHash;

/** ラベルのコメントの対象：そのスライド全体（`blockTag: 'section'`・`blockText`：題・`label`：`スライド n：題`）。位置の手がかり（文・要素）は、持たない */
export function slideLabelAnchor(slide: Required<Pick<SlideRef, 'id' | 'n' | 'title'>>): Anchor {
  return {
    blockId: '',
    blockHash: '',
    blockTag: 'section',
    blockText: slide.title.slice(0, 200),
    quote: '',
    prefix: '',
    suffix: '',
    label: `スライド ${slide.n}：${slide.title}`.slice(0, 120),
    slide,
  };
}

/**
 * ラベル `id` を押して作ったスレッド（押した状態）：スライド全体を指す・人が作った・未解決の・最初の発言が、ラベルの文のもの。呼ぶ側は、**そのスライドの**スレッドだけを渡す
 * （位置から導いたスライド：`DocModel.slideOf`。版を進めて `id` が変わっても、付いてくる）。**文の一致**で決める（F62 の `hasQuickLabel` と同じ考え方：直して文が変わったものは、ラベルではない）。
 * 解決したら、外れる（もう一度押すと、新しいスレッドを作る）
 */
export function labelThreadOf(threadsOfSlide: readonly Thread[], id: LabelId): Thread | undefined {
  const text = LABELS.find((l) => l.id === id)?.text;
  return threadsOfSlide.find(
    (t) =>
      t.origin === 'user' &&
      !t.resolved &&
      isSlideWide(t.anchor) &&
      t.messages[0]?.author === 'user' &&
      t.messages[0]?.text === text,
  );
}

/** 取り消せるか：未送信で、返信もない（1 つの発言だけ）。送信済み・AI が返信したあとは、取り消さない（AI の返信が消える） */
export const labelUndoable = (t: Pick<Thread, 'messages'>): boolean =>
  t.messages.length === 1 && t.messages[0]?.author === 'user' && !t.messages[0].sent;

/** 確認問題（AI が、スライドに付けた、答えを求める質問）か：AI 起点・未解決・未回答の質問がある（どのスライドかは、呼ぶ側が決める：`DocModel.slideOf`）。回答したら、外れる */
export const isQuizThread = (t: Pick<Thread, 'origin' | 'resolved' | 'messages'>): boolean =>
  t.origin === 'ai' && !t.resolved && t.messages.some((m) => awaitsAnswer(t, m));
