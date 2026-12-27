// 画面から動かすエージェント：選んだエージェントを、仕事（新しい資料・round への返信・チャットの問い）があるときに起こし、終わるまで見る。
// 仕事は列に並べ、同時に動くのは 1 つ。会話（session）はトピックごとと、全体（`CHAT_PROJECT`）の 1 本。round は `handoff.ts` で画面が受け持ってから始め、
// その round が handled になれば完了。チャットは、答えが返れば完了。資料への書き込みは、道具（tools.ts）が、いまの仕事の範囲だけで行う。
// 動かすのは人が頼んだとき（新しい資料・「AI に送る」・「AI に答えてもらう」・チャット・「もう一度」）だけ。
// どれも、このサーバーで人がエージェントを選んで（確認して）から：`.rikai/.agent.json` の選びは、開いたリポジトリが置けるので、それだけでは起こさない。
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AGENT_SETTING_KINDS,
  type AgentChoice,
  type AgentHandoff,
  type AgentId,
  type AgentOption,
  type AgentSettingKind,
  type AgentView,
} from '../../shared/agent';
import type { ChatSendBody } from '../../shared/api';
import { CHAT_PROJECT, CHAT_QUOTE_MAX, CHAT_TEXT_MAX, type ChatMessage, type ChatView } from '../../shared/chat';
import { createAgent } from '../agent';
import { claimScreen, handoffState, releaseScreen } from '../handoff';
import type { Store } from '../store';
import { HttpError, now, sleep } from '../util';
import { type ActivityLog, createActivityLog, type ToolDone, type ToolSaid } from './activity';
import { readHistory, type StoredMessage, type StoredReply, updateHistory } from './chat';
import { readChoice, writeChoice } from './choice';
import { AcpClosed, type AcpConnection, AcpRemote, connectAcp } from './connection';
import { decide, outcomeOf, readRules, readToolCall, requestText, type ToolCall } from './permission';
import {
  AGENT_PROFILES,
  type AgentEnvironment,
  type AgentProfile,
  locateAgent,
  MCP_NAME,
  searchDirs,
} from './profiles';
import { type PromptJob, promptOf, SCREEN_NEXT_STEP } from './prompt';
import { canSandbox, sandboxable, sandboxed } from './sandbox';
import { type AgentSettings, readSettings } from './settings';
import type { ToolHost, ToolJob } from './tools';

export interface AgentRunnerOptions extends AgentEnvironment {
  readonly store: Store;
  readonly version: string;
  /** エージェントに渡す rikai の MCP（この画面のサーバー）の URL と合言葉 */
  readonly mcp: { readonly url: string; readonly token: string };
  /** 使わないまま、この時間が過ぎたら閉じる */
  readonly idleMs?: number;
  /** ホームの場所（ルートがここか、その上なら、使わせない） */
  readonly home?: string;
}

export interface AgentRunner extends ToolHost {
  /** topic を渡すと、そのトピックの引き渡し先（handoff）も */
  view(topic?: string): AgentView;
  /** エージェントを選ぶ（null でやめる）。選べなければ 409 */
  select(id: AgentId | null): void;
  /** 選べるモデル・考える深さを読む（エージェントを起こして会話を始める。資料の内容は送らない）。読めなければ view の error に */
  loadSettings(): Promise<void>;
  selectSetting(kind: AgentSettingKind, id: string): Promise<void>;
  /** 新しい資料を頼む */
  newDoc(request: string): void;
  /** 「AI に送る」のあと：待っている・渡し済みのターミナルがなければ、返信の仕事を列に入れる */
  submitted(slug: string): void;
  /** slug あり：そのトピックの round に答える（ターミナルより優先）。なし：失敗した仕事を、もう一度 */
  run(slug?: string): void;
  /** いまの仕事と、待っている仕事をやめる */
  stop(): void;
  /** 許可の答え。もう聞いていないものは 409 */
  answer(request: number, allow: boolean): void;
  /** topic の会話（null は全体） */
  chat(topic: string | null): ChatView;
  /** チャットで聞く（列に入れる） */
  send(body: ChatSendBody): void;
  /** この答えの仕事だけをやめる */
  stopChat(id: string): void;
  /** 新しい会話にする（直後は元に戻せる） */
  clearChat(topic: string | null): void;
  restoreChat(topic: string | null): void;
  /** トピックが終了した：そのトピックの仕事を、止めて列から外す */
  ended(slug: string): void;
  /** 仕事が動いている */
  readonly busy: boolean;
  /** view の変化（まとめて知らせる）。返り値で購読を解く */
  onChange(listener: () => void): () => void;
  close(): void;
}

const IDLE_MS = 10 * 60 * 1000;
const START_MS = 30_000;
const NOTIFY_MS = 250;
const REQUEST_MAX = 10_000;
const AUTH_REQUIRED = -32000;

interface ChatJob {
  readonly kind: 'chat';
  /** 会話の鍵（トピック名か `CHAT_PROJECT`） */
  readonly key: string;
  readonly slug: string | null;
  /** 答えを書く発言の番号 */
  readonly message: string;
  readonly text: string;
  readonly quote: string | null;
  readonly page: string | null;
}

