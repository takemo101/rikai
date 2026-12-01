// 左の一覧の「理解の対象」（トピックの一覧）。多くなっても、**一覧の中でスクロールしない**（左の一覧全体が、1 つのスクロール）：
//  - **グループ**：あなたの番（AI の返信・未回答の質問・未送信）→ 進行中 → 終了したトピック（既定で畳む。見出しを押して開く）。1 つのグループだけなら、見出しは出さない（終了の見出しは、開閉のボタンなので、いつも出す）。
//  - **並び**：グループの中は、題の順（`byTitle`）。サーバーの返す順（ディレクトリの順）には、頼らない。一覧の応答には、更新時刻がない。
//  - **見せる数**：グループごとに、先頭の数件だけ。残りは「ほか n 件を表示」で開く（開閉は `rikai-ui` に保つ）。**いまのトピックは、畳んだ中・数件の外にあっても、いつも見える**。
//  - **絞り込み**：8 件以上のときだけ、題の入力欄を出す（入力で即時・変換中も・Esc か「×」で消す）。絞り込み中は、グループを分けず、一致したものを、すべて出す。
//  - **キーボード**：Tab の止まりは、一覧全体で 1 つ（いまのトピック）。↑ ↓ Home End で、トピックの間を動く・入力欄から ↓ で、先頭へ（F61 の目次と同じ作法）。
// 読めない新しい形式のトピックは、押せない（「新しい形式」の印）。ほかの印：解決/全スレッド（**進み具合は、ここだけ**。上のバーには出さない）・AI の返信待ち・終了。
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDot,
  CircleUser,
  FileText,
  Hourglass,
  Search,
  Send,
  TriangleAlert,
  X,
} from 'lucide-react';
import { type KeyboardEvent, useMemo, useRef, useState } from 'react';
import { type Progress, progressOf } from '../../shared/progress';
import type { TopicSummary } from '../api/queries';
import { isImeKey } from '../lib/keys';
import { hrefOf } from '../lib/route';
import type { SideFoldKey } from '../lib/storage';
import { type Turn, turnLabel, turnOfSummary, turnOfTopic } from '../lib/turn';
import type { View } from '../lib/view';
import { useUi } from '../store/ui';
import { SectionHead } from './SectionHead';
import {
  byTitle,
  foldQuery,
  GROUP_LABEL,
  GROUP_LIMIT,
  GROUPS,
  type GroupKey,
  groupOf,
  matchesTitle,
  SEARCH_MIN,
  visibleOf,
} from './topicGroups';

export interface TopicListProps {
  topics: readonly TopicSummary[];
  /** 開いているトピック（ルートの slug。読めない形式のトピックを選んでいる間は null） */
  currentSlug: string | null;
  /** 取得済みのトピックと、見ているページ（なければ null） */
  view: View | null;
}

interface Row {
  t: TopicSummary;
  turn: Turn | null;
  progress: Progress | null;
  closed: boolean;
  group: GroupKey;
}

/** 「ほか n 件を表示」を開く状態の保存先（グループごと） */
const MORE_KEY: Record<GroupKey, SideFoldKey> = { yours: 'yoursMore', active: 'activeMore', closed: 'closedMore' };

