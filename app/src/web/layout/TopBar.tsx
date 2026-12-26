// 上のバー（`#top`）：左の一覧の開閉・題・「Markdown を保存」（HTML のページは「HTML のソースを保存」。**スライドのあるページでは、その場所が「PowerPoint で保存」**）・「HTML を保存」・「PDF で保存」（スライドのあるページだけ）・通知・「表示」・最大表示・外観・状態の札（接続・あなたの番・AI の返信待ち…）・「AI に送る」（未送信の数つき）・終了。
// フローのページ（F77）では、保存は「フロー（JSON）を保存」と「HTML を保存」だけ（`SaveFlow.tsx`）：Markdown・HTML のソース・PowerPoint・PDF は出さない。
// ボードのページ（F78・F80）では、保存は「ボード（JSON）を保存」と「HTML を保存」だけ（`SaveBoard.tsx`）：同じく、ほかは出さない。
// 進み具合（解決 N/M・回答 K/L）は、ここには出さない（左のトピック行だけ）。未送信の数も、札ではなく、「AI に送る」のボタンが持つ。
import { Copy, LogOut, Maximize2, Monitor, Moon, PanelLeft, Send, Sun, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { VERSION } from '../../shared/version';
import { trunc } from '../lib/dom';
import { OFFLINE_HINT, STALE_SERVER_CHIP, STALE_SERVER_HINT } from '../lib/messages';
import { loadSendHintSeen, saveSendHintSeen } from '../lib/storage';
import { nextTheme, THEME_LABEL, useResolvedTheme } from '../lib/theme';
import { submitOffReason } from '../lib/turn';
import { isBoardPage, isFlowPage, type View } from '../lib/view';
import { toast, useUi } from '../store/ui';
import { AiProgress } from './AiProgress';
import { type SaveSource, usePdfButton, usePptxButton } from './exportButton';
import { sideAutoHidden, usePanelGeometry } from './geometry';
import { NotifyBell } from './NotifyBell';
import { SaveBoard } from './SaveBoard';
import { SaveFlow } from './SaveFlow';
import { SaveHtml } from './SaveHtml';
import { SaveMarkdown } from './SaveMarkdown';
import { SavePdf } from './SavePdf';
import { SavePptx } from './SavePptx';
import type { ServerStatus } from './status';
import { TurnPill } from './TurnPill';
import { useDeckPage } from './useDeckPage';
import { useTurn } from './useTurn';
import { ViewMenu } from './ViewMenu';

export interface TopBarProps {
  view: View | null;
  status: ServerStatus;
  /** 「Markdown を保存」「HTML を保存」「フロー・ボード（JSON）を保存」が使う、いま見ているページ・版の本文（なければ、ボタンを出さない） */
  save?: SaveSource;
  /** AI の進捗メッセージ（`rikai progress`。見ているトピックのものだけ。なければ null） */
  aiNote?: string | null;
  /** 画面のエージェントの札（使えないサーバーでは null） */
  agentChip?: ReactNode;
  /** ターミナルのエージェントへ伝える「コピー」の案内を出す（画面のエージェントを選んでいる間は出さない） */
  copyHint?: boolean;
}

/** Claude Code 以外のエージェントへの案内。見える文字で出すのは、初めての待ちだけ（以後は、コピーのボタンの title・説明に） */
const OTHER_AGENT_HINT = 'Claude Code 以外は「rikai に送りました」と伝えてください';

export function TopBar({ view, status, save, aiNote = null, agentChip = null, copyHint = true }: TopBarProps) {
  const { sideShown, drawer, autoHidden } = usePanelGeometry();
  const sideVisible = autoHidden ? drawer : sideShown;
  const theme = useUi((s) => s.ui.theme);
  const ThemeIcon = { system: Monitor, light: Sun, dark: Moon }[theme];
  // システム（自動）のときは、いま、描かれている外観も言う（絵は、モニターだけで、ライトかダークか、分からないため）
  const resolved = useResolvedTheme();
  const nowIs = theme === 'system' ? `いまは${THEME_LABEL[resolved]}。` : '';
  const themeLabel = `外観：${THEME_LABEL[theme]}。${nowIs}押すと、${THEME_LABEL[nextTheme(theme)]}にします`;
  const comparing = useUi((s) => s.compare !== null);
  // スライドのあるページ（deck）：「HTML のソースを保存」（`SaveMarkdown`）は出さず、その場所に「PowerPoint で保存」を置く（ソースの `vN.html` は、橋・土台がなく、開くと 1920px 固定のスライドが縦に並んで崩れる）。
  // 枠が届く前から、ソースの字句の検査（枠が deck になる条件と同じ）で決める：枠が届くまで、崩れるソースのボタンを、出さない（出して、消さない）
  const deckPage = useDeckPage(view, save?.text);
  const flowPage = !!view && isFlowPage(view); // フローのページ（F77）：保存は「フロー（JSON）」と「HTML」の 2 つだけ（`SaveFlow`）。Markdown・HTML のソース・PowerPoint・PDF は、出さない
  const boardPage = !!view && isBoardPage(view); // ボードのページ（F78・F80）：保存は「ボード（JSON）を保存」と「HTML を保存」の 2 つだけ（`SaveBoard`）。Markdown・HTML のソース・PowerPoint・PDF は、出さない
  const pptx = usePptxButton(view); // 狭い窓では、「表示」のメニューの中に出す（上のバーの `SavePptx` は、CSS で隠れる）
  const pdf = usePdfButton(view, save?.text, deckPage); // 「PDF で保存」：スライドのあるページだけ。狭い窓では、「表示」のメニューの中に出す（上のバーの `SavePdf` は、CSS で隠れる）
  const topic = view?.topic;
  const unsent = topic?.unsent ?? 0;
  const pending = !!topic?.meta.pending?.length;
  const turn = useTurn(view); // 未送信を含む（「AI に送る」の理由・輪）
  const baseTurn = useTurn(view, true); // 札は、未送信を除いた状態（未送信は、「AI に送る」の数）
  // 下書きだけがあって、ほかに言うことがない（未解決だけ）とき：札は出さない（「未解決 n」を、書いた直後に出さない）
  const pillTurn = turn?.kind === 'unsent' && baseTurn?.kind === 'open' ? null : baseTurn;
  // Submit が押せない理由（押せるときは null）：`title`（押せなくても、上に置くと出る）と、読み上げの説明
  // 終了したトピック（閲覧専用：F54）は、未送信があっても、送れない
  const closed = !!topic?.meta.closed;
  const offReason = topic && unsent && !closed ? null : submitOffReason(turn);

  // 案内（Claude Code 以外）：初めて「AI の返信待ち」になったときだけ、見える文字で出す。待ちが終わったら、しまう（以後は、title・説明だけ）
  // 終了したトピックは、待ちの round が残っていても、AI は待っていない（`peek` は closed を返す）：案内も「コピー」も出さない（「初めて」の記録も使わない）
  const waiting = copyHint && !status.offline && !status.error && pending && !closed && !!view;
  const [hintOpen, setHintOpen] = useState(false);
  useEffect(() => {
    if (!waiting) {
      setHintOpen(false);
      return;
    }
    if (loadSendHintSeen()) return;
    saveSendHintSeen();
    setHintOpen(true);
  }, [waiting]);

  return (
    <header id="top">
      <button
        id="btn-side"
        type="button"
        title="左の一覧を、しまう／出す"
        aria-label="左の一覧を、しまう／出す"
        aria-expanded={sideVisible}
        onClick={() => useUi.getState().toggleSide(sideAutoHidden(window.innerWidth))}
      >
        <PanelLeft aria-hidden="true" focusable="false" />
      </button>
      <div className="brand" title={`rikai v${VERSION}`}>
        rikai
      </div>
      <div id="top-title">{topic ? topic.meta.title : ''}</div>
      <div className="spacer" />
      {view && save && flowPage ? <SaveFlow view={view} source={save} /> : null}
      {view && save && boardPage ? <SaveBoard view={view} source={save} /> : null}
      {view && save && !deckPage && !flowPage && !boardPage ? <SaveMarkdown view={view} source={save} /> : null}
      <SavePptx pptx={pptx} />
      {view && save && !flowPage && !boardPage ? <SaveHtml view={view} source={save} /> : null}
      <SavePdf pdf={pdf} />
      <NotifyBell />
      <ViewMenu
        canMax={!!view && !comparing}
        pptx={pptx.show ? pptx : null}
        pdf={pdf.show ? pdf : null}
        agent={!!agentChip}
      />
      {view && !comparing ? (
        <button
          id="btn-max"
          type="button"
          className="iconbtn"
          title="最大表示：左の一覧・右のコメント欄・上のバーを畳んで、本文を窓いっぱいに広げます（一覧・コメントは、端の取っ手から、重ねて開けます）"
          aria-label="最大表示"
          onClick={() => useUi.getState().enterMax()}
        >
          <Maximize2 aria-hidden="true" focusable="false" />
        </button>
      ) : null}
      <button
        id="btn-theme"
        type="button"
        className="iconbtn"
        title={themeLabel}
        aria-label={themeLabel}
        data-theme-mode={theme}
        onClick={() => useUi.getState().setTheme(nextTheme(theme))}
      >
        <ThemeIcon aria-hidden="true" focusable="false" />
      </button>
      {agentChip}
      <div id="top-status">
        <AiProgress note={aiNote} />
        {status.offline ? (
          <span className="chip warn" title={OFFLINE_HINT}>
            <TriangleAlert aria-hidden="true" focusable="false" />
            <span className="chip-t">サーバーに接続できません</span>
          </span>
        ) : status.stale ? (
          <span className="chip warn" title={STALE_SERVER_HINT}>
            <TriangleAlert aria-hidden="true" focusable="false" />
            <span className="chip-t">{STALE_SERVER_CHIP}</span>
          </span>
        ) : status.error ? (
          <span className="chip warn" title={status.error}>
            <TriangleAlert aria-hidden="true" focusable="false" />
            <span className="chip-t">サーバーのエラー: {trunc(status.error, 40)}</span>
          </span>
        ) : view && pillTurn ? (
          <TurnPill view={view} turn={pillTurn} />
        ) : null}
        {waiting && view ? (
          <>
            {hintOpen ? <span className="hint">{OTHER_AGENT_HINT}</span> : null}
            <button
              type="button"
              className="ghost small"
              title={`AI に伝える文を、コピーする。${OTHER_AGENT_HINT}`}
              onClick={() => {
                navigator.clipboard
                  .writeText(`rikai(${view.slug})に送りました。rikai pull ${view.slug} で読んで返信してください`)
                  .then(() => toast('コピーしました'))
                  .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e), true));
              }}
            >
              <Copy aria-hidden="true" focusable="false" />
              コピー
            </button>
          </>
        ) : null}
      </div>
      {/* 押せないとき：理由を、ボタンを包む `span` の title（無効のボタンは、マウスを受けないので、上に置いても出ないことがある）と、読み上げの説明（`aria-describedby`）で言う */}
      <span id="submit-wrap" {...(offReason ? { title: offReason } : {})}>
        <button
          id="btn-submit"
          type="button"
          className={turn?.kind === 'unsent' ? 'primary attn' : 'primary'}
          disabled={!topic || !unsent || closed}
          {...(offReason ? { 'aria-describedby': 'submit-why', title: offReason } : {})}
          onClick={() => {
            if (topic && unsent && !closed) useUi.getState().openDialog('submit');
          }}
        >
          <Send aria-hidden="true" focusable="false" />
          {unsent && !closed ? `AI に送る（${unsent}）` : 'AI に送る'}
        </button>
        {offReason ? (
          <span id="submit-why" className="turn-sr">
            {offReason}
          </span>
        ) : null}
      </span>
      {closed ? null : (
        <button
          id="btn-end"
          type="button"
          className="ghost"
          title="レビューを終了する"
          onClick={() => useUi.getState().openDialog('end')}
        >
          <LogOut aria-hidden="true" focusable="false" />
          終了
        </button>
      )}
    </header>
  );
}
