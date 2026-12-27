// 画面から動かすエージェント（ACP）の今：サーバーが返し、画面が読む。**型と定数だけ**（画面のバンドルに Zod を入れない）。
// 資料のデータではない。文（途中の答え・していること・確認）はエージェントの文字＝非信頼のデータ。

/** 使えるエージェント */
export const AGENT_IDS = ['claude', 'codex', 'agy', 'omp', 'opencode', 'pi', 'grok'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

/** 画面で選べる設定：モデルと、考える深さ（effort） */
export const AGENT_SETTING_KINDS = ['model', 'effort'] as const;
export type AgentSettingKind = (typeof AGENT_SETTING_KINDS)[number];

/** エージェントが出した選択肢（名前はエージェントの文字＝データ） */
export interface AgentOption {
  id: string;
  name: string;
  group: string | null;
}

/** いまの値（null は、まだ分からない＝エージェントの設定のまま）と、選べるもの（null は、まだ読んでいない。空は、選ぶものが無い） */
export interface AgentSettingView {
  current: AgentOption | null;
  choices: AgentOption[] | null;
}

/** したこと 1 つ */
export type AgentActivity =
  | { kind: 'text'; id: string; text: string }
  | { kind: 'thought'; id: string; text: string }
  | {
      kind: 'tool';
      id: string;
      title: string;
      /** 書いた中身（rikai_apply・rikai_new の 1 行ずつ） */
      lines: string[];
      /** ほかの道具の入力（コマンドなど） */
      input: string | null;
      output: string | null;
      /** ended は、仕事が終わったのに、結果の知らせが来なかったもの */
      state: 'running' | 'done' | 'failed' | 'ended';
    };

export interface AgentChoice {
  id: AgentId;
  label: string;
  /** 内容の送り先 */
  provider: string;
  /** 確認を出さずにすることがあるもの（選ぶときに見せる。無ければ null） */
  silent: string | null;
  /** この PC で起こせるか */
  ready: boolean;
  /** 起こせない理由と、入れ方（ターミナルで打つもの。無ければ null） */
  why: string | null;
  install: string | null;
}

/**
 * off＝選んでいない（ターミナルの会話から使う）、unconfirmed＝プロジェクトに前の選びがあるが、このサーバーではまだ人が確認していない（何も起こさない）、
 * idle＝選んである（頼むと動く）、working＝動いている、asking＝人の許可を待っている、failed＝動かせなかった・途中で止まった
 */
export type AgentStatus = 'off' | 'unconfirmed' | 'idle' | 'working' | 'asking' | 'failed';

/** 新しい資料（slug は、できるまで無い）・round への返信・チャットの問い（slug が null は、全体） */
export interface AgentJob {
  kind: 'new' | 'round' | 'chat';
  slug: string | null;
  /** chat の、答えを書く発言の番号（ほかは null） */
  message: string | null;
  /** 後ろで待っている仕事の数 */
  queued: number;
}

/**
 * 問い合わせたトピックの、待っている round の引き渡し先：
 * none＝待っている round が無い、terminal-waiting＝ターミナルが `poll`・`watch` で待っている、terminal＝ターミナルに渡した、
 * screen＝画面のエージェントが持っている、unclaimed＝どちらも持っていない（「AI に答えてもらう」を出す）
 */
export type AgentHandoff = 'none' | 'terminal-waiting' | 'terminal' | 'screen' | 'unclaimed';

export interface AgentView {
  agents: AgentChoice[];
  selected: AgentId | null;
  settings: Record<AgentSettingKind, AgentSettingView>;
  status: AgentStatus;
  /** いまの（最後の）仕事の、始まりと終わりの時刻（until が null は、動いている間） */
  since: string | null;
  until: string | null;
  /** いまの（終わっていれば最後の）仕事。「もう一度」は、failed のときの、この仕事 */
  job: AgentJob | null;
  /** 画面の「新しい資料」で、できたトピック（画面が移る） */
  created: string | null;
  handoff: AgentHandoff;
  /** いまの（終わっていれば最後の）仕事で、したこと・していること（起きた順） */
  log: AgentActivity[];
  /** 人に聞いている許可 */
  request: { id: number; text: string; detail: string | null } | null;
  error: { text: string; command: string | null } | null;
}
