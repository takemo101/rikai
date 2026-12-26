// `rikai --help`・`rikai <コマンド> --help`・`rikai --version` の文章と、振り分け。
// 副作用がない（ストアを作らない・何も書かない：`infoReply` は、出す文字と終了コードを返すだけ。出力は main.ts）。
// 内容は、実際のコマンドの挙動（server/agent.ts・server/store.ts・cli/main.ts）に合わせる。変えたら、ここも直す（test/server/cli.test.ts が、一覧と実際のコマンドの一致を確かめる）。
import { VERSION } from '../shared/version';
import type { Flags } from './args';

/** 出力先ごとに、色を付けるか（端末で、かつ、環境変数 NO_COLOR がないとき） */
export interface Style {
  stdout: boolean;
  stderr: boolean;
}

export interface Reply {
  stdout?: string;
  stderr?: string;
  code: number;
}

interface Opt {
  flag: string;
  text: string;
  /** 特定のコマンドだけのオプション：全体の一覧では、`new: …` のように、コマンド名を前に付ける */
  only?: string;
}

interface Example {
  note: string;
  /** 複数行のコマンド（ヒアドキュメントなど）は、行ごとに */
  cmd: string[];
}

interface CommandDoc {
  name: string;
  group: 'make' | 'agent' | 'internal';
  /** 一覧の 1 行（`new <topic>` のように、引数まで） */
  synopsis: string;
  /** 一覧・見出しの 1 行の説明 */
  summary: string;
  /** 使い方の行（`rikai ` の次から） */
  usage: string;
  detail: string[];
  options: Opt[];
  input?: string[];
  output: string[];
  examples: Example[];
  see?: string;
}

const ROOT_OPT: Opt = {
  flag: '--root <dir>',
  text: 'プロジェクトのルート（既定: git のルート。git でなければ、現在のディレクトリ）',
};
const TITLE_OPT: Opt = { flag: '--title <題名>', text: 'トピックの題名（既定: topic の名前）', only: 'new' };
const SOURCE_OPT: Opt = { flag: '--source <対象>', text: '資料の対象の説明（既定: なし）', only: 'new' };
const HTML_OPT: Opt = {
  flag: '--html',
  text: '標準入力を、完全な HTML のページとして読む（図解・スライドなど、見た目で理解させる資料。1 つの版は 2MB まで。既定: Markdown）',
  only: 'new',
};
const FLOW_OPT: Opt = {
  flag: '--flow',
  text: '標準入力を、フロー（カードと線のつながり）の JSON として読む（分岐・業務の流れ・画面の遷移。座標は書かない：rikai が自動で配置する。カードは 200 個・線は 400 本まで。既定: Markdown）',
  only: 'new',
};
const BOARD_OPT: Opt = {
  flag: '--board',
  text: '標準入力を、ストーリーボード（画像のフレームの並び）の JSON として読む（画面の遷移・絵コンテ・デザイン案の一覧。画像は `assets/` に置く：png・jpg・gif・webp。SVG は不可。フレームは 100 個まで。画像は、まだなくてもよい。既定: Markdown）',
  only: 'new',
};
const NO_OPEN_OPT: Opt = { flag: '--no-open', text: 'ブラウザを自動で開かない（URL だけ出す）', only: 'open' };
const VIEW_OPT: Opt = {
  flag: '--view',
  text: '終了したトピックを、開き直さずに、閲覧専用で見る（終了のまま。コメントはできない）',
  only: 'open',
};
const TIMEOUT_OPT: Opt = {
  flag: '--timeout <秒>',
  text: '待つ最長の秒数（既定: 43200 ＝ 12 時間）。0・数でない値・値なしは、poll は、既定に戻し、watch は、エラーにする。負の値は、どちらもエラー',
  only: 'poll・watch',
};
const POLL_TIMEOUT_OPT: Opt = {
  flag: '--timeout <秒>',
  text: '待つ最長の秒数（既定: 43200 ＝ 12 時間）。0・数でない値・値なしは、エラーにせず、既定に戻す（watch は、エラーにする）。負の値は、エラー',
};
const WATCH_TIMEOUT_OPT: Opt = {
  flag: '--timeout <秒>',
  text: '起動から、この秒数がたつと、timeout を出して終わる（0 より大きい数。既定: 43200 ＝ 12 時間）。0 以下・数でない値・値なしは、既定に戻さず、エラーにする（poll は、既定に戻す）',
};
const HELP_OPT: Opt = {
  flag: '-h, --help',
  text: 'ヘルプを出す（help でも同じ）',
};
const VERSION_OPT: Opt = { flag: '-v, --version', text: 'バージョンを出す（version でも同じ）' };

