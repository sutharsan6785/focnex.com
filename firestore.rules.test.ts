/**
 * Phase 0: Security TDD Specification for FocusAI Firestore Rules.
 * Verifies all 12 "Dirty Dozen" adversarial payloads return PERMISSION_DENIED
 * against the Firestore Rules emulator (@firebase/rules-unit-testing).
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: 'users' | 'tasks' | 'reminders';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: { uid: string; emailVerified: boolean } | null;
  docPath: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Cross-user PII read on /users/{userId}',
    collection: 'users',
    operation: 'get',
    actor: { uid: 'userB', emailVerified: true },
    docPath: 'users/userA',
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'request.auth.uid == userId',
  },
  {
    id: 2,
    name: 'Blanket collection list on /users',
    collection: 'users',
    operation: 'list',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'users',
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'allow list: if false',
  },
  {
    id: 3,
    name: 'Unfiltered list query on /reminders without owner scope',
    collection: 'reminders',
    operation: 'list',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders',
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'resource.data.userId == request.auth.uid',
  },
  {
    id: 4,
    name: 'Identity spoofing: create reminder with another userId',
    collection: 'reminders',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/rem_spoof_1',
    payload: {
      reminderId: 'rem_spoof_1',
      userId: 'userB',
      title: 'Spoofed',
      description: '',
      date: '2026-12-01',
      time: '09:00',
      timezone: 'UTC',
      taskId: '',
      category: 'Work',
      repeatType: 'Never',
      notificationType: 'Both',
      status: 'scheduled',
      notificationEnabled: true,
      snoozedUntil: '',
      lastNotifiedAt: '',
      lastLeadNotifiedAt: '',
      completedAt: '',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidReminder: data.userId == request.auth.uid',
  },
  {
    id: 5,
    name: 'Unverified email user attempts write',
    collection: 'reminders',
    operation: 'create',
    actor: { uid: 'userUnverified', emailVerified: false },
    docPath: 'reminders/rem_unverified_1',
    payload: {
      reminderId: 'rem_unverified_1',
      userId: 'userUnverified',
      title: 'Unverified write',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser(): request.auth.token.email_verified == true',
  },
  {
    id: 6,
    name: 'Shadow / ghost field injection on reminder create',
    collection: 'reminders',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/rem_ghost_1',
    payload: {
      reminderId: 'rem_ghost_1',
      userId: 'userA',
      title: 'Ghost',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'data.keys().hasOnly([...])',
  },
  {
    id: 7,
    name: 'ID poisoning with invalid characters in document path',
    collection: 'reminders',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/bad$id!payload',
    payload: {
      reminderId: 'bad$id!payload',
      userId: 'userA',
      title: 'Poisoned ID',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(reminderId)',
  },
  {
    id: 8,
    name: 'Cross-user task link in reminder',
    collection: 'reminders',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/rem_cross_task',
    payload: {
      reminderId: 'rem_cross_task',
      userId: 'userA',
      taskId: 'task_belonging_to_userB',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'ownsLinkedTask(incoming().taskId)',
  },
  {
    id: 9,
    name: 'Orphan task link to non-existent task',
    collection: 'reminders',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/rem_orphan_task',
    payload: {
      reminderId: 'rem_orphan_task',
      userId: 'userA',
      taskId: 'non_existent_task_999',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'exists(/databases/$(database)/documents/tasks/$(taskId))',
  },
  {
    id: 10,
    name: 'Client timestamp forgery on createdAt',
    collection: 'reminders',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/rem_fake_ts',
    payload: {
      reminderId: 'rem_fake_ts',
      userId: 'userA',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == request.time',
  },
  {
    id: 11,
    name: 'Terminal state tampering on completed reminder',
    collection: 'reminders',
    operation: 'update',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/rem_completed_1',
    payload: {
      status: 'scheduled',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: "existing().status != 'completed'",
  },
  {
    id: 12,
    name: 'Value/size poisoning on reminder update (title > 140 chars or invalid time)',
    collection: 'reminders',
    operation: 'update',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'reminders/rem_active_1',
    payload: {
      title: 'A'.repeat(250),
      time: '99:99',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidReminder(incoming(), reminderId)',
  },
];
