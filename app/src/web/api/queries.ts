// 読み取り：トピックの一覧・トピックの状態・ページの本文。サーバーの状態は、ここ（TanStack Query）だけが持つ。
// - useTopics：サーバーからの通知（SSE：events.ts）がつながっていない間（と、取得が失敗している間）だけ、1.5 秒ごと（つながっている間は、通知で取り直す）
// - useTopic：同じ。`?since=<rev>` で送り、`{unchanged:true}` なら、前のデータ（同じ参照）を返す。失敗は query.error（status なし＝接続できない・あり＝サーバーのエラー）
// - usePage：版は変わらないので、staleTime: Infinity
import { type QueryClient, queryOptions, type UseQueryResult, useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono/client';
import { serializeBoard } from '../../shared/board';
import { serializeFlow } from '../../shared/flow';
import type { Meta, Thread } from '../../shared/types';
import { useUi } from '../store/ui';
import { api, read } from './client';
import { POLL_MS } from './queryClient';

type TopicsResponse = InferResponseType<typeof api.api.topics.$get, 200>;
type PageResponse = InferResponseType<(typeof api.api.page)[':slug'][':page'][':v']['$get'], 200>;
type TopicResponse = InferResponseType<(typeof api.api.topic)[':slug']['$get'], 200>;

/** 一覧の 1 件：読める形式（unsupported: false）か、読めない新しい形式（unsupported: true） */
export type TopicSummary = TopicsResponse[number];
export type TopicState = Extract<TopicResponse, { meta: Meta }> & { meta: Meta; threads: Thread[] };

export const topicsKey = ['topics'] as const;
export const topicKey = (slug: string) => ['topic', slug] as const;
export const pageKey = (slug: string, page: string, version: number) => ['page', slug, page, version] as const;

async function fetchTopics(): Promise<TopicSummary[]> {
  return read<TopicsResponse>(await api.api.topics.$get());
}

async function fetchTopic(slug: string, since: number | undefined): Promise<TopicResponse> {
  const query = since === undefined ? {} : { since: String(since) };
  return read<TopicResponse>(await api.api.topic[':slug'].$get({ param: { slug }, query }));
}

/**
 * トピックを取る。force なら since を付けない（操作のあと）。
 * 変わっていなければ、前のデータ（同じ参照）を返すので、読む側は、再描画しない
 */
export async function loadTopic(client: QueryClient, slug: string, force: boolean): Promise<TopicState> {
  const prev = client.getQueryData<TopicState>(topicKey(slug));
  const d = await fetchTopic(slug, force ? undefined : prev?.rev);
  if ('unchanged' in d) {
    if (prev) return prev;
    // 前のデータがない（取り直しの間に消えた）：全部を取る
    return loadTopic(client, slug, true);
  }
  return d;
}

/** 操作のあとの取り直し（`refreshTopic`）の世代：QueryClient ごと・トピックごとに、取り始めるたびに進める */
const refreshGen = new WeakMap<QueryClient, Map<string, number>>();

/**
 * 操作のあと、すぐ、取り直す。取得の途中の Query のものは、捨てる（古い応答が、新しいデータを上書きしないように）。
 * 続けて取り直したとき（2 つの操作が、続いた）は、**あとから始めた取り直しだけ**を、キャッシュに入れる：応答の順が入れ替わって、先の（古い）応答が、あとから届いても、入れない（`rev` が後退しない）。
 * 捨てたときは、いまのキャッシュ（あとから始めた取り直しが、入れたもの。まだなければ、この応答）を返す。
 * 取得が失敗したときは、そのまま投げる（呼ぶ側が、操作の失敗にしない）。ただし、取り消した Query の取得は、失敗として記録されず、通知（SSE）がつながっていると、取得の間隔（`useInterval`）が止まったままになる。
 * そこで、Query 経由で取り直しを起こす：成功すれば、画面が追いつく。失敗すれば、Query に失敗が記録され、取得が 1.5 秒ごとに戻る（成功したら、また止まる）
 */
export async function refreshTopic(client: QueryClient, slug: string): Promise<TopicState> {
  const gens = refreshGen.get(client) ?? new Map<string, number>();
  refreshGen.set(client, gens);
  const gen = (gens.get(slug) ?? 0) + 1;
  gens.set(slug, gen);
  await client.cancelQueries({ queryKey: topicKey(slug) });
  let d: TopicState;
  try {
    d = await loadTopic(client, slug, true);
  } catch (e) {
    if (gens.get(slug) === gen) void client.refetchQueries({ queryKey: topicKey(slug) }); // あとから始めた取り直しがあれば、そちらに任せる
    throw e;
  }
  if (gens.get(slug) !== gen) return client.getQueryData<TopicState>(topicKey(slug)) ?? d;
  return client.setQueryData<TopicState>(topicKey(slug), d) ?? d; // 同じ内容なら、前の参照が返る（structural sharing）
}

/**
 * 取得の間隔：通知（SSE）がつながっていて、直前の取得が成功している間は、止める（通知で取り直す）。
 * 切れたら、1.5 秒ごとに戻る（保険）。通知による取り直しが失敗したときも、戻る（次の通知は、いつ来るか分からない。成功したら、また止まる）
 */
const useInterval = () => {
  const live = useUi((s) => s.live);
  return (q: { state: { error: Error | null } }): number | false => (live && q.state.error == null ? false : POLL_MS);
};

export function useTopics(): UseQueryResult<TopicSummary[]> {
  return useQuery({ queryKey: topicsKey, queryFn: fetchTopics, refetchInterval: useInterval() });
}

/** slug が null の間は、取らない（トピックを開いていない・読めない形式） */
export function useTopic(slug: string | null): UseQueryResult<TopicState> {
  return useQuery({
    queryKey: topicKey(slug ?? ''),
    enabled: slug !== null,
    refetchInterval: useInterval(),
    queryFn: ({ client }) => loadTopic(client, slug ?? '', false),
  });
}

/**
 * ページの、ある版のソース：Markdown のページは Markdown・完全な HTML のページ（`PageInfo.kind` が `html`）は HTML（保存が使う。枠の表示は、`/appframe/…/page`）。
 * ページの種類は、`view.pages[page].kind`（トピックの状態）が持つ。slug が null か、版が 1 未満なら、取らない
 */
/** ページの版の本文の取り方（版は変わらない） */
export const pageQuery = (slug: string, page: string, version: number) =>
  queryOptions({
    queryKey: pageKey(slug, page, version),
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async (): Promise<string> => {
      const r = await read<PageResponse>(
        await api.api.page[':slug'][':page'][':v'].$get({
          param: { slug, page, v: String(version) },
        }),
      );
      if ('flow' in r) return serializeFlow(r.flow); // フローのページ：保存した原本と同じ文字（画面の表示は、`Flow` のまま扱う）
      if ('board' in r) return serializeBoard(r.board); // ボードのページ：保存した原本と同じ文字（画面の表示は、`Board` のまま扱う）
      return 'html' in r ? r.html : r.markdown;
    },
  });

export function usePage(slug: string | null, page: string, version: number): UseQueryResult<string> {
  return useQuery({ ...pageQuery(slug ?? '', page, version), enabled: slug !== null && version >= 1 });
}
