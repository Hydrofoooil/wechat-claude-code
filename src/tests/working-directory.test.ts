import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session } from '../session.js';

// 隔离：HOME（logger 写 ~/.wechat-claude-code/logs）与数据目录都指向临时目录，须在动态 import 前设置
const tmp = mkdtempSync(join(tmpdir(), 'wcc-cwd-test-'));
const dataDir = join(tmp, '.wechat-claude-code');
const configuredDir = join(tmp, 'configured');
process.env.HOME = tmp;
process.env.WCC_DATA_DIR = dataDir;
mkdirSync(dataDir, { recursive: true });
writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ workingDirectory: configuredDir }));

const { createSessionStore } = await import('../session.js');
const { routeCommand } = await import('../commands/router.js');

after(() => rmSync(tmp, { recursive: true, force: true }));

const store = createSessionStore();

/** 按 main.ts 的方式接线 CommandContext，执行一条命令 */
function run(accountId: string, session: Session, text: string): string {
  return routeCommand({
    accountId,
    session,
    updateSession: (partial) => {
      Object.assign(session, partial);
      store.save(accountId, session);
    },
    clearSession: () => store.clear(accountId, session),
    text,
  }).reply ?? '';
}

test('新会话不写死工作目录，使用 config.json 的 workingDirectory', () => {
  const session = store.load('fresh');
  assert.equal(session.workingDirectory, undefined);
  assert.ok(run('fresh', session, '/status').includes(`工作目录: ${configuredDir}`));
});

test('/cwd 覆盖在 /clear 后保留，/reset 回到 config.json 的目录', () => {
  const id = 'override';
  const session = store.load(id);
  run(id, session, '/cwd /some/project');
  run(id, session, '/model some-model');

  run(id, session, '/clear');
  for (const s of [session, store.load(id)]) {
    assert.equal(s.workingDirectory, '/some/project');
  }

  run(id, session, '/reset');
  for (const s of [session, store.load(id)]) {
    assert.equal(s.workingDirectory, undefined);
    assert.equal(s.model, undefined);
  }
  assert.ok(run(id, session, '/status').includes(`工作目录: ${configuredDir}`));
});
