// ストア：.rikai/<topic>/ の読み書き。変更は、すべて mutate を通す（ロック・検証してから書く）。
// プロジェクトのルートは、createStore(root) の引数で渡す（モジュールの状態を持たない）。
import fs from 'node:fs';
import path from 'node:path';
import { type Board, normBoard, serializeBoard } from '../shared/board';
import { isVideoBoard, stateChanged } from '../shared/boardMedia';
import { flowPageErrors, normFlow, serializeFlow } from '../shared/flow'; // フロー（F77）の検査と、保存する文字
import { FRESH_MAX, type Fresh, freshOf } from '../shared/fresh'; // 新着の判定に使う ID（F46）
import { PAGE_HTML_MAX } from '../shared/htmlpage-bridge'; // HTML のページの、1 版の大きさの上限（UTF-8 のバイト数）
import { type Progress, progressOf } from '../shared/progress'; // 画面と同じ数え方（理解の進み具合）
import { type Meta, PAGE_ID, type PageInfo, type PageKind, type Thread, type ThreadsFile } from '../shared/types';
import { deriveBoard } from './boardImages'; // ボード（F78）の検査と、保存する文字
import { HttpError, hasLink, now, readJSON, sleepSync, writeJSON } from './util';
import { trackWrites, type Written } from './written';

export function checkSlug(s: unknown, what = 'トピック名'): string {
  if (!PAGE_ID.test(String(s || '')))
    throw new HttpError(400, `${what}は英小文字・数字・ハイフンで48字以内にしてください: ${s}`);
  return s as string;
}

// データ（meta.json）の形の版。形を変えるときは、ここを上げて、古い形を読み替える処理を足す（docs/development.md）。
// 版のない古い形は、版 1 として読む。このコードより新しい版は、読み書きを断る（新しい形を、古いコードが壊さないように）。
// 版 2：完全な HTML のページ（`pages[].kind: 'html'`・`pages/<page>/vN.html`）。**HTML のページのあるトピックだけ**が、版 2 で保存される（`schemaFor`）：Markdown のページだけのトピックは、版 1 のまま（1 バイトも変わらない）。
// 古い rikai（版 1 まで）は、版 2 のトピックを、409 で断る（読めない形を、黙って壊さない）。
// 版 3：フローのページ（`pages[].kind: 'flow'`・`pages/<page>/vN.flow.json`：F77）。**フローのページのあるトピックだけ**が、版 3 で保存される：HTML・Markdown のページだけのトピックは、版 2・1 のまま（1 バイトも変わらない）。
// 古い rikai（版 2 まで）は、版 3 のトピックを、409 で断る（`kind` を知らず `vN.md` を探して、分かりにくい失敗になるのを避ける）。
// 版 4：ボードのページ（`pages[].kind: 'board'`・`pages/<page>/vN.board.json`：F78）。**ボードのページのあるトピックだけ**が、版 4 で保存される：フロー・HTML・Markdown のページだけのトピックは、版 3・2・1 のまま（1 バイトも変わらない）。
// 古い rikai（版 3 まで）は、版 4 のトピックを、409 で断る（`kind` を知らず `vN.md` を探して、分かりにくい失敗になるのを避ける）。**`Anchor.board`（省略できる項目）のためではなく、新しい種類・新しい拡張子のために上げる**。
// 版 5：動画ボード（`isVideoBoard`：F82〜）。古い `readBoard` は `video`・`takes` を読めないので、**動画ボードを書いたトピックだけ**が、版 5 で保存される（`markVideoSchema`）。
const VIDEO_SCHEMA = 5;
export const SCHEMA = VIDEO_SCHEMA;
/** 動画ボードを書くトピック（`apply`・`new`）の版を、5 にする（`schemaFor` は下げないので、以降も 5） */
export function markVideoSchema(meta: Pick<Meta, 'schema'>, board: Board): void {
  if (isVideoBoard(board)) meta.schema = VIDEO_SCHEMA;
}
/** 保存するデータの版：いまの版（読めた版）と、内容が必要とする版（ボードのページがあれば 4・フローのページがあれば 3・HTML のページがあれば 2・なければ 1）の、大きい方。下げない */
export const schemaFor = (m: Pick<Meta, 'schema' | 'pages'>): number => {
  const kinds = new Set(Object.values(m.pages ?? {}).map((p) => p.kind));
  const needed = kinds.has('board') ? 4 : kinds.has('flow') ? 3 : kinds.has('html') ? 2 : 1;
  return Math.max(Number.isInteger(m.schema) ? (m.schema as number) : 1, needed);
};
/** 版だけを見る。読めない形のメタ（版が文字列など）も渡される */
export interface SchemaHolder {
  schema?: unknown;
}
export const schemaOf = (m: SchemaHolder): unknown => (m.schema === undefined ? 1 : m.schema);
export const isSupported = (m: SchemaHolder): boolean => {
  const v = schemaOf(m);
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= SCHEMA;
};

