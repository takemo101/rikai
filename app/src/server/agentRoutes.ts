// 画面のエージェントの API（`/api/agent…`・`/api/chat…`）。`app.ts` の api に連結する（`hc<AppType>` の型を保つ）。runner がなければ 404。
// 入口の検査（Host・Origin・画面の合言葉）は、app.ts が /api/ の全部にかける：エージェントは、自分の確認の答えをここへ送れない。
import { zValidator } from '@hono/zod-validator';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import {
  agentAnswerBody,
  agentNewBody,
  agentQuery,
  agentRunBody,
  agentSelectBody,
  agentSettingBody,
  chatQuery,
  chatScopeBody,
  chatSendBody,
  chatStopBody,
} from '../shared/api';
import type { AgentRunner } from './acp/runner';
import { HttpError } from './util';

/** 形の合わない入力は 400 */
const invalid = (r: { success: boolean }): void => {
  if (!r.success) throw new HttpError(400, '入力が不正です');
};

export function agentRoutes(runner: AgentRunner | null, body: MiddlewareHandler) {
  const need = (): AgentRunner => {
    if (!runner) throw new HttpError(404, 'not found');
    return runner;
  };
  const reply = (c: Context, topic?: string) => c.json({ ok: true as const, agent: need().view(topic) });
  const chat = (c: Context, topic?: string) => c.json({ ok: true as const, chat: need().chat(topic ?? null) });
  return new Hono()
    .get('/agent', zValidator('query', agentQuery, invalid), (c) => reply(c, c.req.valid('query').topic))
    .post('/agent/select', body, zValidator('json', agentSelectBody, invalid), (c) => {
      need().select(c.req.valid('json').agent);
      return reply(c);
    })
    .post('/agent/settings', async (c) => {
      await need().loadSettings();
      return reply(c);
    })
    .post('/agent/setting', body, zValidator('json', agentSettingBody, invalid), async (c) => {
      const { kind, value } = c.req.valid('json');
      await need().selectSetting(kind, value);
      return reply(c);
    })
    .post('/agent/new', body, zValidator('json', agentNewBody, invalid), (c) => {
      need().newDoc(c.req.valid('json').request);
      return reply(c);
    })
    .post('/agent/run', body, zValidator('json', agentRunBody, invalid), (c) => {
      const { topic } = c.req.valid('json');
      need().run(topic);
      return reply(c, topic);
    })
    .post('/agent/stop', (c) => {
      need().stop();
      return reply(c);
    })
    .post('/agent/answer', body, zValidator('json', agentAnswerBody, invalid), (c) => {
      const { request, allow } = c.req.valid('json');
      need().answer(request, allow);
      return reply(c);
    })
    .get('/chat', zValidator('query', chatQuery, invalid), (c) => chat(c, c.req.valid('query').topic))
    .post('/chat/send', body, zValidator('json', chatSendBody, invalid), (c) => {
      const b = c.req.valid('json');
      need().send(b);
      return chat(c, b.topic);
    })
    .post('/chat/stop', body, zValidator('json', chatStopBody, invalid), (c) => {
      need().stopChat(c.req.valid('json').id);
      return reply(c);
    })
    .post('/chat/clear', body, zValidator('json', chatScopeBody, invalid), (c) => {
      const { topic } = c.req.valid('json');
      need().clearChat(topic ?? null);
      return chat(c, topic);
    })
    .post('/chat/restore', body, zValidator('json', chatScopeBody, invalid), (c) => {
      const { topic } = c.req.valid('json');
      need().restoreChat(topic ?? null);
      return chat(c, topic);
    });
}
