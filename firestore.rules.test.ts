/**
 * Phase 0: Security TDD Specification for FocusAI Firestore Rules.
 * Verifies all adversarial payloads return PERMISSION_DENIED across
 * users, tasks, reminders, and aiMessages collections.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: 'users' | 'tasks' | 'reminders' | 'aiMessages';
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
    name: 'Unfiltered list query on /aiMessages without owner scope',
    collection: 'aiMessages',
    operation: 'list',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'aiMessages',
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'resource.data.userId == request.auth.uid',
  },
  {
    id: 4,
    name: 'Identity spoofing: create aiMessage with another userId',
    collection: 'aiMessages',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'aiMessages/msg_spoof_1',
    payload: {
      messageId: 'msg_spoof_1',
      userId: 'userB',
      role: 'user',
      content: 'Spoofed message',
      actionSummary: '',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidAiMessage: data.userId == request.auth.uid',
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
    name: 'Shadow / ghost field injection on user profile update',
    collection: 'users',
    operation: 'update',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'users/userA',
    payload: {
      displayName: 'User A',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidUserProfile: data.keys().hasOnly([...])',
  },
  {
    id: 7,
    name: 'ID poisoning with invalid characters in document path',
    collection: 'aiMessages',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'aiMessages/bad$id!payload',
    payload: {
      messageId: 'bad$id!payload',
      userId: 'userA',
      role: 'user',
      content: 'Poisoned ID',
      actionSummary: '',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(messageId)',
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
    collection: 'aiMessages',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'aiMessages/msg_fake_ts',
    payload: {
      messageId: 'msg_fake_ts',
      userId: 'userA',
      role: 'user',
      content: 'Forged timestamp',
      actionSummary: '',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == request.time',
  },
  {
    id: 11,
    name: 'Mutation attempt on immutable /aiMessages record',
    collection: 'aiMessages',
    operation: 'update',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'aiMessages/msg_existing_1',
    payload: {
      content: 'Tampered chat history',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'allow update: if false',
  },
  {
    id: 12,
    name: 'Value/size poisoning (oversized AI content or out-of-range dailyGoal)',
    collection: 'aiMessages',
    operation: 'create',
    actor: { uid: 'userA', emailVerified: true },
    docPath: 'aiMessages/msg_oversized',
    payload: {
      messageId: 'msg_oversized',
      userId: 'userA',
      role: 'user',
      content: 'A'.repeat(12000),
      actionSummary: '',
    },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidAiMessage: data.content.size() <= 8000',
  },
];