/** 失敗したときの共通の出力（どのコマンドも同じ） */
const FAIL = '失敗したときは、{"ok": false, "errors": [理由…]} を出して、終了コード 1 で終わる。';

const COMMANDS: CommandDoc[] = [
  {
    name: 'new',
    group: 'make',
    synopsis: 'new <topic>',
    summary:
      '標準入力の Markdown（--html なら HTML・--flow ならフローの JSON・--board ならボードの JSON）から、新しいトピック（資料）を作る',
    usage: 'new <topic> [--title <題名>] [--source <対象>] [--html | --flow | --board] [--root <dir>]',
    detail: [
      'topic は、トピックの名前（英小文字・数字・ハイフン、48 字以内）。同じ名前が、すでにあるとき・資料が空のときは、失敗する。',
      '`--html` を付けると、標準入力は、完全な HTML（`<!doctype html>` から）のページとして読む。画面では、隔離した枠に、ページ全体が出る（枠の中の JavaScript は動くが、外へ通信できず、画面にも触れない）。ページの種類は、作ったときに決まり、変えられない（直すときは、`apply` の `revisions[].html` に全文を渡す）。',
      '`--flow` を付けると、標準入力は、フロー（カードと線のつながり）の JSON `{"direction": "TB"（省略可。既定は TB＝上から下。LR は短い直線の手順向け）, "cards": [{"id", "kind"?, "title", "summary"?, "tag"?, "tone"?, "page"?}], "edges": [{"from", "to", "label"?, "condition"?, "id"?}]}` として読む。座標は書かない（rikai が自動で配置する）。検査して、保存する形（`v1.flow.json`）で書く。ページの種類は、作ったときに決まり、変えられない（直すときは、`apply` の `revisions[].flow` に全文を渡す）。`--html` とは、同時に指定できない。',
      '`--board` を付けると、標準入力は、ストーリーボード（画像のフレームの並び）の JSON `{"aspect"?: "4:3"（既定）か "16:9"・"3:4"・"9:16"・"1:1", "frames": [{"id", "image", "title", "caption"?, "note"?, "change"?}]}` として読む。`image` は、`assets/` の直下の画像の名前（png・jpg・gif・webp。SVG は使えない）。座標・印は書けない（印は、人が画面で書く）。**`new` は、画像がまだなくてよい**（`assets/` にあるものは、`apply` と同じに検査して、v1 から出す。ないものは、名前の規則だけを検査する）：画像を先に `.rikai/<topic>/assets/` に置いてから `new` すれば、v1 から画像が出る。あとから置いた画像は、`apply` の `revisions[].board` に全文を渡して、新しい版にする（`apply` は、画像の存在・形式・大きさを、すべて検査して、サーバーが `asset` を付ける）。検査して、保存する形（`v1.board.json`）で書く。ページの種類は、作ったときに決まり、変えられない。`--html`・`--flow` とは、同時に指定できない。',
      '作ったあと、`rikai open <topic>` で、ブラウザに出す。',
    ],
    options: [TITLE_OPT, SOURCE_OPT, HTML_OPT, FLOW_OPT, BOARD_OPT, ROOT_OPT],
    input: [
      '標準入力：資料の Markdown（`--html` なら HTML・`--flow` なら Flow JSON・`--board` なら Board JSON）（必須。ヒアドキュメントか、リダイレクトで渡す）',
    ],
    output: [
      '{"ok": true, "topic", "dir", "rootPage", "assets"}   --html のときは "kind": "html"・--flow のときは "kind": "flow"・--board のときは "kind": "board" も付く',
      '  dir … トピックの保存先（.rikai/<topic>/）  rootPage … 最初のページ（v1.md。--html なら v1.html・--flow なら v1.flow.json・--board なら v1.board.json）  assets … 画像などを置く場所',
      FAIL,
    ],
    examples: [
      {
        note: 'ヒアドキュメントで渡す',
        cmd: ['rikai new auth-flow --title "認証の流れ" --source "PR #12" <<\'MD\'', '# 認証の流れ', '…', 'MD'],
      },
      { note: 'ファイルから渡す', cmd: ['rikai new auth-flow --title "認証の流れ" < doc.md'] },
      { note: '完全な HTML のページとして渡す', cmd: ['rikai new auth-flow --title "認証の流れ" --html < page.html'] },
      {
        note: 'フロー（カードと線のつながり）として渡す',
        cmd: ['rikai new expense-flow --title "経費の申請" --flow < flow.json'],
      },
      {
        note: 'ストーリーボード（画像のフレームの並び）として渡す',
        cmd: ['rikai new onboarding --title "最初の起動" --board < board.json'],
      },
    ],
    see: 'open',
  },
  {
    name: 'open',
    group: 'make',
    synopsis: 'open [topic]',
    summary: 'ブラウザで資料を開く（ビューアを起動して、URL を出す）',
    usage: 'open [topic] [--view] [--no-open] [--root <dir>]',
    detail: [
      'ビューア（127.0.0.1 だけで待ち受ける小さなサーバー）が動いていなければ起動し、ブラウザで、トピックを開く。',
      'topic を省くと、画面だけを開く。画面でエージェントを選ぶと、AI の会話がなくても、新しい資料を頼める。',
      '終了したトピックは、そのまま `open` すると、開き直す（コメントを、また書ける）。開き直さずに、中身だけ見るには、`--view`（終了のまま、閲覧専用で開く）。開いているトピックに付けても、ふつうに開くだけ。',
      '環境変数 NO_OPEN を設定しても、ブラウザは開かない。',
      'ビューアを起動し直すと、合言葉（URL の `?t=`）が変わり、開いていた画面は古くなる。もう一度 `open` で出た URL を、同じブラウザで開くと、ポートが同じなら、開いていた画面も、そのまま使える。',
    ],
    options: [VIEW_OPT, NO_OPEN_OPT, ROOT_OPT],
    output: [
      '{"ok": true, "url", "root", "dir"}',
      '  url … 画面の URL。`?t=` の後ろは合言葉なので、人に見せない',
      FAIL,
    ],
    examples: [
      { note: 'ブラウザで開く', cmd: ['rikai open auth-flow'] },
      { note: '画面だけを開く（画面から新しい資料を頼む）', cmd: ['rikai open'] },
      { note: 'URL だけ出す（ブラウザは開かない）', cmd: ['rikai open auth-flow --no-open'] },
      { note: '終了したトピックを、開き直さずに見る（閲覧専用）', cmd: ['rikai open auth-flow --view'] },
    ],
    see: 'poll・stop',
  },
  {
    name: 'status',
    group: 'make',
    synopsis: 'status [topic]',
    summary: 'トピックの状態（未処理のコメント・進み具合・ページ）を出す',
    usage: 'status [topic] [--root <dir>]',
    detail: ['topic を省くと、このプロジェクトの、すべてのトピックを出す。会話が途切れたあとの、状況の確認に使う。'],
    options: [ROOT_OPT],
    output: [
      'JSON の配列（トピックが 1 つでも、配列）。トピックごとに：',
      '  topic・title・closed（終了したか）・pendingRounds（未処理の round の番号）・unsentInBrowser（まだ送っていないコメントの数）・progress（解決・回答の数）・pages（ページごとの題・版・最新版のファイル。HTML のページは、ファイルが vN.html で、kind: "html" が付く。フローのページは、vN.flow.json で、kind: "flow"）',
      FAIL,
    ],
    examples: [
      { note: 'すべてのトピック', cmd: ['rikai status'] },
      { note: '1 つのトピック', cmd: ['rikai status auth-flow'] },
    ],
  },
  {
    name: 'stop',
    group: 'make',
    synopsis: 'stop',
    summary: 'ビューア（サーバー）を止める',
    usage: 'stop [--root <dir>]',
    detail: [
      'このプロジェクトのビューアを止める。資料・コメントは消えない（`.rikai/` に残る）。動いていなければ、何もしない。',
    ],
    options: [ROOT_OPT],
    output: ['{"ok": true, "stopped": true | false}   stopped … 止めたか（動いていなかったときは false）'],
    examples: [{ note: 'ビューアを止める', cmd: ['rikai stop'] }],
    see: 'open',
  },
  {
    name: 'poll',
    group: 'agent',
    synopsis: 'poll <topic>',
    summary: '「AI に送る」が押されるまで待ち、コメントを JSON で出す',
    usage: 'poll <topic> [--timeout <秒>] [--root <dir>]',
    detail: [
      'ユーザーが、画面で「AI に送る」を押すまで待つ（Claude Code が、バックグラウンドで動かす）。',
      'すでに届いているコメントがあれば、待たずに、すぐ出す。出したあと、返信は `rikai apply` で反映する。',
      '待てないエージェントは、`rikai pull` を使う。',
    ],
    options: [POLL_TIMEOUT_OPT, ROOT_OPT],
    output: [
      '1 つの JSON。status で、次の 3 つに分かれる：',
      '  "feedback" … コメントが届いた。round・items（コメントごとの、スレッド・文脈・新しい発言。anchor.where は、コメントを付けた版の vN.md の行などの、位置の手がかり。HTML のページは vN.html の行〔block は付かない。見つからなければ付かない〕・フローのページは vN.flow.json の、付け先のカード・線の行。anchor.flow は、付け先：{kind: card か edge, id, …}・ボードのページは vN.board.json の、付け先のフレームの行。anchor.board は、付け先のフレームと書き込みの印：{frame: {id, image, n, title, rev}, olderImage?（印が、前の画像のもの）, no?（そのフレームの、印のあるコメントの番号）, composite?（印と番号を重ねた画像の絶対パス。画像として開いて読む）, marks?: [{kind: pen・arrow・rect・ellipse・pin, color, width, points〔0〜1。左上が (0,0)〕, bbox, at〔3×3 の位置の言葉〕, text?〔pin〕}]}。ペンは、points の代わりに pointsCount・path（8 点まで）が付く）・pages（ページごとの題・版・ファイル。HTML のページは、ファイルが vN.html で、kind: "html" が付く。フローのページは vN.flow.json で、kind: "flow"。ボードのページは vN.board.json で、kind: "board"）・overallNote（全体への伝言）などを含む',
      '  "closed"   … ユーザーが「終了」を押した',
      '  "timeout"  … --timeout の間に、届かなかった。もう一度 poll する',
      FAIL,
    ],
    examples: [
      { note: '届くまで待つ（最長 12 時間）', cmd: ['rikai poll auth-flow'] },
      { note: '10 分だけ待つ', cmd: ['rikai poll auth-flow --timeout 600'] },
    ],
    see: 'pull・watch・apply',
  },
  {
    name: 'watch',
    group: 'agent',
    synopsis: 'watch <topic>',
    summary: '「AI に送る」が押されるたびに、1 行の JSON を出し続ける（poll の、連続版）',
    usage: 'watch <topic> [--timeout <秒>] [--root <dir>]',
    detail: [
      '`poll` は、1 回の「AI に送る」で終わる。`watch` は、起動したままで、「AI に送る」が押されるたびに、標準出力に 1 行（1 つの JSON）を出し続ける。標準出力を、行ごとに出来事として読めるエージェント（Monitor など）が、再起動なしで、何度も起こされる。`poll` を置き換えるものではない（`poll` は、そのまま使える）。',
      'すでに届いていて、まだ `rikai apply` していない round があれば、起動の直後に、古い順に出す。同じ round は、1 つの `watch` の中で、1 回しか出さない（`apply` するまで、`poll` には出続ける）。返信は、`poll` と同じく、`rikai apply` で反映する（未処理の round が複数あるときは、JSON の round で指定する）。',
      'ユーザーが「終了」を押して、未処理の round がなくなると、`closed` を出して終わる。診断（人が読む文）は、標準エラーに出す（標準出力と混ぜない）。標準出力が閉じられたとき・標準出力がパイプで、その親のプロセスが終了したときも、終わる。',
      'サーバー・合言葉は使わない（`poll` と同じく、`.rikai/` のファイルを見る）。',
    ],
    options: [WATCH_TIMEOUT_OPT, ROOT_OPT],
    output: [
      '1 行に 1 つの JSON（改行を含まない）。`event` で、次の 3 つに分かれる（`poll` の `status` と同じ位置・同じ語）：',
      '  "feedback" … コメントが届いた。`poll` の feedback から status を除いて、event を足した形（round・items・pages・overallNote・nextStep など）',
      '  "closed"   … ユーザーが「終了」を押した（未処理の round がない）。unsent を含む。出して、終わる',
      '  "timeout"  … --timeout がたった。出して、終わる。もう一度 watch を起動する',
      '終了コード：closed・timeout・標準出力が閉じたとき → 0。トピックがない・引数が不正・読み書きの失敗 → 1（標準出力に、1 行の {"event": "error", "ok": false, "errors": [理由…]}）。',
    ],
    examples: [
      { note: '「AI に送る」のたびに、1 行出る（最長 12 時間）', cmd: ['rikai watch auth-flow'] },
      { note: '1 時間だけ待つ', cmd: ['rikai watch auth-flow --timeout 3600'] },
    ],
    see: 'poll・apply',
  },
  {
    name: 'pull',
    group: 'agent',
    synopsis: 'pull <topic>',
    summary: '待たずに、届いているコメントを出す',
    usage: 'pull <topic> [--root <dir>]',
    detail: [
      '`poll` の、待たない版。ユーザーに「送った」と言われたあとに、読みに行くときに使う。',
      '未処理のコメントが、複数のラウンドにあるときは、いちばん古いものだけを出す。',
    ],
    options: [ROOT_OPT],
    output: [
      '1 つの JSON。status で、次の 3 つに分かれる：',
      '  "feedback" … コメントが届いている（poll と同じ形）',
      '  "closed"   … ユーザーが「終了」を押した',
      '  "none"     … まだ届いていない（message と、まだ送っていない数 unsent）',
      FAIL,
    ],
    examples: [{ note: '届いていれば出す', cmd: ['rikai pull auth-flow'] }],
    see: 'poll・apply',
  },
  {
    name: 'apply',
    group: 'agent',
    synopsis: 'apply <topic>',
    summary: '標準入力の JSON で、返信・新しい版・子ページ・質問を反映する',
    usage: 'apply <topic> [--root <dir>]',
    detail: [
      '返信・資料の新しい版・子ページ・AI からの質問を、1 回の JSON で反映する。すべて検査してから書く（1 つでも誤りがあれば、何も書かない）。',
      '反映すると、その round が処理済みになる。未処理の round が複数あるときは、JSON の round で、どれを処理するか指定する。',
      '入力の詳しい形（ask の型など）は、スキルの本体 SKILL.md（skills/rikai/SKILL.md）にある。',
    ],
    options: [ROOT_OPT],
    input: [
      '標準入力：JSON（キーは、すべて省略できる）',
      '  round        処理する round の番号（未処理の round が複数あるときは、必須）',
      '  replies[]    スレッドへの返信：{thread, body, page?, ask?}',
      '  revisions[]  資料の新しい版（全文）：{page, markdown, title?}（HTML のページは {page, html, title?}・フローのページは {page, flow, title?}・ボードのページは {page, board, title?}：flow・board は、JSON の「オブジェクト」。ボードの画像は、先に `assets/` に置く。同じ名前の画像の中身は変えない：変えるときは、新しい名前で出す〔フレームの id は同じまま〕）',
      '  pages[]      子ページ：{id, title, markdown, parent?}（HTML のページは {id, title, html, parent?}・フローは {id, title, flow, parent?}・ボードは {id, title, board, parent?}）。markdown・html・flow・board は、どれか 1 つ。フローのカードの page は、既存のページか、同じ入力で作るページの ID',
      '  threads[]    AI から始めるスレッド（確認の質問など）：{page, body, anchor?, ask?, link?}（フローのカード・線を指すなら anchor: {flow: {kind: "card" か "edge", id}}・ボードのフレームを指すなら anchor: {board: {frame: {id}, marks?: [{kind, points, color?, width?, text?}]}}。印は 4 つまで・pen は使えない）',
    ],
    output: [
      '{"ok": true, "handledRounds", "newPages", "revised", "repliedThreads", "newThreads"}',
      '  返信していないスレッドがあるときは、unansweredThreads と warning も付く',
      '  資料を直した（revisions）ページで、コメントの位置が、新しい版でそのまま見つからなくなったスレッドがあるときは、follow[]（{thread, page, state, reason, score}）も付く',
      '  フローのページを直したときは、flow[]（{page, version, cards:{kept, added, removed}, edges:{…}, commented:[{thread, kind, id, state: kept か removed}]}）も付く。コメントのあるカード・線が removed なら、返信で理由を書く',
      '  ボードのページを直したときは、board[]（{page, version, frames:{kept, added, removed, imageChanged, reordered}, commented:[{thread, frame, state: kept・imageChanged・removed のどれか}]}）も付く。removed・imageChanged なら、返信で、理由・直したことを書く',
      '検査に失敗したときは、何も書かずに {"ok": false, "errors": [理由…]} を出して、終了コード 1 で終わる。',
    ],
    examples: [
      {
        note: '1 つのスレッドに、返信する',
        cmd: ["rikai apply auth-flow <<'JSON'", '{"round": 1, "replies": [{"thread": "t1", "body": "…"}]}', 'JSON'],
      },
    ],
    see: 'poll・pull',
  },
  {
    name: 'progress',
    group: 'agent',
    synopsis: 'progress <topic> "<文>"',
    summary: '資料を直している間、画面の上のバーに、進捗を 1 行出す',
    usage: 'progress <topic> "<文>" [--root <dir>]',
    detail: [
      '長い修正（複数ページ・長い資料）のときだけ使う。短い修正では、使わない。AI が直している間、人は何も見えないので、画面の上のバーに「AI：<文>」を出す。',
      '保存しない一時の表示：`rikai apply` が済む・5 分たつ・次の `progress` で置き換わる・トピックを終了する・サーバーを再起動する、のどれかで消える。そのトピックを見ている人にだけ出る。',
      '文は、1 行・60 字以内（全角も 1 字）。改行・制御文字・空は、断る（切り詰めて通さない）。秘密・個人情報・コメントの引用は、書かない。',
      '文は、引用符で囲んだ 1 つの引数で渡す（引数がなければ、標準入力）。画面のサーバーが動いていないときは、何もせず、`shown: false` で知らせる（起動しない）。',
    ],
    options: [ROOT_OPT],
    input: ['引数：進捗の 1 行（引数を省くと、標準入力から読む）'],
    output: [
      '{"ok": true, "topic", "shown": true, "text", "expiresInSec"}   画面に出した（text は、検査して整えた文）',
      '{"ok": true, "topic", "shown": false, "message"}   サーバーが動いていないので、出していない',
      FAIL,
    ],
    examples: [
      { note: '長い修正の途中で、いまの作業を伝える', cmd: ['rikai progress auth-flow "認証の節を書き直しています"'] },
    ],
    see: 'apply',
  },
  {
    name: 'serve',
    group: 'internal',
    synopsis: 'serve',
    summary: 'ビューアのサーバー本体（内部用）',
    usage: 'serve [--root <dir>]',
    detail: [
      '`open` が、自動で起動する。直接は使わない（すべてのトピックが終了して、10 分間、画面からのリクエストがないと、自分で終わる）。',
    ],
    options: [ROOT_OPT],
    output: ['何も出さない（起動した情報は、.rikai/.server.json に書く）'],
    examples: [],
  },
];

