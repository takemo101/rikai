// 選んだカード・線の詳細（F77）：モーダル（`role="dialog"`・`aria-modal="true"`）。選ぶ（1 回押す）だけでは開かない：選んでいるものを、もう一度押す・ダブルクリック・「詳細を見る」で開く（`store/flowSel.ts` の `detail`）。
// カード：種類・担当（`tag`）・色調・題・あらすじ（大きな文字）・**つながる線**（出る線・入る線。押すと、そのカードの詳細へ移る：モーダルの中で前後に移れる。線そのものは、「線」）・**子ページの本文**（あれば：読み取り専用のプレビュー）。
//   ボタン（アプリの部品と同じ：`button.iconbtn`・`ghost`・`primary`。確定の動きが右端：`dialog` の `.dlg-actions` と同じ並び）：右上の「×」（閉じる）・フッター：「コメント」（`ghost`：詳細を閉じて、既存の入力欄を開く）・「ページとして開く」（`primary`：子ページへ移る：コメントできるのは、そちら）。線：両端のカード（押すと、そのカードの詳細へ）・`label`・`condition`（等幅）。
// **子ページのプレビューの安全**：信頼の境界は、返信の本文と同じ（`mdToFragment`〔`PURIFY`：スクリプト・スタイル・フォーム・iframe を落とす〕→ 数式・Mermaid・draw.io を描く。画像は `assets/` だけ・外部の画像は出さない・html-app は、ふつうのコードブロック）。
//   AI の文字を `innerHTML` に入れない（無害化した DocumentFragment を、`replaceChildren` で付ける）。カード・線の文字は、React の文字として出す。HTML・フローの子ページは、プレビューしない（「ページとして開く」から）。
// モーダルの作法（スライドの概観・拡大表示と同じ）：`document.body` へ、ポータルで出す・開いている間は、窓の後ろ（ほかの要素）を `inert`・開いたとき、題にフォーカス・Tab は、窓の中で回る・Esc で閉じる（`lib/escape.ts` の 1 段：変換中〔IME〕は閉じない）・
//   背景を押して閉じる・閉じたら、開いた要素（なくなっていれば、そのカード）へフォーカスを戻す・背景のスクロールを止める・動きを減らす設定では、動かさない（`flow-modal.css`）。新しいキーボードのショートカットは、作らない。
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, FileText, type LucideIcon, X } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePage } from '../api/queries';
import { fillDiagrams, mdToFragment } from '../doc/render';
import { escapeStep } from '../lib/escape';
import { KIND_LABEL, TONE_LABEL } from '../lib/flowNames';
import { isImeKey } from '../lib/keys';
import { navigate } from '../lib/route';
import type { View } from '../lib/view';
import { useFlowSel } from '../store/flowSel';
import { FlowCommentButton } from './FlowCommentButton';
import { cardAnchor, edgeAnchor } from './flowThreads';
import './flow-modal.css';
import type { FlowLayout, LaidCard, LaidEdge } from './laid';

/** Tab で届く要素（窓の中。隠れている・使えないものは除く） */
const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
/** つながる線を、並べる数の上限（出る・入る、それぞれ） */
const LINKS_MAX = 12;

const targetOf = (laid: LaidCard | undefined, edge: LaidEdge | undefined): string => laid?.card.id ?? edge?.id ?? '';
const titleOf = (layout: FlowLayout, id: string): string =>
  layout.cards.find((c) => c.card.id === id)?.card.title ?? id;

export function FlowModal({
  layout,
  view,
  cardEl,
}: {
  layout: FlowLayout;
  view: View;
  /** 閉じたあと、フォーカスを戻す先（そのカードの要素：`id` → 要素の表から） */
  cardEl: (id: string) => HTMLElement | SVGElement | null | undefined;
}) {
  const open = useFlowSel((s) => s.detail);
  const sel = useFlowSel((s) => s.sel);
  const laid = sel?.kind === 'card' ? layout.cards.find((c) => c.card.id === sel.id) : undefined;
  const edge = sel?.kind === 'edge' ? layout.edges.find((e) => e.id === sel.id) : undefined;
  if (!open || (!laid && !edge)) return null;
  return createPortal(<Dialog layout={layout} view={view} laid={laid} edge={edge} cardEl={cardEl} />, document.body);
}

