/**
 * Security Rules Adversarial Verification Suite ("Dirty Dozen")
 * Verifies data invariants against Firestore Security Rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  authUid: string | null;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const dirtyDozenCases: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Cross-User Profile Read',
    operation: 'get',
    path: '/users/userA',
    authUid: 'userB',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Profile Collection List Scraping',
    operation: 'list',
    path: '/users',
    authUid: 'userA',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Field Injection on Profile Create',
    operation: 'create',
    path: '/users/userA',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      uid: 'userA',
      displayName: 'Alice',
      email: 'alice@example.com',
      photoURL: '',
      theme: 'light',
      defaultFont: 'sans',
      seededStarter: false,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'UID Spoofing on Page Create',
    operation: 'create',
    path: '/users/userA/pages/page_1',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      id: 'page_1',
      ownerId: 'userB',
      parentId: '',
      title: 'Spoofed',
      icon: '📄',
      cover: '',
      fontStyle: 'sans',
      fullWidth: false,
      isFavorite: false,
      isTrashed: false,
      order: 0,
      blocks: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-User Page Write',
    operation: 'create',
    path: '/users/userA/pages/page_1',
    authUid: 'userB',
    emailVerified: true,
    payload: {
      id: 'page_1',
      ownerId: 'userB',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path ID Poisoning',
    operation: 'create',
    path: '/users/userA/pages/bad$id!with*chars',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      id: 'bad$id!with*chars',
      ownerId: 'userA',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unverified Email Write',
    operation: 'create',
    path: '/users/userA/pages/page_1',
    authUid: 'userA',
    emailVerified: false,
    payload: {
      id: 'page_1',
      ownerId: 'userA',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable OwnerId Tampering on Update',
    operation: 'update',
    path: '/users/userA/pages/page_1',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      ownerId: 'userB',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/users/userA/pages/page_1',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      id: 'page_1',
      ownerId: 'userA',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized Title Exhaustion Attack',
    operation: 'update',
    path: '/users/userA/pages/page_1',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      title: 'x'.repeat(301),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Malformed Block Element Poisoning',
    operation: 'update',
    path: '/users/userA/pages/page_1',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      blocks: [{ hacked: true }],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-User Page List Query',
    operation: 'list',
    path: '/users/userA/pages',
    authUid: 'userB',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
];
