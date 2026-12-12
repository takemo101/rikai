// 左の一覧のトピックの、グループ分け・並べ方・絞り込み・見せる数（F8・F54・F61 の改善）。画面の側だけで決める純粋な関数（サーバーの一覧の応答は、変えない）。React・DOM・ストアには触れない。
// 画面の部品は `TopicList.tsx`。
import { type Progress, progressOf } from '../../shared/progress';
import type { TopicSummary } from '../api/queries';
import type { SideFold, SideFoldKey } from '../lib/storage';
import { type Turn, turnOfSummary, turnOfTopic } from '../lib/turn';
import type { View } from '../lib/view';

/** あなたの番（AI の返信・未回答の質問・未送信）→ 進行中（そのほか）→ 終了。この順に、上から並べる */
export type GroupKey = 'yours' | 'active' | 'closed';
export const GROUPS: readonly GroupKey[] = ['yours', 'active', 'closed'];
export const GROUP_LABEL: Record<GroupKey, string> = {
  yours: 'あなたの番',
  active: '進行中',
  closed: '終了したトピック',
};

/** 1 つのグループで、先に見せる数（残りは「ほか n 件を表示」で開く。いまのトピックは、いつも見せる）。終了は、開いたあとも、少なめ */
export const GROUP_LIMIT: Record<GroupKey, number> = { yours: 6, active: 6, closed: 5 };

/** 絞り込みの入力欄を出す、トピックの数の下限（これより少ないときは、出さない） */
export const SEARCH_MIN = 8;

/**
 * トピックの、グループ。終了（`closed`）→ 終了。あなたの番（`your-turn`）と、未送信（`unsent`：「AI に送る」を押すのは、あなた）→ あなたの番。そのほか（読めない新しい形式も）→ 進行中。
 * 他のトピックの「あなたの番」は、一覧の要約から分かる分だけ（未回答の質問。AI の新着の返信は、開くまで分からない：`turnOfSummary`）
 */
export function groupOf(t: { closed?: boolean; unsupported?: boolean }, turn: Pick<Turn, 'kind'> | null): GroupKey {
  if (t.unsupported) return 'active';
  if (t.closed) return 'closed';
  return turn?.kind === 'your-turn' || turn?.kind === 'unsent' ? 'yours' : 'active';
}

const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

/**
 * 題の順（数は、数として：「資料 2」は「資料 10」の前）。同じ題は、slug の順。サーバーの返す順（ディレクトリの順。決まっていない）には、頼らない。
 * 一覧の応答には、更新時刻がない：「最近動いた順」は、できない
 */
export function byTitle<T extends { slug: string; title: string }>(a: T, b: T): number {
  return collator.compare(a.title, b.title) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}

/** 絞り込み用の形：全角半角をそろえ（NFKC）・大文字小文字・空白・記号を無視する */
export const foldQuery = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');

/** 題が、絞り込みの文字を含むか。`needle` は `foldQuery` 済み（空なら、すべて一致） */
export const matchesTitle = (title: string, needle: string): boolean => !needle || foldQuery(title).includes(needle);

/**
 * 見せる行と、隠れている数。`expanded` なら、すべて。そうでなければ、先頭から `limit` 件と、いまのトピック（どこにあっても、いつも見せる：元の順のまま）。
 * `limit` が 0 なら、いまのトピックだけ（畳んだグループ）。隠れるのが 1 件だけなら、隠さない（「ほか 1 件を表示」の行が、その 1 件より、場所を取る）
 */
export function visibleOf<T>(
  items: readonly T[],
  limit: number,
  expanded: boolean,
  isCurrent: (item: T) => boolean,
): { shown: T[]; hidden: number } {
  const all = expanded || (limit > 0 && items.length <= limit + 1);
  const shown = all ? [...items] : items.filter((t, i) => i < limit || isCurrent(t));
  return { shown, hidden: items.length - shown.length };
}

/** 一覧の 1 行：トピックの要約と、いま、誰の番か・進み具合・終了か・どのグループか */
export interface Row {
  t: TopicSummary;
  turn: Turn | null;
  progress: Progress | null;
  closed: boolean;
  group: GroupKey;
}