export function TopicList({ topics, currentSlug, view }: TopicListProps) {
  const seen = useUi((s) => s.seen);
  const fold = useUi((s) => s.ui.sideFold);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState<string | null>(null); // 一覧の中で、焦点のあるトピック（外にあるとき null）
  const root = useRef<HTMLDivElement>(null);

  const rows = useMemo<Row[]>(
    () =>
      topics
        .map((t) => {
          // 開いているトピックは、画面が持っている最新のスレッドから数える（一覧の更新を待たず、上のバーと食い違わない）。いま、誰の番か：上のバーの `#turn` と同じ判定。ほかのトピックは、一覧の要約だけ
          const turn: Turn | null = t.unsupported
            ? null
            : t.slug === currentSlug && view
              ? turnOfTopic({
                  threads: view.topic.threads,
                  unsent: view.topic.unsent,
                  pending: view.topic.meta.pending?.length ?? 0,
                  closed: view.topic.meta.closed,
                  seen,
                })
              : turnOfSummary(t);
          const closed = !t.unsupported && (t.slug === currentSlug && view ? view.topic.meta.closed : t.closed);
          const progress = t.unsupported
            ? null
            : t.slug === currentSlug && view
              ? progressOf(view.topic.threads)
              : t.progress;
          return { t, turn, progress, closed, group: groupOf({ closed, unsupported: t.unsupported }, turn) };
        })
        .sort((a, b) => byTitle(a.t, b.t)),
    [topics, currentSlug, view, seen],
  );

  const showSearch = topics.length >= SEARCH_MIN;
  const needle = showSearch ? foldQuery(query) : '';
  const filtering = needle !== '';
  const by: Record<GroupKey, Row[]> = { yours: [], active: [], closed: [] };
  for (const r of rows) by[r.group].push(r);
  const nonEmpty = GROUPS.filter((g) => by[g].length > 0);

  // 見せる行：絞り込み中は、一致したものをすべて（グループの順）・そうでなければ、グループごとに、見せる数だけ
  interface Section {
    key: GroupKey;
    shown: Row[];
    hidden: number;
    total: number;
    expanded: boolean;
    open: boolean;
  }
  const sections: Section[] = [];
  let flat: Row[] | null = null;
  if (filtering) flat = GROUPS.flatMap((g) => by[g].filter((r) => matchesTitle(r.t.title, needle)));
  else
    for (const key of nonEmpty) {
      const open = key !== 'closed' || fold.closedOpen; // 終了したトピックは、開くまで、いまのトピックだけ
      const expanded = fold[MORE_KEY[key]];
      const v = visibleOf(by[key], open ? GROUP_LIMIT[key] : 0, open && expanded, (r) => r.t.slug === currentSlug);
      sections.push({ key, ...v, total: by[key].length, expanded, open });
    }
  const shownRows = flat ?? sections.flatMap((s) => s.shown);
  const links = shownRows.filter((r) => !r.t.unsupported).map((r) => r.t.slug);
  // Tab の止まりは 1 つ：一覧の中に焦点があるときは、そこ・ないときは、いまのトピック（見えていなければ、先頭）
  const stop =
    focused && links.includes(focused) ? focused : currentSlug && links.includes(currentSlug) ? currentSlug : links[0];
  const labelled = nonEmpty.length > 1;

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || isImeKey(e.nativeEvent)) return;
    const anchors = [...(root.current?.querySelectorAll<HTMLAnchorElement>('a.topic-link') ?? [])];
    const input = root.current?.querySelector<HTMLInputElement>('.side-search-in');
    if (e.target === input) {
      if (e.key === 'ArrowDown' && anchors[0]) {
        e.preventDefault();
        anchors[0].focus();
      }
      return; // Home・End は、入力欄の中の移動
    }
    const i = anchors.indexOf(e.target as HTMLAnchorElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) input?.focus();
    else
      anchors[
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? anchors.length - 1
            : e.key === 'ArrowUp'
              ? i - 1
              : Math.min(i + 1, anchors.length - 1)
      ]?.focus();
  };

  const toggle = (key: SideFoldKey): void => useUi.getState().toggleFold(key);
  const renderRows = (rs: readonly Row[], showClosed: boolean) => (
    <ul className="topics">
      {rs.map((r) => (
        <TopicRow
          key={r.t.slug}
          row={r}
          current={r.t.slug === currentSlug}
          tabIndex={r.t.slug === stop ? 0 : -1}
          showClosed={showClosed}
          onFocus={() => setFocused(r.t.slug)}
        />
      ))}
    </ul>
  );

  return (
    <>
      <SectionHead foldKey="topicsFolded" label="理解の対象" count={topics.length} />
      {fold.topicsFolded ? null : (
        // biome-ignore lint/a11y/noStaticElementInteractions: ↑ ↓ で、トピックの間を動く（リストの矢印キー）。要素自体は、操作の対象ではない
        <div
          ref={root}
          className="topic-list"
          onKeyDown={onKeyDown}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); // 一覧の外へ出た
          }}
        >
          {showSearch ? (
            <div className="side-search">
              <Search aria-hidden="true" focusable="false" />
              <input
                className="side-search-in"
                type="text"
                value={query}
                placeholder="題で絞り込む"
                aria-label="トピックを題で絞り込む"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Esc：入力があれば、消すだけ（変換中の Esc は、変換の取り消し）。空なら、何もしない（ドロワーなら、閉じる）
                  if (e.key !== 'Escape' || isImeKey(e.nativeEvent) || !query) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery('');
                }}
              />
              {query ? (
                <button
                  type="button"
                  className="side-search-x"
                  aria-label="絞り込みを消す"
                  title="絞り込みを消す"
                  onClick={(e) => {
                    setQuery('');
                    e.currentTarget.closest('.side-search')?.querySelector<HTMLInputElement>('input')?.focus();
                  }}
                >
                  <X aria-hidden="true" focusable="false" />
                </button>
              ) : null}
            </div>
          ) : null}
          {filtering ? (
            <>
              <div className="side-count" role="status">
                {flat?.length ? `${topics.length} 件中 ${flat.length} 件` : '一致するトピックがありません'}
              </div>
              {flat?.length ? renderRows(flat, true) : null}
            </>
          ) : (
            sections.map((s) => (
              // biome-ignore lint/a11y/useSemanticElements: グループの名前（あなたの番・進行中・終了）を読み上げる。<fieldset> は、フォームの部品
              <div key={s.key} className={`tgrp tgrp-${s.key}`} role="group" aria-label={GROUP_LABEL[s.key]}>
                {s.key === 'closed' ? (
                  <button
                    type="button"
                    className="grp-h grp-toggle"
                    aria-expanded={s.open}
                    title={s.open ? '終了したトピックを畳む' : '終了したトピックを開く'}
                    onClick={() => toggle('closedOpen')}
                  >
                    {s.open ? (
                      <ChevronDown aria-hidden="true" focusable="false" />
                    ) : (
                      <ChevronRight aria-hidden="true" focusable="false" />
                    )}
                    <span>{GROUP_LABEL.closed}</span>
                    <span className="grp-n">{s.total}</span>
                  </button>
                ) : labelled ? (
                  <div className="grp-h">
                    <span>{GROUP_LABEL[s.key]}</span>
                    <span className="grp-n">{s.total}</span>
                  </div>
                ) : null}
                {
                  s.shown.length
                    ? renderRows(s.shown, !s.open)
                    : null /* 畳んだ終了のグループに、いまのトピックだけが見えるとき：行に「終了」の印 */
                }
                {s.open && (s.hidden > 0 || (s.expanded && s.total > GROUP_LIMIT[s.key] + 1)) ? (
                  <button
                    type="button"
                    className="more"
                    aria-expanded={s.expanded}
                    onClick={() => toggle(MORE_KEY[s.key])}
                  >
                    {s.expanded ? `先頭の ${GROUP_LIMIT[s.key]} 件だけにする` : `ほか ${s.hidden} 件を表示`}
                  </button>
                ) : null}
              </div>
            ))
          )}
        </div>
      )}
    </>
  );
}

