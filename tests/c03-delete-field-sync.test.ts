import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deleteField, FieldValue } from 'firebase/firestore';
import {
  TaskSyncService,
  CLEARABLE_TASK_FIELDS,
  extractExplicitDeleteFields,
  sanitizeTaskForFirestore,
  buildTaskFirestorePayload,
} from '../src/lib/taskSyncService';
import {
  ProjectSyncService,
  CLEARABLE_PROJECT_FIELDS,
  sanitizeProjectForFirestore,
  buildProjectFirestorePayload,
} from '../src/lib/projectSyncService';
import type { Task, Project } from '../src/types';

const makeFullTask = (overrides: Partial<Task> = {}): Task => ({
  id: 'task-1',
  content: 'Launch release',
  contentGe: 'გაშვება',
  completed: false,
  priority: 'high',
  category: 'Work',
  description: 'Release checklist',
  descriptionGe: 'გაშვების სია',
  dueDate: 1735000000000,
  projectId: 'proj-1',
  elapsedTime: 120,
  ...overrides,
});

const makeFullProject = (overrides: Partial<Project> = {}): Project => ({
  id: 'proj-1',
  name: 'Proton Launch',
  nameGe: 'პროტონის გაშვება',
  description: 'Core milestone',
  descriptionGe: 'მთავარი ეტაპი',
  color: '#00F2FE',
  targetDate: 1736000000000,
  notes: 'Important notes',
  createdAt: 1730000000000,
  updatedAt: 1731000000000,
  ...overrides,
});

