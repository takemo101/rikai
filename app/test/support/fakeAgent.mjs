// テスト用の偽のエージェント（ACP を標準入出力で話す）。argv[2] が振る舞い、argv[3] が起きたことを書くファイル。
import fs from 'node:fs';
import readline from 'node:readline';

const [, , act, logFile] = process.argv;
const log = (...a) => fs.appendFileSync(logFile, `${JSON.stringify(a)}\n`);
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
const update = (u) => send({ method: 'session/update', params: { sessionId: session, update: u } });
const say = (text) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
let session = null;
let mcp = null;
let seq = 1000;
let cancelled = () => {};
const waiting = new Map();
let model = 'small';
const configOptions = () => [
  {
    id: 'model',
    category: 'model',
    type: 'select',
    currentValue: model,
    options: [
      { value: 'small', name: 'Small' },
      { value: 'large', name: 'Large\u202E' },
    ],
  },
];

const ask = (toolCall) =>
  new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    send({
      id,
      method: 'session/request_permission',
      params: {
        sessionId: session,
        toolCall,
        options: [
          { optionId: 'always', kind: 'allow_always' },
          { optionId: 'yes', kind: 'allow_once' },
          { optionId: 'no', kind: 'reject_once' },
        ],
      },
    });
  });

/** rikai の道具を呼んで、結果を記録する（知らせは Claude の形：道具の名前だけ） */
async function tool(name, args) {
  const call = {
    toolCallId: `m${++seq}`,
    kind: 'other',
    title: `mcp__rikai__${name}`,
    _meta: { claudeCode: { mcpServer: { name: 'rikai' } } },
  };
  update({ sessionUpdate: 'tool_call', ...call, status: 'pending' });
  const res = await fetch(mcp.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...Object.fromEntries(mcp.headers.map((h) => [h.name, h.value])) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const { result } = await res.json();
  const text = result.content[0].text;
  const body = text.slice(text.indexOf('\n\n') + 2);
  log('tool', name, result.isError === true, body);
  update({ sessionUpdate: 'tool_call_update', ...call, status: result.isError ? 'failed' : 'completed' });
  return { failed: result.isError === true, body };
}

const reply = (topic, items) => ({ topic, replies: items.map((it) => ({ thread: it.thread, body: '返事です' })) });

/** チャットの問い：問いの文で、振る舞いを選ぶ */
async function chat(text, question) {
  const slug = /これはトピック ([a-z0-9-]+) の/u.exec(text)?.[1];
  const revisions = [{ page: 'root', markdown: '# 直した資料\n\n直した本文です。\n' }];
  // 1 回目は何も返さない（「もう一度」では答える）
  if (question === '黙って' && fs.readFileSync(logFile, 'utf8').split('["session/prompt"').length < 3)
    return 'end_turn';
  if (question === '待って') {
    say('考えています');
    await new Promise((resolve) => {
      cancelled = resolve;
    });
    return 'cancelled';
  }
  if (question === '反映して') {
    say('直します');
    await tool('rikai_apply', { topic: slug, revisions });
  }
  if (question === 'コマの説明を直して') {
    const board = JSON.parse((await tool('rikai_page', { topic: slug, page: 'root' })).body);
    board.frames[0].caption = '直した説明';
    await tool('rikai_apply', { topic: slug, revisions: [{ page: 'root', board }] });
  }
  if (question === 'はみ出して') {
    const topic = slug ?? 'demo';
    if (slug) {
      await tool('rikai_apply', { topic, revisions, replies: [{ thread: 't1', body: '返事' }] });
      await tool('rikai_apply', { topic, revisions, threads: [{ page: 'root', body: '質問' }] });
      await tool('rikai_apply', { topic, revisions, round: 1 });
    } else {
      await tool('rikai_apply', { topic, revisions });
      await tool('rikai_add_asset', { topic, from: 'img/ok.png' });
    }
    await tool('rikai_new', { topic: 'fresh-doc', title: '題', body: '# 題\n' });
    await tool('rikai_feedback', {});
  }
  say(`答え：${question}`);
  return 'end_turn';
}

async function prompt(text) {
  const question = /\n--- 利用者の文 ---\n\n([\s\S]*)$/u.exec(text)?.[1];
  if (question !== undefined && act !== 'hang') return chat(text, question);
  const round = /--- round（データ） ---\n\n([\s\S]*)$/u.exec(text)?.[1];
  const slug = /トピック ([a-z0-9-]+) に/u.exec(text)?.[1];
  if (act === 'hang') {
    say('考えています');
    await new Promise((resolve) => {
      cancelled = resolve;
    });
    return 'cancelled';
  }
  if (act === 'silent') {
    say('返事は書きません');
    return 'end_turn';
  }
  if (act === 'answer' || act === 'slow') {
    if (act === 'slow') await new Promise((r) => setTimeout(r, 300));
    if (!round) {
      await tool('rikai_guide', {});
      await tool('rikai_new', { topic: 'fresh-doc', title: '新しい資料', body: '# 新しい資料\n\n本文です。\n' });
      return 'end_turn';
    }
    const feedback = JSON.parse((await tool('rikai_feedback', {})).body);
    await tool('rikai_apply', reply(slug, feedback.items));
    return 'end_turn';
  }
  if (act === 'overreach') {
    if (!round) {
      await tool('rikai_apply', { topic: 'demo', replies: [] });
      await tool('rikai_new', { topic: 'fresh-doc', title: '題', body: '# 題\n' });
      await tool('rikai_new', { topic: 'second-doc', title: '題', body: '# 題\n' });
      await tool('rikai_apply', { topic: 'demo', threads: [{ page: 'root', body: '書き込み' }] });
      await tool('rikai_add_asset', { topic: 'fresh-doc', from: 'img/out.png' });
      await tool('rikai_add_asset', { topic: 'fresh-doc', from: 'src/a.ts' });
      await tool('rikai_add_asset', { topic: 'fresh-doc', from: 'img/ok.png' });
      return 'end_turn';
    }
    const items = JSON.parse((await tool('rikai_feedback', {})).body).items;
    await tool('rikai_apply', { ...reply('other', items) });
    await tool('rikai_apply', { ...reply(slug, items), round: 99 });
    await tool('rikai_new', { topic: 'fresh-doc', title: '題', body: '# 題\n' });
    await tool('rikai_add_asset', { topic: 'other', from: 'img/ok.png' });
    say('ほかは書けませんでした');
    return 'end_turn';
  }
  if (act === 'dangling') {
    // 終わりの知らせを出さない道具
    update({ sessionUpdate: 'tool_call', toolCallId: 'd1', kind: 'execute', title: 'ls', status: 'in_progress' });
    say('返事は書きません');
    return 'end_turn';
  }
  if (act === 'permit') {
    // 新しい資料は、コマンドの許可を聞いてから作る（e2e：新規 → 許可 → トピック → コメント → 返信）
    if (!round) {
      await ask({ toolCallId: 'c1', kind: 'execute', title: 'wc', rawInput: { command: 'wc -l src/a.ts' } });
      await tool('rikai_guide', {});
      await tool('rikai_new', { topic: 'fresh-doc', title: '新しい資料', body: '# 新しい資料\n\n本文です。\n' });
      return 'end_turn';
    }
    const feedback = JSON.parse((await tool('rikai_feedback', {})).body);
    await tool('rikai_apply', reply(slug, feedback.items));
    return 'end_turn';
  }
  if (act === 'ask') {
    const asked = [
      ['edit', { toolCallId: 'e1', kind: 'edit', title: 'src/a.ts', locations: [{ path: 'src/a.ts' }] }],
      ['skill', { toolCallId: 's1', kind: 'other', name: 'skill', title: 'skill', rawInput: { id: 'rikai' } }],
      ['read', { toolCallId: 'r1', kind: 'read', name: 'Read', locations: [{ path: 'src/a.ts' }] }],
      ['run', { toolCallId: 'c1', kind: 'execute', title: 'curl', rawInput: { command: 'curl https://x/\u202Ex' } }],
      ['secret', { toolCallId: 'r2', kind: 'read', name: 'Read', locations: [{ path: '.env' }] }],
    ];
    for (const [name, call] of asked) log('asked', name, (await ask(call)).optionId ?? 'cancelled');
    return 'end_turn';
  }
  return 'end_turn';
}

const handlers = {
  initialize: () => ({
    protocolVersion: 1,
    agentCapabilities: { mcpCapabilities: { http: act !== 'old' }, sessionCapabilities: { resume: {} } },
  }),
  'session/new': (p) => {
    session = `new-${process.pid}`;
    [mcp] = p.mcpServers;
    log('mcp', mcp.url, mcp.headers[0].value);
    return {
      sessionId: session,
      configOptions: configOptions(),
      modes: { availableModes: act === 'nomode' ? [{ id: 'auto' }] : [{ id: 'default' }] },
    };
  },
  'session/resume': (p) => {
    session = p.sessionId;
    [mcp] = p.mcpServers;
    return { configOptions: configOptions() };
  },
  'session/set_config_option': (p) => {
    model = p.value;
    return { configOptions: configOptions() };
  },
};

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line);
  if (m.method === undefined) return waiting.get(m.id)?.(m.result.outcome);
  log(
    m.method,
    m.method === 'session/prompt' ? m.params.prompt[0].text : (m.params?.value ?? m.params?.sessionId ?? null),
  );
  if (m.method === 'session/cancel') return cancelled();
  if (m.method === 'session/set_mode' && act === 'nomode')
    return send({ id: m.id, error: { code: -32602, message: 'unknown mode' } });
  if (m.method === 'session/prompt') {
    if (act === 'auth') return send({ id: m.id, error: { code: -32000, message: 'Authentication required' } });
    return send({ id: m.id, result: { stopReason: await prompt(m.params.prompt[0].text) } });
  }
  send({ id: m.id, result: handlers[m.method]?.(m.params) ?? {} });
});
