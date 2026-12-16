// 新しいコメントの入力欄（`.thread.composer`）。対象（本文の点線の部分）の引用・書きかけの文・画像・「コメントを追加」・「やめる」。
// 開く（対象を選んだ・選び直した）たびに、欄にフォーカスを移し、カードを真ん中へ。
import { Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useMutations } from '../api/mutations';
import { FrameMetaChip } from '../htmlapp/FrameMetaChip';
import { effectiveFrameMeta } from '../htmlapp/frameMeta';
import { isModEnter } from '../lib/keys';
import type { View } from '../lib/view';
import type { BlockEl } from '../store/doc';
import { COMPOSER_IMG_KEY } from '../store/slices/composer';
import { type ComposerState, toast, useUi } from '../store/ui';
import { caretAtEnd } from './caret';
import { AttachButton, ImageBar } from './ImageBar';
import { toggleQuickLabel } from './logic';
import { usePanel } from './panelContext';
import { QuickLabels } from './QuickLabels';
import { Quote } from './Quote';
import { useDraftImgs, useImageAttach } from './useImageAttach';
import { useSendGuard } from './useSendGuard';

interface Props {
  view: View;
  composer: ComposerState;
  /** 入力中の対象を、本文で強調した要素（DocModel.pending）。見つからなければ null */
  pending: BlockEl | null;
  /** 個別表示（F43）の、右のドックの入力欄か。下書き・対象は、パネルの入力欄と同じ状態。個別表示が開いている間は、ドックのものだけが、フォーカスを受ける */
  dock?: boolean;
}

export function Composer({ view, composer, pending, dock = false }: Props) {
  const a = composer.anchor;
  const slug = view.slug;
  const draft = useUi((s) => s.drafts.composer);
  const imgs = useDraftImgs(COMPOSER_IMG_KEY);
  const { comment } = useMutations();
  const { afterComment } = usePanel();
  const { handlers } = useImageAttach(COMPOSER_IMG_KEY, slug);
  const card = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const guard = useSendGuard();
  // 枠から取った情報（F45）：本文には書かず、情報の行に出す・メッセージの `frameMeta` として送る。札も、これの有無で決める（本文の見出しの行には、頼らない）
  const meta = effectiveFrameMeta(composer.frameMeta, composer.regionImg, imgs);
  const fromFrame = !!meta;

  // 対象を選び直すたびに（id が変わるたびに）、欄へ移す
  // biome-ignore lint/correctness/useExhaustiveDependencies: id が変わったときだけ（本文は、使わない）
  useEffect(() => {
    if (!dock && useUi.getState().lightbox?.focus) return; // 個別表示の間は、窓の後ろのパネルの入力欄に、フォーカスを移さない
    area.current?.focus();
    caretAtEnd(area.current);
    card.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [composer.id]);

  // 枠から取った情報だけでは、送れない（本文は、利用者の言葉）：知らせて、入力欄へ戻す
  const onEmpty = meta
    ? () => {
        toast('コメントの本文を書いてください（枠から取った情報だけでは追加できません）', true);
        area.current?.focus();
      }
    : undefined;

  // 問いのチップ：欄の文に足し（空なら、そのまま。すでに入っている問いは、取り除く）、カーソルを末尾に置いて、欄へフォーカスを戻す。送らない
  const pickLabel = (text: string): void => {
    flushSync(() => useUi.getState().setComposerDraft(toggleQuickLabel(useUi.getState().drafts.composer, text)));
    const el = area.current;
    if (!el) return;
    el.focus();
    caretAtEnd(el);
    el.scrollTop = el.scrollHeight;
  };

  const submit = (): Promise<void> =>
    guard({ draft, imgCount: imgs.length, onEmpty }, async (text) => {
      const composerId = composer.id;
      const images = [...imgs];
      const sent = { text: draft, imgs: images }; // 送った分（保存できたとき、書きかけから、この分だけを取り除く）
      await comment(
        {
          topic: slug,
          page: view.page,
          version: view.version,
          anchor: a,
          text,
          images,
          ...(meta ? { frameMeta: meta } : {}),
        },
        {
          // 保存できた：送った分の書きかけを消す（取り直しが遅れても、もう一度押して、二重に保存されない。送っている間に足した分は、残す）。入力欄は、追加したカードが届いてから閉じる
          onOk: (res) => {
            useUi.getState().settleComposerSend(composerId, sent);
            afterComment(res.thread, composerId);
          },
        },
      );
    });

  return (
    <div className="thread composer" ref={card} {...(fromFrame ? { 'data-from-frame': '' } : {})}>
      <div className="th-head">
        <span className="no pending" title="本文の、点線の部分へのコメントです">
          新
        </span>
        <Quote anchor={a} text={a.quote || a.label} />
        {dock && a.rect ? <div className="hint">選んだ範囲（ステージの、点線の枠）へのコメントです</div> : null}
        {!dock && pending ? (
          <div className="hint">
            {a.rect
              ? '本文の、点線の枠へのコメントです（枠は、ドラッグで動かし、角・辺で大きさを変えられます）'
              : '本文の、点線の部分へのコメントです'}
          </div>
        ) : null}
      </div>
      {meta ? <FrameMetaChip meta={meta} onRemove={() => useUi.getState().removeFrameMeta()} /> : null}
      <textarea
        ref={area}
        rows={3}
        data-key="composer"
        placeholder="わからない点・確認したい点・直してほしい点（⌘/Ctrl+Enter で追加。画像は、貼り付け・ドラッグでも）"
        value={draft}
        onChange={(e) => useUi.getState().setComposerDraft(e.target.value)}
        onKeyDown={(e) => {
          if (isModEnter(e.nativeEvent)) {
            e.preventDefault();
            void submit();
          }
        }}
        {...handlers}
      />
      <QuickLabels draft={draft} onPick={pickLabel} />
      <ImageBar imgKey={COMPOSER_IMG_KEY} slug={slug} />
      <div className="row">
        <AttachButton imgKey={COMPOSER_IMG_KEY} slug={slug} />
        <button
          type="button"
          className="primary small"
          title="コメントを、下書きに追加します（まだ AI には送られません）"
          onClick={() => void submit()}
        >
          <Plus aria-hidden="true" focusable="false" />
          コメントを追加
        </button>
        <button type="button" className="ghost small" onClick={() => useUi.getState().closeComposer()}>
          やめる
        </button>
      </div>
      <div className="hint composer-note">追加しても、まだ AI には送られません（「AI に送る」で送ります）</div>
    </div>
  );
}