type Job =
  | { readonly kind: 'new'; readonly request: string; slug: string | null }
  | { readonly kind: 'round'; readonly slug: string; round: number; force: boolean }
  | ChatJob;

/** その仕事が使う会話の鍵（新しい資料は、できるまで null） */
const keyOf = (job: Job): string | null => (job.kind === 'chat' ? job.key : job.slug);

interface Session {
  readonly connection: AcpConnection;
  readonly id: string;
  /** この会話の鍵（まだ決まっていなければ null） */
  key: string | null;
  /** 始めたときの応答（モード・設定項目の一覧） */
  readonly opened: unknown;
  /** まだ何も頼んでいない（決まりの文を添える） */
  fresh: boolean;
}

const get = (o: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>(
    (v, k) => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>)[k] : undefined),
    o,
  );
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

/** 動かせなかった理由（command は、直すためにターミナルで打つもの） */
class AgentProblem extends Error {
  constructor(
    message: string,
    readonly command: string | null = null,
  ) {
    super(message);
  }
}

type Chosen = Readonly<Record<AgentSettingKind, AgentOption | null>>;
const UNCHOSEN: Chosen = { model: null, effort: null };
const KIND_LABELS: Readonly<Record<AgentSettingKind, string>> = { model: 'モデル', effort: '考える深さ' };
const CANCELLED = { outcome: { outcome: 'cancelled' } };

/** root が、`/`・ホーム・ホームの親なら、使わせない理由（中の読み取りを聞かずに許すので） */
function blockedRoot(root: string, home: string): string | null {
  let realHome = home;
  try {
    realHome = fs.realpathSync.native(home);
  } catch {
    // ホームが無い：文字のまま比べる
  }
  return root === path.parse(root).root || realHome === root || realHome.startsWith(`${root}${path.sep}`)
    ? 'プロジェクトのルートがホームフォルダ（またはその上）なので、画面のエージェントは使えません。プロジェクトのフォルダで rikai を開いてください'
    : null;
}

/** `.rikai` が本物のフォルダでなければ、使わせない理由（サーバーが動いている間に替わりうるので、起こすたびに見る） */
function linkedData(base: string): string | null {
  const st = fs.lstatSync(base, { throwIfNoEntry: false });
  return st && !st.isDirectory()
    ? '.rikai が本物のフォルダではない（シンボリックリンクなど）ので、画面のエージェントは使えません'
    : null;
}

