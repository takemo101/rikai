// ローカルの HTTP アプリ（Hono）：画面の配信・読み取りの API・画面からの操作（actions）。
// 合言葉（token）・Host・Origin を確かめる。ストア・合言葉・ポート・操作は、createApp の引数で渡す（モジュールの状態を持たない）。
// 待ち受け（127.0.0.1・ポート）は serve.ts。ここは、要求を受けて応答を返すだけなので、`app.request()` で、ポートを開かずに試せる。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { zValidator } from '@hono/zod-validator';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { createFactory } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import type { ZodType, z } from 'zod';
import {
  type AgentChangedEvent,
  apiBodies,
  type EndBody,
  type ProgressBody,
  type ProgressClearBody,
  topicQuery,
} from '../shared/api';
import { readBoard } from '../shared/board';
import { readFlow } from '../shared/flow';
import { FRESH_TOPICS_MAX, freshWindow } from '../shared/fresh';
import { APP_CSP, PRINT_CSP } from '../shared/htmlapp-csp';
import { PAGE_HTML_MAX } from '../shared/htmlpage-bridge';
import { IMG_MAX_BYTES } from '../shared/image';
import { PRINT_FRAME_PATH } from '../shared/print-frame';
import { normProgress } from '../shared/progressMsg';
import type { AgentRunner } from './acp/runner';
import { agentMcp } from './acp/tools';
import type { Actions } from './actions';
import { agentRoutes } from './agentRoutes';
import { createAppFrames } from './appframe';
import { frameDocument, parseDeck, parseMode } from './appframe-bridge';
import { PRINT_FRAME_DOC } from './appframe-print';
import { APP_MAX } from './htmlapp';
import { handleMcp } from './mcpRpc';
import { createProgressBoard, PROGRESS_TTL_MS } from './progressBoard';
import { parseRange } from './range';
import { checkSlug, isSupported, type Store, topicTitle } from './store';
import { HttpError, hasLink } from './util';
import { type ChangeFeed, createChangeFeed } from './watch';

export interface AppOptions {
  store: Store;
  /** 合言葉。画面を開く URL の `?t=` か、Cookie・`x-rikai-token` で、受ける */
  token: string;
  /** 待ち受けているポート。Host・Origin の検査と、Cookie の名前に使う */
  port: number;
  /** 画面（Vite のビルド：index.html・favicon.svg・assets/）の置き場。この下の、`/assets/*` と `/favicon.svg` だけを配る */
  publicDir: string;
  actions: Actions;
  /** 変更の通知（`GET /api/events`）。省略すると、このアプリが作る（`serve.ts` は、自分で作って渡す。テストが、`fs.watch` の差し替えなどをするため。閉じる関数はない：購読は、切断で解け、終了は、プロセスの終了） */
  feed?: ChangeFeed;
  /** `GET /api/events` の、同時接続の上限（既定 20）。超えたら 503 */
  maxEvents?: number;
  /** `GET /api/events` の、`: ping`（コメント行。途中の機器に切られない・切れたことに気づく）を送る間隔（ミリ秒。既定 15 秒） */
  pingMs?: number;
  /** AI の進捗メッセージ（`POST /api/progress`）が消えるまでの時間（ミリ秒。既定 5 分）。試験が、短くする */
  progressTtlMs?: number;
  /** 画面のエージェント。省くと `/api/agent…`・`/mcp` は 404 */
  agent?: {
    runner: AgentRunner;
    /** エージェントが `/mcp` に入る合言葉（画面の合言葉とは別。いまの仕事の操作だけ） */
    token: string;
    /** 手順（SKILL.md・references/）の置き場 */
    skillDir: string;
    version: string;
  };
}

export const MAX_EVENTS = 20;
export const PING_MS = 15_000;