/** すべての（読める）トピックが閉じているか。読めない形のトピックは、閉じられないので、数えない（数えると、サーバーが終わらない）。`end` と、サーバーの終わりの待ちが、同じ数え方 */
export const allTopicsClosed = (store: Pick<Store, 'listTopics'>): boolean =>
  store
    .listTopics()
    .filter(isSupported)
    .every((t) => t.closed);

export const topicTitle = (m: { title?: unknown; slug?: unknown }): string =>
  typeof m.title === 'string' ? m.title : String(m.slug);

export interface Store {
  readonly root: string;
  readonly base: string;
  /** トピックのフォルダの場所（見せる・返すための文字。読み書きには `tfile`） */
  tdir(slug: string): string;
  /** 読み書きする `.rikai/<topic>/` の中の場所。途中か行き先がシンボリックリンクなら投げる */
  tfile(slug: string, ...parts: string[]): string;
  serverFile(): string;
  ensureBase(): void;
  /** トピックのロック（`.lock` のフォルダ）を持って `fn` を動かす。資料・コメントの変更は `mutate`（これは、`rev` を進めない書き込み〔引き渡しの印〕だけが、直接使う） */
  withLock<T>(slug: string, fn: () => T): T;
  loadMeta(slug: string): Meta;
  loadThreads(slug: string): ThreadsFile;
  saveThreads(slug: string, t: ThreadsFile): void;
  /** ページの、ある版のファイル：Markdown のページは `vN.md`・HTML のページは `vN.html`・フローのページは `vN.flow.json`・ボードのページは `vN.board.json`（`meta.pages[page].kind`） */
  pageFileOf(meta: Pick<Meta, 'slug' | 'pages'>, page: string, v: number): string;
  /** ページの、ある版のファイルの文字（ファイルがなければ null：ほかの失敗は、握り潰さずに投げる）。読んだあとの解釈（`readBoard`・`readFlow`・`indexHtml`）は、呼ぶ側 */
  readPageText(meta: Pick<Meta, 'slug' | 'pages'>, page: string, v: number): string | null;
  /** ページの情報（なければ null）。ページ名は、外から来る：`Object.prototype` の名前（`constructor` など）は、ページではない */
  pageOf(meta: Pick<Meta, 'pages'>, page: string): PageInfo | null;
  /** 「トピック→ページ→版の範囲」の検査（読む経路が共通で使う）：読める版なら `{ meta, pg }`・ページか版がなければ null（見つからないときの見せ方は、呼ぶ側が決める）。トピックがなければ、`loadMeta` が 404 を投げる */
  pageVersionOf(slug: string, page: string, v: number): { meta: Meta; pg: PageInfo } | null;
  /** 変更の入口：ロックの下で、`fn` と、`threads.json`・`meta.json` の保存が、すべて成功するか、何も書かない。`fn` が、ファイルを書くときは、`written` を通す（失敗したら、戻す） */
  mutate<T>(slug: string, fn: (meta: Meta, th: ThreadsFile, written: Written) => T): T;
  listTopics(): Meta[];
  topicState(slug: string): {
    rev: number;
    meta: Meta;
    threads: Thread[];
    unsent: number;
    frames?: ThreadsFile['frames'];
  };
  /** 新しいトピックを作る。`kind`：ルートページの種類（既定 `md`。`html` なら、`body` は HTML：`vN.html`・データの版 2。`flow` なら、`body` は Flow JSON の文字：検査して、保存する形で書く・`vN.flow.json`・データの版 3。`board` なら、`body` は Board JSON の文字：名前の規則だけを検査して〔画像は、まだなくてよい〕、保存する形で書く・`vN.board.json`・データの版 4） */
  newTopic(slug: string, title: string, source: string, body: string, kind?: PageKind): Meta;
  summaryOrNull(m: Meta, window?: number): TopicSummary | null;
  /** meta.json の更新時刻（ms。なければ 0）：一覧で、更新が新しいトピックを選ぶ */
  updatedAt(slug: string): number;
}