export function createAgentRunner(opts: AgentRunnerOptions): AgentRunner {
  const { store } = opts;
  const agent = createAgent(store);
  const root = fs.realpathSync.native(store.root);
  const profiles = opts.profiles ?? AGENT_PROFILES;
  const sandbox = opts.sandbox ?? canSandbox;
  const dirs = opts.dirs ?? searchDirs();
  const blockedAlways =
    blockedRoot(root, opts.home ?? os.homedir()) ??
    (sandbox && !sandboxable(root)
      ? 'プロジェクトのルートの名前に " や制御文字があり、OS の制限をかけられないので、画面のエージェントは使えません'
      : null);
  const blocked = (): string | null => blockedAlways ?? linkedData(store.base);
  const isReadable = readRules(root, sandbox);

  const saved = blocked() ? null : readChoice(store);
  let selected = saved?.agent ?? null;
  /** このサーバーで、人が `selected` を確認した（ファイルから読んだ選びは、まだ） */
  let consented = false;
  /** 人の選んだもの（null は、エージェントの設定のまま） */
  let chosen: Chosen = { model: saved?.model ?? null, effort: saved?.effort ?? null };
  /** 鍵（トピック名か `CHAT_PROJECT`）→ 会話の番号 */
  let sessions: Record<string, string> = saved?.sessions ?? {};
  /** 直前の「新しい会話」で消したもの（元に戻す） */
  let cleared: { key: string; messages: StoredMessage[]; session: string | undefined } | null = null;
  /** 選べるもの（起こすまでは分からない。閉じても、選び直すまで覚えておく） */
  let settings: AgentSettings | null = null;
  let session: Session | null = null;
  /** 起こしている途中（2 つ起こさない・止めるときに閉じる） */
  let opening: Promise<Session> | null = null;
  let connecting: AcpConnection | null = null;
  /** 閉じた回数（起こしている間に閉じたものを、使わない） */
  let closings = 0;

  let queue: Job[] = [];
  let current: Job | null = null;
  /** いまの（終わっていれば最後の）仕事 */
  let last: Job | null = null;
  /** 「もう一度」でやり直す、失敗した仕事 */
  let failed: Job | null = null;
  /** 最後の「新しい資料」でできたトピック（チャットの仕事では変えない） */
  let created: string | null = null;
  let stopping = false;
  /** 閉じた（サーバーの終わり）：履歴は、そのままにする（再起動後は interrupted） */
  let disposed = false;
  let since: string | null = null;
  let until: string | null = null;
  let log: ActivityLog = createActivityLog();
  let calls = new Map<string, ToolCall>();
  let request: (NonNullable<AgentView['request']> & { readonly settle: (allow: boolean | null) => void }) | null = null;
  let requests = 0;
  let error: AgentView['error'] = null;
  let idle: NodeJS.Timeout | undefined;

  const listeners = new Set<() => void>();
  let notify: NodeJS.Timeout | undefined;
  function changed(): void {
    if (notify || !listeners.size) return;
    notify = setTimeout(() => {
      notify = undefined;
      for (const l of [...listeners]) l();
    }, NOTIFY_MS);
    notify.unref();
  }

  const profileOf = (id: AgentId | null) => profiles.find((p) => p.id === id);
  /** 起こしてよいエージェント */
  const activeProfile = () => (consented ? profileOf(selected) : undefined);

  function disconnect(): void {
    closings++;
    clearTimeout(idle);
    request?.settle(null);
    connecting?.close();
    session?.connection.close();
    session = null;
  }

  function persist(): void {
    writeChoice(store, selected ? { agent: selected, ...chosen, sessions } : null);
  }

  // ---------- 相手からの知らせ・確認 ----------

  function noteCall(raw: unknown): ToolCall | null {
    const call = readToolCall(raw, (id) => calls.get(id));
    if (call === null) return null;
    calls.set(call.id, call);
    if (call.kind !== 'think') log.tool(call, profileOf(selected)?.isRikai(call) === true);
    changed();
    return call;
  }

  function onNotify(method: string, params: unknown): void {
    if (method !== 'session/update' || !current || get(params, 'sessionId') !== session?.id) return;
    const update = get(params, 'update');
    const kind = get(update, 'sessionUpdate');
    if (kind === 'agent_message_chunk' || kind === 'agent_thought_chunk') {
      const chunk = get(update, 'content', 'text');
      if (typeof chunk === 'string') {
        log.say(kind === 'agent_message_chunk' ? 'text' : 'thought', chunk);
        changed();
      }
    } else if (kind === 'tool_call' || kind === 'tool_call_update') noteCall(update);
  }

  async function onRequest(method: string, params: unknown): Promise<unknown> {
    if (method !== 'session/request_permission') return undefined;
    const call = noteCall(get(params, 'toolCall'));
    const options = get(params, 'options');
    const profile = profileOf(selected);
    if (call === null || !profile || !current || stopping) return CANCELLED;
    const verdict = decide(call, { isRikai: profile.isRikai, isReadable });
    if (verdict !== 'ask') return outcomeOf(verdict === 'allow', options);
    // 前の確認が残っていれば、答えが出るまで待つ（同時に 2 つ聞かない）
    while (request) await sleep(100);
    if (stopping || !current) return CANCELLED;
    const { promise, resolve } = Promise.withResolvers<boolean | null>();
    request = {
      id: ++requests,
      ...requestText(call),
      settle: (a) => {
        request = null;
        changed();
        resolve(a);
      },
    };
    changed();
    const allow = await promise;
    return allow === null ? CANCELLED : outcomeOf(allow, options);
  }

  // ---------- 会話を始める ----------

  /** この会話を、仕事の鍵に使えるか（使っていない新しい会話は、前の会話のない鍵に使える） */
  const reusable = (s: Session, key: string | null): boolean =>
    (key !== null && s.key === key) || (s.fresh && s.key === null && (key === null || !sessions[key]));

  /** 会話を、鍵に結んで覚える */
  function bind(s: Session, key: string): void {
    s.key = key;
    sessions = { ...sessions, [key]: s.id };
    persist();
  }

  async function ensure(profile: AgentProfile, key: string | null): Promise<Session> {
    while (opening) await opening.catch(() => {});
    if (session?.connection.alive && reusable(session, key)) {
      if (key !== null && session.key === null) bind(session, key);
      return session;
    }
    disconnect();
    opening = connect(profile, key);
    try {
      session = await opening;
      return session;
    } finally {
      opening = null;
    }
  }

  /** 会話の鍵を問わない（モデル・深さの一覧を読むとき） */
  const anySession = async (profile: AgentProfile): Promise<Session> =>
    session?.connection.alive ? session : ensure(profile, null);

  /** 設定を 1 つ替える（いまの値と同じなら、何もしない） */
  async function change(
    connection: AcpConnection,
    id: string,
    kind: AgentSettingKind,
    next: AgentOption,
  ): Promise<void> {
    const setting = settings?.[kind];
    if (setting?.current === next.id) return;
    if (!setting) throw new AcpRemote(0, `${KIND_LABELS[kind]}を選べません`);
    const params = { sessionId: id, configId: setting.configId, value: next.id };
    settings = readSettings(await connection.request('session/set_config_option', params, START_MS)) ?? settings;
  }

  /** 起こしたとき、前に選んだモデル・深さにする。もう使えないものを、黙って別のもので進めない（選びを消して、止める） */
  async function restoreChosen(connection: AcpConnection, id: string): Promise<void> {
    for (const kind of AGENT_SETTING_KINDS) {
      const want = chosen[kind];
      if (want === null) continue;
      try {
        await change(connection, id, kind, want);
      } catch (e) {
        if (!(e instanceof AcpRemote)) throw e;
        chosen = { ...chosen, [kind]: null };
        persist();
        const label = KIND_LABELS[kind];
        throw new AgentProblem(
          `前に選んだ${label}（${want.name}）にできませんでした（${e.message}）。もう一度頼むと、エージェントの設定の${label}で動きます`,
        );
      }
    }
  }

  async function connect(profile: AgentProfile, key: string | null): Promise<Session> {
    const why = blocked();
    if (why) throw new AgentProblem(why);
    const located = locateAgent(profile, dirs, sandbox);
    if (!located.ok) throw new AgentProblem(located.why, located.install);
    const closed = closings;
    const before = key === null ? null : (sessions[key] ?? null);
    const bridge = profile.bridge?.(before, opts.mcp);
    const argv = [located.file, ...profile.args, ...(bridge?.args ?? [])];
    let connection: AcpConnection | null = null;
    try {
      connection = connectAcp(
        {
          argv: sandbox ? sandboxed(argv, profile, root) : argv,
          cwd: root,
          env: { ...located.env, ...bridge?.env },
          ...(bridge ? { dialect: bridge.dialect } : {}),
        },
        { onRequest, onNotify },
      );
      connecting = connection;
      const init = await connection.request(
        'initialize',
        {
          protocolVersion: 1,
          // ファイル・端末はエージェントが自分で扱う（こちらは確認だけを受ける）
          clientCapabilities: {},
          clientInfo: { name: 'rikai', title: 'rikai', version: opts.version },
        },
        START_MS,
      );
      if (get(init, 'agentCapabilities', 'mcpCapabilities', 'http') !== true)
        throw new AgentProblem(
          `${profile.label} のこの版は、rikai の道具（HTTP の MCP）を使えません。新しくしてください`,
        );
      const params = {
        cwd: root,
        mcpServers: [
          {
            type: 'http',
            name: MCP_NAME,
            url: opts.mcp.url,
            headers: [{ name: 'authorization', value: `Bearer ${opts.mcp.token}` }],
          },
        ],
        ...(profile.meta ? { _meta: profile.meta } : {}),
      };
      const resumed = before === null ? null : await resume(connection, init, before, params);
      const opened = resumed ?? (await connection.request('session/new', params, START_MS));
      const id = resumed ? before : get(opened, 'sessionId');
      if (typeof id !== 'string') throw new AgentProblem(`${profile.label} が会話を始められませんでした`);
      settings = readSettings(opened) ?? settings;
      // モデルを替えるとモードが変わるものがあっても、確認を求めるモードで終わるように、モードは後
      await restoreChosen(connection, id);
      await setMode(connection, id, opened, profile);
      if (closed !== closings) throw new AcpClosed('閉じました');
      const made: Session = { connection, id, key: null, opened, fresh: resumed === null };
      if (key !== null) bind(made, key);
      return made;
    } catch (e) {
      connection?.close();
      throw e;
    } finally {
      connecting = null;
      bridge?.dispose();
    }
  }

  /** 前の会話の続きから。できなければ null（新しく始める） */
  async function resume(
    connection: AcpConnection,
    init: unknown,
    id: string,
    params: object,
  ): Promise<Readonly<Record<string, unknown>> | null> {
    const method =
      get(init, 'agentCapabilities', 'sessionCapabilities', 'resume') !== undefined
        ? 'session/resume'
        : get(init, 'agentCapabilities', 'loadSession') === true
          ? 'session/load'
          : null;
    if (method === null) return null;
    try {
      const r = await connection.request(method, { sessionId: id, ...params }, START_MS);
      return { ...(typeof r === 'object' ? r : {}) };
    } catch (e) {
      // 会話が残っていない（消した・古い）：新しく始める。ログインの切れ・接続の切れは、そのまま伝える
      if (e instanceof AcpRemote && e.code !== AUTH_REQUIRED) return null;
      throw e;
    }
  }

  /** 書く前に聞いてくるモードにする。できなければ動かさない（聞かずに書くモードのまま使わない） */
  async function setMode(connection: AcpConnection, id: string, opened: unknown, profile: AgentProfile): Promise<void> {
    const { mode } = profile;
    if (mode === null) return;
    const modes = list(get(opened, 'modes', 'availableModes')).map((m) => get(m, 'id'));
    const config = list(get(opened, 'configOptions')).find(
      (o) => get(o, 'category') === 'mode' || get(o, 'id') === 'mode',
    );
    const attempts: readonly (readonly [string, object])[] = [
      ...(modes.includes(mode) || !config ? [['session/set_mode', { sessionId: id, modeId: mode }] as const] : []),
      ...(config
        ? [['session/set_config_option', { sessionId: id, configId: get(config, 'id'), value: mode }] as const]
        : []),
    ];
    for (const [method, params] of attempts) {
      try {
        await connection.request(method, params, START_MS);
        return;
      } catch (e) {
        if (!(e instanceof AcpRemote)) throw e;
        // もう 1 つの形で試す
      }
    }
    throw new AgentProblem(`${profile.label} を、確認を求めるモード（${mode}）にできないので、動かしません`);
  }

  // ---------- チャットの履歴 ----------

  /** 答えの発言を直して保存する（消した会話には書かない。書けなくても、仕事は続ける） */
  function patchReply(job: ChatJob, patch: (m: StoredReply) => Partial<StoredReply>): void {
    if (disposed) return;
    const mine = (m: StoredMessage): m is StoredReply => m.role === 'ai' && m.id === job.message;
    try {
      if (!readHistory(store, job.key).some(mine)) return;
      updateHistory(store, job.key, (all) => all.map((m) => (mine(m) ? { ...m, ...patch(m) } : m)));
    } catch (e) {
      console.error('rikai agent:', e);
    }
  }

  /** 待っている仕事を、列から外す（チャットの答えは「止めた」に） */
  function drop(match: (job: Job) => boolean): void {
    queue = queue.filter((job) => {
      if (!match(job)) return true;
      if (job.kind === 'chat') patchReply(job, () => ({ state: 'stopped' }));
      return false;
    });
  }

  const busyWith = (key: string): boolean => [current, ...queue].some((j) => j !== null && keyOf(j) === key);

  /** 画面の topic の会話の鍵（ないトピックは 404） */
  function chatKey(topic: string | null): string {
    if (topic === null) return CHAT_PROJECT;
    store.loadMeta(topic);
    return topic;
  }

  function chatView(key: string): ChatView {
    const history = readHistory(store, key);
    let before: string | null = null;
    const messages = history.map((m): ChatMessage => {
      if (m.role === 'user') return m;
      const { session: id, state, ...rest } = m;
      const reset = id !== null && before !== null && id !== before;
      before = id ?? before;
      const queued = queue.some((j) => j.kind === 'chat' && j.message === m.id);
      const working = current?.kind === 'chat' && current.message === m.id;
      return { ...rest, reset, state: queued ? 'wait' : (state ?? (working ? 'work' : 'interrupted')) };
    });
    return { messages, restorable: cleared?.key === key && history.length === 0 };
  }

  // ---------- 仕事 ----------

  /** 仕事が済んだか：新しい資料はトピックができた・round は handled（チャットは、応答が返るまで済まない） */
  const completed = (job: Job): boolean =>
    job.kind === 'new'
      ? job.slug !== null
      : job.kind === 'round' && !(store.loadMeta(job.slug).pending ?? []).includes(job.round);

  function promptJob(job: Job, fresh: boolean): PromptJob {
    if (job.kind === 'new') return { kind: 'new', request: job.request };
    if (job.kind === 'chat')
      return {
        kind: 'chat',
        slug: job.slug,
        page: job.page,
        status: fresh && job.slug !== null ? JSON.stringify(agent.status(job.slug), null, 2) : null,
        quote: job.quote,
        text: job.text,
      };
    return {
      kind: 'round',
      slug: job.slug,
      feedback: JSON.stringify(agent.feedback(job.slug, job.round, SCREEN_NEXT_STEP), null, 2),
      status: fresh ? JSON.stringify(agent.status(job.slug), null, 2) : null,
    };
  }

  async function turn(profile: AgentProfile, job: Job): Promise<void> {
    const s = await ensure(profile, job.kind === 'new' ? null : keyOf(job));
    if (stopping) return;
    if (job.kind === 'chat') patchReply(job, () => ({ session: s.id }));
    const prompt = promptOf({ fresh: s.fresh, hint: profile.toolHint, job: promptJob(job, s.fresh) });
    s.fresh = false;
    const done = await s.connection.request('session/prompt', {
      sessionId: s.id,
      prompt: [{ type: 'text', text: prompt }],
    });
    if (stopping || completed(job)) return;
    const reason = get(done, 'stopReason');
    if (reason === 'refusal') throw new AgentProblem(`${profile.label} が返答を断りました`);
    if (reason === 'max_tokens' || reason === 'max_turn_requests')
      throw new AgentProblem(`${profile.label} が上限に達して途中で止まりました`);
    if (job.kind === 'chat') {
      if (reason === 'cancelled') throw new AgentProblem(`${profile.label} が途中で止まりました`);
      finishChat(job, profile);
      return;
    }
    const what = job.kind === 'new' ? '資料を作らずに終わりました' : '返信せずに終わりました';
    throw new AgentProblem(log.lastText ? `${what}：${log.lastText}` : what);
  }

  /** 答えは、最後の道具のあとの文（無ければ、全部の文） */
  function finishChat(job: ChatJob, profile: AgentProfile): void {
    const text = log.lastText || log.entries.flatMap((e) => (e.kind === 'text' ? [e.text.trim()] : [])).join('\n\n');
    const revised = readHistory(store, job.key).some(
      (m) => m.role === 'ai' && m.id === job.message && m.updated.length > 0,
    );
    if (!text && !revised) throw new AgentProblem(`${profile.label} が何も返さずに終わりました`);
    patchReply(job, () => ({ state: 'done', text }));
  }

  function problemOf(e: unknown, profile: AgentProfile): NonNullable<AgentView['error']> {
    if (e instanceof AgentProblem) return { text: e.message, command: e.command };
    if (e instanceof AcpRemote)
      return e.code === AUTH_REQUIRED
        ? { text: `${profile.label} のログインが要ります（${e.message}）`, command: profile.login }
        : { text: `${profile.label}：${e.message}`, command: null };
    if (e instanceof AcpClosed || e instanceof HttpError)
      return { text: `${profile.label}：${e.message}`, command: null };
    // 想定していない例外（rikai の不具合）：画面に出し、スタックはサーバーの標準エラーへ
    console.error('rikai agent:', e);
    return { text: `内部エラー：${e instanceof Error ? e.message : String(e)}`, command: null };
  }

  /** 始められるか。round は画面が受け持つ（待っている・渡し済みのターミナルがあれば、やめる） */
  function begin(job: Job): boolean {
    if (job.kind === 'new') return true;
    if (job.kind === 'chat') {
      if (job.slug === null || !store.loadMeta(job.slug).closed) return true;
      patchReply(job, () => ({ state: 'stopped' }));
      return false;
    }
    if (store.loadMeta(job.slug).closed) return false;
    const claim = claimScreen(store, job.slug, { force: job.force });
    if (!claim.ok) return false;
    job.round = claim.round;
    return true;
  }

  function release(slug: string): void {
    try {
      releaseScreen(store, slug);
    } catch (e) {
      // 印が残っても、このサーバーが終われば無効になる
      console.error('rikai agent:', e);
    }
  }

  async function runJob(profile: AgentProfile, job: Job): Promise<void> {
    stopping = false;
    error = null;
    failed = null;
    if (job.kind !== 'chat') created = job.kind === 'new' ? job.slug : null;
    since = now();
    until = null;
    log = createActivityLog();
    calls = new Map();
    clearTimeout(idle);
    changed();
    let ok = false;
    try {
      await turn(profile, job);
      ok = !stopping;
    } catch (e) {
      // 止めたために閉じたもの・済んだあとの失敗は、失敗ではない
      let done = false;
      try {
        done = completed(job);
      } catch {
        // トピックが読めない：失敗として出す
      }
      if (!stopping && !done) error = problemOf(e, profile);
      ok = !stopping && done;
      disconnect();
    }
    request?.settle(null);
    log.settle();
    if (error) failed = job;
    if (job.kind === 'chat') {
      const problem: AgentView['error'] = error;
      if (stopping) patchReply(job, () => ({ state: 'stopped' }));
      else if (problem) patchReply(job, () => ({ state: 'failed', error: problem }));
    }
    if (job.kind === 'round') {
      release(job.slug);
      // 残りの round は、後ろに並べる
      if (ok && (store.loadMeta(job.slug).pending ?? []).length) enqueueRound(job.slug, false);
    }
    until = now();
    stopping = false;
    changed();
  }

  async function pump(): Promise<void> {
    for (;;) {
      const profile = activeProfile();
      if (current || !profile) return;
      const job = queue.shift();
      if (!job) break;
      try {
        if (!begin(job)) continue;
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) continue;
        const problem = problemOf(e, profile);
        error = problem;
        last = failed = job;
        if (job.kind === 'chat') patchReply(job, () => ({ state: 'failed', error: problem }));
        break;
      }
      current = last = job;
      try {
        await runJob(profile, job);
      } finally {
        current = null;
      }
      changed();
      // 失敗したら、後ろの仕事は、次に頼まれるまで待つ
      if (error) break;
    }
    closeLater();
    changed();
  }

  const start = (): void => void pump().catch((e) => console.error('rikai agent:', e));

  function enqueueRound(slug: string, force: boolean): void {
    const queued = queue.find((j) => j.kind === 'round' && j.slug === slug);
    if (queued?.kind === 'round') queued.force ||= force;
    else queue.push({ kind: 'round', slug, round: 0, force });
  }

  function closeLater(): void {
    clearTimeout(idle);
    if (current) return;
    idle = setTimeout(disconnect, opts.idleMs ?? IDLE_MS);
    idle.unref();
  }

  function stopCurrent(): void {
    if (!current) return;
    stopping = true;
    request?.settle(null);
    if (!session) {
      disconnect();
      return;
    }
    const { connection, id } = session;
    connection.notify('session/cancel', { sessionId: id });
    // 止める頼みに応えないものは、閉じて止める
    const job = current;
    setTimeout(() => {
      if (stopping && current === job) disconnect();
    }, 5000).unref();
  }

  const requireProfile = (): AgentProfile => {
    const profile = activeProfile();
    if (profile) return profile;
    throw new HttpError(
      409,
      profileOf(selected) ? 'エージェントを使う前の確認をしてください' : 'エージェントを選んでください',
    );
  };
  const refuseWhileWorking = (): void => {
    if (current) throw new HttpError(409, 'AI が動いています。止めてから替えてください');
  };

  function choiceView(p: AgentProfile): AgentChoice {
    const why = blocked();
    const located = why ? ({ ok: false, why, install: null } as const) : locateAgent(p, dirs, sandbox);
    const notes = [
      p.silent,
      sandbox ? null : 'この OS では、シェルや検索で秘密らしいファイル（.env など）を読むのを防げません',
      p.warning?.(root),
    ].filter(Boolean);
    return {
      id: p.id,
      label: p.label,
      provider: p.provider,
      silent: notes.length ? notes.join('。') : null,
      ready: located.ok,
      why: located.ok ? null : located.why,
      install: located.ok ? null : located.install,
    };
  }

  const settingView = (kind: AgentSettingKind): AgentView['settings'][AgentSettingKind] => {
    const known = settings?.[kind];
    return {
      current: chosen[kind] ?? known?.choices.find((o) => o.id === known.current) ?? null,
      choices: settings ? [...(known?.choices ?? [])] : null,
    };
  };

  function handoffOf(slug: string): AgentHandoff {
    let state: AgentHandoff;
    try {
      state = handoffState(store, slug);
    } catch (e) {
      // ないトピック・読めないトピックを見ている画面でも、エージェントの今は返す
      if (e instanceof HttpError) return 'none';
      throw e;
    }
    // 列で待っている round は、画面が受け持つ
    return state === 'unclaimed' && queue.some((j) => j.kind === 'round' && j.slug === slug) ? 'screen' : state;
  }

  return {
    view(topic) {
      const profile = profileOf(selected);
      return {
        agents: profiles.map(choiceView),
        selected: profile ? selected : null,
        settings: { model: settingView('model'), effort: settingView('effort') },
        status: !profile
          ? 'off'
          : !consented
            ? 'unconfirmed'
            : request
              ? 'asking'
              : current
                ? 'working'
                : error
                  ? 'failed'
                  : 'idle',
        since,
        until,
        job: last
          ? {
              kind: last.kind,
              slug: last.slug,
              message: last.kind === 'chat' ? last.message : null,
              queued: queue.length,
            }
          : null,
        created,
        handoff: topic === undefined ? 'none' : handoffOf(topic),
        log: [...log.entries],
        request: request ? { id: request.id, text: request.text, detail: request.detail } : null,
        error: current ? null : error,
      };
    },
    select(id) {
      if (id === selected && (consented || id === null)) return;
      refuseWhileWorking();
      if (id !== null) {
        const why = blocked();
        if (why) throw new HttpError(409, why);
        const profile = profileOf(id);
        if (!profile) throw new HttpError(409, `${id} は使えません`);
        const located = locateAgent(profile, dirs, sandbox);
        if (!located.ok) throw new HttpError(409, `${profile.label}：${located.why}`);
      }
      // 前の選びの確認：モデル・会話はそのまま
      if (id === selected) {
        consented = true;
        changed();
        return;
      }
      disconnect();
      selected = id;
      consented = id !== null;
      chosen = UNCHOSEN;
      // 履歴は残す（会話の番号は、前のエージェントのもの）
      sessions = {};
      if (cleared) cleared = { ...cleared, session: undefined };
      settings = null;
      drop(() => true);
      last = null;
      failed = null;
      created = null;
      error = null;
      since = null;
      until = null;
      log = createActivityLog();
      persist();
      changed();
    },
    async loadSettings() {
      const profile = activeProfile();
      if (!profile || current) return;
      const closed = closings;
      try {
        await anySession(profile);
        error = null;
        closeLater();
      } catch (e) {
        // 読んでいる間に閉じた（選び直した・仕事が始まった）ものは、失敗ではない
        if (closed === closings && !current) error = problemOf(e, profile);
      }
      changed();
    },
    async selectSetting(kind, id) {
      const profile = requireProfile();
      refuseWhileWorking();
      const next = settings?.[kind]?.choices.find((o) => o.id === id);
      if (!next) throw new HttpError(409, `その${KIND_LABELS[kind]}は選べません`);
      try {
        const s = await anySession(profile);
        await change(s.connection, s.id, kind, next);
        let picked: Chosen = { ...chosen, [kind]: next };
        // モデルで段階が変わる：選んだ深さがあればかけ直し、無ければ、そのモデルの既定に
        const { effort } = picked;
        if (kind === 'model' && effort) {
          if (settings?.effort?.choices.some((o) => o.id === effort.id))
            await change(s.connection, s.id, 'effort', effort);
          else picked = { ...picked, effort: null };
        }
        await setMode(s.connection, s.id, s.opened, profile);
        chosen = picked;
        persist();
        error = null;
        closeLater();
        changed();
      } catch (e) {
        // 途中まで変わった会話を使わない（次に頼んだとき、前の選びで起こし直す）
        disconnect();
        throw new HttpError(409, `${next.name} にできませんでした：${problemOf(e, profile).text}`);
      }
    },
    newDoc(text) {
      requireProfile();
      const wanted = text.trim();
      if (!wanted) throw new HttpError(400, '何を理解したいかを書いてください');
      if (wanted.length > REQUEST_MAX) throw new HttpError(400, `依頼は ${REQUEST_MAX} 字までです`);
      queue.push({ kind: 'new', request: wanted, slug: null });
      start();
      changed();
    },
    submitted(slug) {
      if (!activeProfile()) return;
      const state = handoffState(store, slug);
      if (state === 'terminal' || state === 'terminal-waiting') return;
      enqueueRound(slug, false);
      start();
      changed();
    },
    run(slug) {
      requireProfile();
      if (slug === undefined) {
        if (current || !failed) throw new HttpError(409, 'やり直す仕事がありません');
        // チャットは、同じ答えの発言を使う
        if (failed.kind === 'chat') patchReply(failed, () => ({ state: null, error: null }));
        queue.unshift(failed.kind === 'round' ? { ...failed, force: true } : { ...failed });
        failed = null;
      } else {
        const meta = store.loadMeta(slug);
        if (meta.closed) throw new HttpError(409, '終了したトピックです');
        if (!(meta.pending ?? []).length) throw new HttpError(409, '未処理のコメントはありません');
        if (current?.kind === 'round' && current.slug === slug) return;
        if (handoffState(store, slug) === 'screen') throw new HttpError(409, 'ほかの画面のエージェントが処理中です');
        enqueueRound(slug, true);
      }
      error = null;
      start();
      changed();
    },
    stop() {
      drop(() => true);
      stopCurrent();
      changed();
    },
    answer(id, allow) {
      if (request?.id !== id) throw new HttpError(409, 'もう答えの要らない確認です');
      request.settle(allow);
    },
    chat(topic) {
      return chatView(chatKey(topic));
    },
    send({ topic, page, text, quote }) {
      requireProfile();
      const wanted = text.trim();
      if (!wanted) throw new HttpError(400, '聞きたいことを書いてください');
      if (wanted.length > CHAT_TEXT_MAX) throw new HttpError(400, `問いは ${CHAT_TEXT_MAX} 字までです`);
      const quoted = quote?.trim() || null;
      if (quoted && quoted.length > CHAT_QUOTE_MAX) throw new HttpError(400, `引用は ${CHAT_QUOTE_MAX} 字までです`);
      const meta = topic === undefined ? null : store.loadMeta(topic);
      if (meta?.closed) throw new HttpError(409, '終了したトピックです');
      const slug = topic ?? null;
      const key = slug ?? CHAT_PROJECT;
      const at = now();
      const message = crypto.randomUUID();
      updateHistory(store, key, (all) => [
        ...all,
        { role: 'user', id: crypto.randomUUID(), at, text: wanted, quote: quoted },
        { role: 'ai', id: message, at, state: null, text: '', error: null, updated: [], session: null },
      ]);
      const seen = meta && page !== undefined && store.pageOf(meta, page) ? page : null;
      queue.push({ kind: 'chat', key, slug, message, text: wanted, quote: quoted, page: seen });
      start();
      changed();
    },
    stopChat(id) {
      if (current?.kind === 'chat' && current.message === id) stopCurrent();
      else drop((j) => j.kind === 'chat' && j.message === id);
      changed();
    },
    clearChat(topic) {
      const key = chatKey(topic);
      if (busyWith(key)) throw new HttpError(409, 'この会話の仕事があります。止めてから、新しい会話にしてください');
      const messages = readHistory(store, key);
      const id = sessions[key];
      if (messages.length || id !== undefined) cleared = { key, messages, session: id };
      if (messages.length) updateHistory(store, key, () => []);
      if (id !== undefined) {
        const { [key]: _, ...rest } = sessions;
        sessions = rest;
        persist();
      }
      if (session?.key === key) disconnect();
      // 消した会話の「もう一度」は、ない
      if (failed?.kind === 'chat' && failed.key === key) {
        failed = null;
        error = null;
      }
      changed();
    },
    restoreChat(topic) {
      const key = chatKey(topic);
      if (cleared?.key !== key || readHistory(store, key).length)
        throw new HttpError(409, '元に戻せる会話はありません');
      if (busyWith(key)) throw new HttpError(409, 'この会話の仕事があります。止めてから、元に戻してください');
      const { messages, session: id } = cleared;
      if (messages.length) updateHistory(store, key, () => messages);
      if (id !== undefined) {
        sessions = { ...sessions, [key]: id };
        persist();
        // 「新しい会話」のあとに始めた会話（コメントへの返信）は、使い続けない
        if (session?.key === key && session.id !== id) disconnect();
      }
      cleared = null;
      changed();
    },
    ended(slug) {
      drop((j) => j.slug === slug);
      if (current?.slug === slug) stopCurrent();
      changed();
    },
    job(): ToolJob | null {
      if (!current || stopping) return null;
      return current.kind === 'round'
        ? { kind: 'round', slug: current.slug, round: current.round }
        : { kind: current.kind, slug: current.slug };
    },
    updated(pages) {
      if (current?.kind !== 'chat' || !pages.length) return;
      patchReply(current, (m) => ({
        updated: [...m.updated.filter((u) => !pages.some((p) => p.page === u.page)), ...pages],
      }));
      changed();
    },
    created(slug) {
      if (current?.kind !== 'new') return;
      current.slug = slug;
      created = slug;
      // この会話は、できたトピックのもの
      if (session) bind(session, slug);
      changed();
    },
    watch(name: string, said: ToolSaid): ToolDone {
      if (!current) return () => {};
      const done = log.rikai(name, said);
      changed();
      return (ok, output) => {
        done(ok, output);
        changed();
      };
    },
    get busy() {
      return current !== null;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      disposed = true;
      queue = [];
      stopping = current !== null;
      if (current?.kind === 'round') release(current.slug);
      disconnect();
      clearTimeout(notify);
      listeners.clear();
    },
  };
}