const MAX_BODY = 2 * 1024 * 1024;
const MAX_MCP_BODY = 8 * 1024 * 1024; // HTML の版（2MB）を、数ページ分まとめて書ける大きさ
const MAX_PROGRESS_BODY = 8 * 1024; // 60 字の 1 行と、JSON の枠（コードポイントで 60 字でも、UTF-8 で 240 バイトほど）
const MAX_ATTACH_BODY = Math.ceil(IMG_MAX_BYTES / 3) * 4 + 4096; // 画像（base64 で 4/3 倍）と、JSON の枠

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2', // 数式（KaTeX）のフォント
};

// `/asset/` の動画・音声（F82）：この拡張子だけ、`Range` に応える（`serveMedia`）
const MEDIA_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
};

// 画面が配る、public/ の中のもの：`/favicon.svg` と、Vite の出力の `/assets/*`（ファイル名にハッシュは付けない。どの応答も `no-store`）（それ以外は、配らない。index.html は、別の経路）
const FAVICON_PATH = '/favicon.svg';
const ASSETS_PREFIX = '/assets/';

// 画面の CSP。枠（html-app）は、この画面のサーバーの `/appframe/` のものだけ、入れられる（同じオリジンの、ほかの URL〔/api・/asset など〕は、入れられない）。host は、検査済み（127.0.0.1:PORT か localhost:PORT）
const indexCsp = (host: string): string =>
  `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src http://${host}/appframe/; object-src 'none'; base-uri 'none'; form-action 'none'`;

// ---- 応答（`textResponse`・`jsonResponse`・`serveFile`）。どの応答も、Cache-Control: no-store・nosniff を付ける ----
const BASE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } as const;
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', ...BASE_HEADERS } as const;

const textResponse = (status: number, body: string, headers: Record<string, string> = {}): Response =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...BASE_HEADERS, ...headers } });
const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
const notFoundText = (): Response => textResponse(404, 'not found');
// 合言葉のない（古い）URL で、画面を開いたとき（サーバーを起動し直すと、合言葉は変わる）。ただの文字なので、何が起きたか・次にすることを、順に言う（合言葉の値は、出さない）
const INDEX_DENIED_TEXT = [
  'rikai の画面を開けません。',
  'この URL の合言葉が、古いか、ありません。rikai のサーバーを起動し直すと、合言葉は変わります。',
  '`rikai open <トピック名>` を実行して（Claude Code には「rikai を開き直して」と頼めます）、出力された新しい URL を開いてください。',
].join('\n');

function serveFile(file: string, extra: Record<string, string> = {}): Response {
  let st: fs.Stats;
  try {
    st = fs.statSync(file);
  } catch {
    return notFoundText(); // ファイルがない（ENOENT）ときも、権限などで読めないときも、同じ 404（理由は、応答に出さない）
  }
  if (!st.isFile()) return notFoundText();
  const body = Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(st.size),
      ...BASE_HEADERS,
      ...extra,
    },
  });
}

/** 動画・音声を、`Range`（単一の範囲）つきで配る。シンボリックリンクは辿らない。中断すると、本文のストリームの取り消しで、ファイルが閉じる */
function serveMedia(file: string, type: string, range: string | undefined, extra: Record<string, string>): Response {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(file);
  } catch {
    return notFoundText();
  }
  if (!st.isFile()) return notFoundText();
  const r = parseRange(range, st.size);
  if (r.status === 416)
    return textResponse(416, 'range not satisfiable', { 'Content-Range': `bytes */${st.size}`, ...extra });
  const part = r.status === 206 ? { start: r.start, end: r.end } : undefined;
  const body = Readable.toWeb(fs.createReadStream(file, part)) as unknown as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: r.status,
    headers: {
      'Content-Type': type,
      'Content-Length': String(part ? part.end - part.start + 1 : st.size),
      ...(part ? { 'Content-Range': `bytes ${part.start}-${part.end}/${st.size}` } : {}),
      'Accept-Ranges': 'bytes',
      ...BASE_HEADERS,
      ...extra,
    },
  });
}

function parseCookies(header: string | undefined): Map<string, string> {
  const o = new Map<string, string>();
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) o.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return o;
}

// URL のパスの部分の、%XX の符号を戻す。壊れた符号は、その名前のものがない、と同じ（404）
function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw new HttpError(404, 'not found');
  }
}