/** 一覧に付ける、トピックごとの要約：理解の進み具合と、新着の判定に使う ID（`fresh`。F46） */
export interface TopicSummary {
  progress: Progress;
  fresh: Fresh;
}

export function countUnsent(th: ThreadsFile): number {
  let n = 0;
  for (const t of th.threads) {
    n += t.messages.filter((m) => m.author === 'user' && !m.sent).length;
    if (t.resolveSent === false) n += 1;
  }
  // 動画ボードの、送った状態と違うシーン（テイクは 1 つ目を省いて保存するので、ボードなしで比べられる）
  for (const states of Object.values(th.frames ?? {}))
    for (const state of Object.values(states)) if (stateChanged(state)) n += 1;
  return n;
}

export const nextId = (th: ThreadsFile, prefix: string): string => `${prefix}${++th.seq}`;

/**
 * ページの種類ごとの、版のファイルの拡張子（`never` の網羅：種類を足すと、ここが型エラーになる）。
 * 種類の分岐は、ここだけではない：`app.ts` の `/api/page`・`agent.ts` の `withWhere`・`apply.ts` の `KEY_OF`／`NAME_OF`・`schemaFor`・`newTopic` の表も、型で網羅される（種類を足すと、どれも型エラーになる）。
 * 知らない種類（手で書き換えた `meta.json`）は、投げる：黙って Markdown として読まない（別の種類のファイルを、壊して読むのを避ける）
 */
export function pageExt(kind: PageKind | undefined): string {
  switch (kind ?? 'md') {
    case 'md':
      return 'md';
    case 'html':
      return 'html';
    case 'flow':
      return 'flow.json';
    case 'board':
      return 'board.json';
    default: {
      const unknown: never = kind as never;
      throw new HttpError(409, `知らないページの種類です（${JSON.stringify(unknown)}）。meta.json が壊れています`);
    }
  }
}

/** `PageInfo`・`Round.pages[]` に足す、種類の項目：Markdown は持たない（既存の保存形と同じ）・HTML・フローは、種類を持つ */
export const kindEntry = (kind: PageKind): { kind?: Exclude<PageKind, 'md'> } => (kind === 'md' ? {} : { kind });

/**
 * フロー（`flow`）のページの、新しい版の本文：Flow JSON の**文字**を検査して、保存する形にする（境界は、ここ。`new`）。
 * 誤りは、すべて集めて 400（ページの種類は `flow`・子ページ `cards[].page` は、まだ存在しない：`new` は、ページが `root` だけ）
 */
function flowBodyOf(text: string, self: string): string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new HttpError(400, `Flow JSON が不正です: ${(e as Error).message}`);
  }
  const errs: string[] = [];
  const flow = normFlow(raw, 'flow', errs);
  if (flow) errs.push(...flowPageErrors(flow, 'flow', () => false, self));
  if (!flow || errs.length) throw new HttpError(400, errs.join('\n'));
  return serializeFlow(flow);
}

/**
 * ボード（`board`）のページの、新しい版の本文：Board JSON の**文字**を検査して、保存する形にする（境界は、ここ。`new`）。
 * **画像は、`assets/`（`assetsDir`）に、すでにあるものだけ、`apply` と同じに検査して、`asset` を付ける**（`deriveBoard`：不正な画像は 400）。**まだない画像は許す**（`asset` なし：あとで置いて、`apply` で付く）。誤りは、すべて集めて 400
 */
function boardBodyOf(text: string, assetsDir: string): Board {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new HttpError(400, `Board JSON が不正です: ${(e as Error).message}`);
  }
  const errs: string[] = [];
  const board = normBoard(raw, 'board', errs);
  if (!board || errs.length) throw new HttpError(400, errs.join('\n'));
  const derived = deriveBoard(board, null, new Map(), assetsDir, 'board', errs, true);
  if (!derived || errs.length) throw new HttpError(400, errs.join('\n'));
  return derived;
}

/** HTML のページの 1 版が、上限（`PAGE_HTML_MAX`）を超えるなら、断る文言（超えなければ null）。`subject`：何が大きいか（`HTML`・`pages[0].html`） */
export const htmlTooBigMessage = (body: string, subject: string): string | null =>
  Buffer.byteLength(body, 'utf8') > PAGE_HTML_MAX
    ? `${subject} が大きすぎます（1 つの版は ${PAGE_HTML_MAX / 1024 / 1024}MB まで）`
    : null;

