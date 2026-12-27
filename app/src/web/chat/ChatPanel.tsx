// チャット「AI に聞く」（F93）：この資料（コメントへの返信と同じ会話）か、全体の会話。
// AI の答え・途中の文は非信頼：`ReplyBody`（PURIFY）だけを通す。人の文・引用・エラーは、文字のまま。
import { LoaderCircle, X } from 'lucide-react';
import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AgentView } from '../../shared/agent';
import { CHAT_PROJECT, CHAT_QUOTE_MAX, CHAT_TEXT_MAX, type ChatAiMessage, type ChatMessage } from '../../shared/chat';
import { confirmedChoice, finalText, nowText } from '../agent/labels';
import { useAgentActions } from '../api/agent';
import { useChat, useChatActions } from '../api/chat';
import { isModEnter } from '../lib/keys';
import { READ_ONLY_REASON } from '../lib/messages';
import { navigate } from '../lib/route';
import type { View } from '../lib/view';
import { ReplyBody } from '../panel/ReplyBody';
import { useBoardSel } from '../store/boardSel';
import type { ChatScope } from '../store/slices/chat';
import { useUi } from '../store/ui';

const NOTE: Record<ChatScope, string> = {
  doc: 'この資料の会話。コメントへの返信と同じ会話です。',
  all: 'プロジェクト全体の会話。資料の会話とは別です。',
};
const HINT: Record<ChatScope, string> = { doc: 'この資料について聞く', all: 'プロジェクト全体について聞く' };
const EMPTY: Record<ChatScope, string> = {
  doc: '資料の内容を聞いたり、まとめや直しを頼めます。',
  all: 'プロジェクトのことや、次に作る資料を相談できます。',
};
const SUGGEST: Record<ChatScope, readonly string[]> = {
  doc: ['全体を 3 行でまとめて', 'つまずきやすい点は？', '用語を説明して'],
  all: ['このプロジェクトは何をするもの？', '次に読むとよい所は？', '作るとよい資料を挙げて'],
};
const APPLY_TEXT = 'いまの説明を資料に反映して';

