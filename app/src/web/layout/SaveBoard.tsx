// ボードのページの保存（上のバー `#top`。F80・BD4）：「ボード（JSON）を保存」と「HTML を保存」の 2 つ。**ボードでは、Markdown・HTML のソース・PowerPoint・PDF・zip は、出さない**（ボードは、Markdown でもスライドでもない：`TopBar.tsx` が、ボタンを出し分ける）。
// - **ボード（JSON）を保存**（`btn-save-board`）：保存してある原本（`vN.board.json`）と**同じ文字**を、ファイルにする（`usePage` が返す文字は、`serializeBoard`＝原本の形：画像の参照は、名前のまま。画像のファイルは含まない）。`<トピック>-<ページ>-v<版>.board.json`。コメント・印は含まない。
// - **HTML を保存**（`btn-save-html`）：いま見ている版を、**動く 1 枚の HTML**として保存する（`doc/export/exportBoard.ts`）：画面と同じ見え方・同じ操作で、グリッド・ストリップ・フォーカスを見られる（画像は、HTML の中に入る）。ライト・ダークも選べる。`<トピック>-<ページ>-v<版>.html`。
//   コメント・印・書き込み・比較は含まない。画像が大きすぎれば、保存しない（エラーのトースト）。読み込めなかった画像は、「画像がありません」の札にして保存し、トーストで知らせる。
// 見た目・置き場は、`SaveFlow.tsx`・`SaveMarkdown.tsx`・`SaveHtml.tsx` と同じ（アイコンだけの `iconbtn`・並べて比べる画面では出さない）。本文が届くまで・作っている間は、押せない（理由は `title`）。成功のトーストは、HTML だけ（大きさを知らせる）。失敗は、エラーのトースト。
import { Download, FileCode } from 'lucide-react';
import {
  BOARD_EXPORT_BYTES_MAX,
  BOARD_HTML_LABEL,
  BOARD_HTML_SAVE_FAILED,
  BOARD_JSON_LABEL,
  boardHtmlSaved,
} from '../doc/export/boardExportText';
import { exportBoardHtml } from '../doc/export/exportBoard';
import { formatSize } from '../doc/export/exportCommon';
import { boardFileName, htmlFileName, saveBlob } from '../lib/download';
import { saveFailed, saveSourceWait } from '../lib/messages';
import type { View } from '../lib/view';
import { toast, useUi } from '../store/ui';
import { type SaveSource, useSaveRun } from './exportButton';

export function SaveBoard({ view, source }: { view: View; source: SaveSource }) {
  const comparing = useUi((s) => s.compare !== null);
  const { busy, run } = useSaveRun();
  if (comparing) return null;
  const { slug, page, version } = view;
  const { text, failed } = source;
  const jsonName = boardFileName(slug, page, version);
  const htmlName = htmlFileName(slug, page, version);
  const wait = text === undefined ? saveSourceWait(failed) : null;

  const saveHtml = (src: string): Promise<void> =>
    run(async () => {
      const { blob, failed: lost } = await exportBoardHtml(
        src,
        { title: view.pages[page]?.title ?? slug, version },
        view,
      );
      saveBlob(htmlName, blob);
      const saved = boardHtmlSaved(formatSize(blob.size), lost);
      toast(saved.text, saved.warn);
    }, BOARD_HTML_SAVE_FAILED);

  return (
    <>
      <button
        type="button"
        id="btn-save-board"
        className="iconbtn"
        title={
          wait ??
          `${BOARD_JSON_LABEL}：このボードの、いま見ている版（v${version}）を、${jsonName} として保存します（保存してある原本と同じ中身。画像のファイルは含みません〔画像は名前のまま〕。コメント・印は含みません）`
        }
        aria-label={BOARD_JSON_LABEL}
        disabled={text === undefined}
        onClick={() => {
          if (text === undefined) return;
          try {
            saveBlob(jsonName, new Blob([text], { type: 'application/json;charset=utf-8' }));
          } catch {
            toast(saveFailed(BOARD_JSON_LABEL), true);
          }
        }}
      >
        <Download aria-hidden="true" focusable="false" />
      </button>
      <button
        type="button"
        id="btn-save-html"
        className="iconbtn"
        title={
          busy
            ? 'HTML を作成しています'
            : (wait ??
              `${BOARD_HTML_LABEL}：このボードの、いま見ている版（v${version}）を、${htmlName} として保存します（1 つで完結する HTML：画像も入ります〔${BOARD_EXPORT_BYTES_MAX / 1024 / 1024} MB まで〕。グリッド・ストリップ・フォーカスを、画面と同じ操作で見られます。ライト・ダークも選べます。コメント・印・比較は含みません）`)
        }
        aria-label={BOARD_HTML_LABEL}
        aria-busy={busy || undefined}
        disabled={text === undefined || busy}
        onClick={() => {
          if (text === undefined) return;
          void saveHtml(text);
        }}
      >
        <FileCode aria-hidden="true" focusable="false" />
      </button>
    </>
  );
}