describe('C-03: Explicit Firestore Field Deletion with deleteField()', () => {
  it('1. Explicitly clearing dueDate emits deleteField() in Firestore payload', () => {
    const prev = makeFullTask();
    const updates: Partial<Task> = { content: 'Updated', dueDate: undefined };
    const deleteFields = extractExplicitDeleteFields(prev, updates, CLEARABLE_TASK_FIELDS);
    assert.deepEqual(deleteFields, ['dueDate']);

    const nextTask: Task = { ...prev, ...updates };
    delete nextTask.dueDate;

    const payload = buildTaskFirestorePayload(nextTask, deleteFields);
    assert.ok(payload.dueDate instanceof FieldValue, 'dueDate must be a FieldValue deleteField() sentinel');
    assert.deepEqual(payload.dueDate, deleteField());
    assert.equal(payload.content, 'Updated');
    assert.equal(payload.category, 'Work');
    assert.equal(payload.description, 'Release checklist');
    assert.equal(payload.projectId, 'proj-1');
  });

  it('2. Explicitly clearing category emits deleteField() without affecting other fields', () => {
    const prev = makeFullTask();
    const updates: Partial<Task> = { category: undefined };
    const deleteFields = extractExplicitDeleteFields(prev, updates, CLEARABLE_TASK_FIELDS);
    assert.deepEqual(deleteFields, ['category']);

    const nextTask: Task = { ...prev };
    delete nextTask.category;

    const payload = buildTaskFirestorePayload(nextTask, deleteFields);
    assert.ok(payload.category instanceof FieldValue);
    assert.deepEqual(payload.category, deleteField());
    assert.equal(payload.dueDate, prev.dueDate);
    assert.equal(payload.description, prev.description);
    assert.equal(payload.projectId, prev.projectId);
  });

  it('3. Explicitly clearing description/descriptionGe and project optional fields emits deleteField()', () => {
    const prevTask = makeFullTask();
    const taskUpdates: Partial<Task> = { description: undefined, descriptionGe: undefined };
    const taskDeleteFields = extractExplicitDeleteFields(prevTask, taskUpdates, CLEARABLE_TASK_FIELDS);
    assert.deepEqual(taskDeleteFields, ['description', 'descriptionGe']);

    const nextTask: Task = { ...prevTask };
    delete nextTask.description;
    delete nextTask.descriptionGe;

    const taskPayload = buildTaskFirestorePayload(nextTask, taskDeleteFields);
    assert.ok(taskPayload.description instanceof FieldValue);
    assert.ok(taskPayload.descriptionGe instanceof FieldValue);
    assert.equal(taskPayload.category, 'Work');
    assert.equal(taskPayload.dueDate, prevTask.dueDate);

    // Project optional fields (description, descriptionGe, targetDate, notes, nameGe)
    const prevProj = makeFullProject();
    const projUpdates: Partial<Project> = {
      nameGe: undefined,
      description: undefined,
      descriptionGe: undefined,
      targetDate: undefined,
      notes: undefined,
    };
    const projDeleteFields = extractExplicitDeleteFields(prevProj, projUpdates, CLEARABLE_PROJECT_FIELDS);
    assert.deepEqual(projDeleteFields, ['nameGe', 'description', 'descriptionGe', 'targetDate', 'notes']);

    const nextProj: Project = { ...prevProj };
    for (const f of projDeleteFields) {
      delete (nextProj as Record<string, any>)[f];
    }
    const projPayload = buildProjectFirestorePayload(nextProj, projDeleteFields);
    for (const f of projDeleteFields) {
      assert.ok(projPayload[f] instanceof FieldValue, `Expected deleteField() for project field ${f}`);
    }
    assert.equal(projPayload.name, prevProj.name);
    assert.equal(projPayload.color, prevProj.color);
  });

  it('4. Detaching projectId when deleting a project queues explicit projectId deletion', async () => {
    const captured: Array<{ task: Task; deleteFields?: string[] }> = [];
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (_uid, task, deleteFields) => {
        captured.push({ task, deleteFields });
      },
    });

    const detachedTask: Task = makeFullTask();
    delete detachedTask.projectId;
    taskSvc.setActiveUser('user-c03');
    taskSvc.queueTaskUpsert('user-c03', detachedTask, 0, ['projectId']);
    await taskSvc.flushAll('user-c03', { force: true });

    assert.equal(captured.length, 1);
    assert.deepEqual(captured[0].deleteFields, ['projectId']);
    const payload = buildTaskFirestorePayload(captured[0].task, captured[0].deleteFields);
    assert.ok(payload.projectId instanceof FieldValue);
    assert.deepEqual(payload.projectId, deleteField());
    assert.equal('projectId' in captured[0].task, false, 'Local cached task must not contain FieldValue sentinel');

    // Verify App.tsx wires explicit projectId deletion and keeps merge: true in sync services
    const appSource = readFileSync('src/App.tsx', 'utf8');
    assert.ok(
      appSource.includes("queueTaskUpsert(user?.uid, detachedTask, 0, ['projectId'])"),
      'handleDeleteProject must pass explicit [projectId] deleteFields'
    );
    const taskSvcSource = readFileSync('src/lib/taskSyncService.ts', 'utf8');
    const projSvcSource = readFileSync('src/lib/projectSyncService.ts', 'utf8');
    assert.ok(taskSvcSource.includes('{ merge: true }'));
    assert.ok(projSvcSource.includes('{ merge: true }'));
  });

  it('5. Normal partial update preserves omitted optional fields and does not emit deleteField()', () => {
    const prev = makeFullTask();
    const updates: Partial<Task> = { elapsedTime: 300 };
    const deleteFields = extractExplicitDeleteFields(prev, updates, CLEARABLE_TASK_FIELDS);
    assert.deepEqual(deleteFields, []);

    const nextTask: Task = { ...prev, ...updates };
    const payload = buildTaskFirestorePayload(nextTask, deleteFields);
    assert.equal(payload.elapsedTime, 300);
    assert.equal(payload.category, 'Work');
    assert.equal(payload.description, 'Release checklist');
    assert.equal(payload.dueDate, 1735000000000);
    assert.equal(payload.projectId, 'proj-1');
    for (const value of Object.values(payload)) {
      assert.equal(value instanceof FieldValue, false);
    }
  });

  it('6. Undefined fields are never deleted accidentally when not previously set or on creation', () => {
    const minimalTask: Task = {
      id: 'task-min',
      content: 'Simple task',
      completed: false,
      priority: 'medium',
      category: undefined,
      description: undefined,
      dueDate: undefined,
      projectId: undefined,
    };

    // Editing content while form submits undefined for already-empty fields must NOT emit deleteField()
    const updates: Partial<Task> = {
      content: 'Renamed task',
      category: undefined,
      description: undefined,
      descriptionGe: undefined,
      dueDate: undefined,
      projectId: undefined,
    };
    const deleteFields = extractExplicitDeleteFields(minimalTask, updates, CLEARABLE_TASK_FIELDS);
    assert.deepEqual(deleteFields, []);

    // Even if a task contains undefined fields directly, buildTaskFirestorePayload strips them cleanly without deleteField()
    const payload = buildTaskFirestorePayload(minimalTask);
    assert.equal('category' in payload, false);
    assert.equal('description' in payload, false);
    assert.equal('dueDate' in payload, false);
    assert.equal('projectId' in payload, false);
    assert.equal(payload.content, 'Simple task');
  });

  it('7. Sanitizers preserve deleteField() sentinel untouched and coalescing retains/cancels pending deletions accurately', async () => {
    const sentinel = deleteField();
    const sanitizedTask = sanitizeTaskForFirestore({
      id: 't-s',
      content: 'Keep',
      dueDate: sentinel,
      category: undefined,
      nested: { field: sentinel },
    });
    assert.equal(sanitizedTask.dueDate, sentinel, 'sanitizeTaskForFirestore must preserve exact deleteField() instance');
    assert.ok(sanitizedTask.dueDate instanceof FieldValue);
    assert.equal(sanitizedTask.nested.field, sentinel);
    assert.equal('category' in sanitizedTask, false);

    const sanitizedProject = sanitizeProjectForFirestore({
      id: 'p-s',
      name: 'Keep',
      notes: sentinel,
      targetDate: undefined,
    });
    assert.equal(sanitizedProject.notes, sentinel, 'sanitizeProjectForFirestore must preserve exact deleteField() instance');
    assert.ok(sanitizedProject.notes instanceof FieldValue);
    assert.equal('targetDate' in sanitizedProject, false);

    // Debounce coalescing: delete dueDate + unrelated elapsedTime edit keeps dueDate deletion;
    // subsequently setting a new dueDate cancels the pending deletion for dueDate.
    const captured: Array<{ task: Task; deleteFields?: string[] }> = [];
    const taskSvc = new TaskSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (_uid, task, deleteFields) => {
        captured.push({ task, deleteFields });
      },
    });
    taskSvc.setActiveUser('user-coal');

    const cleared = makeFullTask({ elapsedTime: 10 });
    delete cleared.dueDate;
    delete cleared.category;
    taskSvc.queueTaskUpsert('user-coal', cleared, 5000, ['dueDate', 'category']);

    const timerTick = { ...cleared, elapsedTime: 25 };
    taskSvc.queueTaskUpsert('user-coal', timerTick, 5000);

    const reSetDueDate = { ...timerTick, dueDate: 1740000000000 };
    taskSvc.queueTaskUpsert('user-coal', reSetDueDate, 5000);

    await taskSvc.flushAll('user-coal', { force: true });
    assert.equal(captured.length, 1);
    assert.deepEqual(captured[0].deleteFields, ['category'], 'dueDate deletion must be cancelled once re-set while category remains deleted');
    assert.equal(captured[0].task.dueDate, 1740000000000);

    const finalPayload = buildTaskFirestorePayload(captured[0].task, captured[0].deleteFields);
    assert.equal(finalPayload.dueDate, 1740000000000);
    assert.ok(finalPayload.category instanceof FieldValue);

    // Same safety check for ProjectSyncService coalescing
    const projCaptured: Array<{ project: Project; deleteFields?: string[] }> = [];
    const projSvc = new ProjectSyncService({
      attachBrowserListeners: false,
      debounceMs: 5000,
      updateLocalCacheFn: () => {},
      writeFn: async (_uid, project, deleteFields) => {
        projCaptured.push({ project, deleteFields });
      },
    });
    projSvc.setActiveUser('user-coal');
    const clearedProj = makeFullProject();
    delete clearedProj.notes;
    projSvc.queueProjectUpsert('user-coal', clearedProj, 5000, ['notes']);
    projSvc.queueProjectUpsert('user-coal', { ...clearedProj, name: 'Renamed' }, 5000);
    await projSvc.flushAll('user-coal', { force: true });

    assert.equal(projCaptured.length, 1);
    assert.deepEqual(projCaptured[0].deleteFields, ['notes']);
    const finalProjPayload = buildProjectFirestorePayload(projCaptured[0].project, projCaptured[0].deleteFields);
    assert.equal(finalProjPayload.name, 'Renamed');
    assert.ok(finalProjPayload.notes instanceof FieldValue);
  });
});