function Dialog({
  layout,
  view,
  laid,
  edge,
  cardEl,
}: {
  layout: FlowLayout;
  view: View;
  laid: LaidCard | undefined;
  edge: LaidEdge | undefined;
  cardEl: (id: string) => HTMLElement | SVGElement | null | undefined;
}) {
  const backdrop = useRef<HTMLDivElement>(null); // 背景の枠（`document.body` の子）：窓の後ろ＝これの兄弟
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const skipRestore = useRef(false); // 「コメント」で、入力欄へ移るとき：フォーカスを、入力欄に任せる
  const first = useRef(targetOf(laid, edge)); // 開いたときの対象
  const picked = useRef<string | null>(null); // 開いたあとに選びが移った（つながる線）とき、戻す先は、いまのカード
  const targetId = targetOf(laid, edge);
  const cardId = laid?.card.id ?? null;

  const close = (): void => useFlowSel.getState().closeDetail();

  // 開いたとき：開く前の要素を控え、窓の後ろを `inert` に・背景のスクロールを止め・題にフォーカス。閉じたとき：すべて戻して、フォーカスを、開いた要素（なければ、そのカード）へ
  useEffect(() => {
    const back =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    const dimmed: Element[] = [];
    const me = backdrop.current;
    if (me?.parentElement) {
      for (const el of me.parentElement.children) {
        if (el === me || el.hasAttribute('inert')) continue;
        el.setAttribute('inert', '');
        dimmed.push(el);
      }
    }
    document.documentElement.classList.add('fl-modal-open');
    head.current?.focus({ preventScroll: true });
    return () => {
      for (const el of dimmed) el.removeAttribute('inert');
      document.documentElement.classList.remove('fl-modal-open');
      if (skipRestore.current) return;
      // 開いたあと、別のカードへ移った（つながる線）なら、そのカードへ。そうでなければ、開いた要素へ
      const moved = picked.current ? cardEl(picked.current) : null;
      const to = moved?.isConnected ? moved : back?.isConnected ? back : null;
      to?.focus({ preventScroll: true });
    };
  }, [cardEl]);

  // 別のカード・線へ移ったとき（つながる線）：題へフォーカス・中身を先頭へ。戻す先を、そのカードにする
  useEffect(() => {
    picked.current = targetId !== first.current ? cardId : null;
    scroller.current?.scrollTo?.({ top: 0 });
    head.current?.focus({ preventScroll: true });
  }, [targetId, cardId]);

  // Esc：閉じる（`lib/escape.ts` の 1 段。変換中は、閉じない）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') escapeStep(e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Tab は、窓の中を回る
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || isImeKey(e.nativeEvent)) return;
    const els = Array.from(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
      (el) => el.tabIndex >= 0,
    );
    const first = els[0];
    const last = els[els.length - 1];
    if (!first || !last) return;
    const at = document.activeElement;
    if (!root.current?.contains(at) || at === root.current) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && (at === first || at === head.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const go = (id: string): void => useFlowSel.getState().select({ kind: 'card', id }, true);
  const goEdge = (id: string): void => useFlowSel.getState().select({ kind: 'edge', id }, true);
  const beforeComment = (): void => {
    skipRestore.current = true;
    close();
  };

  const child = laid?.card.page ? view.pages[laid.card.page] : undefined;
  const label = laid
    ? `カードの詳細：${laid.card.title}`
    : `線の詳細：${edge ? edge.edge.label || `${titleOf(layout, edge.edge.from)} → ${titleOf(layout, edge.edge.to)}` : ''}`;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 背景（窓の外）を押して閉じる（マウスだけ。キーボードは Esc：`lib/escape.ts`・窓の「閉じる」ボタン）
    // biome-ignore lint/a11y/useKeyWithClickEvents: 同上
    <div
      ref={backdrop}
      className="flmodal-back"
      onClick={(e) => {
        if (e.target === e.currentTarget && e.detail < 2) close(); // 背景を押した：閉じる（窓の中を押しても、閉じない。ダブルクリックの 2 回目〔`detail` 2〕は、閉じない：カードを 2 回押して開いたとき、2 回目が、窓の外に当たっても、すぐ閉じない）
      }}
    >
      <div
        ref={root}
        className="flmodal"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-flow-modal={laid ? 'card' : 'edge'}
        onKeyDown={onKeyDown}
      >
        <button type="button" className="iconbtn flm-close" aria-label="閉じる" title="閉じる" onClick={close}>
          <X aria-hidden="true" focusable="false" />
        </button>
        <div className="flm-scroll" ref={scroller}>
          {laid ? (
            <CardBody laid={laid} head={head}>
              <Links laid={laid} layout={layout} onGo={go} onEdge={goEdge} />
              {child ? <ChildPreview view={view} id={laid.card.page ?? ''} /> : null}
            </CardBody>
          ) : edge ? (
            <EdgeBody edge={edge} layout={layout} head={head} onGo={go} />
          ) : null}
        </div>
        <footer className="flm-foot">
          <FlowCommentButton
            view={view}
            anchor={
              laid
                ? cardAnchor(laid.card)
                : edgeAnchor(edge?.id ?? '', edge?.edge ?? { from: '', to: '' }, {
                    cards: layout.cards.map((c) => c.card),
                  })
            }
            onBefore={beforeComment}
            className="ghost"
          />
          {laid && child && laid.card.page ? (
            <button
              type="button"
              className="primary"
              onClick={() => {
                const page = laid.card.page;
                skipRestore.current = true;
                close();
                if (page) navigate(view.slug, page);
              }}
            >
              <FileText aria-hidden="true" focusable="false" />
              ページとして開く
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}

function CardBody({
  laid,
  head,
  children,
}: {
  laid: LaidCard;
  head: React.RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) {
  const { card } = laid;
  return (
    <div className="flm-body">
      <div className="flm-chips">
        <span className="flm-chip flm-kind">{KIND_LABEL[card.kind]}</span>
        {card.tag ? <span className="flm-chip">{card.tag}</span> : null}
        {card.tone && card.tone !== 'neutral' ? <span className="flm-chip">色：{TONE_LABEL[card.tone]}</span> : null}
      </div>
      <h2 className="flm-title" ref={head} tabIndex={-1}>
        {card.title}
      </h2>
      {card.summary ? (
        <p className="flm-sum">{card.summary}</p>
      ) : (
        <p className="flm-nosum">あらすじは、書かれていません。</p>
      )}
      {children}
    </div>
  );
}

function EdgeBody({
  edge,
  layout,
  head,
  onGo,
}: {
  edge: LaidEdge;
  layout: FlowLayout;
  head: React.RefObject<HTMLHeadingElement | null>;
  onGo: (id: string) => void;
}) {
  const { from, to, label, condition } = edge.edge;
  return (
    <div className="flm-body">
      <div className="flm-chips">
        <span className="flm-chip flm-kind">線</span>
      </div>
      <h2 className="flm-title" ref={head} tabIndex={-1}>
        {label || '（ラベルなし）'}
      </h2>
      <p className="flm-ends">
        <button type="button" className="flm-end" onClick={() => onGo(from)}>
          {titleOf(layout, from)}
        </button>
        <span aria-hidden="true">→</span>
        <button type="button" className="flm-end" onClick={() => onGo(to)}>
          {titleOf(layout, to)}
        </button>
      </p>
      {condition ? <p className="flm-cond">{condition}</p> : <p className="flm-nosum">条件は、書かれていません。</p>}
    </div>
  );
}

/** つながる線（カードの詳細だけ）：出る線・入る線。押すと、そのカードの詳細へ移る。小さな「線」は、線そのものの詳細 */
function Links({
  laid,
  layout,
  onGo,
  onEdge,
}: {
  laid: LaidCard | undefined;
  layout: FlowLayout;
  onGo: (id: string) => void;
  onEdge: (id: string) => void;
}) {
  if (!laid) return null;
  const id = laid.card.id;
  const outs = layout.edges.filter((e) => e.edge.from === id);
  const ins = layout.edges.filter((e) => e.edge.to === id);
  if (!outs.length && !ins.length) return null;
  // 矢印は、図の向きに合わせる（上から下なら、出る線は下向き・入る線は上向き）
  const tb = layout.direction === 'TB';
  const list = (items: LaidEdge[], dir: 'out' | 'in', Icon: LucideIcon, name: string): ReactNode =>
    items.length ? (
      <section className="flm-links" aria-label={name}>
        <h3 className="flm-h">
          <Icon aria-hidden="true" focusable="false" />
          {name}
        </h3>
        <ul>
          {items.slice(0, LINKS_MAX).map((e) => {
            const other = dir === 'out' ? e.edge.to : e.edge.from;
            return (
              <li key={e.id}>
                <button type="button" className="flm-link" onClick={() => onGo(other)}>
                  <span className="flm-link-t">{titleOf(layout, other)}</span>
                  {e.edge.label ? <span className="flm-link-l">{e.edge.label}</span> : null}
                </button>
                <button
                  type="button"
                  className="flm-linkedge"
                  aria-label={`線の詳細：${titleOf(layout, e.edge.from)} から ${titleOf(layout, e.edge.to)}`}
                  onClick={() => onEdge(e.id)}
                >
                  線
                </button>
              </li>
            );
          })}
          {items.length > LINKS_MAX ? <li className="flm-more">ほか {items.length - LINKS_MAX} 本</li> : null}
        </ul>
      </section>
    ) : null;
  return (
    <div className="flm-linkwrap">
      {list(outs, 'out', tb ? ArrowDown : ArrowRight, '出る線（このあと）')}
      {list(ins, 'in', tb ? ArrowUp : ArrowLeft, '入る線（このまえ）')}
    </div>
  );
}

/**
 * 子ページの本文のプレビュー（読み取り専用）。Markdown のページだけ：返信の本文と同じ描画・同じ無害化（`mdToFragment`〔`PURIFY`〕→ `fillDiagrams`）。HTML・フローのページは、プレビューしない。
 * 最新版を取る（`usePage`：版は変わらないので、覚える）。**コメントは、「ページとして開く」から**（ここは、読むだけ）
 */
function ChildPreview({ view, id }: { view: View; id: string }) {
  const info = view.pages[id];
  const isMd = !!info && (info.kind === undefined || info.kind === 'md');
  const q = usePage(isMd ? view.slug : null, id, isMd && info ? info.versions : 0);
  const ref = useRef<HTMLDivElement>(null);
  const text = q.data;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || text === undefined) return;
    el.replaceChildren(mdToFragment(text, { slug: view.slug, kind: 'reply' }));
    void fillDiagrams(el);
  }, [text, view.slug]);
  if (!info) return null;
  return (
    <section className="flm-child" aria-label={`子ページ「${info.title}」のプレビュー`}>
      <h3 className="flm-h">
        <FileText aria-hidden="true" focusable="false" />
        子ページ「{info.title}」<span className="flm-ro">読み取り専用のプレビュー</span>
      </h3>
      {!isMd ? (
        <p className="flm-nosum">
          {info.kind === 'html' ? 'HTML のページ' : 'フローのページ'}です。「ページとして開く」から見られます。
        </p>
      ) : q.isError ? (
        <p className="flm-nosum" role="alert">
          子ページを読み込めませんでした。「ページとして開く」から見てください。
        </p>
      ) : text === undefined ? (
        <p className="flm-nosum" role="status">
          読み込んでいます…
        </p>
      ) : (
        <div className="flm-md md" ref={ref} />
      )}
    </section>
  );
}
