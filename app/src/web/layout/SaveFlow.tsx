// フローのページの保存（上のバー `#top`。F77・FL4）：「フロー（JSON）を保存」と「HTML を保存」の 2 つ。**フローでは、Markdown・HTML のソース・PowerPoint・PDF・zip は、出さない**（フローは、Markdown でもスライドでもない：`TopBar.tsx` が、ボタンを出し分ける）。
// - **フロー（JSON）を保存**（`btn-save-flow`）：保存してある原本（`vN.flow.json`）と**同じ文字**を、ファイルにする（`usePage` が返す文字は、`serializeFlow`＝原本の形）。`<トピック>-<ページ>-v<版>.flow.json`。コメントは含まない。
// - **HTML を保存**（`btn-save-html`）：いま見ている版を、**スクリプトなしの、静的な 1 つの文書**（カード＝HTML・線＝SVG）として保存する（`doc/export/exportFlow.ts`：配置は画面と同じ・検査を通ったものだけ）。`<トピック>-<ページ>-v<版>.html`。子ページへのリンクは、含まない。
// 見た目・置き場は、`SaveMarkdown.tsx`・`SaveHtml.tsx` と同じ（アイコンだけの `iconbtn`・並べて比べる画面では出さない）。本文が届くまで・作っている間は、押せない（理由は `title`）。成功のトーストは、HTML だけ（大きさを知らせる）。失敗は、エラーのトースト。
import { Download, FileCode } from 'lucide-react';
import { useRef, useState } from 'react';
import { exportFailureMessage, formatSize } from '../doc/export/exportCommon';
import { exportFlowHtml } from '../doc/export/exportFlow';
import { flowFileName, htmlFileName, saveBlob } from '../lib/download';
import { FLOW_HTML_SAVE_FAILED, htmlSaved, saveFailed, saveSourceWait } from '../lib/messages';
import type { View } from '../lib/view';
import { toast, useUi } from '../store/ui';
import type { SaveSource } from './exportButton';

const JSON_LABEL = 'フロー（JSON）を保存';
const HTML_LABEL = 'HTML を保存';

export function SaveFlow({ view, source }: { view: View; source: SaveSource }) {
  const comparing = useUi((s) => s.compare !== null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  if (comparing) return null;
  const { slug, page, version } = view;
  const { text, failed } = source;
  const jsonName = flowFileName(slug, page, version);
  const htmlName = htmlFileName(slug, page, version);
  const wait = text === undefined ? saveSourceWait(failed) : null;

  const saveHtml = async (src: string): Promise<void> => {
    running.current = true;
    setBusy(true);
    try {
      const { blob } = await exportFlowHtml(src, { title: view.pages[page]?.title ?? slug, version });
      saveBlob(htmlName, blob);
      toast(htmlSaved(formatSize(blob.size), []));
    } catch (e) {
      toast(exportFailureMessage(e, FLOW_HTML_SAVE_FAILED), true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        id="btn-save-flow"
        className="iconbtn"
        title={
          wait ??
          `${JSON_LABEL}：このフローの、いま見ている版（v${version}）を、${jsonName} として保存します（保存してある原本と同じ中身。コメントは含みません）`
        }
        aria-label={JSON_LABEL}
        disabled={text === undefined}
        onClick={() => {
          if (text === undefined) return;
          try {
            saveBlob(jsonName, new Blob([text], { type: 'application/json;charset=utf-8' }));
          } catch {
            toast(saveFailed(JSON_LABEL), true);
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
              `${HTML_LABEL}：このフローの、いま見ている版（v${version}）を、${htmlName} として保存します（スクリプトを含まない、1 つで完結する HTML。子ページへのリンク・コメントは含みません）`)
        }
        aria-label={HTML_LABEL}
        aria-busy={busy || undefined}
        disabled={text === undefined || busy}
        onClick={() => {
          if (text === undefined || running.current) return;
          void saveHtml(text);
        }}
      >
        <FileCode aria-hidden="true" focusable="false" />
      </button>
    </>
  );
}
