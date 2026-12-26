// テスト用の偽の pi（RPC モード）。argv[2] は使わない（偽のエージェントと同じ呼び方）、argv[3] が起きたことを書くファイル。
// 渡された拡張（-e）は、本当に読み込んで使う。
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [, , , logFile, ...args] = process.argv;
const after = (name) => args[args.indexOf(name) + 1];
const sessionId = after('--session-id');
const log = (...a) => fs.appendFileSync(logFile, `${JSON.stringify(a)}\n`);
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);

const tools = new Map();
const commands = [];
const gates = [];
const dialogs = new Map();
let seq = 0;
const dialog = (method, title, message) =>
  new Promise((resolve) => {
    const id = `ui-${++seq}`;
    dialogs.set(id, resolve);
    send({ type: 'extension_ui_request', id, method, title, message });
  });
const pi = {
  on: (event, handler) => event === 'tool_call' && gates.push(handler),
  registerTool: (tool) => tools.set(tool.name, tool),
  registerCommand: (name) => commands.push({ name, source: 'extension' }),
};
const ready = createRequire(import.meta.url)(after('-e')).default(pi);

/** pi と同じ順：始まりの知らせ → 道具の前の確認 → 実行 → 終わりの知らせ */
async function call(toolName, input) {
  const toolCallId = `call-${++seq}`;
  send({ type: 'tool_execution_start', toolCallId, toolName, args: input });
  let blocked = false;
  for (const gate of gates)
    if ((await gate({ toolCallId, toolName, input }, { ui: { confirm: (t, m) => dialog('confirm', t, m) } }))?.block)
      blocked = true;
  log(toolName, blocked ? 'blocked' : 'ran');
  if (!blocked) await tools.get(toolName)?.execute(toolCallId, input);
  send({ type: 'tool_execution_end', toolCallId, toolName, isError: blocked });
}

async function run() {
  log('token', process.env.RIKAI_MCP_TOKEN ?? null);
  log('user-dialog', await dialog('confirm', '利用者の拡張の確認', ''));
  await call('rikai_new', { topic: 'pi-doc', title: 'pi の資料', body: '# pi の資料\n' });
  await call('edit', { path: 'src/a.ts' });
  await call('bash', { command: 'ls' });
  send({ type: 'message_end', message: { role: 'assistant', stopReason: 'stop' } });
  send({ type: 'agent_settled', aborted: false });
}

const handlers = {
  get_state: () => ({ sessionId, messageCount: 0, model: { provider: 'a', id: 'x' }, thinkingLevel: 'off' }),
  get_available_thinking_levels: () => ({ levels: ['off'] }),
  get_available_models: () => ({ models: [{ provider: 'a', id: 'x', name: 'X' }] }),
  get_commands: () => ({ commands }),
  prompt: () => ({ disposition: 'started' }),
};
let rest = '';
process.stdin.setEncoding('utf8').on('data', async (chunk) => {
  const lines = (rest + chunk).split('\n');
  rest = lines.pop();
  await ready;
  for (const line of lines) {
    const m = JSON.parse(line);
    if (m.type === 'extension_ui_response') dialogs.get(m.id)(m.cancelled === true ? 'cancelled' : m.confirmed);
    else {
      send({ type: 'response', id: m.id, command: m.type, success: true, data: handlers[m.type]?.(m) });
      if (m.type === 'prompt') void run();
    }
  }
});
process.stdin.on('end', () => process.exit(0));