/** 新しいトピックのフォルダに、先に置いてあってよいのは、素材（`assets/`）・空のフォルダ・ロックだけ。ほかのもの（相対パス）を返す */
function strayIn(dir: string, at = ''): string | null {
  for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
    const rel = path.join(at, e.name);
    if (rel === '.lock' || e.name === '.DS_Store' || (rel === 'assets' && e.isDirectory())) continue;
    const stray = e.isDirectory() ? strayIn(dir, rel) : rel;
    if (stray !== null) return stray;
  }
  return null;
}

export function createStore(root: string): Store {
  const base = path.join(root, '.rikai');

  function ensureBase(): void {
    fs.mkdirSync(base, { recursive: true });
    const gi = path.join(base, '.gitignore');
    // 既定ではコミットしない。共有したいときはこのファイルを消す（リンクが置いてあれば、そのまま：先には書かない）
    if (!fs.lstatSync(gi, { throwIfNoEntry: false })) fs.writeFileSync(gi, '*\n', { flag: 'wx' });
  }

  const tdir = (slug: string): string => path.join(base, slug);
  const tfile = (slug: string, ...parts: string[]): string => {
    const file = path.join(base, slug, ...parts);
    if (hasLink(base, file))
      throw new HttpError(409, `.rikai/ の中のシンボリックリンクは辿りません: ${path.relative(base, file)}`);
    return file;
  };
  const serverFile = (): string => path.join(base, '.server.json');

  function withLock<T>(slug: string, fn: () => T): T {
    const dir = tfile(slug, '.lock');
    const start = Date.now();
    for (;;) {
      try {
        fs.mkdirSync(dir);
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        try {
          if (Date.now() - fs.statSync(dir).mtimeMs > 15000) fs.rmdirSync(dir);
        } catch {
          // 古いロックを掃けなかった（ほかの操作が先に消した・権限）：下で、待つか、8 秒で断る
        }
        if (Date.now() - start > 8000)
          throw new HttpError(503, 'ほかの操作が続いています。少し待って、もう一度試してください');
        sleepSync(30);
      }
    }
    try {
      return fn();
    } finally {
      try {
        fs.rmdirSync(dir);
      } catch {
        // 解放できない：ロックは、15 秒を過ぎれば、次の操作が掃く（それまで、次の操作は、最大 8 秒待って 503）
      }
    }
  }

  function loadMeta(slug: string): Meta {
    checkSlug(slug);
    const m = readJSON<Meta | null>(tfile(slug, 'meta.json'), null);
    if (!m) throw new HttpError(404, `トピックがありません: ${slug}`);
    if (!isSupported(m)) {
      const v = schemaOf(m);
      // 新しい形式と、壊れた値は、直し方が違う（更新しても、壊れた値は直らない）
      if (Number.isInteger(v) && (v as number) > SCHEMA) {
        throw new HttpError(
          409,
          `このトピックは、この rikai が読めない新しい形式（データの版 ${v}）です。この rikai は、版 ${SCHEMA} までです。新しい rikai に更新してください（${slug}）`,
        );
      }
      throw new HttpError(
        409,
        `このトピックの meta.json の schema の値（${JSON.stringify(m.schema)}）が不正です。ファイルが壊れています（${slug}）`,
      );
    }
    // ページ名は、版のファイルの場所になる
    if (!Object.keys(m.pages ?? {}).every((page) => PAGE_ID.test(page)))
      throw new HttpError(409, `このトピックの meta.json のページの名前が不正です。ファイルが壊れています（${slug}）`);
    // 書く場所は、ディレクトリの名前で決める（ファイルの中身は、信用しない）
    m.slug = slug;
    return m;
  }
  function saveMeta(m: Meta): void {
    m.schema = schemaFor(m);
    m.rev = (m.rev || 0) + 1;
    writeJSON(tfile(m.slug, 'meta.json'), m);
  }
  const threadsFile = (slug: string): string => tfile(slug, 'threads.json');
  const loadThreads = (slug: string): ThreadsFile => readJSON<ThreadsFile>(threadsFile(slug), { seq: 0, threads: [] });
  const saveThreads = (slug: string, t: ThreadsFile): void => writeJSON(threadsFile(slug), t);
  // ページの情報。ページ名は、URL・画面から来る：`constructor`・`__proto__` のような、Object の名前は、ページではない
  // `typeof` の検査：外から来る値は、型どおりとは限らない（配列・数値は、`hasOwn` が文字に直して、存在するページに当たってしまう）
  const pageOf = (meta: Pick<Meta, 'pages'>, page: string): PageInfo | null =>
    typeof page === 'string' && Object.hasOwn(meta.pages, page) ? (meta.pages[page] ?? null) : null;
  const pageVersionOf = (slug: string, page: string, v: number): { meta: Meta; pg: PageInfo } | null => {
    const meta = loadMeta(slug);
    const pg = pageOf(meta, page);
    return pg && v >= 1 && v <= pg.versions ? { meta, pg } : null;
  };
  // ページ名・版の番号は、round・threads.json からも来る：ページのフォルダの直下でない場所は断る
  const pageFileOf = (meta: Pick<Meta, 'slug' | 'pages'>, page: string, v: number): string => {
    const name = `v${v}.${pageExt(meta.pages[page]?.kind)}`;
    if (!PAGE_ID.test(page) || path.basename(name) !== name)
      throw new HttpError(409, `ページ名か版の番号が不正です。ファイルが壊れています（${meta.slug}）`);
    return tfile(meta.slug, 'pages', page, name);
  };
  const readPageText = (meta: Pick<Meta, 'slug' | 'pages'>, page: string, v: number): string | null => {
    try {
      return fs.readFileSync(pageFileOf(meta, page, v), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return null;
    }
  };

  // 変更はすべてここを通す。fn が投げても、保存が失敗しても、書いたもの（`fn` が `written` で書いたファイル・保存済みの threads.json）を戻す：何も書かない。
  // meta.json は、最後に置く（置けなければ、元のまま：writeJSON は、一時ファイルを rename する）
  function mutate<T>(slug: string, fn: (meta: Meta, th: ThreadsFile, written: Written) => T): T {
    loadMeta(slug); // 存在しないトピックは、ロックのフォルダを作る前に 404（作ろうとすると、内部エラーの 500 になる）
    return withLock(slug, () => {
      const meta = loadMeta(slug);
      const th = loadThreads(slug);
      const written = trackWrites();
      try {
        const res = fn(meta, th, written);
        written.saveJson(threadsFile(slug), th);
        saveMeta(meta);
        return res;
      } catch (e) {
        const failed = written.rollback();
        if (!failed.length) throw e;
        throw new Error(`${(e as Error).message}\n元に戻せなかったもの：${failed.join('、')}`);
      }
    });
  }

  function listTopics(): Meta[] {
    if (!fs.existsSync(base)) return [];
    const topics: Meta[] = [];
    for (const d of fs.readdirSync(base, { withFileTypes: true })) {
      if (!(d.isDirectory() && PAGE_ID.test(d.name))) continue;
      if (!fs.lstatSync(path.join(base, d.name, 'meta.json'), { throwIfNoEntry: false })?.isFile()) continue;
      const m = readJSON<Meta | null>(path.join(base, d.name, 'meta.json'), null);
      // 名前はディレクトリのものを使う（読めない形のメタの中身は、信用しない）
      if (m) topics.push({ ...m, slug: d.name });
    }
    return topics;
  }

  function topicState(slug: string) {
    const meta = loadMeta(slug);
    const th = loadThreads(slug);
    return {
      rev: meta.rev,
      meta,
      threads: th.threads,
      unsent: countUnsent(th),
      ...(th.frames ? { frames: th.frames } : {}),
    };
  }

  // 作成も、ロックの下：同じ名前の `new` が同時に走っても、成功は 1 つ（あとの方は、409）。トピックのフォルダは、ロックを置くために、先に作る（meta.json ができるまで、トピックではない）
  function newTopic(slug: string, title: string, source: string, body: string, kind: PageKind = 'md'): Meta {
    checkSlug(slug);
    const what = { md: 'Markdown', html: 'HTML', flow: 'Flow JSON', board: 'Board JSON' }[kind];
    if (!String(body || '').trim()) throw new HttpError(400, `資料(${what})が空です。標準入力で渡してください`);
    const tooBig = kind === 'html' ? htmlTooBigMessage(body, 'HTML') : null;
    if (tooBig) throw new HttpError(400, tooBig);
    // フロー・ボードは、検査して、保存する形にする（すべて成功するまで、何も書かない：検査は、フォルダを作る前）
    const board = kind === 'board' ? boardBodyOf(body, tfile(slug, 'assets')) : null;
    const text = kind === 'flow' ? flowBodyOf(body, 'root') : board ? serializeBoard(board) : body;
    ensureBase();
    fs.mkdirSync(tfile(slug), { recursive: true });
    return withLock(slug, () => {
      if (fs.existsSync(path.join(tdir(slug), 'meta.json'))) {
        throw new HttpError(409, `トピックは既にあります: ${slug}。版を進めるには apply の revisions を使ってください`);
      }
      const stray = strayIn(tdir(slug));
      if (stray !== null)
        throw new HttpError(
          409,
          `トピックのフォルダに、ほかのファイルがあります: .rikai/${slug}/${stray}（消すか、別の名前にしてください）`,
        );
      for (const d of ['pages/root', 'assets', 'rounds']) fs.mkdirSync(tfile(slug, d), { recursive: true });
      const rootPage: PageInfo = {
        title: String(title || slug),
        parent: null,
        versions: 1,
        createdAt: now(),
        ...kindEntry(kind),
      };
      const meta: Meta = {
        slug,
        title: String(title || slug),
        source: String(source || ''),
        createdAt: now(),
        rev: 0,
        round: 0,
        closed: false,
        pending: [],
        pages: { root: rootPage },
      };
      if (board) markVideoSchema(meta, board);
      fs.writeFileSync(pageFileOf(meta, 'root', 1), text, { flag: 'wx' });
      saveMeta(meta);
      saveThreads(slug, { seq: 0, threads: [] });
      return meta;
    });
  }

  // 一覧に付ける要約（理解の進み具合・新着の ID）。threads.json が壊れたトピックがあっても、一覧全体を 500 にしない（そのトピックは、要約なし）。
  // 警告は、トピックごとに 1 回だけ。壊れたファイルの中身が、エラーの文に入ることがあるので、種類（name）だけを出す。
  // **一覧の取得のたびに、全トピックの threads.json を読み直さない**：トピックごとに、`rev`・threads.json の更新時刻・大きさが同じなら、前の結果を使う
  // （進み具合と新着の ID は、同じ 1 回の走査で作る。手で書き換えたファイルは、更新時刻・大きさで気づく）
  const warnedThreads = new Set<string>();
  const summaries = new Map<string, { key: string; value: TopicSummary | null }>();
  function summaryOrNull(m: Meta, window = FRESH_MAX): TopicSummary | null {
    const file = path.join(tdir(m.slug), 'threads.json');
    let key = `${m.rev}:${window}:none`;
    try {
      const st = fs.statSync(file);
      key = `${m.rev}:${window}:${st.mtimeMs}:${st.size}`;
    } catch {
      // ファイルがない：新しいトピック（読むと、空）。ENOENT 以外（権限など）も、同じ扱い：鍵は `none`。続く `loadThreads` が読めなければ、下の catch が拾う（要約なし）
    }
    const hit = summaries.get(m.slug);
    if (hit && hit.key === key) return hit.value;
    let value: TopicSummary | null = null;
    try {
      const threads = loadThreads(m.slug).threads;
      value = { progress: progressOf(threads), fresh: { ...freshOf(threads, m.pages, window), window } };
    } catch (e) {
      if (!warnedThreads.has(m.slug)) {
        warnedThreads.add(m.slug);
        console.error(`threads.json を読めません（${m.slug}: ${(e as Error).name}）`);
      }
    }
    summaries.set(m.slug, { key, value });
    return value;
  }

  function updatedAt(slug: string): number {
    try {
      return fs.statSync(path.join(tdir(slug), 'meta.json')).mtimeMs;
    } catch {
      return 0; // 更新時刻 0：ファイルがない（ENOENT）ときも、権限などで読めないときも、同じ（投げない）。新着の対象にするトピックを、更新の新しい順に選ぶときの値で、0 は、いちばん古い扱い
    }
  }

  return {
    root,
    base,
    tdir,
    tfile,
    serverFile,
    ensureBase,
    withLock,
    loadMeta,
    loadThreads,
    saveThreads,
    pageFileOf,
    readPageText,
    pageOf,
    pageVersionOf,
    mutate,
    listTopics,
    topicState,
    newTopic,
    summaryOrNull,
    updatedAt,
  };
}
