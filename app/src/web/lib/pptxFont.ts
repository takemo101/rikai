// 「PowerPoint の書体」の選び（F75）：`ページのまま`（既定：ページの書体〔`ff`〕か `TEXT_FONTS`）と `Google スライド向け`（Noto Sans JP などの名前で書き出す：`doc/export/pptx.ts`）。箱の余裕は、書体の選びと関係なく、どちらにも足す（ADR-0103）。
// 選んだ値は、`rikai-ui` の `pptxFont` に保存する（lib/storage.ts。サーバーには送らない）。**書体の名前を `.pptx` に書くだけ**：フォントのファイルは、同梱も取得もしない（N1）。
// 保存した値の検査は、知らない値・型違いなら既定（`parsePptxFont`）。

export type PptxFont = 'page' | 'google';

export const DEFAULT_PPTX_FONT: PptxFont = 'page';

/** 選べる値（表示の順）・表示名・押す前に読める説明（`title`） */
export const PPTX_FONT_CHOICES = [
  ['page', 'ページのまま', 'ページの書体（保存した環境の書体）の名前で書き出します'],
  [
    'google',
    'Google スライド向け',
    'Noto Sans JP・Noto Serif JP・Roboto Mono の名前で書き出します（書体のファイルは入れません）。文字の箱の余裕は、どちらの選びでも足します。Google スライドで開いた結果は、未確認です',
  ],
] as const satisfies readonly (readonly [PptxFont, string, string])[];

export const PPTX_FONT_LABEL = 'PowerPoint の書体';

/** 保存した値。選べる値のどれかのときだけ。それ以外は、既定 */
export const parsePptxFont = (v: unknown): PptxFont => (v === 'google' ? 'google' : DEFAULT_PPTX_FONT);
