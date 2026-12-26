// ターミナルのエージェント（poll・pull・watch）と、画面のエージェントの共存（server/handoff.ts）：同じ round を、両方に渡さない。作り物の資料・コメントだけ。
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { claimScreen, handoffState, releaseScreen } from '../../src/server/handoff';
import { addComment, makeTopic, type Project, removeProject, submit, tempProject } from './helpers';

let p: Project;
beforeEach(() => {
  p = tempProject();
  makeTopic(p);
});
afterEach(() => removeProject(p));

const file = (name: string): string => path.join(p.store.tdir('demo'), name);
const send = (): string => {
  const id = addComment(p);
  submit(p);
  return id;
};
const apply = (round: number, thread: string) =>
  p.agent.cmdApply('demo', { round, replies: [{ thread, body: '返信' }] });
/** 終わったプロセスの pid */
const deadPid = (): number => cp.spawnSync(process.execPath, ['-e', '']).pid;

test('待っている poll があれば、画面は受け持たない。poll が受け取ったあとも、その round は受け持たない', async () => {
  const polling = p.agent.poll('demo', 30);
  send();
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: false, reason: 'terminal-waiting' });
  expect(await polling).toMatchObject({ status: 'feedback', round: 1 });
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: false, reason: 'terminal' });
  expect(fs.readdirSync(p.store.tdir('demo')).filter((n) => n.startsWith('.waiting-'))).toEqual([]);
});

test('ターミナルに渡し済みなら、次の round が来ても受け持たない。処理済みになれば受け持つ。force は、ターミナルより優先する', () => {
  const first = send();
  const rev = p.store.loadMeta('demo').rev;
  p.agent.peek('demo');
  expect(p.store.loadMeta('demo').rev, '引き渡しの印は、rev を進めない').toBe(rev);
  send();
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: false, reason: 'terminal' });
  apply(1, first);
  expect(handoffState(p.store, 'demo')).toBe('unclaimed');
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: true, round: 2 });
  releaseScreen(p.store, 'demo');
  p.agent.peek('demo');
  expect(claimScreen(p.store, 'demo', { force: true })).toEqual({ ok: true, round: 2 });
  expect(handoffState(p.store, 'demo')).toBe('screen');
});

test('画面が持つ round は、pull・poll・watch に渡さない（後の round も）。外せば、また渡る。画面の受け持ちは、同時に 1 つだけ', async () => {
  const first = send();
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: true, round: 1 });
  expect(claimScreen(p.store, 'demo'), '2 つめは、断る').toEqual({ ok: false, reason: 'screen' });
  expect(claimScreen(p.store, 'demo', { force: true })).toEqual({ ok: false, reason: 'screen' });
  send();
  expect(p.agent.peek('demo')).toMatchObject({ status: 'none', message: expect.stringContaining('画面') });
  expect(await p.agent.poll('demo', 0)).toEqual({ status: 'timeout' });
  const events = [];
  for await (const ev of p.agent.watch('demo', { timeoutSec: 0.05, intervalMs: 10 })) events.push(ev);
  expect(events).toEqual([{ event: 'timeout' }]);
  expect(p.agent.feedback('demo', 1, '次'), '画面のエージェントには、出せる').toMatchObject({
    status: 'feedback',
    round: 1,
    nextStep: '次',
  });

  apply(1, first);
  releaseScreen(p.store, 'demo');
  expect(p.agent.peek('demo')).toMatchObject({ status: 'feedback', round: 2 });
});

test('watch は、動いている間、待っている扱い。終われば、外れる', async () => {
  const first = send();
  const events = p.agent.watch('demo', { timeoutSec: 30 });
  await events.next();
  apply(1, first);
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: false, reason: 'none' });
  send();
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: false, reason: 'terminal-waiting' });
  await events.return(undefined);
  expect(claimScreen(p.store, 'demo')).toEqual({ ok: true, round: 2 });
});

test('死んだプロセスの印（待ち・画面の受け持ち）は、無視する', () => {
  send();
  const pid = deadPid();
  fs.writeFileSync(file(`.waiting-${pid}`), '');
  fs.writeFileSync(file('.claim.json'), JSON.stringify({ round: 1, by: 'screen', pid }));
  expect(handoffState(p.store, 'demo')).toBe('unclaimed');
  expect(p.agent.peek('demo')).toMatchObject({ status: 'feedback', round: 1 });
});

test('release は、自分の画面の受け持ちだけを外す（ほかの生きたプロセス・ターミナルの印は、残す）', () => {
  send();
  fs.writeFileSync(file('.claim.json'), JSON.stringify({ round: 1, by: 'screen', pid: process.ppid }));
  releaseScreen(p.store, 'demo');
  expect(handoffState(p.store, 'demo')).toBe('screen');
  fs.rmSync(file('.claim.json'));
  p.agent.peek('demo');
  releaseScreen(p.store, 'demo');
  expect(handoffState(p.store, 'demo')).toBe('terminal');
});

test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  '印を置けない（書けないサンドボックス）ときも、pull・poll は、コメントを出す',
  async () => {
    send();
    fs.chmodSync(p.store.tdir('demo'), 0o555);
    try {
      expect(p.agent.peek('demo')).toMatchObject({ status: 'feedback', round: 1 });
      expect(await p.agent.poll('demo', 1)).toMatchObject({ status: 'feedback', round: 1 });
    } finally {
      fs.chmodSync(p.store.tdir('demo'), 0o755);
    }
  },
);
