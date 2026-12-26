// SKILL.md の eval：AI に渡す文章を組み立てる。SKILL.md と references/ は、配布物のファイルを、そのまま読む（写しを持たない）。
// ツールは持たせない前提（1 回の応答）：手順 3 の出力（poll・status）と、`pages` の file の中身を、文章の中に貼る。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Fixture } from './fixture';
import type { EvalCase } from './types';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', 'rikai');

const read = (...p: string[]): string => fs.readFileSync(path.join(SKILL_DIR, ...p), 'utf8');

export function buildPrompt(c: EvalCase, fx: Fixture): string {
  const refs = c.references.map(
    (name) => `<reference file="references/${name}">\n${read('references', name)}\n</reference>`,
  );
  const files = fx.files.map(
    (f) =>
      `### ${f.id}（${f.file}）\n\n\`\`\`\`${f.kind === 'flow' || f.kind === 'board' ? 'json' : f.kind}\n${f.body}\n\`\`\`\``,
  );
  return [
    'あなたは、次の SKILL.md（rikai の手順書）に従って動くエージェントです。',
    '',
    `<skill file="SKILL.md">\n${read('SKILL.md')}\n</skill>`,
    ...refs,
    '',
    '# いまの状況',
    '',
    'ユーザーが「AI に送る」を押し、`rikai poll` が、次の出力で終わりました（手順 3）。直前に実行した `rikai status` の出力も付けます。',
    '',
    '## `rikai status` の出力',
    '',
    `\`\`\`json\n${fx.statusJson}\n\`\`\``,
    '',
    '## `rikai poll` の出力',
    '',
    `\`\`\`json\n${JSON.stringify(fx.feedback, null, 2)}\n\`\`\``,
    '',
    '## `pages` の file の中身',
    '',
    'いまは、ファイルを読むツールがありません。`pages` の `file` は、読み終えたものとして、中身を、ここに貼ります。',
    '',
    ...files,
    '',
    '# あなたの仕事',
    '',
    '手順 4 のとおり、`rikai apply` に標準入力で渡す JSON を、1 つだけ書いてください。',
    '',
    '- 出力は、`json` のコードブロック 1 つだけ。コマンドも、前置きも、説明も書かない。',
    '- ツールは使えません。実行はできません。返信・資料の新版・子ページ・質問は、この JSON の中に書きます。',
    ...(c.expect.board
      ? [
          '- 画像・動画を、開くことも作ることもできません。`composite`・`still` の画像は読めません（`marks` の `bbox`・`at` と、時刻、`caption` などの文字から、判断してください）。素材を作る・直すときは、`assets/` に置いたものとして、`image`・`video`・`takes` に、名前だけを書いてください（この確認では、あなたが書いた名前の素材が、置かれたものとして扱います。生成や外部への送信はしません）。',
        ]
      : []),
  ].join('\n');
}
