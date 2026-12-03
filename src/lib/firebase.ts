import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ItemRequest, StageId, UrgencyLevel } from '../types';

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);

export const firebaseApp = app;
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleAuthProvider = new GoogleAuthProvider();

export const BOOTSTRAPPED_ADMIN_EMAIL = 'itgensan611@gmail.com';
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const TICKET_REGEX = /^ITR-[0-9]{4}-[0-9]{4,8}$/;
const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const ALLOWED_STAGES = new Set<StageId>([
  'inbox',
  'inventory_check',
  'pending',
  'deployment',
  'done',
]);
const ALLOWED_URGENCY = new Set<string>(['', 'Low', 'Medium', 'High', 'Urgent']);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface FirestoreSyncedRequest {
  id: string;
  ownerUid: string;
  ticketCode: string;
  stage: StageId;
  department: string;
  employeeName: string;
  employeeEmail: string;
  itemRequest: string;
  itemRequestOther: string;
  quantity: number;
  requestDetails: string;
  dateNeeded: string;
  checkedByIt: string;
  urgencyLevel: UrgencyLevel | '';
  inboxNote: string;
  itDirected: string;
  inventoryAvailable: 'Yes' | 'No' | '';
  dateItemAvailable: string;
  itemDeliveredTo: string;
  inventoryComments: string;
  pendingDateAvailable: string;
  pendingNotes: string;
  itAppointed: string;
  deliveryDate: string;
  checklistContacted: boolean;
  checklistRemovedInventory: boolean;
  checklistDelivered: boolean;
  checklistSetupTransferred: boolean;
  deploymentComments: string;
  dateTaskDone: string;
  taskDoneBy: string;
}

function clampStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function mapDocToSyncedRequest(id: string, data: DocumentData): FirestoreSyncedRequest {
  const rawStage = String(data.stage || 'inbox') as StageId;
  const stage: StageId = ALLOWED_STAGES.has(rawStage) ? rawStage : 'inbox';
  const rawUrgency = String(data.urgencyLevel || '');
  const urgencyLevel = (ALLOWED_URGENCY.has(rawUrgency) ? rawUrgency : '') as
    | UrgencyLevel
    | '';
  const rawInv = String(data.inventoryAvailable || '');
  const inventoryAvailable = (
    rawInv === 'Yes' || rawInv === 'No' ? rawInv : ''
  ) as 'Yes' | 'No' | '';

  return {
    id,
    ownerUid: String(data.ownerUid || ''),
    ticketCode: String(data.ticketCode || id),
    stage,
    department: String(data.department || ''),
    employeeName: String(data.employeeName || ''),
    employeeEmail: String(data.employeeEmail || ''),
    itemRequest: String(data.itemRequest || ''),
    itemRequestOther: String(data.itemRequestOther || ''),
    quantity: Number(data.quantity || 1),
    requestDetails: String(data.requestDetails || ''),
    dateNeeded: String(data.dateNeeded || ''),
    checkedByIt: String(data.checkedByIt || ''),
    urgencyLevel,
    inboxNote: String(data.inboxNote || ''),
    itDirected: String(data.itDirected || ''),
    inventoryAvailable,
    dateItemAvailable: String(data.dateItemAvailable || ''),
    itemDeliveredTo: String(data.itemDeliveredTo || ''),
    inventoryComments: String(data.inventoryComments || ''),
    pendingDateAvailable: String(data.pendingDateAvailable || ''),
    pendingNotes: String(data.pendingNotes || ''),
    itAppointed: String(data.itAppointed || ''),
    deliveryDate: String(data.deliveryDate || ''),
    checklistContacted: Boolean(data.checklistContacted),
    checklistRemovedInventory: Boolean(data.checklistRemovedInventory),
    checklistDelivered: Boolean(data.checklistDelivered),
    checklistSetupTransferred: Boolean(data.checklistSetupTransferred),
    deploymentComments: String(data.deploymentComments || ''),
    dateTaskDone: String(data.dateTaskDone || ''),
    taskDoneBy: String(data.taskDoneBy || ''),
  };
}