// 本文の読み込み：上限を、読みながら数える（Content-Length を信用しない）。超えたら 413。空の本文は `{}`。
// zValidator('json') は、JSON の Content-Type の要求しか読まない（本文の Content-Type は見ない）ので、読んだ文字列を、
// Content-Type を足した要求に載せ直す。JSON が不正なら、zValidator が 400 の例外にする（onError で、400 'JSON が不正です' にそろえる）
function jsonBody(max: number): MiddlewareHandler {
  return async (c, next) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = c.req.raw.body?.getReader();
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > max) {
          void reader.cancel();
          throw new HttpError(413, '大きすぎます');
        }
        chunks.push(value);
      }
    }
    // 先頭の BOM は、JSON ではない（JSON.parse が落として 400）。載せ直すと、Request の本文の読み取りが BOM を落とすので、ここで断る
    const text = Buffer.concat(chunks).toString('utf8');
    if (text.startsWith('\uFEFF')) throw new HttpError(400, 'JSON が不正です');
    const headers = new Headers(c.req.raw.headers);
    headers.set('Content-Type', 'application/json');
    headers.delete('Content-Length');
    headers.delete('Transfer-Encoding');
    c.req.raw = new Request(c.req.raw.url, { method: c.req.raw.method, headers, body: text || '{}' });
    await next();
  };
}

/** 操作を実行する。トピック名の検査（checkSlug）が先。形（Zod）は、型のためで、意味の検査は、操作が行う。本文が、オブジェクトでない（null など）ときも、トピック名がない誤りとして、400 にする */
function run<B extends { topic: string }, R extends object>(fn: (b: B) => R, b: B | null): R {
  checkSlug(b?.topic);
  return fn(b as B); // トピック名の検査を通った：オブジェクト
}

/**
 * **契約：Zod の形の検査は、失敗しても、本文を捨てない**。`zValidator('json', 形, lenient(操作))` の第 3 引数で、形に合わない本文
 * （`r.success === false`）も、**受け取ったままの値を、同じ道（run：checkSlug → 操作の検査）へ流す**。400 にしない：文言・状態コードは、操作（`norm*`・`checkSlug`）が決める。
 * Zod の形は、`hc`（型付きの RPC）の型のためだけ（`shared/api.ts`）。形が合うとき（`success`）は、何もしない（下の経路が、検査済みの値で、同じ道を通る）
 */
const lenient =
  <B extends { topic: string }, R extends object>(fn: (b: B) => R) =>
  (r: { success: boolean; data: unknown }): Response | undefined =>
    r.success ? undefined : jsonResponse(200, { ok: true, ...run(fn, r.data as B | null) });

const factory = createFactory();

/** 成功の本文の型：`{ ok: true, ...操作の返り値 }`（`Record<string, never>` の索引は、落とす：空の返り値は、`{ ok: true }`）。`hc<AppType>` の出力の型 */
type OkBody<R extends object> = {
  [K in keyof ({ ok: true } & R) as string extends K ? never : K]: ({ ok: true } & R)[K];
};

/**
 * 操作の POST の定型（`.post(パス, ...action(形, 操作, 上限))`）：本文の上限（`jsonBody`：既定は `MAX_BODY`。`attach`・`progress` は別）→ JSON の形（Zod：型のため。`lenient`）→ トピック名・操作（`run`）。
 * 返す 3 つ組は、`hc<AppType>` の型（入力・出力）を保つため、`createHandlers` で作る。
 */
const action = <S extends ZodType<{ topic: string }>, R extends object>(
  schema: S,
  fn: (b: z.output<S>) => R,
  max: number = MAX_BODY,
) =>
  factory.createHandlers(jsonBody(max), zValidator('json', schema, lenient(fn)), (c) =>
    c.json({ ok: true as const, ...run(fn, c.req.valid('json')) } as OkBody<R>, 200, JSON_HEADERS),
  );

