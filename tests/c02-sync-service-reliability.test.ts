import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TaskSyncService } from '../src/lib/taskSyncService';
import { ProjectSyncService } from '../src/lib/projectSyncService';
import type { Task, Project } from '../src/types';

const makeTask = (id: string, content = `Task ${id}`): Task => ({
  id,
  content,
  completed: false,
  priority: 'medium',
});

const makeProject = (id: string, name = `Project ${id}`): Project => ({
  id,
  name,
  createdAt: 1700000000000,
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('C-02: TaskSyncService & ProjectSyncService Reliability', () => {
  it('1. flushAll() without explicit userId sends mutations using their stored owner userId', async () => {
    const taskWrites: Array<{ userId: string; taskId: string }> = [];
    const projWrites: Array<{ userId: string; projectId: string }> = [];

    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, task) => {
        taskWrites.push({ userId, taskId: task.id });
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, project) => {
        projWrites.push({ userId, projectId: project.id });
      },
    });

    taskSvc.queueTaskUpsert('user-a', makeTask('t1'));
    projSvc.queueProjectUpsert('user-a', makeProject('p1'));

    assert.equal(taskSvc.getPendingCount(), 1);
    assert.equal(projSvc.getPendingCount(), 1);

    await taskSvc.flushAll();
    await projSvc.flushAll();

    assert.deepEqual(taskWrites, [{ userId: 'user-a', taskId: 't1' }]);
    assert.deepEqual(projWrites, [{ userId: 'user-a', projectId: 'p1' }]);
    assert.equal(taskSvc.getPendingCount(), 0);
    assert.equal(projSvc.getPendingCount(), 0);
  });

  it('2. online event automatically flushes buffered offline pending mutations with correct userId', async () => {
    const taskWrites: Array<{ userId: string; taskId: string }> = [];
    const projWrites: Array<{ userId: string; projectId: string }> = [];

    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      isOnline: false,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, task) => {
        taskWrites.push({ userId, taskId: task.id });
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      isOnline: false,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, project) => {
        projWrites.push({ userId, projectId: project.id });
      },
    });

    taskSvc.queueTaskUpsert('user-online', makeTask('t-off-1'));
    projSvc.queueProjectUpsert('user-online', makeProject('p-off-1'));

    assert.equal(taskSvc.getState().status, 'offline');
    assert.equal(taskSvc.getState().pendingCount, 1);
    assert.equal(projSvc.getState().status, 'offline');
    assert.equal(projSvc.getState().pendingCount, 1);

    taskSvc.handleOnline();
    projSvc.handleOnline();
    await sleep(30);

    assert.deepEqual(taskWrites, [{ userId: 'user-online', taskId: 't-off-1' }]);
    assert.deepEqual(projWrites, [{ userId: 'user-online', projectId: 'p-off-1' }]);
    assert.equal(taskSvc.getPendingCount(), 0);
    assert.equal(projSvc.getPendingCount(), 0);
    assert.equal(taskSvc.getState().status, 'synced');
    assert.equal(projSvc.getState().status, 'synced');
  });

  it('3. visibilitychange flushes pending mutations without cancelling or dropping them', async () => {
    const writes: Array<{ userId: string; taskId: string }> = [];
    const prevDoc = (globalThis as any).document;
    try {
      (globalThis as any).document = { visibilityState: 'hidden' };

      const taskSvc = new TaskSyncService({
        attachBrowserListeners: false,
        debounceMs: 5000,
        updateLocalCacheFn: () => {},
        writeFn: async (userId, task) => {
          writes.push({ userId, taskId: task.id });
        },
      });

      taskSvc.queueTaskUpsert('user-vis', makeTask('t-vis-1'));
      assert.equal(taskSvc.getPendingCount(), 1);

      taskSvc.handleVisibilityChange();
      await sleep(30);

      assert.deepEqual(writes, [{ userId: 'user-vis', taskId: 't-vis-1' }]);
      assert.equal(taskSvc.getPendingCount(), 0);
    } finally {
      (globalThis as any).document = prevDoc;
    }
  });

  it('4. TaskSyncService retries transient errors with exponential backoff and stops on permanent errors or retry cap', async () => {
    let transientAttempts = 0;
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 10,
      baseRetryDelayMs: 25,
      maxRetryDelayMs: 100,
      maxRetries: 3,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        transientAttempts++;
        if (transientAttempts < 3) {
          throw Object.assign(new Error('network unavailable'), { code: 'unavailable' });
        }
      },
    });

    taskSvc.queueTaskUpsert('user-retry', makeTask('t-retry-1'), 5);
    await sleep(160);

    assert.equal(transientAttempts, 3, 'Task should succeed on 3rd attempt via exponential backoff');
    assert.equal(taskSvc.getPendingCount(), 0, 'Pending queue must clear after successful retry');
    assert.equal(taskSvc.getState().status, 'synced');

    // Permanent error must NOT retry endlessly
    let permAttempts = 0;
    const permSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5,
      baseRetryDelayMs: 15,
      maxRetries: 3,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        permAttempts++;
        throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      },
    });
    permSvc.queueTaskUpsert('user-retry', makeTask('t-perm-1'), 5);
    await sleep(120);
    assert.equal(permAttempts, 1, 'Permanent permission-denied error must not auto-retry');
    assert.equal(permSvc.getPendingCount(), 0);
    assert.equal(permSvc.getState().status, 'error');

    // Retry cap prevents infinite rapid requests while retaining queued mutation for later recovery
    let capAttempts = 0;
    const capSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5,
      baseRetryDelayMs: 15,
      maxRetryDelayMs: 40,
      maxRetries: 2,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        capAttempts++;
        throw Object.assign(new Error('still down'), { code: 'unavailable' });
      },
    });
    capSvc.queueTaskUpsert('user-retry', makeTask('t-cap-1'), 5);
    await sleep(180);
    assert.equal(capAttempts, 3, 'Should attempt initial + 2 retries only');
    assert.equal(capSvc.getPendingCount(), 1, 'Mutation remains queued for manual/online recovery');
    assert.equal(capSvc.getState().status, 'error');
  });

  it('5. ProjectSyncService retries transient errors with exponential backoff and clears queue on success', async () => {
    let attempts = 0;
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5,
      baseRetryDelayMs: 20,
      maxRetryDelayMs: 80,
      maxRetries: 3,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        attempts++;
        if (attempts < 2) {
          throw Object.assign(new Error('temporary glitch'), { code: 'unavailable' });
        }
      },
    });

    projSvc.queueProjectUpsert('user-proj', makeProject('p-retry-1'), 5);
    await sleep(100);

    assert.equal(attempts, 2);
    assert.equal(projSvc.getPendingCount(), 0);
    assert.equal(projSvc.getState().status, 'synced');
  });

  it('6. Strict user isolation: switching users drops previous user mutations and flushAll(otherUser) never writes cross-account', async () => {
    const writes: Array<{ userId: string; taskId: string }> = [];
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, task) => {
        writes.push({ userId, taskId: task.id });
      },
    });

    taskSvc.queueTaskUpsert('user-A', makeTask('t-secret-a'));
    // Attempt flushing under user-B explicitly MUST NOT write user-A's mutation
    await taskSvc.flushAll('user-B');
    assert.equal(writes.length, 0);
    assert.equal(taskSvc.getPendingCount(), 1);

    // Switching active user to user-B cancels and clears user-A's pending mutation
    taskSvc.setActiveUser('user-B');
    assert.equal(taskSvc.getPendingCount(), 0);
    await taskSvc.flushAll();
    assert.equal(writes.length, 0);

    // Same isolation check for ProjectSyncService
    const projWrites: Array<{ userId: string; projectId: string }> = [];
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, project) => {
        projWrites.push({ userId, projectId: project.id });
      },
    });
    projSvc.queueProjectUpsert('user-A', makeProject('p-secret-a'));
    await projSvc.flushAll('user-B');
    assert.equal(projWrites.length, 0);
    projSvc.setActiveUser('user-B');
    assert.equal(projSvc.getPendingCount(), 0);
  });

  it('7. Successful sync clears pendingQueue and resets state cleanly', async () => {
    const deleted: string[] = [];
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async () => {},
      deleteFn: async (_uid, id) => {
        deleted.push(id);
      },
    });

    taskSvc.queueTaskUpsert('user-c', makeTask('t-del'));
    taskSvc.queueTaskDelete('user-c', 't-del');
    await taskSvc.flushAll();

    assert.deepEqual(deleted, ['t-del']);
    assert.equal(taskSvc.getPendingCount(), 0);
    assert.equal(taskSvc.getState().status, 'synced');
    assert.equal(taskSvc.getState().lastError, null);
  });

  it('8. Repeated concurrent flushAll() calls do not send duplicate writes for the same mutation', async () => {
    let writeCount = 0;
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        writeCount++;
        await writeGate;
      },
    });

    taskSvc.queueTaskUpsert('user-dup', makeTask('t-dup-1'));

    const p1 = taskSvc.flushAll();
    const p2 = taskSvc.flushAll();
    const p3 = taskSvc.flushAll();

    await sleep(15);
    assert.equal(writeCount, 1, 'In-flight guard must prevent duplicate concurrent writes');

    releaseWrite();
    await Promise.all([p1, p2, p3]);

    // Subsequent flush after completion must be a no-op
    await taskSvc.flushAll();
    assert.equal(writeCount, 1);
    assert.equal(taskSvc.getPendingCount(), 0);
  });

  it('9. beforeunload clears timers without falsely marking mutations synced or dropping pendingQueue entries', async () => {
    const writes: string[] = [];
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (_uid, task) => {
        writes.push(task.id);
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (_uid, proj) => {
        writes.push(proj.id);
      },
    });

    taskSvc.queueTaskUpsert('user-u', makeTask('t-unload'));
    projSvc.queueProjectUpsert('user-u', makeProject('p-unload'));

    taskSvc.handleBeforeUnload();
    projSvc.handleBeforeUnload();

    assert.equal(taskSvc.getPendingCount(), 1);
    assert.equal(projSvc.getPendingCount(), 1);
    assert.notEqual(taskSvc.getState().status, 'synced');
    assert.notEqual(projSvc.getState().status, 'synced');
    assert.equal(writes.length, 0);

    // If user stays on page / resumes visibility, pending items still flush cleanly
    await taskSvc.flushAll();
    await projSvc.flushAll();
    assert.deepEqual(writes.sort(), ['p-unload', 't-unload']);
    assert.equal(taskSvc.getPendingCount(), 0);
    assert.equal(projSvc.getPendingCount(), 0);
  });

  it('10. Logout flush calls flushAll(userId, { force: true }) on both services before clearing activeUserId', async () => {
    const { readFileSync } = await import('node:fs');
    const { flushPendingMutationsBeforeLogout } = await import('../src/lib/logoutSyncFlush');

    const events: string[] = [];
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, task) => {
        await sleep(10);
        events.push(`task:${userId}:${task.id}`);
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, project) => {
        await sleep(10);
        events.push(`project:${userId}:${project.id}`);
      },
    });

    taskSvc.setActiveUser('user-logout');
    projSvc.setActiveUser('user-logout');
    taskSvc.queueTaskUpsert('user-logout', makeTask('t-lo-1'));
    projSvc.queueProjectUpsert('user-logout', makeProject('p-lo-1'));

    const result = await flushPendingMutationsBeforeLogout('user-logout', [taskSvc, projSvc], 1000);
    events.push('clear-active-user');
    taskSvc.setActiveUser(null);
    projSvc.setActiveUser(null);

    assert.equal(result.timedOut, false);
    assert.equal(result.completed, true);
    assert.equal(taskSvc.getPendingCount(), 0);
    assert.equal(projSvc.getPendingCount(), 0);
    assert.equal(events[events.length - 1], 'clear-active-user');
    assert.ok(events.includes('task:user-logout:t-lo-1'));
    assert.ok(events.includes('project:user-logout:p-lo-1'));

    const appSource = readFileSync('src/App.tsx', 'utf8');
    const flushIdx = appSource.indexOf('flushPendingMutationsBeforeLogout(');
    const logoutIdx = appSource.indexOf('await logout();');
    assert.ok(flushIdx > 0 && logoutIdx > flushIdx, 'App.tsx must flush before awaiting logout()');
  });

  it('11. Logout flush bounds wait time safely on timeout and retains unsent pending mutations', async () => {
    const { flushPendingMutationsBeforeLogout } = await import('../src/lib/logoutSyncFlush');

    let releaseHang!: () => void;
    const hangGate = new Promise<void>(resolve => {
      releaseHang = resolve;
    });
    const projWrites: string[] = [];

    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        await hangGate;
        throw Object.assign(new Error('network stalled'), { code: 'unavailable' });
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (_uid, proj) => {
        projWrites.push(proj.id);
      },
    });

    try {
      taskSvc.setActiveUser('user-to');
      projSvc.setActiveUser('user-to');
      taskSvc.queueTaskUpsert('user-to', makeTask('t-hang'));
      projSvc.queueProjectUpsert('user-to', makeProject('p-fast'));

      const start = Date.now();
      const result = await flushPendingMutationsBeforeLogout('user-to', [taskSvc, projSvc], 40);
      const elapsed = Date.now() - start;

      assert.equal(result.timedOut, true);
      assert.equal(result.completed, false);
      assert.ok(elapsed < 500, `Expected bounded timeout, got ${elapsed}ms`);
      assert.deepEqual(projWrites, ['p-fast']);
      assert.equal(projSvc.getPendingCount(), 0);
      assert.equal(taskSvc.getPendingCount(), 1);

      taskSvc.setActiveUser(null);
      assert.equal(taskSvc.getPendingCount(), 1, 'Pending mutation must not be deleted on logout timeout');
    } finally {
      releaseHang();
      await sleep(10);
    }
  });

  it('12. Failed logout flush retains pending mutations paused with no retry loop until same user returns', async () => {
    const { flushPendingMutationsBeforeLogout } = await import('../src/lib/logoutSyncFlush');

    let fail = true;
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      baseRetryDelayMs: 20,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        if (fail) throw Object.assign(new Error('offline glitch'), { code: 'unavailable' });
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      baseRetryDelayMs: 20,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        if (fail) throw Object.assign(new Error('offline glitch'), { code: 'unavailable' });
      },
    });

    taskSvc.setActiveUser('user-fail');
    projSvc.setActiveUser('user-fail');
    taskSvc.queueTaskUpsert('user-fail', makeTask('t-fail-1'));
    projSvc.queueProjectUpsert('user-fail', makeProject('p-fail-1'));

    const result = await flushPendingMutationsBeforeLogout('user-fail', [taskSvc, projSvc], 500);
    assert.equal(result.timedOut, false);
    assert.equal(taskSvc.getPendingCount(), 1);
    assert.equal(projSvc.getPendingCount(), 1);

    taskSvc.setActiveUser(null);
    projSvc.setActiveUser(null);
    assert.equal(taskSvc.getPendingCount(), 1);
    assert.equal(projSvc.getPendingCount(), 1);

    // Restoring network while logged out must NOT drop or send mutations
    fail = false;
    taskSvc.handleOnline();
    projSvc.handleOnline();
    await sleep(30);
    assert.equal(taskSvc.getPendingCount(), 1);
    assert.equal(projSvc.getPendingCount(), 1);
  });

  it('13. unauthenticated error retains mutation in pendingQueue without continuous retries while preserving permanent error behavior', async () => {
    let taskAttempts = 0;
    let projAttempts = 0;

    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      baseRetryDelayMs: 10,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        taskAttempts++;
        throw Object.assign(new Error('unauthenticated'), { code: 'unauthenticated' });
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      baseRetryDelayMs: 10,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        projAttempts++;
        throw Object.assign(new Error('unauthenticated'), { code: 'unauthenticated' });
      },
    });

    taskSvc.setActiveUser('user-auth');
    projSvc.setActiveUser('user-auth');
    taskSvc.queueTaskUpsert('user-auth', makeTask('t-unauth'));
    projSvc.queueProjectUpsert('user-auth', makeProject('p-unauth'));

    await taskSvc.flushAll('user-auth', { force: true });
    await projSvc.flushAll('user-auth', { force: true });

    assert.equal(taskSvc.getPendingCount(), 1);
    assert.equal(projSvc.getPendingCount(), 1);
    assert.equal(taskSvc.getState().status, 'error');
    assert.equal(taskSvc.getState().authRequired, true);
    assert.equal(projSvc.getState().status, 'error');
    assert.equal(projSvc.getState().authRequired, true);

    // Neither timers nor online/manual flush retry before re-auth
    taskSvc.handleOnline();
    projSvc.handleOnline();
    await taskSvc.flushAll('user-auth', { force: true });
    await projSvc.flushAll('user-auth', { force: true });
    await sleep(60);

    assert.equal(taskAttempts, 1);
    assert.equal(projAttempts, 1);

    // invalid-argument remains a permanent error (removed from queue)
    let invalidAttempts = 0;
    const permTaskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        invalidAttempts++;
        throw Object.assign(new Error('invalid payload'), { code: 'invalid-argument' });
      },
    });
    permTaskSvc.setActiveUser('user-auth');
    permTaskSvc.queueTaskUpsert('user-auth', makeTask('t-invalid'));
    await permTaskSvc.flushAll('user-auth', { force: true });
    assert.equal(invalidAttempts, 1);
    assert.equal(permTaskSvc.getPendingCount(), 0);
    assert.equal(permTaskSvc.getState().status, 'error');
  });

  it('14. Same-user re-authentication retries retained unauthenticated mutation cleanly (both via null and direct token refresh)', async () => {
    // Flow A: unauthenticated -> null -> same userId
    let attemptsA = 0;
    const taskSvcA = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (uid, task) => {
        attemptsA++;
        if (attemptsA === 1) {
          throw Object.assign(new Error('expired'), { code: 'unauthenticated' });
        }
        assert.equal(uid, 'user-reauth');
        assert.equal(task.id, 't-reauth-a');
      },
    });

    taskSvcA.setActiveUser('user-reauth');
    taskSvcA.queueTaskUpsert('user-reauth', makeTask('t-reauth-a'));
    await taskSvcA.flushAll('user-reauth', { force: true });
    assert.equal(taskSvcA.getPendingCount(), 1);
    assert.equal(taskSvcA.getState().authRequired, true);

    taskSvcA.setActiveUser(null);
    assert.equal(taskSvcA.getPendingCount(), 1);

    taskSvcA.setActiveUser('user-reauth');
    await sleep(30);
    assert.equal(attemptsA, 2);
    assert.equal(taskSvcA.getPendingCount(), 0);
    assert.equal(taskSvcA.getState().authRequired, false);
    assert.equal(taskSvcA.getState().status, 'synced');

    // Flow B: unauthenticated -> direct same-UID refresh (no intermediate null)
    let attemptsB = 0;
    const projSvcB = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async () => {
        attemptsB++;
        if (attemptsB === 1) {
          throw Object.assign(new Error('expired'), { code: 'unauthenticated' });
        }
      },
    });
    projSvcB.setActiveUser('user-reauth');
    projSvcB.queueProjectUpsert('user-reauth', makeProject('p-reauth-b'));
    await projSvcB.flushAll('user-reauth', { force: true });
    assert.equal(projSvcB.getPendingCount(), 1);
    assert.equal(projSvcB.getState().authRequired, true);

    projSvcB.setActiveUser('user-reauth');
    await sleep(30);
    assert.equal(attemptsB, 2);
    assert.equal(projSvcB.getPendingCount(), 0);
    assert.equal(projSvcB.getState().authRequired, false);
    assert.equal(projSvcB.getState().status, 'synced');
  });

  it('15. Retained unauthenticated mutation can never be sent under another user account', async () => {
    const writes: Array<{ userId: string; id: string }> = [];
    let firstTaskCall = true;
    let firstProjCall = true;

    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, task) => {
        if (firstTaskCall) {
          firstTaskCall = false;
          throw Object.assign(new Error('expired'), { code: 'unauthenticated' });
        }
        writes.push({ userId, id: task.id });
      },
    });
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (userId, proj) => {
        if (firstProjCall) {
          firstProjCall = false;
          throw Object.assign(new Error('expired'), { code: 'unauthenticated' });
        }
        writes.push({ userId, id: proj.id });
      },
    });

    taskSvc.setActiveUser('user-A');
    projSvc.setActiveUser('user-A');
    taskSvc.queueTaskUpsert('user-A', makeTask('t-a-private'));
    projSvc.queueProjectUpsert('user-A', makeProject('p-a-private'));
    await taskSvc.flushAll('user-A', { force: true });
    await projSvc.flushAll('user-A', { force: true });

    // Cross-account flush attempt before switching
    await taskSvc.flushAll('user-B', { force: true });
    await projSvc.flushAll('user-B', { force: true });
    assert.equal(writes.length, 0);

    // Sign out then sign in as user-B: user-A's mutations must be discarded and never written
    taskSvc.setActiveUser(null);
    projSvc.setActiveUser(null);
    taskSvc.setActiveUser('user-B');
    projSvc.setActiveUser('user-B');
    await taskSvc.flushAll('user-B', { force: true });
    await projSvc.flushAll('user-B', { force: true });
    await sleep(30);

    assert.equal(writes.length, 0);
    assert.equal(taskSvc.getPendingCount(), 0);
    assert.equal(projSvc.getPendingCount(), 0);
  });
});