export function ChatPanel({ view, agent }: { view: View | null; agent: AgentView }) {
  const chosen = useUi((s) => s.chatScope);
  const scope: ChatScope = view ? chosen : 'all';
  const topic = scope === 'doc' && view ? view.slug : null;
  const key = topic ?? CHAT_PROJECT;
  const chat = useChat(topic);
  const actions = useChatActions();
  const messages = chat.data?.messages ?? [];
  const pending = messages.filter(
    (m): m is ChatAiMessage => m.role === 'ai' && (m.state === 'work' || m.state === 'wait'),
  );
  const stoppable = pending.find((m) => m.state === 'work') ?? pending[0];
  const choice = confirmedChoice(agent);
  const closed = scope === 'doc' && !!view?.readOnly;
  const canAsk = !!choice && !closed;
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // 別の会話に替えたら、一番下から
  // biome-ignore lint/correctness/useExhaustiveDependencies: key が変わったことだけが必要
  useLayoutEffect(() => {
    stick.current = true;
  }, [key]);
  // 下端にいる間は、新しい発言・途中の文を追う
  // biome-ignore lint/correctness/useExhaustiveDependencies: 中身が変わったときに、下端へ
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [key, chat.data, agent.log]);

  /** `fromDraft`：入力欄の文を送る（送れたら、下書きを消す。送れなかったら、残す） */
  const send = async (raw: string, fromDraft: boolean): Promise<void> => {
    const text = raw.trim();
    if (!text || sending) return;
    const quote = useUi.getState().chatQuotes[key] ?? '';
    setSending(true);
    stick.current = true;
    const ok = await actions.send({
      ...(topic !== null && view ? { topic, page: view.page } : {}),
      text,
      ...(quote ? { quote: quote.slice(0, CHAT_QUOTE_MAX) } : {}),
    });
    setSending(false);
    if (!ok) return;
    const ui = useUi.getState();
    if (fromDraft && ui.chatDrafts[key] === raw) ui.setChatDraft(key, '');
    if (ui.chatQuotes[key] === quote) ui.setChatQuote(key, '');
  };

  return (
    <div className="chat">
      <div className="chat-scope">
        <fieldset className="chat-seg" aria-label="聞く対象">
          {view ? (
            <button type="button" aria-pressed={scope === 'doc'} onClick={() => useUi.getState().setChatScope('doc')}>
              この資料
            </button>
          ) : null}
          <button type="button" aria-pressed={scope === 'all'} onClick={() => useUi.getState().setChatScope('all')}>
            全体
          </button>
        </fieldset>
        <button
          type="button"
          className="ghost small chat-new"
          disabled={!messages.length || pending.length > 0}
          onClick={() => void actions.clear(topic)}
        >
          新しい会話
        </button>
      </div>
      <p className="chat-note">{NOTE[scope]}</p>
      <div
        className="chat-log"
        ref={logRef}
        role="log"
        aria-label="会話"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: 長い会話を、キーボードでスクロールする
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
        }}
      >
        {chat.error ? (
          <p className="chat-err" role="alert">
            会話を読めません：{chat.error.message}
          </p>
        ) : null}
        {chat.data?.restorable && !messages.length ? (
          <p className="chat-undo">
            新しい会話にしました
            <button type="button" className="ghost small" onClick={() => void actions.restore(topic)}>
              元に戻す
            </button>
          </p>
        ) : null}
        {chat.data && !messages.length ? (
          <div className="chat-empty">
            <p>{EMPTY[scope]}</p>
            {canAsk ? (
              <div className="chat-sugg">
                {SUGGEST[scope].map((t) => (
                  <button
                    type="button"
                    className="ghost small"
                    key={t}
                    disabled={sending}
                    onClick={() => void send(t, false)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {messages.map((m) => (
          <Message
            key={m.id}
            m={m}
            agent={agent}
            topic={topic}
            onApply={scope === 'doc' && canAsk ? () => void send(APPLY_TEXT, false) : null}
          />
        ))}
      </div>
      {choice ? (
        <ChatComposer
          key={key}
          draftKey={key}
          hint={HINT[scope]}
          provider={choice.provider}
          disabled={closed}
          sending={sending}
          onSend={(text) => void send(text, true)}
          onStop={stoppable ? () => void actions.stop(stoppable.id) : null}
        />
      ) : (
        <div className="chat-off">
          <p>画面の AI を選ぶと聞けます。</p>
          <button
            type="button"
            className="primary small"
            onClick={() => {
              const ui = useUi.getState();
              ui.exitMax(); // 最大表示では、上のバー（AI の欄）が隠れる
              ui.setAgentPanel(true);
            }}
          >
            AI を選ぶ
          </button>
        </div>
      )}
    </div>
  );
}

function Message({
  m,
  agent,
  topic,
  onApply,
}: {
  m: ChatMessage;
  agent: AgentView;
  topic: string | null;
  onApply: (() => void) | null;
}) {
  if (m.role === 'user')
    return (
      <div className="chat-me">
        {m.quote ? <span className="chat-quote">{m.quote}</span> : null}
        {m.text}
      </div>
    );
  return (
    <>
      {m.reset ? <p className="chat-reset">ここから新しい会話（AI は、前のやり取りを覚えていません）</p> : null}
      <div className="chat-ai" data-state={m.state}>
        <div className="chat-who">AI</div>
        <Answer m={m} agent={agent} topic={topic} />
        {m.updated.map((u) => (
          <p className="chat-updated" key={u.page}>
            資料を v{u.version} に更新
            {topic !== null ? (
              <button type="button" className="link" onClick={() => showChanges(topic, u.page)}>
                変わった所を見る
              </button>
            ) : null}
          </p>
        ))}
        {onApply && m.state === 'done' && !m.updated.length ? (
          <button type="button" className="ghost small chat-apply" onClick={onApply}>
            資料に反映して
          </button>
        ) : null}
      </div>
    </>
  );
}

/** そのページの最新版へ移り、「変更を重ねる」で見せる（重ねられないページ種別は、移るだけ） */
function showChanges(topic: string, page: string): void {
  const ui = useUi.getState();
  ui.closeCompare(false);
  ui.setShowChanges(true);
  ui.setBoardChanges(true);
  useBoardSel.getState().setView('grid'); // ボードは、変わったコマの印が見える一覧へ（ボードでないページには、影響しない）
  navigate(topic, page);
}

function Answer({ m, agent, topic }: { m: ChatAiMessage; agent: AgentView; topic: string | null }) {
  const actions = useAgentActions();
  const slug = topic ?? '';
  // いまの仕事が、この発言のものか
  const current = agent.job?.message === m.id;
  if (m.state === 'wait') return <p className="chat-status">順番待ちです（いまの仕事が終わってから始めます）</p>;
  if (m.state === 'work') {
    const log = current ? agent.log : [];
    const partial = finalText(log);
    return (
      <>
        <p className="chat-status">
          <LoaderCircle className="chat-spin" aria-hidden="true" focusable="false" />
          {nowText(log)}
        </p>
        {partial ? <ReplyBody text={partial} slug={slug} /> : null}
        {current && agent.request ? (
          <button type="button" className="primary small" onClick={() => useUi.getState().hidePermission(null)}>
            確認を開く
          </button>
        ) : null}
      </>
    );
  }
  if (m.state === 'stopped') return <p className="chat-status">止めました。</p>;
  if (m.state === 'interrupted') return <p className="chat-status">途中で終わりました。もう一度送ってください。</p>;
  if (m.state === 'failed')
    return (
      <div className="chat-err" role="alert">
        <p>{m.error?.text}</p>
        {m.error?.command ? (
          <p>
            ターミナルで実行：<code>{m.error.command}</code>
          </p>
        ) : null}
        {/* 「もう一度」は、最後に失敗した仕事を起こす：この発言のときだけ */}
        {current && agent.status === 'failed' ? (
          <button type="button" className="ghost small" onClick={() => void actions.run()}>
            もう一度
          </button>
        ) : null}
      </div>
    );
  return <ReplyBody text={m.text} slug={slug} />;
}

function ChatComposer({
  draftKey,
  hint,
  provider,
  disabled,
  sending,
  onSend,
  onStop,
}: {
  draftKey: string;
  hint: string;
  provider: string;
  disabled: boolean;
  sending: boolean;
  onSend: (text: string) => void;
  onStop: (() => void) | null;
}) {
  const draft = useUi((s) => s.chatDrafts[draftKey] ?? '');
  const quote = useUi((s) => s.chatQuotes[draftKey] ?? '');
  const wantFocus = useUi((s) => s.chatFocus);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!wantFocus) return;
    area.current?.focus();
    useUi.getState().takeChatFocus();
  }, [wantFocus]);
  const submit = (e?: FormEvent): void => {
    e?.preventDefault();
    if (!disabled) onSend(draft);
  };
  return (
    <form className="chat-composer" onSubmit={submit}>
      {disabled ? <p className="chat-closed">{READ_ONLY_REASON}</p> : null}
      <div className="chat-box">
        {quote ? (
          <div className="chat-attached">
            <span className="chat-quote">{quote}</span>
            <button
              type="button"
              className="iconbtn"
              aria-label="引用を外す"
              onClick={() => useUi.getState().setChatQuote(draftKey, '')}
            >
              <X aria-hidden="true" focusable="false" />
            </button>
          </div>
        ) : null}
        <textarea
          ref={area}
          rows={2}
          aria-label={hint}
          placeholder={hint}
          maxLength={CHAT_TEXT_MAX}
          disabled={disabled}
          value={draft}
          onChange={(e) => useUi.getState().setChatDraft(draftKey, e.target.value)}
          onKeyDown={(e) => {
            if (!isModEnter(e.nativeEvent)) return;
            e.preventDefault();
            submit();
          }}
        />
        <div className="chat-row">
          <span>送り先：{provider}・⌘Enter で送る</span>
          {onStop ? (
            <button type="button" className="ghost small" onClick={onStop}>
              止める
            </button>
          ) : null}
          <button type="submit" className="primary small" disabled={disabled || sending || !draft.trim()}>
            送る
          </button>
        </div>
      </div>
    </form>
  );
}
