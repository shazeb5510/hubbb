/**
 * Phase 0 Firestore Security Rules TDD Specification (Dirty Dozen).
 * Run with @firebase/rules-unit-testing against the local Firestore emulator
 * (e.g., firebase emulators:exec "npx tsx firestore.rules.test.ts").
 */
export interface RuleTestCase {
  id: number;
  name: string;
  actor: 'anon' | 'student' | 'publisher' | 'unverifiedAdmin' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_CASES: RuleTestCase[] = [
  {
    id: 1,
    name: 'Admin self-signup on /users/{uid}',
    actor: 'student',
    operation: 'create',
    path: '/users/student1',
    payload: { uid: 'student1', role: 'Admin', requestedRole: 'Student', isActive: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self role escalation on /users/{uid} update',
    actor: 'student',
    operation: 'update',
    path: '/users/student1',
    payload: { role: 'Organization' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Non-admin forging /admins/{uid}',
    actor: 'student',
    operation: 'create',
    path: '/admins/student1',
    payload: { uid: 'student1', grantedBy: 'student1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified bootstrapped admin email spoofing',
    actor: 'unverifiedAdmin',
    operation: 'get',
    path: '/users/student1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow ghost field on /projects create',
    actor: 'student',
    operation: 'create',
    path: '/projects/projGhost1',
    payload: { title: 'Test', isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Student creating internship without publisher role',
    actor: 'student',
    operation: 'create',
    path: '/internships/intFail1',
    payload: { title: 'Unauthorized', authorId: 'student1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Identity spoofing authorId on /projects create',
    actor: 'student',
    operation: 'create',
    path: '/projects/projSpoof1',
    payload: { title: 'Spoof', authorId: 'victimUid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Forged ownerId on /internshipApplications create',
    actor: 'student',
    operation: 'create',
    path: '/internshipApplications/int1_student1',
    payload: { internshipId: 'int1', ownerId: 'student1', userId: 'student1', status: 'Pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Non-atomic memberCount inflation on /communities update',
    actor: 'student',
    operation: 'update',
    path: '/communities/comm1',
    payload: { memberCount: 9999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Terminal state mutation on rejected application by non-admin owner',
    actor: 'publisher',
    operation: 'update',
    path: '/internshipApplications/int1_student1',
    payload: { status: 'Pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unscoped list query on /internshipApplications and unaccepted contact read',
    actor: 'student',
    operation: 'get',
    path: '/projects/otherProj/private/contact',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Oversized ID poisoning and javascript: imageUrl',
    actor: 'publisher',
    operation: 'create',
    path: `/communities/${'a'.repeat(160)}`,
    payload: { name: 'Bad', imageUrl: 'javascript:alert(1)' },
    expected: 'PERMISSION_DENIED',
  },
];
