// フローのページの保存（上のバー `#top`。F77）：「フロー（JSON）を保存」と「HTML を保存」の 2 つ。**フローでは、Markdown・HTML のソース・PowerPoint・PDF・zip は、出さない**（フローは、Markdown でもスライドでもない：`TopBar.tsx` が、ボタンを出し分ける）。
// - **フロー（JSON）を保存**（`btn-save-flow`）：保存してある原本（`vN.flow.json`）と**同じ文字**を、ファイルにする（`usePage` が返す文字は、`serializeFlow`＝原本の形）。`<トピック>-<ページ>-v<版>.flow.json`。コメントは含まない。
// - **HTML を保存**（`btn-save-html`）：いま見ている版を、**動く 1 枚の HTML**として保存する（`doc/export/exportFlow.ts`）：画面と同じ操作で、全画面で拡大縮小・移動でき（ホイール＝移動・Ctrl／⌘＋ホイール＝拡大縮小）、カードを押すと選べて、もう一度押すと、そのカードの詳細（子ページ：**最新の版**の Markdown を、書き出すときに取って、描いて入れる）がモーダルで開く。左のカード一覧（矢印キー）からも選べる。ライト・ダークを選べる。
//   配置は画面と同じ・スクリプトは定数 1 つ・検査を通ったものだけ。`<トピック>-<ページ>-v<版>.html`。コメントは含まない。子ページが取れなければ、保存しない（エラーのトースト）。上限（ページ数・大きさ）を超えた子ページは、含めず、トーストで知らせる。
// ボタンの組は `SaveDataPage.tsx`（ボードと共通）。ここは、フローの定数だけ。
import { formatSize } from '../doc/export/exportCommon';
import { exportFlowHtml } from '../doc/export/exportFlow';
import { DOC_BYTES_MAX, DOC_PAGES_MAX } from '../doc/export/exportFlowPages';
import { flowFileName } from '../lib/download';
import { FLOW_HTML_SAVE_FAILED, flowHtmlSaved } from '../lib/messages';
import type { View } from '../lib/view';
import type { SaveSource } from './exportButton';
import { SaveDataPage, type SaveDataSpec } from './SaveDataPage';

const JSON_LABEL = 'フロー（JSON）を保存';
const HTML_LABEL = 'HTML を保存';

const SPEC: SaveDataSpec = {
  jsonId: 'btn-save-flow',
  jsonLabel: JSON_LABEL,
  jsonTitle: (version, name) =>
    `${JSON_LABEL}：このフローの、いま見ている版（v${version}）を、${name} として保存します（保存してある原本と同じ中身。コメントは含みません）`,
  jsonFileName: flowFileName,
  htmlLabel: HTML_LABEL,
  htmlTitle: (version, name) =>
    `${HTML_LABEL}：このフローの、いま見ている版（v${version}）を、${name} として保存します（1 つで完結する HTML：全画面で拡大縮小・移動でき〔画面と同じ操作〕、カードを押すと選べて、もう一度押すと、詳細〔子ページ：最新の版の Markdown〕がモーダルで開きます。左のカード一覧からも選べます。ライト・ダークも選べます。コメントは含みません）`,
  htmlFailed: FLOW_HTML_SAVE_FAILED,
  exportHtml: async (src, meta, view) => {
    const { blob, docs, failed: lost } = await exportFlowHtml(src, meta, view);
    const saved = flowHtmlSaved(formatSize(blob.size), docs, lost, { pages: DOC_PAGES_MAX, bytes: DOC_BYTES_MAX });
    return { blob, saved };
  },
};

export const SaveFlow = ({ view, source }: { view: View; source: SaveSource }) => (
  <SaveDataPage spec={SPEC} view={view} source={source} />
);
