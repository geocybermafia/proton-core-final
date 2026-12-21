import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isLegacyDemoTask,
  syncSellerOrdersWithOrganizerTasks,
  type OrganizerSyncTaskLike,
  type OrganizerSyncOrderLike
} from '../src/lib/marketOrderRules';

describe('C-01: Market Order Fulfillment Task Retention & Safe Sync', () => {
  it('1. Real "Fulfill Order #..." fulfillment tasks survive legacy demo cleanup', () => {
    const realTasks = [
      { id: 'order-task-ord_abc123456', content: 'Fulfill Order #123456: Vintage Camera' },
      { id: 'order-task-ord_xyz789000', content: 'fulfill order #789000: Handmade Mug' },
      { id: 'task-1700000000', content: 'Fulfill Order #000111: Custom User Note' },
    ];

    for (const task of realTasks) {
      assert.equal(isLegacyDemoTask(task), false, `Real task ${task.id} must NOT be flagged as demo`);
    }
  });

  it('2. Legacy demo/mock/sample tasks and exact legacy IDs (982145, 982146) are still flagged for cleanup', () => {
    const legacyTasks = [
      { id: 'order-task-982145', content: 'Fulfill Order #982145: Legacy Demo' },
      { id: 'order-task-982146', content: 'Fulfill Order #982146: Legacy Demo' },
      { id: 'demo-task-1', content: 'Try Organizer' },
      { id: 'mock-task-2', content: 'Mock item' },
      { id: 'sample-task-3', content: 'Sample task' },
      { id: 'task-custom-id', content: 'Old reference #982145' },
      { id: 'task-custom-id-2', content: 'Old reference #982146' },
    ];

    for (const task of legacyTasks) {
      assert.equal(isLegacyDemoTask(task), true, `Legacy task ${task.id} / "${task.content}" must be flagged as demo`);
    }
  });

  it('3. Re-running sellerOrders sync preserves all user-edited task fields', () => {
    const userDueDate = 1770000000000;
    const existingTask: OrganizerSyncTaskLike = {
      id: 'order-task-ord_real_01',
      orderId: 'ord_real_01',
      orderAmount: 120,
      content: 'Custom Seller Title',
      contentGe: 'გამყიდველის სათაური',
      description: 'Wrap with fragile tape, call courier before 17:00',
      descriptionGe: 'ფრთხილად შეფუთე და დაურეკე კურიერს',
      dueDate: userDueDate,
      subtasks: [
        { id: 'sub-1', content: 'Inspect lens', completed: true },
        { id: 'sub-2', content: 'Print label', completed: false },
      ],
      elapsedTime: 485,
      projectId: 'proj-q4-shipping',
      completed: false,
      priority: 'medium',
      category: 'Fulfillment',
      metadata: {
        orderId: 'ord_real_01',
        amount: 120,
        buyerId: 'buyer_1',
        itemTitle: 'Vintage Camera',
      },
      timestamp: 1760000000000,
    };

    const orders: OrganizerSyncOrderLike[] = [
      {
        id: 'ord_real_01',
        orderType: 'product',
        status: 'pending',
        itemTitle: 'Vintage Camera (Updated Title)',
        buyerId: 'buyer_1',
        amount: 120,
        currency: 'USD',
        createdAt: 1760000000000,
      },
    ];

    const result = syncSellerOrdersWithOrganizerTasks([existingTask], orders, 1765000000000);
    assert.equal(result.changed, false);
    assert.equal(result.tasksToPersist.length, 0);
    assert.equal(result.nextTasks.length, 1);

    const saved = result.nextTasks[0];
    assert.equal(saved.content, 'Custom Seller Title');
    assert.equal(saved.contentGe, 'გამყიდველის სათაური');
    assert.equal(saved.description, 'Wrap with fragile tape, call courier before 17:00');
    assert.equal(saved.descriptionGe, 'ფრთხილად შეფუთე და დაურეკე კურიერს');
    assert.equal(saved.dueDate, userDueDate);
    assert.deepEqual(saved.subtasks, existingTask.subtasks);
    assert.equal(saved.elapsedTime, 485);
    assert.equal(saved.projectId, 'proj-q4-shipping');
    assert.equal(saved.completed, false);
    assert.equal(saved.priority, 'medium');
  });

  it('4. Repeated sync and duplicate orders never create duplicate tasks (including reload simulation)', () => {
    const orders: OrganizerSyncOrderLike[] = [
      {
        id: 'ord_dup_555',
        orderType: 'product',
        status: 'pending',
        itemTitle: 'Espresso Grinder',
        buyerId: 'buyer_9',
        amount: 250,
        currency: 'USD',
        createdAt: 1760000000000,
      },
      // Duplicate entry for the same order id
      {
        id: 'ord_dup_555',
        orderType: 'product',
        status: 'pending',
        itemTitle: 'Espresso Grinder',
        buyerId: 'buyer_9',
        amount: 250,
        currency: 'USD',
        createdAt: 1760000000000,
      },
    ];

    // First sync creates exactly 1 task
    const run1 = syncSellerOrdersWithOrganizerTasks<OrganizerSyncTaskLike>([], orders, 1760001000000);
    assert.equal(run1.changed, true);
    assert.equal(run1.nextTasks.length, 1);
    assert.equal(run1.tasksToPersist.length, 1);
    assert.equal(run1.nextTasks[0].id, 'order-task-ord_dup_555');

    // Simulate reload: filter through legacy demo cleanup
    const survivedReload = run1.nextTasks.filter(t => !isLegacyDemoTask(t));
    assert.equal(survivedReload.length, 1);

    // Second sync after reload creates 0 new tasks and performs 0 writes
    const run2 = syncSellerOrdersWithOrganizerTasks(survivedReload, orders, 1760002000000);
    assert.equal(run2.changed, false);
    assert.equal(run2.nextTasks.length, 1);
    assert.equal(run2.tasksToPersist.length, 0);

    // Also matches existing task linked only via metadata.orderId
    const customIdTask: OrganizerSyncTaskLike = {
      id: 'task-manual-link',
      content: 'Custom linked task',
      completed: false,
      priority: 'low',
      metadata: { orderId: 'ord_dup_555' },
    };
    const run3 = syncSellerOrdersWithOrganizerTasks([customIdTask], [orders[0]], 1760003000000);
    assert.equal(run3.nextTasks.length, 1, 'Must not duplicate task already linked via metadata.orderId');
    assert.equal(run3.nextTasks[0].content, 'Custom linked task');
    assert.equal(run3.nextTasks[0].orderId, 'ord_dup_555');
  });

  it('5. Existing task completed status is never mutated by sellerOrders sync', () => {
    const statuses: Array<string> = ['pending', 'booked', 'processing', 'in_progress', 'shipped', 'completed'];

    for (const orderStatus of statuses) {
      for (const initialCompleted of [false, true]) {
        const existingTask: OrganizerSyncTaskLike = {
          id: `order-task-ord_${orderStatus}_${initialCompleted}`,
          orderId: `ord_${orderStatus}_${initialCompleted}`,
          orderAmount: 50,
          content: `Fulfill Order #${orderStatus}`,
          completed: initialCompleted,
          priority: 'high',
          metadata: { orderId: `ord_${orderStatus}_${initialCompleted}`, amount: 50 },
        };

        const order: OrganizerSyncOrderLike = {
          id: `ord_${orderStatus}_${initialCompleted}`,
          orderType: orderStatus === 'booked' || orderStatus === 'in_progress' ? 'service' : 'product',
          status: orderStatus,
          itemTitle: 'Test Item',
          buyerId: 'buyer_x',
          amount: 50,
        };

        const result = syncSellerOrdersWithOrganizerTasks([existingTask], [order]);
        assert.equal(result.changed, false, `Sync must not modify task for order status=${orderStatus}, completed=${initialCompleted}`);
        assert.equal(result.nextTasks[0].completed, initialCompleted);
        assert.equal(result.tasksToPersist.length, 0);
      }
    }
  });

  it('6. App.tsx wires C-01 guards properly and no longer contains content.includes("fulfill order #")', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    assert.equal(appSource.toLowerCase().includes("content.includes('fulfill order #')"), false);
    assert.equal(appSource.includes('isLegacyDemoTask(t)'), true);
    assert.equal(appSource.includes('syncSellerOrdersWithOrganizerTasks(tasks, sellerOrders)'), true);
    assert.equal(appSource.includes('if (user && tasksHydratedUid !== user.uid) return;'), true);
    assert.equal(appSource.includes('setDoc(docRef, sanitizeForFirestore(task), { merge: true })'), true);
  });
});