/**
 * 一覧の行を作る（題の順）。開いているトピック（`currentSlug`・`view` がある）は、画面が持っている最新のスレッドから数える（一覧の更新を待たず、上のバーと食い違わない）：
 * いま、誰の番か〔上のバーの `#turn` と同じ判定〕・進み具合・終了。ほかのトピックは、一覧の要約だけ
 */
export function buildRows(
  topics: readonly TopicSummary[],
  currentSlug: string | null,
  view: View | null,
  seen: ReadonlySet<string>,
): Row[] {
  return topics
    .map((t) => {
      const open = t.slug === currentSlug && view ? view : null;
      const turn: Turn | null = t.unsupported
        ? null
        : open
          ? turnOfTopic({
              threads: open.topic.threads,
              unsent: open.topic.unsent,
              pending: open.topic.meta.pending?.length ?? 0,
              closed: open.topic.meta.closed,
              seen,
            })
          : turnOfSummary(t);
      const closed = !t.unsupported && (open ? open.topic.meta.closed : t.closed);
      const progress = t.unsupported ? null : open ? progressOf(open.topic.threads) : t.progress;
      return { t, turn, progress, closed, group: groupOf({ closed, unsupported: t.unsupported }, turn) };
    })
    .sort((a, b) => byTitle(a.t, b.t));
}

/** 「ほか n 件を表示」を開く状態の保存先（グループごと） */
export const MORE_KEY: Record<GroupKey, SideFoldKey> = {
  yours: 'yoursMore',
  active: 'activeMore',
  closed: 'closedMore',
};

/** 1 つのグループの、見せる行と、隠れている数・開閉の状態 */
export interface Section {
  key: GroupKey;
  shown: Row[];
  hidden: number;
  total: number;
  /** 「ほか n 件を表示」を開いている */
  expanded: boolean;
  /** グループが開いている（終了したトピックだけ、畳める） */
  open: boolean;
}

/**
 * 見せる行：絞り込み中（`needle` が空でない：`foldQuery` 済み）は、グループを分けず、一致したものをすべて（グループの順：`flat`）。
 * そうでなければ、グループごとに、見せる数だけ（`sections`）。`labelled`：行のあるグループが 2 つ以上（1 つだけなら、見出しは出さない）
 */
export function buildSections(
  rows: readonly Row[],
  fold: SideFold,
  currentSlug: string | null,
  needle: string,
): { sections: Section[]; flat: Row[] | null; labelled: boolean } {
  const by: Record<GroupKey, Row[]> = { yours: [], active: [], closed: [] };
  for (const r of rows) by[r.group].push(r);
  const nonEmpty = GROUPS.filter((g) => by[g].length > 0);
  const labelled = nonEmpty.length > 1;
  if (needle !== '') {
    return {
      sections: [],
      flat: GROUPS.flatMap((g) => by[g].filter((r) => matchesTitle(r.t.title, needle))),
      labelled,
    };
  }
  const sections = nonEmpty.map((key): Section => {
    const open = key !== 'closed' || fold.closedOpen; // 終了したトピックは、開くまで、いまのトピックだけ
    const expanded = fold[MORE_KEY[key]];
    const v = visibleOf(by[key], open ? GROUP_LIMIT[key] : 0, open && expanded, (r) => r.t.slug === currentSlug);
    return { key, ...v, total: by[key].length, expanded, open };
  });
  return { sections, flat: null, labelled };
}

/** ページの木で、先に見せるページの数（残りは「ほか n ページを表示」）。いまのページは、いつも見せる */
export const PAGES_LIMIT = 8;

/**
 * ページの木で見せるページの ID。`order`：深さ優先の順（木の上から下）。先頭から `limit` 件と、いまのページ・その祖先（親が隠れて、子だけが残る、木の切れを作らない）。`expanded` か、隠れるのが 1 ページだけなら、すべて。
 * `parentOf`：親の ID（根は null）。循環していても、止まる
 */
export function pagesToShow(
  order: readonly string[],
  parentOf: (id: string) => string | null,
  current: string,
  limit: number,
  expanded: boolean,
): Set<string> {
  if (expanded || order.length <= limit + 1) return new Set(order);
  const show = new Set(order.slice(0, limit));
  let id: string | null = current;
  for (let n = 0; id !== null && n <= order.length; n++) {
    if (order.includes(id)) show.add(id);
    id = parentOf(id);
  }
  return show;
}