function TopicRow({
  row: { t, turn, progress, closed },
  current,
  tabIndex,
  showClosed,
  onFocus,
}: {
  row: Row;
  current: boolean;
  tabIndex: number;
  /** 「終了」の印を、行に出す（グループの見出しが、終了を言わない絞り込み中） */
  showClosed: boolean;
  onFocus: () => void;
}) {
  return (
    <li className={current ? 'cur' : ''}>
      {t.unsupported ? (
        <span className="topic-off" title={t.title}>
          <FileText aria-hidden="true" focusable="false" />
          <span className="t">{t.title}</span>
        </span>
      ) : (
        <a
          className="topic-link"
          href={hrefOf(t.slug)}
          title={t.title}
          aria-current={current ? 'page' : undefined}
          tabIndex={tabIndex}
          onFocus={onFocus}
        >
          <FileText aria-hidden="true" focusable="false" />
          <span className="t">{t.title}</span>
        </a>
      )}
      {progress?.threads.total ? (
        <span className="chip small" title={progressTitle(progress)}>
          {progress.threads.resolved}/{progress.threads.total}
        </span>
      ) : null}
      {turn ? <TurnMark turn={turn} /> : null}
      {t.unsupported ? (
        <span className="chip warn small" title="この rikai が読めない、新しい形式です。rikai を更新してください">
          <TriangleAlert aria-hidden="true" focusable="false" />
          新しい形式
        </span>
      ) : null}
      {closed && showClosed ? (
        <span className="chip small">
          <CircleCheck aria-hidden="true" focusable="false" />
          終了
        </span>
      ) : null}
    </li>
  );
}

/** 進み具合の `title`：解決したスレッド / 全スレッド・（質問があれば）回答を送った質問 / 全質問。数だけで、理解できたかの判定ではない */
function progressTitle(p: Progress): string {
  const asks = p.asks.total ? `・回答 ${p.asks.answered}/${p.asks.total}` : '';
  return `解決 ${p.threads.resolved}/${p.threads.total}${asks}。数だけです（人が「解決」にしたスレッドの数と、回答を AI に送った質問の数。保存しただけの回答は数えません）。理解できたかの判定ではありません`;
}

/**
 * 左の一覧の、トピックごとの印（`#turn` と同じ色・意味）。**どの幅でも、アイコンだけ**（題を縮めないため。名前は `title`・`aria-label`）。
 * 例外：AI の返信待ちは、文字つき（「AI の返信待ち」。題は、先に縮む）。左の一覧を狭くしたとき（230px 未満）は、アイコンだけ（`#app.side-narrow`）
 */
function TurnMark({ turn }: { turn: Turn }) {
  if (turn.kind === 'waiting-ai')
    return (
      <span className="chip wait small" title="AI の返信待ち">
        <Hourglass aria-hidden="true" focusable="false" />
        <span className="chip-t">AI の返信待ち</span>
      </span>
    );
  const name =
    turn.kind === 'your-turn'
      ? 'あなたの番'
      : turn.kind === 'open'
        ? turnLabel(turn)
        : turn.kind === 'unsent'
          ? `${turnLabel(turn)}。「AI に送る」で送ります`
          : turn.kind === 'done'
            ? 'すべて解決'
            : '';
  if (!name) return null;
  const Icon = { 'your-turn': CircleUser, open: CircleDot, unsent: Send, done: CircleCheck }[
    turn.kind as 'your-turn' | 'open' | 'unsent' | 'done'
  ];
  const cls = { 'your-turn': 'yours', open: 'aiwait', unsent: 'draft', done: 'ok' }[
    turn.kind as 'your-turn' | 'open' | 'unsent' | 'done'
  ];
  return (
    <span className={`chip ${cls} small turn-mark`} title={name} role="img" aria-label={name}>
      <Icon aria-hidden="true" focusable="false" />
    </span>
  );
}