export function formatFirebaseAuthError(
  err: unknown,
  fallback = 'Google sign-in failed.'
): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('auth/unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'your-app-domain';
    return `Domain "${host}" is not authorized in Firebase yet. Open Firebase Console → Authentication → Settings → Authorized domains and add "${host}".`;
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Google sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

export async function signInWithFirebaseGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleAuthProvider);
  await syncUserProfileToFirestore(result.user);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function isBootstrappedFirebaseAdmin(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );
}

export async function syncUserProfileToFirestore(user: User): Promise<void> {
  if (!user.emailVerified || !VALID_ID_REGEX.test(user.uid)) return;

  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'User', 120);
  const photoURL = clampStr(user.photoURL || '', 500);
  const email = clampStr(user.email || '', 160);

  const profileRef = doc(db, 'users', user.uid);
  try {
    const existing = await getDoc(profileRef);
    if (existing.exists()) {
      await updateDoc(profileRef, {
        displayName,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(profileRef, {
        uid: user.uid,
        displayName,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }

  if (email.length >= 3) {
    const privateRef = doc(db, 'users', user.uid, 'private', 'info');
    try {
      const existingPrivate = await getDoc(privateRef);
      if (existingPrivate.exists()) {
        await updateDoc(privateRef, {
          email,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(privateRef, {
          uid: user.uid,
          email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/private/info`);
    }
  }
}

export async function checkIsFirebaseAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if ((user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  if (!VALID_ID_REGEX.test(user.uid)) return false;

  const adminPath = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, adminPath);
  }
}

export async function saveItemRequestToFirestore(
  user: User,
  req: ItemRequest
): Promise<void> {
  if (!user.emailVerified || !VALID_ID_REGEX.test(user.uid)) return;

  const docId = VALID_ID_REGEX.test(req.ticketCode)
    ? req.ticketCode.slice(0, 128)
    : `req_${Date.now()}`;
  const ticketCode = TICKET_REGEX.test(req.ticketCode)
    ? req.ticketCode
    : `ITR-${new Date().getFullYear()}-0001`;
  const dateNeeded = DATE_REGEX.test(req.dateNeeded)
    ? req.dateNeeded
    : new Date().toISOString().slice(0, 10);

  const payload = {
    ownerUid: user.uid,
    ticketCode,
    stage: 'inbox' as const,
    department: clampStr(req.department, 120) || 'General',
    employeeName: clampStr(req.employeeName, 120) || 'Employee',
    employeeEmail: clampStr(req.employeeEmail, 160),
    itemRequest: clampStr(req.itemRequest, 80) || 'Others',
    itemRequestOther: clampStr(req.itemRequestOther, 120),
    quantity: Math.min(500, Math.max(1, Math.trunc(req.quantity || 1))),
    requestDetails: clampStr(req.requestDetails, 2000),
    dateNeeded,
    checkedByIt: clampStr(req.checkedByIt, 120),
    urgencyLevel: '',
    inboxNote: '',
    itDirected: '',
    inventoryAvailable: '',
    dateItemAvailable: '',
    itemDeliveredTo: '',
    inventoryComments: '',
    pendingDateAvailable: '',
    pendingNotes: '',
    itAppointed: '',
    deliveryDate: '',
    checklistContacted: false,
    checklistRemovedInventory: false,
    checklistDelivered: false,
    checklistSetupTransferred: false,
    deploymentComments: '',
    dateTaskDone: '',
    taskDoneBy: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `itemRequests/${docId}`;
  try {
    await setDoc(doc(db, 'itemRequests', docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncKanbanRequestToFirestore(
  user: User,
  req: ItemRequest
): Promise<void> {
  if (!user.emailVerified || !VALID_ID_REGEX.test(user.uid)) return;
  if (!VALID_ID_REGEX.test(req.ticketCode) || !TICKET_REGEX.test(req.ticketCode)) return;

  const docId = req.ticketCode.slice(0, 128);
  const path = `itemRequests/${docId}`;
  const docRef = doc(db, 'itemRequests', docId);
  const stage: StageId = ALLOWED_STAGES.has(req.stage) ? req.stage : 'inbox';
  const urgencyLevel = ALLOWED_URGENCY.has(req.urgencyLevel) ? req.urgencyLevel : '';
  const inventoryAvailable =
    req.inventoryAvailable === 'Yes' || req.inventoryAvailable === 'No'
      ? req.inventoryAvailable
      : '';
  const dateNeeded = DATE_REGEX.test(req.dateNeeded)
    ? req.dateNeeded
    : new Date().toISOString().slice(0, 10);

  const mutableFields = {
    stage,
    department: clampStr(req.department, 120) || 'General',
    employeeName: clampStr(req.employeeName, 120) || 'Employee',
    employeeEmail: clampStr(req.employeeEmail, 160),
    itemRequest: clampStr(req.itemRequest, 80) || 'Others',
    itemRequestOther: clampStr(req.itemRequestOther, 120),
    quantity: Math.min(500, Math.max(1, Math.trunc(req.quantity || 1))),
    requestDetails: clampStr(req.requestDetails, 2000) || 'Request details',
    dateNeeded,
    checkedByIt: clampStr(req.checkedByIt, 120),
    urgencyLevel,
    inboxNote: clampStr(req.inboxNote, 1000),
    itDirected: clampStr(req.itDirected, 120),
    inventoryAvailable,
    dateItemAvailable: clampStr(req.dateItemAvailable, 30),
    itemDeliveredTo: clampStr(req.itemDeliveredTo, 160),
    inventoryComments: clampStr(req.inventoryComments, 1000),
    pendingDateAvailable: clampStr(req.pendingDateAvailable, 30),
    pendingNotes: clampStr(req.pendingNotes, 1000),
    itAppointed: clampStr(req.itAppointed, 120),
    deliveryDate: clampStr(req.deliveryDate, 30),
    checklistContacted: Boolean(req.checklistContacted),
    checklistRemovedInventory: Boolean(req.checklistRemovedInventory),
    checklistDelivered: Boolean(req.checklistDelivered),
    checklistSetupTransferred: Boolean(req.checklistSetupTransferred),
    deploymentComments: clampStr(req.deploymentComments, 1000),
    dateTaskDone: clampStr(req.dateTaskDone, 30),
    taskDoneBy: clampStr(req.taskDoneBy, 120),
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        ownerUid: user.uid,
        ticketCode: req.ticketCode,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFirestoreRequest(ticketCode: string): Promise<void> {
  if (!VALID_ID_REGEX.test(ticketCode)) return;
  const path = `itemRequests/${ticketCode}`;
  try {
    await deleteDoc(doc(db, 'itemRequests', ticketCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateMyFirestoreRequest(
  requestId: string,
  patch: { requestDetails: string; quantity: number; dateNeeded: string }
): Promise<void> {
  if (!VALID_ID_REGEX.test(requestId)) {
    throw new Error('Invalid request ID');
  }
  const path = `itemRequests/${requestId}`;
  try {
    await updateDoc(doc(db, 'itemRequests', requestId), {
      requestDetails: clampStr(patch.requestDetails, 2000),
      quantity: Math.min(500, Math.max(1, Math.trunc(patch.quantity || 1))),
      dateNeeded: DATE_REGEX.test(patch.dateNeeded)
        ? patch.dateNeeded
        : new Date().toISOString().slice(0, 10),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeMyFirestoreRequests(
  uid: string,
  onData: (items: FirestoreSyncedRequest[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'itemRequests';
  const q = query(collection(db, 'itemRequests'), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => mapDocToSyncedRequest(d.id, d.data()));
      items.sort((a, b) => b.ticketCode.localeCompare(a.ticketCode));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export function subscribeAllFirestoreRequests(
  onData: (items: FirestoreSyncedRequest[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'itemRequests';
  return onSnapshot(
    collection(db, 'itemRequests'),
    (snap) => {
      const items = snap.docs.map((d) => mapDocToSyncedRequest(d.id, d.data()));
      items.sort((a, b) => b.ticketCode.localeCompare(a.ticketCode));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        } else {
          throw wrapped;
        }
      }
    }
  );
}
