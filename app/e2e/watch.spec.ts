// `rikai watch`（F7・F19）：起動したままの watch の標準出力に、実際の Chrome で「AI に送る」を押すたびに、1 行ずつ出る。
// 下書きでは出ない・押すと round 1 の 1 行・apply のあと、2 回めの「AI に送る」で round 2 の 1 行（round 1 は、二重に出ない）・「終了」で closed を出して、終了コード 0。
// 資料・コメントは作り物。サーバー・合言葉は、watch は使わない（ここでは、画面のために、サーバーがいる）。

import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CLI } from './env';
import { expect, type Json, test } from './fixtures';
import { addTextComment, submitAll, ui } from './ui';

interface Watch {
  child: ChildProcess;
  lines: Json[];
  stderr: () => string;
  exited: Promise<number | null>;
}

function startWatch(root: string, topic: string): Watch {
  const child = spawn(process.execPath, [CLI, 'watch', topic, '--root', root], {
    env: { ...process.env, NO_OPEN: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines: Json[] = [];
  let buf = '';
  let err = '';
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (d: string) => {
    buf += d;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      lines.push(JSON.parse(buf.slice(0, i)));
      buf = buf.slice(i + 1);
    }
  });
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (d: string) => {
    err += d;
  });
  const exited = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
  return { child, lines, stderr: () => err, exited };
}

test('起動したままの watch に、「AI に送る」を押すたびに 1 行ずつ出る（round は二重に出ない）。「終了」で closed を出して終わる', async ({
  page,
  app,
}) => {
  const u = ui(page);
  const w = startWatch(app.root, app.slug);
  try {
    await expect.poll(() => w.stderr(), { timeout: 15_000 }).toMatch(/を待っています/);

    // 下書きは、まだ AI に送っていない：watch には、何も出ない
    await addTextComment(page, '猫は朝によく鳴きます', 'なぜ朝に鳴くのですか');
    expect(w.lines).toEqual([]);

    // 「AI に送る」：1 行
    await submitAll(page, '全体のメモです');
    await expect.poll(() => w.lines.length).toBe(1);
    const first = w.lines[0];
    expect(first.event).toBe('feedback');
    expect(first).not.toHaveProperty('status');
    expect(first.round).toBe(1);
    expect(first.overallNote).toBe('全体のメモです');
    expect(first.items[0].anchor.quote).toBe('猫は朝によく鳴きます');
    expect(first.items[0].new[0]).toMatchObject({ author: 'user', kind: 'comment', text: 'なぜ朝に鳴くのですか' });

    // 返信して、2 回めの「AI に送る」：新しい round だけが、もう 1 行
    const res = await app.apply({
      round: 1,
      replies: [{ thread: first.items[0].thread, body: '朝はお腹がすくからです。' }],
    });
    expect(res.handledRounds).toEqual([1]);
    await expect(u.threads.first().locator('.msg.ai')).toContainText('朝はお腹がすくからです。');
    await addTextComment(page, '水もたくさん飲みます', '水は、どのくらいですか');
    await submitAll(page);
    await expect.poll(() => w.lines.length).toBe(2);
    expect(w.lines[1].event).toBe('feedback');
    expect(w.lines[1].round).toBe(2);
    expect(w.lines.map((l) => l.round)).toEqual([1, 2]);
    expect(w.lines[1].items[0].new[0].text).toBe('水は、どのくらいですか');

    // 「終了」：round 2 に返信してから（closed は、返信が済んでから）。画面の「終了」→ closed の 1 行・終了コード 0
    const thread2 = w.lines[1].items[0].thread;
    await app.apply({ round: 2, replies: [{ thread: thread2, body: '約 200ml です。' }] });
    await u.end.click();
    await u.enddlg.getByRole('button', { name: '終了する' }).click();
    await expect(u.closedbar).toBeVisible();
    expect(await w.exited).toBe(0);
    expect(w.lines.map((l) => l.event)).toEqual(['feedback', 'feedback', 'closed']);
    expect(w.lines[2]).toEqual({ event: 'closed', unsent: 0 });
    // 合言葉は、watch の出力のどこにも出ない（標準出力にも標準エラーにも）
    const token = JSON.parse(fs.readFileSync(path.join(app.root, '.rikai', '.server.json'), 'utf8')).token as string;
    expect(token.length).toBeGreaterThan(8);
    expect(JSON.stringify(w.lines) + w.stderr()).not.toContain(token);
  } finally {
    w.child.kill('SIGKILL');
  }
});