const REPO_DOC_URL = 'https://github.com/takemo101/rikai#コマンド';
const TAGLINE = 'rikai — 資料にコメントして AI と理解を深めるツール';
const GROUPS: { id: CommandDoc['group']; title: string }[] = [
  { id: 'make', title: '資料を作って見る' },
  { id: 'agent', title: 'AI がコメントを受けて返す' },
];

// ---------------------------------------------------------------- 描画

interface Paint {
  bold(s: string): string;
  cmd(s: string): string;
}

function painter(color: boolean): Paint {
  if (!color) return { bold: (s) => s, cmd: (s) => s };
  return { bold: (s) => `\x1b[1m${s}\x1b[22m`, cmd: (s) => `\x1b[36m${s}\x1b[39m` };
}

/** 表示の幅（全角は 2。そろえるときだけ使う） */
function width(s: string): number {
  let w = 0;
  for (const ch of s) w += (ch.codePointAt(0) as number) >= 0x1100 ? 2 : 1;
  return w;
}

/** 左の列をそろえた 2 列の表（左は、色を付ける関数を通す。幅は、色を付ける前の文字で測る。`w` は、複数の表で、そろえるとき） */
function table(
  rows: [string, string][],
  color: (s: string) => string,
  w = Math.max(...rows.map(([l]) => width(l))),
): string[] {
  return rows.map(([l, r]) => `  ${color(l)}${' '.repeat(w - width(l))}  ${r}`);
}