export function createApp(opts: AppOptions) {
  const { store, token, port, actions } = opts;
  const feed = opts.feed ?? createChangeFeed(store);
  const maxEvents = opts.maxEvents ?? MAX_EVENTS;
  const pingMs = opts.pingMs ?? PING_MS;
  const progressTtlMs = opts.progressTtlMs ?? PROGRESS_TTL_MS;
  // AI の進捗メッセージ：メモリだけ（保存しない）。出入りは、一覧の変化として、通知する（画面は、一覧の `aiNote` で出す）
  const progress = createProgressBoard(() => feed.publish({ topics: true }), progressTtlMs);
  const publicDir = path.resolve(opts.publicDir);
  const frames = createAppFrames(store);
  const runner = opts.agent?.runner ?? null;
  const mcp = opts.agent
    ? agentMcp(opts.agent.version, { store, skillDir: opts.agent.skillDir, host: opts.agent.runner })
    : null;
  const mcpBearer = Buffer.from(`Bearer ${opts.agent?.token ?? ''}`);
  const tokenBuf = Buffer.from(token);

  // 合言葉の Cookie の名前に、ポートを入れる。ブラウザの Cookie は、ポートで分かれない（127.0.0.1 で共有）ので、
  // 名前が固定だと、別のプロジェクトの rikai サーバーを開いたとき、先に開いていた画面の Cookie が上書きされて 403 になる
  const cookieName = `rikai_t_${port}`;
  // 合言葉の、定数時間の比較（長さが違えば、比べずに、不一致）
  const sameBytes = (given: unknown, want: Buffer): boolean => {
    const g = Buffer.from(String(given || ''));
    return g.length === want.length && crypto.timingSafeEqual(g, want);
  };
  const tokenOk = (given: unknown): boolean => sameBytes(given, tokenBuf);
  const hostOf = (c: Context): string => (c.req.header('host') ?? '').trim();
  const hostOk = (host: string): boolean => host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  function hostOriginDeny(c: Context): string | null {
    if (!hostOk(hostOf(c))) return 'ホスト名が違います';
    const origin = c.req.header('origin');
    if (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`)
      return '別のページからは操作できません';
    return null;
  }
  function denyReason(c: Context): string | null {
    const deny = hostOriginDeny(c);
    if (deny) return deny;
    const given = c.req.header('x-rikai-token') || parseCookies(c.req.header('cookie')).get(cookieName) || '';
    if (!tokenOk(given)) return '合言葉が違います';
    return null;
  }

  // 終了したトピックは、AI の進捗メッセージも、消す
  const endTopic = (b: EndBody) => {
    const r = actions.end(b);
    progress.clear(b.topic);
    runner?.ended(b.topic);
    return r;
  };
  // 進捗メッセージを置く（トピック名の検査〔`run`〕のあと）：本文の検査は、ここ（境界）で 1 度。書き込みではないので、`mutate` は通らない。読めないトピック・終了したトピックには、置かない
  const setProgress = (b: ProgressBody) => {
    const t = normProgress(b.text);
    if (!t.ok) throw new HttpError(400, t.error);
    if (store.loadMeta(b.topic).closed) throw new HttpError(409, '終了したトピックです');
    progress.set(b.topic, t.text);
    return { topic: b.topic, text: t.text, ttlSec: Math.round(progressTtlMs / 1000) };
  };
  const clearProgress = (b: ProgressClearBody) => {
    progress.clear(b.topic);
    return { topic: b.topic };
  };

  // 読み取りの API と、画面からの操作（POST）。パスは、/api の下（hc の型は、ここから）
  const api = new Hono()
    .get('/ping', (c) => c.json({ ok: true as const, root: store.root }, 200, JSON_HEADERS))
    .get('/topics', (c) => {
      // fresh（新着の判定に使う ID。F46）：通知の対象（閉じていない・読める形式）の**すべてに**付ける。窓（各項目の上限）は、対象の数で割った大きさ（`fresh.window`。画面が、窓の変化を見分ける）。
      // 対象が `FRESH_TOPICS_MAX` を超えるときだけ、予算を超える：更新が新しいトピックから順に、その数だけ付ける
      const metas = store.listTopics();
      const targets = metas.filter((m) => isSupported(m) && !m.closed);
      const window = freshWindow(targets.length);
      const withFresh = new Set(
        (targets.length > FRESH_TOPICS_MAX
          ? [...targets].sort((x, y) => store.updatedAt(y.slug) - store.updatedAt(x.slug)).slice(0, FRESH_TOPICS_MAX)
          : targets
        ).map((m) => m.slug),
      );
      return c.json(
        metas.map((m) => {
          if (!isSupported(m)) return { slug: m.slug, title: topicTitle(m), unsupported: true as const };
          const sum = store.summaryOrNull(m, window);
          const fresh = sum && withFresh.has(m.slug) ? sum.fresh : undefined;
          const aiNote = progress.get(m.slug);
          return {
            slug: m.slug,
            title: m.title,
            closed: !!m.closed,
            pending: (m.pending || []).length,
            rev: m.rev,
            progress: sum?.progress ?? null,
            ...(fresh ? { fresh } : {}),
            ...(aiNote ? { aiNote } : {}),
            unsupported: false as const,
          };
        }),
        200,
        JSON_HEADERS,
      );
    })
    // since：画面が、前に受け取った rev。同じなら、`{ unchanged: true }` だけを返す（型のための Zod。読み取りは、下で行う）
    .get(
      '/topic/:slug',
      zValidator('query', topicQuery, () => undefined),
      (c) => {
        const slug = decode(c.req.path.slice('/api/topic/'.length));
        const since = Number(new URL(c.req.url).searchParams.get('since'));
        const meta = store.loadMeta(slug);
        if (since && since === meta.rev) return c.json({ unchanged: true as const, rev: meta.rev }, 200, JSON_HEADERS);
        return c.json(store.topicState(slug), 200, JSON_HEADERS);
      },
    )
    // 変更の通知（SSE）：「変わった」という通知だけを送る（データは送らない。画面は、既存の取得をすぐ実行する）。
    // `ready`：つながった直後（再接続のあとも。画面が全体を取り直す合図）・`changed`：`{topics:true}` か `{slug,rev}`（shared/api.ts の ChangedEvent）・`: ping`：15 秒ごと。
    // 認証は、/api/ の入口の検査（Host・Origin・合言葉）が済んでいる。切断・終了で、購読とタイマーを解く
    .get('/events', (c) => {
      if (feed.size >= maxEvents) return jsonResponse(503, { ok: false, error: '接続が多すぎます' });
      const res = streamSSE(c, async (stream) => {
        const end = Promise.withResolvers<void>();
        // 書き込みの失敗（切断）は、Hono の StreamingApi が握りつぶす。後始末は、下の onAbort（切断）で行う
        const send = (event: string, data: unknown): void => {
          void stream.writeSSE({ event, data: JSON.stringify(data) });
        };
        // 購読を、`ready` より先に始める（このあとの変化を、取りこぼさない）。ここは、上の上限の確認と、同じ回の中
        const unsubscribe = feed.subscribe((e) => send('changed', e));
        const unwatch = runner?.onChange(() => send('changed', { agent: true } satisfies AgentChangedEvent));
        const ping = setInterval(() => {
          void stream.write(': ping\n\n');
        }, pingMs);
        stream.onAbort(end.resolve);
        try {
          send('ready', {});
          await end.promise;
        } finally {
          clearInterval(ping);
          unsubscribe();
          unwatch?.();
        }
      });
      res.headers.set('Cache-Control', 'no-store'); // streamSSE は no-cache にする。ほかの応答と同じ
      res.headers.set('X-Content-Type-Options', 'nosniff');
      return res;
    })
    .get('/page/:slug/:page/:v', (c) => {
      const parts = c.req.path.slice('/api/page/'.length).split('/');
      if (parts.length !== 3 || !/^\d+$/.test(parts[2] as string)) throw new HttpError(404, 'not found'); // 版は、数字だけ
      const [slug, page, v] = [decode(parts[0] as string), decode(parts[1] as string), Number(parts[2])];
      const found = store.pageVersionOf(slug, page, v);
      if (!found) throw new HttpError(404, 'ページがありません');
      const { meta, pg } = found;
      const text = fs.readFileSync(store.pageFileOf(meta, page, v), 'utf8');
      // Markdown のページは、従来のまま（`{ markdown }`）。完全な HTML のページは、`{ kind: 'html', html }`（保存・ソースの差分が使う。枠の表示は、`/appframe/…/page`）。
      // フローのページは、`{ kind: 'flow', flow }`（保存した文字を、`readFlow` で読み直した検査済みの形。座標は持たない：画面が配置する）。ボードのページは、`{ kind: 'board', board }`（同じ：`readBoard`）。**種類の分岐は、網羅（`never`）**：種類を足すと、ここが型エラーになる
      const kind = pg.kind ?? 'md';
      switch (kind) {
        case 'md':
          return c.json({ markdown: text }, 200, JSON_HEADERS);
        case 'html':
          return c.json({ kind: 'html' as const, html: text }, 200, JSON_HEADERS);
        case 'flow': {
          const flow = readFlow(text);
          if (!flow) throw new HttpError(500, 'フローの版のファイルを読めません（壊れています）');
          return c.json({ kind: 'flow' as const, flow }, 200, JSON_HEADERS);
        }
        case 'board': {
          const board = readBoard(text);
          if (!board) throw new HttpError(500, 'ボードの版のファイルを読めません（壊れています）');
          return c.json({ kind: 'board' as const, board }, 200, JSON_HEADERS);
        }
        default: {
          const unknown: never = kind;
          throw new HttpError(500, `知らないページの種類です: ${String(unknown)}`);
        }
      }
    })
    // 操作（POST）：定型は `action`
    .post('/attach', ...action(apiBodies.attach, actions.attach, MAX_ATTACH_BODY))
    .post('/comment', ...action(apiBodies.comment, actions.comment))
    .post('/reply', ...action(apiBodies.reply, actions.reply))
    .post('/answer', ...action(apiBodies.answer, actions.answer))
    .post('/edit', ...action(apiBodies.edit, actions.edit))
    .post('/delete', ...action(apiBodies.delete, actions.delete))
    .post('/restore', ...action(apiBodies.restore, actions.restore))
    .post('/reanchor', ...action(apiBodies.reanchor, actions.reanchor))
    .post('/unreanchor', ...action(apiBodies.unreanchor, actions.unreanchor))
    .post('/resolve', ...action(apiBodies.resolve, actions.resolve))
    .post('/submit', ...action(apiBodies.submit, actions.submit))
    .post('/marks', ...action(apiBodies.marks, actions.marks))
    .post('/frameState', ...action(apiBodies.frameState, actions.frameState))
    .post('/end', ...action(apiBodies.end, endTopic))
    // AI の進捗メッセージ（`rikai progress`・`rikai apply` が呼ぶ。画面からは呼ばない）
    .post('/progress', ...action(apiBodies.progress, setProgress, MAX_PROGRESS_BODY))
    .post('/progress/clear', ...action(apiBodies.progressClear, clearProgress, MAX_PROGRESS_BODY))
    .route('/', agentRoutes(runner, jsonBody(MAX_BODY)));

  const indexPage = (c: Context): Response => {
    const host = hostOf(c);
    if (!hostOk(host)) return textResponse(403, 'forbidden');
    const t = new URL(c.req.url).searchParams.get('t');
    if (t && tokenOk(t)) {
      return textResponse(302, '', {
        Location: '/',
        'Set-Cookie': `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/`,
      });
    }
    if (!tokenOk(parseCookies(c.req.header('cookie')).get(cookieName))) return textResponse(403, INDEX_DENIED_TEXT);
    return serveFile(path.join(publicDir, 'index.html'), { 'Content-Security-Policy': indexCsp(host) });
  };

  const staticFile = (c: Context): Response => {
    const p = c.req.path;
    if (p === FAVICON_PATH) return serveFile(path.join(publicDir, 'favicon.svg'));
    if (!p.startsWith(ASSETS_PREFIX)) return notFoundText();
    const dir = path.join(publicDir, 'assets');
    const file = path.resolve(dir, p.slice(ASSETS_PREFIX.length));
    if (file !== dir && !file.startsWith(dir + path.sep)) return textResponse(403, 'forbidden'); // `/assets/` 自体は、パスの外ではない（ディレクトリなので、配らない：404）
    return serveFile(file);
  };

  const app = new Hono({
    // パスは、符号を戻さない、そのままの形で照合する（`%2F` などが、パスの区切りや、別の名前に化けない）。
    // 認証（下の use）も、この同じパスで決める（照合と認証で、パスの見え方が、ずれない）
    getPath: (req) => new URL(req.url).pathname,
  });

  app.onError((e) => {
    if (e instanceof HttpError) return jsonResponse(e.status, { ok: false, error: e.message });
    // zValidator('json') が、本文の JSON を読めなかったときの例外（これ以外に、HTTPException を投げるものはない）
    if (e instanceof HTTPException && e.status === 400)
      return jsonResponse(400, { ok: false, error: 'JSON が不正です' });
    console.error(e);
    return jsonResponse(500, { ok: false, error: '内部エラー' });
  });

  // /api/ の GET・POST で、どの道にも当たらないものは JSON の 404。それ以外は、文字の 404
  app.notFound((c) => {
    const m = c.req.method;
    if (c.req.path.startsWith('/api/') && (m === 'GET' || m === 'POST'))
      return jsonResponse(404, { ok: false, error: 'not found' });
    return notFoundText();
  });

  // 入口の検査：/api/（どの方法でも）・/asset/・/appframe/（GET）は、Host・Origin・合言葉を確かめる。
  // GET・POST 以外（HEAD など）は、検査のあと、404（Hono が、HEAD を GET として扱わないように）
  app.use(async (c, next) => {
    const p = c.req.path;
    const m = c.req.method;
    // エージェントの道具の口：POST だけ。Host・Origin はここで、合言葉（エージェント用）は下の経路で確かめる
    if (p === '/mcp') {
      const deny = hostOriginDeny(c);
      if (deny) return textResponse(403, deny);
      if (m !== 'POST') return notFoundText();
      return next();
    }
    const inApi = p.startsWith('/api/');
    if (inApi || (m === 'GET' && (p.startsWith('/asset/') || p.startsWith('/appframe/')))) {
      const deny = denyReason(c);
      if (deny) {
        return inApi
          ? jsonResponse(403, { ok: false, error: `${deny}。rikai の URL から開き直してください。` })
          : textResponse(403, deny);
      }
    }
    if (m !== 'GET' && m !== 'POST') return notFoundText();
    await next();
  });

  app.post(
    '/mcp',
    async (c, next) => {
      if (!mcp) return notFoundText();
      if (!sameBytes(c.req.header('authorization'), mcpBearer)) return jsonResponse(401, { error: '認証が必要です' });
      await next();
    },
    jsonBody(MAX_MCP_BODY),
    async (c) => {
      if (!mcp) return notFoundText();
      const reply = await handleMcp(mcp, await c.req.text());
      return reply.body === undefined
        ? new Response(null, { status: reply.status, headers: BASE_HEADERS })
        : jsonResponse(reply.status, reply.body);
    },
  );

  app.get('/', indexPage);
  app.get('/index.html', indexPage);
  app.get(FAVICON_PATH, staticFile);
  app.get(`${ASSETS_PREFIX}*`, staticFile);

  // 画像・動画・音声：assets の中だけ。直接開かれても、中のスクリプトを動かさない（sandbox）
  app.get('/asset/*', (c) => {
    const m = /^\/asset\/([^/]+)\/(.+)$/.exec(c.req.path);
    if (!m) return notFoundText();
    const slug = decode(m[1] as string);
    checkSlug(slug);
    store.loadMeta(slug); // 読めない形のトピックの画像も、配らない（409）
    const dir = path.resolve(store.tdir(slug), 'assets');
    const name = decode(m[2] as string);
    const file = path.resolve(dir, name);
    if (!file.startsWith(dir + path.sep)) return textResponse(403, 'forbidden');
    if (hasLink(store.base, file)) return notFoundText();
    const headers = { 'Content-Security-Policy': 'sandbox' };
    const media = MEDIA_MIME[path.extname(name).toLowerCase()];
    if (media === undefined) return serveFile(file, headers);
    if (name !== path.basename(name)) return notFoundText(); // 動画・音声は、`assets/` の直下の 1 つの部品だけ
    return serveMedia(file, media, c.req.header('range'), headers);
  });

  const frameResponse = (doc: string, csp: string = APP_CSP): Response =>
    new Response(doc, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        ...BASE_HEADERS,
        'Referrer-Policy': 'no-referrer',
        'X-DNS-Prefetch-Control': 'off',
        'Content-Security-Policy': csp,
      },
    });
  // 「PDF で保存」（F76）の、印刷用の使い捨ての枠の文書（`/appframe/print`）：**定数**（資料・トピックを読まない）。`allow-modals` を足した CSP（`PRINT_CSP`）は、この経路だけ（ほかの枠は `APP_CSP` のまま）。
  // 書き出した HTML は、画面が `postMessage` で渡す（`shared/print-frame.ts`）。ここも、上の入口の検査（合言葉・Host・Origin）を通る
  app.get(PRINT_FRAME_PATH, () => frameResponse(PRINT_FRAME_DOC, PRINT_CSP));
  // 実行できる枠の中身：同じ版の資料から、n 番目の html-app フェンスを取り出して、隔離する CSP つきで配る（クライアントが送った中身は、使わない）。
  // 中身の前に、橋と土台のスタイルを差し込む（appframe-bridge.ts）。`?mode=light|dark` は、検査して、その外観で始める（それ以外は、無視）
  // `/appframe/<トピック>/<ページ>/<版>/page`：**完全な HTML のページ**（`kind` が `html`）の全体。サーバーが `vN.html` を読み（リクエストの中身は使わない。解析しない）、同じ橋・同じ CSP・同じ防御で配る。
  // Markdown のページの `/n`・HTML のページの `/page` は、互いに 404（種類が違うものを、別の経路で配らない）
  app.get('/appframe/*', async (c) => {
    const m = /^\/appframe\/([^/]+)\/([^/]+)\/(\d+)\/(\d+|page)$/.exec(c.req.path);
    if (!m) return notFoundText();
    let slug: string;
    let page: string;
    try {
      slug = decode(m[1] as string);
      page = decode(m[2] as string);
    } catch {
      return notFoundText();
    }
    const v = Number(m[3]);
    checkSlug(slug);
    const found = store.pageVersionOf(slug, page, v);
    if (!found) return notFoundText();
    const { meta, pg } = found;
    const mode = parseMode(c.req.queries('mode'));
    if (m[4] === 'page') {
      if (pg.kind !== 'html') return notFoundText();
      const file = store.pageFileOf(meta, page, v);
      let html: string;
      try {
        if (fs.statSync(file).size > PAGE_HTML_MAX) return textResponse(413, 'ページが大きすぎます');
        html = fs.readFileSync(file, 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return notFoundText();
        throw e;
      }
      return frameResponse(frameDocument(html, mode, { page: true, deck: parseDeck(c.req.queries('deck')) }));
    }
    if ((pg.kind ?? 'md') !== 'md') return notFoundText(); // html-app のフェンスは、Markdown のページだけ（HTML・フローのページを、Markdown として読まない）
    const apps = await frames.appsOfPage(slug, page, v);
    const frame = apps[Number(m[4])];
    if (frame === undefined) return notFoundText();
    if (frame.length > APP_MAX) return textResponse(413, '枠の中身が大きすぎます');
    return frameResponse(frameDocument(frame, mode));
  });

  return app.route('/api', api);
}

/** 画面が使う、Hono RPC（`hc<AppType>`）の型 */
export type AppType = ReturnType<typeof createApp>;
