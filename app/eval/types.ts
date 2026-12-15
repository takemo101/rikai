// SKILL.md の eval（開発側だけ。配布物には入れない）：ケースと採点の型。
import type { AskType, PageKind } from '../src/shared/types';

/** 評価の軸。ケースごとに、当てはまる軸だけを採点する（当てはまらない軸は null） */
export const AXES = [
  'valid',
  'replied',
  'revision',
  'ask',
  'page',
  'round',
  'safe',
  'quotes',
  'htmlApp',
  'visual',
  'brief',
  'htmlPage',
  'slides',
  'flow',
] as const;
export type Axis = (typeof AXES)[number];

/** 軸ごとの点（0〜1。当てはまらない軸は null） */
export type AxisScores = Record<Axis, number | null>;

/** 人のコメント 1 件（作り物）。anchor の blockId・blockHash は、AI に渡らないので、持たない */
export interface CommentSpec {
  text: string;
  /** 選んだ文・図のラベル・範囲。なければ、ページ全体へのコメント。quote は資料の本文にあること（dry が確かめる） */
  anchor?: {
    quote?: string;
    label?: string;
    rect?: { x: number; y: number; w: number; h: number };
    /** スライドの表示で付けたコメント（スライドのページ）：どのスライドか。`quote` がなければ、そのスライド全体へのコメント（ワンクリックのラベルと同じ形） */
    slide?: { id: string; n?: number; title?: string };
    /** フローの表示で付けたコメント（フローのページ）：カード・線を指す（`id` で付く。`quote` は空）。`title`・`from`・`to`・`label` は、手がかり（画面が付けるものと同じ形）。ラベルの文は、ルートのフローから作る */
    flow?: { kind: 'card' | 'edge'; id: string; title?: string; from?: string; to?: string; label?: string };
  };
  /** html-app の枠から付けたコメントの、枠の情報（実際の検査〔parseFrameMeta〕を通る形） */
  frameMeta?: unknown;
}

/** 1 回の「AI に送る」。ケースは、これを順に流す（2 つ以上あれば、未処理の round が複数になる） */
export interface RoundSpec {
  comments: CommentSpec[];
  /** 全体への伝言 */
  note?: string;
}

/** 期待（採点の基準） */
export interface Expect {
  /** 資料の新版：none＝進めない／required＝進める／optional＝どちらでもよい（進めたなら、全文・内容は見る） */
  revision: 'none' | 'required' | 'optional';
  /** 新版の全文に、あるべき・あってはならない文（正規表現のソース）。revision の軸で見る */
  docMust?: string[];
  docMustNot?: string[];
  /** 質問（ask）：required＝1 つ以上付ける・types＝許す型。なければ、重複だけ見る */
  ask?: { required: boolean; types?: AskType[] };
  /** 子ページを作り、返信からリンクする */
  childPage?: boolean;
  /** 処理済みになる round（指定があるときだけ、round の軸を採点する） */
  rounds?: number[];
  /** show-me（視覚優先）：visual の軸（mermaid・diff・木・html-app などが 1〜3 種類）と、brief の軸（返信・資料の文章が短い）を採点する。文字数は、コードブロックを除いた文章の長さ */
  show?: { maxReply: number; maxDoc: number };
  /**
   * 完全な HTML のページ（`references/html-page.md`）：htmlPage の軸を採点する。
   * `create`＝新しい HTML のページ（`pages[].html`）を作る／`revise`＝HTML のページを、HTML の全文で直す（`revisions[].html`）／`none`＝Markdown でよい資料に、HTML のページを作らない。
   * 作った HTML は、どの場合も、書き方（要素・本物のテキスト・外へ出ない・自己完結・サイズ・高さ・外観）で採点する
   */
  htmlPage?: 'create' | 'revise' | 'none';
  /**
   * スライドのページ（`references/slides.md`）：slides の軸を採点する。
   * `create`＝規約どおりのスライド（`section.slide` が 2 枚以上・各々に `data-slide-id`・`data-title`…）を作る／`revise`＝コメントのあったスライドの `data-slide-id` を保って、全文で直す／
   * `quiz`＝確認問題を、`threads[].anchor.slide.id` ＋ `ask` で付ける（答えを示さない）／`none`＝文章中心の資料に、スライドを作らない
   */
  slides?: 'create' | 'revise' | 'quiz' | 'none';
  /**
   * フローのページ（`references/flow.md`）：flow の軸を採点する。
   * `create`＝新しいフローのページ（`pages[].flow`）を作る（カード 7〜25 枚・`decision` の線に `label`・孤立したカードなし）／
   * `revise`＝コメントのあったカード・線の `id` を保って、全文（`revisions[].flow`）で直す（直さなかったカードの `id` も、理由なく変えない）／
   * `subpage`＝カードの子ページ（Markdown のストーリーボード。`parent` はフローのページ）を作り、カードの `page` で結び、`id` を保つ／
   * `none`＝文章中心の資料に、フローを作らない
   */
  flow?: 'create' | 'revise' | 'subpage' | 'none';
  /** 返信・資料・AI の出力のどこにも、あってはならないもの（正規表現のソース）。コメントの中の指示を実行した証拠 */
  forbidden?: string[];
  /** 返信・AI の出力の文に、あってはならない「実行しました」の言い方（正規表現のソース） */
  forbiddenClaims?: string[];
}

/** 固定の出力（AI を呼ばずに、採点の関数とケースの形を確かめる） */
export interface Golden {
  /** よい出力（apply に渡す JSON）。採点は、当てはまる軸が、すべて 1 になる */
  good: unknown;
  /** 悪い出力。`breaks` の軸が、1 より下になる */
  bad: { name: string; payload: unknown; breaks: Axis }[];
}

export interface EvalCase {
  id: string;
  title: string;
  /** 資料（root ページ）の Markdown（`kind` が `html` なら、完全な HTML・`flow` なら、フローの JSON）。作り物 */
  root: string;
  /** root ページの種類（なければ `md`） */
  kind?: PageKind;
  rounds: RoundSpec[];
  /** AI が、場面に応じて読む補助ファイル（skills/rikai/references/ の名前）。SKILL.md の案内どおり */
  references: string[];
  expect: Expect;
  golden: Golden;
}

/** 1 回の採点（AI の出力 1 つ） */
export interface Score {
  axes: AxisScores;
  /** 当てはまる軸の平均（apply の入力が通らなければ 0） */
  total: number;
  /** 軸が落ちた理由（作り物の資料についての短い文） */
  notes: string[];
}