export function topHelp(color: boolean): string {
  const p = painter(color);
  const lines: string[] = [TAGLINE, '', `${p.bold('使い方:')} rikai <コマンド> [オプション]`, ''];
  const nameW = Math.max(...COMMANDS.map((c) => width(c.synopsis)));
  for (const g of GROUPS) {
    lines.push(p.bold(g.title));
    lines.push(
      ...table(
        COMMANDS.filter((c) => c.group === g.id).map((c): [string, string] => [c.synopsis, c.summary]),
        p.cmd,
        nameW,
      ),
    );
    lines.push('');
  }
  lines.push(p.bold('オプション'));
  lines.push(
    ...table(
      [
        ROOT_OPT,
        TITLE_OPT,
        SOURCE_OPT,
        HTML_OPT,
        FLOW_OPT,
        BOARD_OPT,
        NO_OPEN_OPT,
        VIEW_OPT,
        TIMEOUT_OPT,
        HELP_OPT,
        VERSION_OPT,
      ].map((o): [string, string] => [o.flag, o.only ? `${o.only}: ${o.text}` : o.text]),
      (s) => s,
    ),
  );
  lines.push('');
  lines.push(p.bold('例'));
  lines.push(
    ...table(
      [
        ['rikai new auth-flow --title "認証の流れ" < doc.md', '# 資料を作る'],
        ['rikai open auth-flow', '# ブラウザで開く'],
        ['rikai poll auth-flow', '# 「AI に送る」が押されるまで待つ'],
        ['rikai apply auth-flow < reply.json', '# 返信を反映する'],
      ],
      (s) => s,
    ),
  );
  lines.push('');
  lines.push(`コマンドごとの詳しい説明: rikai <コマンド> --help（例: rikai poll --help）`);
  lines.push(`ドキュメント: ${REPO_DOC_URL}`);
  lines.push(`内部用: serve（open が、自動で起動する。直接は使わない）`);
  return `${lines.join('\n')}\n`;
}

