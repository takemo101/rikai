// フローのページの保存（上のバー `#top`。F77・FL4）：「フロー（JSON）を保存」と「HTML を保存」の 2 つ。**フローでは、Markdown・HTML のソース・PowerPoint・PDF・zip は、出さない**（フローは、Markdown でもスライドでもない：`TopBar.tsx` が、ボタンを出し分ける）。
// - **フロー（JSON）を保存**（`btn-save-flow`）：保存してある原本（`vN.flow.json`）と**同じ文字**を、ファイルにする（`usePage` が返す文字は、`serializeFlow`＝原本の形）。`<トピック>-<ページ>-v<版>.flow.json`。コメントは含まない。
// - **HTML を保存**（`btn-save-html`）：いま見ている版を、**動く 1 枚の HTML**として保存する（`doc/export/exportFlow.ts`）：画面と同じ操作で、全画面で拡大縮小・移動でき（ホイール＝移動・Ctrl／⌘＋ホイール＝拡大縮小）、カードを押すと選べて、もう一度押すと、そのカードの詳細（子ページ：**最新の版**の Markdown を、書き出すときに取って、描いて入れる）がモーダルで開く。左のカード一覧（矢印キー）からも選べる。ライト・ダークを選べる。
//   配置は画面と同じ・スクリプトは定数 1 つ・検査を通ったものだけ。`<トピック>-<ページ>-v<版>.html`。コメントは含まない。子ページが取れなければ、保存しない（エラーのトースト）。上限（ページ数・大きさ）を超えた子ページは、含めず、トーストで知らせる。
// 見た目・置き場は、`SaveMarkdown.tsx`・`SaveHtml.tsx` と同じ（アイコンだけの `iconbtn`・並べて比べる画面では出さない）。本文が届くまで・作っている間は、押せない（理由は `title`）。成功のトーストは、HTML だけ（大きさを知らせる）。失敗は、エラーのトースト。
import { Download, FileCode } from 'lucide-react';
import { useRef, useState } from 'react';
import { exportFailureMessage, formatSize } from '../doc/export/exportCommon';
import { exportFlowHtml } from '../doc/export/exportFlow';
import { DOC_BYTES_MAX, DOC_PAGES_MAX } from '../doc/export/exportFlowPages';
import { flowFileName, htmlFileName, saveBlob } from '../lib/download';
import { FLOW_HTML_SAVE_FAILED, flowHtmlSaved, saveFailed, saveSourceWait } from '../lib/messages';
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
      const {
        blob,
        docs,
        failed: lost,
      } = await exportFlowHtml(src, { title: view.pages[page]?.title ?? slug, version }, view);
      saveBlob(htmlName, blob);
      const saved = flowHtmlSaved(
        formatSize(blob.size),
        docs,
        lost,
        `${DOC_PAGES_MAX} ページ・${DOC_BYTES_MAX / 1024 / 1024} MB`,
      );
      toast(saved.text, saved.warn);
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
              `${HTML_LABEL}：このフローの、いま見ている版（v${version}）を、${htmlName} として保存します（1 つで完結する HTML：全画面で拡大縮小・移動でき〔画面と同じ操作〕、カードを押すと選べて、もう一度押すと、詳細〔子ページ：最新の版の Markdown〕がモーダルで開きます。左のカード一覧からも選べます。ライト・ダークも選べます。コメントは含みません）`)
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