function commandHelp(c: CommandDoc, color: boolean): string {
  const p = painter(color);
  const lines: string[] = [`rikai ${c.name} — ${c.summary}`, '', `${p.bold('使い方:')} rikai ${p.cmd(c.usage)}`, ''];
  for (const d of c.detail) lines.push(d);
  lines.push('');
  lines.push(p.bold('オプション'));
  lines.push(
    ...table(
      [...c.options, HELP_OPT].map((o): [string, string] => [o.flag, o.text]),
      (s) => s,
    ),
  );
  if (c.input) {
    lines.push('', p.bold('入力'));
    for (const l of c.input) lines.push(`  ${l}`);
  }
  lines.push('', p.bold('出力'));
  for (const l of c.output) lines.push(`  ${l}`);
  if (c.examples.length) {
    lines.push('', p.bold('例'));
    c.examples.forEach((e, i) => {
      if (i) lines.push('');
      lines.push(`  # ${e.note}`);
      for (const l of e.cmd) lines.push(`  ${l}`);
    });
  }
  if (c.see) lines.push('', `関連: ${c.see}`);
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- 振り分け

/** 本物のコマンドの名前（一覧と、実際の振り分けが、食い違わないことを、テストが確かめる） */
export const COMMAND_NAMES: readonly string[] = COMMANDS.map((c) => c.name);

function unknown(name: string, style: Style): Reply {
  return { stderr: `未知のコマンド: ${name}\n\n${topHelp(style.stderr)}`, code: 1 };
}

/**
 * ヘルプ・バージョンの要求なら、出す文字と終了コードを返す（そうでなければ null：コマンドを実行する）。
 * ここで返すものは、ストアを作らず、プロジェクトに何も書かない。
 *  - `--help`・`-h`・`help [コマンド]`・引数なし → ヘルプ（標準出力・終了コード 0）。`<コマンド> --help` は、そのコマンドの詳しい説明
 *  - `--version`・`-v`・`version` → `rikai <VERSION>`（標準出力・終了コード 0）
 *  - 未知のコマンド（`--help` を付けても）→ 「未知のコマンド: xxx」とヘルプを、標準エラー・終了コード 1
 */
export function infoReply(pos: string[], flags: Flags, style: Style): Reply | null {
  const cmd = pos[0];
  const wantsHelp = !!flags.help || cmd === 'help' || (cmd === undefined && !flags.version);
  const wantsVersion = !!flags.version || cmd === 'version';
  if (!wantsHelp && !wantsVersion) {
    return cmd !== undefined && !COMMAND_NAMES.includes(cmd) ? unknown(cmd, style) : null;
  }
  // `rikai help poll` は、`rikai poll --help` と同じ
  const target = cmd === 'help' ? pos[1] : cmd;
  if (target !== undefined && target !== 'help' && target !== 'version' && !COMMAND_NAMES.includes(target))
    return unknown(target, style);
  if (!wantsHelp) return { stdout: `rikai ${VERSION}\n`, code: 0 };
  const doc = COMMANDS.find((c) => c.name === target);
  return { stdout: doc ? commandHelp(doc, style.stdout) : topHelp(style.stdout), code: 0 };
}
