import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { BOOTSTRAPPED_ADMIN_EMAIL, appleProvider, auth, db, googleProvider, persistenceReady } from './firebase';
import { OperationType, handleFirestoreError } from './firestoreErrors';
import { formatAroundPkrRent, inferPakistanCity } from './pakistan-locations';

export const SIGNUP_ROLES = ['Student', 'Professional', 'Entrepreneur', 'Organization'] as const;
export const ALL_ROLES = ['Student', 'Professional', 'Entrepreneur', 'Organization', 'Admin'] as const;
export const PUBLISHER_ROLES: readonly UserRole[] = [
  'Professional',
  'Entrepreneur',
  'Organization',
  'Admin',
];
export const PAYMENT_METHOD_TYPES = [
  'JazzCash',
  'EasyPaisa',
  'Mastercard',
  'Visa Card',
] as const;
export const PAYMENT_BRANDS = [
  'JazzCash',
  'EasyPaisa',
  'Mastercard',
  'Visa Card',
] as const;
export const CARD_PAYMENT_TYPES = new Set<string>(['Mastercard', 'Visa Card']);
export const SUBSCRIPTION_STATUSES = ['Pending', 'Active', 'Cancelled', 'Rejected'] as const;
export const PAYMENT_STATUSES = ['Pending', 'Completed', 'Failed', 'Refunded', 'Cancelled'] as const;
export const PREMIUM_BENEFITS = [
  'Gold Premium member badge on your HUB profile',
  'Priority review visibility on applications & inquiries',
  'Downloadable payment receipts and cancel anytime',
] as const;

export const PUBLISHER_EMAIL = 'khanyousra2005@gmail.com';

export type EmailEventType =
  | 'internship_application'
  | 'internship_status'
  | 'project_shared'
  | 'project_collaboration'
  | 'project_status'
  | 'community_joined'
  | 'accommodation_inquiry'
  | 'accommodation_status';

export type EmailStage = 'Received' | 'Processing' | 'Confirmed' | 'Declined';
export type EmailRefType = 'application' | 'collaboration' | 'inquiry' | 'community' | 'project';

export interface EmailLogRecord {
  id: string;
  referenceCode: string;
  userId: string;
  actorId: string;
  userEmail: string;
  publisherEmail: string;
  recipientEmail: string;
  recipientRole: 'user' | 'publisher';
  eventType: EmailEventType;
  stage: EmailStage;
  refType: EmailRefType;
  refId: string;
  listingTitle: string;
  subject: string;
  bodyText: string;
  hasCvAttachment: boolean;
  cvFileName: string;
  cvUrl: string;
  deliveryStatus: 'Sent' | 'Queued' | 'Failed';
  createdAt: string;
  ms: number;
}

export const CV_MAX_BYTES = 460800; // 450 KB raw (safely under Firestore 1 MiB doc limit once base64-encoded)
export const CV_ALLOWED_MIMES = new Set<string>([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]);
export type CvMethod = 'none' | 'uploaded' | 'link' | 'text' | 'multiple';

export interface CvUploadInput {
  fileName: string;
  mimeType: string;
  fileSize: number;
  base64Data: string;
}

export interface CommunityMemberRecord {
  id: string;
  communityId: string;
  communityName: string;
  communityCategory: string;
  userId: string;
  userName: string;
  userEmail: string;
  createdAt: string;
  ms: number;
}

export interface AdminDatabaseSnapshot {
  communities: Array<{
    id: string;
    name: string;
    category: string;
    description: string;
    memberCount: number;
    authorId: string;
    authorName: string;
    createdAt: string;
    ms: number;
  }>;
  internships: Array<{
    id: string;
    title: string;
    company: string;
    type: string;
    location: string;
    stipend: string;
    authorId: string;
    authorName: string;
    isPremium: boolean;
    createdAt: string;
    ms: number;
  }>;
  applications: Array<{
    id: string;
    internshipTitle: string;
    company: string;
    internshipType: string;
    applicantName: string;
    applicantEmail: string;
    coverNote: string;
    portfolioUrl: string;
    cvUrl: string;
    cvFileName: string;
    cvFileSize: number;
    hasCvFile: boolean;
    cvSummary: string;
    cvMethod: CvMethod;
    status: string;
    isPriority: boolean;
    createdAt: string;
    ms: number;
  }>;
  memberships: CommunityMemberRecord[];
  projects: Array<{
    id: string;
    title: string;
    category: string;
    skills: string;
    status: string;
    description: string;
    authorName: string;
    createdAt: string;
    ms: number;
  }>;
  collaborations: Array<{
    id: string;
    projectTitle: string;
    projectCategory: string;
    senderName: string;
    senderEmail: string;
    message: string;
    status: string;
    createdAt: string;
    ms: number;
  }>;
  accommodations: Array<{
    id: string;
    title: string;
    city: string;
    area: string;
    type: string;
    monthlyRent: string;
    authorName: string;
    createdAt: string;
    ms: number;
  }>;
  inquiries: Array<{
    id: string;
    accommodationTitle: string;
    city: string;
    area: string;
    senderName: string;
    senderEmail: string;
    message: string;
    moveInDate: string;
    status: string;
    isPriority: boolean;
    createdAt: string;
    ms: number;
  }>;
}

export type SignupRole = (typeof SIGNUP_ROLES)[number];
export type UserRole = (typeof ALL_ROLES)[number];
export type BookmarkItemType = 'community' | 'internship' | 'project' | 'accommodation';
export type PaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];
export type PaymentBrand = (typeof PAYMENT_BRANDS)[number];
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
  requestedRole: SignupRole;
  bio: string;
  universityOrOrg: string;
  skills: string;
  isActive: boolean;
  isPremium: boolean;
  premiumPlan: string;
  premiumBenefits: string[];
  emailVerified: boolean;
  createdAt: string;
}

export interface CommunityItem {
  id: string;
  name: string;
  category: string;
  description: string;
  image: string;
  authorId: string;
  authorName: string;
  memberCount: number;
  isJoined: boolean;
  isBookmarked: boolean;
  canManage: boolean;
  createdAtMs: number;
}

export interface InternshipItem {
  id: string;
  title: string;
  company: string;
  type: string;
  location: string;
  stipend: string;
  description: string;
  image: string;
  authorId: string;
  authorName: string;
  myApplicationStatus: string | null;
  isBookmarked: boolean;
  isPremium?: boolean;
  canManage: boolean;
  createdAtMs: number;
}

export interface ProjectItem {
  id: string;
  title: string;
  category: string;
  description: string;
  skills: string;
  status: string;
  authorId: string;
  authorName: string;
  myRequestStatus: string | null;
  contactEmail: string | null;
  isBookmarked: boolean;
  canManage: boolean;
  createdAtMs: number;
}

export interface AccommodationItem {
  id: string;
  title: string;
  city: string;
  area: string;
  type: string;
  monthlyRent: string;
  facilities?: string;
  contactInfo?: string;
  description: string;
  image: string;
  authorId: string;
  authorName: string;
  myInquiryStatus: string | null;
  isBookmarked: boolean;
  canManage: boolean;
  createdAtMs: number;
}

export interface PaymentMethodItem {
  id: string;
  userId: string;
  methodType: PaymentMethodType;
  brand: PaymentBrand;
  holderName: string;
  label: string;
  last4: string;
  expMonth: string;
  expYear: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
}

export interface SubscriptionItem {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  planId: 'premium_monthly' | 'premium_yearly';
  planName: 'Premium Monthly' | 'Premium Yearly';
  interval: 'monthly' | 'yearly';
  amountPkr: number;
  currency: 'PKR';
  paymentMethodId: string;
  paymentMethodSummary: string;
  billingMode: 'sandbox' | 'stripe';
  referenceCode: string;
  status: SubscriptionStatus;
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
}

export interface PaymentRecord {
  id: string;
  paymentId: string;
  subscriptionId: string;
  referenceCode: string;
  receiptNumber: string;
  userId: string;
  userEmail: string;
  userName: string;
  planId: 'premium_monthly' | 'premium_yearly';
  planName: 'Premium Monthly' | 'Premium Yearly';
  amountPkr: number;
  currency: 'PKR';
  provider: PaymentMethodType;
  paymentMethodId: string;
  maskedLast4: string;
  paymentMethodSummary: string;
  billingMode: 'sandbox' | 'stripe';
  status: PaymentStatus;
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
}

export interface BillingPlan {
  id: 'free' | 'premium_monthly' | 'premium_yearly';
  name: string;
  interval: 'monthly' | 'yearly';
  amountPkr: number;
  currency: 'PKR';
  badge: string;
  features: string[];
}

export interface UserRelationState {
  joinedCommunityIds: Set<string>;
  applicationStatusByInternship: Map<string, string>;
  collabStatusByProject: Map<string, string>;
  inquiryStatusByAccommodation: Map<string, string>;
  bookmarkKeys: Set<string>;
  unreadNotifications: number;
  isPremium: boolean;
  activePlanName: string;
}

export const DEFAULT_IMAGES = {
  community:
    'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=800&q=80',
  internship:
    'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=800&q=80',
  accommodation:
    'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80',
};

const COMMUNITY_CATEGORIES = new Set(['students', 'career', 'projects', 'support']);
const INTERNSHIP_TYPES = new Set(['Remote', 'On-site', 'Hybrid']);
const PROJECT_CATEGORIES = new Set([
  'Business',
  'Web Development',
  'Artificial Intelligence',
  'Data Analytics',
  'Other',
]);
const PROJECT_STATUSES = new Set(['Open', 'In Progress', 'Completed']);
const ACCOMMODATION_TYPES = new Set(['Hostel', 'Shared Room', 'Apartment']);
const APPLICATION_STATUSES = new Set(['Pending', 'Reviewed', 'Accepted', 'Rejected']);
const COLLAB_STATUSES = new Set(['Pending', 'Accepted', 'Declined']);
const INQUIRY_STATUSES = new Set(['Pending', 'Replied', 'Closed']);

function clean(val: unknown, max: number): string {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function isEmail(val: string): boolean {
  return val.length >= 5 && val.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
}

function isHttpUrl(val: string): boolean {
  return val.length >= 8 && val.length <= 500 && /^https?:\/\/.+$/.test(val);
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function tsToIso(val: unknown): string {
  const ms = tsToMs(val);
  return ms ? new Date(ms).toISOString() : '';
}

export function isBootstrappedAdminUser(user: User | null): boolean {
  return Boolean(
    user && user.emailVerified && user.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );
}

export function canUserPublish(profile: UserProfile | null): boolean {
  return Boolean(profile && profile.isActive && PUBLISHER_ROLES.includes(profile.role));
}

export function canUserManage(profile: UserProfile | null, authorId: string): boolean {
  if (!profile || !profile.isActive) return false;
  return profile.role === 'Admin' || profile.uid === authorId;
}

function requireVerifiedProfile(profile: UserProfile | null): UserProfile {
  if (!auth.currentUser || !profile) {
    throw new Error('Please log in to continue.');
  }
  if (!auth.currentUser.emailVerified) {
    throw new Error('Please verify your email address (or sign in with Google or Apple) to save changes.');
  }
  if (!profile.isActive) {
    throw new Error('Your account is currently disabled. Contact an administrator.');
  }
  return profile;
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function ensureUserProfile(
  user: User,
  preferredName?: string,
  preferredRole?: string
): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const email = (user.email || '').trim().toLowerCase();
  const bootstrapped = isBootstrappedAdminUser(user);

  const readStoredMeta = (): { name?: string; role?: string } | null => {
    try {
      const raw = localStorage.getItem(`hub_pending_signup_${user.uid}`);
      return raw ? (JSON.parse(raw) as { name?: string; role?: string }) : null;
    } catch {
      return null;
    }
  };

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    if (!user.emailVerified) {
      const storedMeta = readStoredMeta();
      const effectiveRole = preferredRole || storedMeta?.role || '';
      const effectiveName = preferredName || storedMeta?.name || '';
      const requested: SignupRole = (SIGNUP_ROLES as readonly string[]).includes(effectiveRole)
        ? (effectiveRole as SignupRole)
        : 'Student';
      const fullName =
        clean(effectiveName || user.displayName || email.split('@')[0] || 'HUB Member', 120).length >= 2
          ? clean(effectiveName || user.displayName || email.split('@')[0] || 'HUB Member', 120)
          : 'HUB Member';
      return {
        uid: user.uid,
        fullName,
        email,
        role: bootstrapped ? 'Admin' : requested,
        requestedRole: requested,
        bio: '',
        universityOrOrg: '',
        skills: '',
        isActive: true,
        isPremium: false,
        premiumPlan: '',
        premiumBenefits: [],
        emailVerified: false,
        createdAt: '',
      };
    }
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    const storedMeta = readStoredMeta();
    const effectiveRole = preferredRole || storedMeta?.role || '';
    const effectiveName = preferredName || storedMeta?.name || '';
    const requested: SignupRole = (SIGNUP_ROLES as readonly string[]).includes(effectiveRole)
      ? (effectiveRole as SignupRole)
      : 'Student';
    const fullName =
      clean(effectiveName || user.displayName || email.split('@')[0] || 'HUB Member', 120).length >= 2
        ? clean(effectiveName || user.displayName || email.split('@')[0] || 'HUB Member', 120)
        : 'HUB Member';
    const role: UserRole = bootstrapped ? 'Admin' : requested;

    if (!user.emailVerified) {
      return {
        uid: user.uid,
        fullName,
        email,
        role,
        requestedRole: requested,
        bio: '',
        universityOrOrg: '',
        skills: '',
        isActive: true,
        isPremium: false,
        premiumPlan: '',
        premiumBenefits: [],
        emailVerified: false,
        createdAt: '',
      };
    }

    try {
      await setDoc(ref, {
        uid: user.uid,
        fullName,
        email,
        role,
        requestedRole: requested,
        bio: '',
        universityOrOrg: '',
        skills: '',
        isActive: true,
        isPremium: false,
        premiumPlan: '',
        premiumBenefits: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        localStorage.removeItem(`hub_pending_signup_${user.uid}`);
      } catch {
        // ignore storage cleanup failure
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }

    return {
      uid: user.uid,
      fullName,
      email,
      role,
      requestedRole: requested,
      bio: '',
      universityOrOrg: '',
      skills: '',
      isActive: true,
      isPremium: false,
      premiumPlan: '',
      premiumBenefits: [],
      emailVerified: true,
      createdAt: new Date().toISOString(),
    };
  }

  const data = snap.data();
  const isPremium = data.isPremium === true;
  const rawBenefits = Array.isArray(data.premiumBenefits)
    ? data.premiumBenefits.filter((b): b is string => typeof b === 'string' && b.trim().length > 0).slice(0, 5)
    : [];
  return {
    uid: user.uid,
    fullName: String(data.fullName || user.displayName || 'HUB Member'),
    email: String(data.email || email),
    role: bootstrapped ? 'Admin' : ((data.role as UserRole) || 'Student'),
    requestedRole: (data.requestedRole as SignupRole) || 'Student',
    bio: String(data.bio || ''),
    universityOrOrg: String(data.universityOrOrg || ''),
    skills: String(data.skills || ''),
    isActive: data.isActive !== false,
    isPremium,
    premiumPlan: isPremium ? String(data.premiumPlan || 'Premium') : '',
    premiumBenefits: isPremium ? (rawBenefits.length > 0 ? rawBenefits : [...PREMIUM_BENEFITS]) : [],
    emailVerified: Boolean(user.emailVerified),
    createdAt: tsToIso(data.createdAt),
  };
}

export interface AuthActionResult {
  user: User;
  verificationEmailSent: boolean;
  verificationEmailError?: string;
}

async function sendVerificationIfNeeded(user: User): Promise<{
  verificationEmailSent: boolean;
  verificationEmailError?: string;
}> {
  if (user.emailVerified) {
    await user.getIdToken(true).catch(() => undefined);
    return { verificationEmailSent: false };
  }
  try {
    await sendEmailVerification(user);
    return { verificationEmailSent: true };
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    const msg =
      code === 'auth/too-many-requests'
        ? 'A verification email was recently sent. Please check your inbox and spam folder, or wait a moment before clicking Resend Verification Email.'
        : err instanceof Error
          ? err.message
          : 'Could not send verification email right now. Please click Resend Verification Email.';
    return { verificationEmailSent: false, verificationEmailError: msg };
  }
}

export async function loginWithGoogle(): Promise<AuthActionResult> {
  await persistenceReady;
  const cred = await signInWithPopup(auth, googleProvider);
  await reload(cred.user).catch(() => undefined);
  const status = await sendVerificationIfNeeded(cred.user);
  return { user: cred.user, ...status };
}

export async function loginWithApple(): Promise<AuthActionResult> {
  await persistenceReady;
  const cred = await signInWithPopup(auth, appleProvider);
  if (!cred.user.email) {
    await signOut(auth).catch(() => undefined);
    throw new Error(
      'Apple did not share an email address for this account. Please allow email sharing or sign in with Google or Email.'
    );
  }
  await reload(cred.user).catch(() => undefined);
  const status = await sendVerificationIfNeeded(cred.user);
  return { user: cred.user, ...status };
}

export async function getCurrentIdToken(): Promise<string> {
  if (!auth.currentUser) throw new Error('Please log in to continue.');
  return auth.currentUser.getIdToken();
}

export async function loginWithEmail(email: string, password: string): Promise<AuthActionResult> {
  await persistenceReady;
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await reload(cred.user).catch(() => undefined);
  const status = await sendVerificationIfNeeded(cred.user);
  return { user: cred.user, ...status };
}

export async function registerWithEmail(
  fullName: string,
  email: string,
  password: string,
  preferredRole?: string
): Promise<AuthActionResult> {
  const cleanName = clean(fullName, 120);
  const cleanEmail = clean(email, 254).toLowerCase();
  const safeRole: SignupRole = (SIGNUP_ROLES as readonly string[]).includes(preferredRole || '')
    ? (preferredRole as SignupRole)
    : 'Student';
  if (cleanName.length < 2) throw new Error('Please enter your full name (at least 2 characters).');
  if (!isEmail(cleanEmail)) throw new Error('Please enter a valid email address.');
  if (password.length < 6) throw new Error('Password must be at least 6 characters.');

  await persistenceReady;
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  try {
    localStorage.setItem(
      `hub_pending_signup_${cred.user.uid}`,
      JSON.stringify({ name: cleanName, role: safeRole })
    );
  } catch {
    // ignore storage write failure
  }
  await updateProfile(cred.user, { displayName: cleanName }).catch(() => undefined);
  const status = await sendVerificationIfNeeded(cred.user);
  return { user: cred.user, ...status };
}

export async function resendVerificationEmail(): Promise<'sent' | 'already-verified'> {
  if (!auth.currentUser) throw new Error('Please log in first.');
  await reload(auth.currentUser).catch(() => undefined);
  if (auth.currentUser.emailVerified) {
    await auth.currentUser.getIdToken(true).catch(() => undefined);
    return 'already-verified';
  }
  await sendEmailVerification(auth.currentUser);
  return 'sent';
}

export async function refreshAuthVerification(
  preferredName?: string,
  preferredRole?: string
): Promise<UserProfile | null> {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  if (auth.currentUser.emailVerified) {
    await auth.currentUser.getIdToken(true);
  }
  return ensureUserProfile(auth.currentUser, preferredName, preferredRole);
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function updateMyProfile(
  profile: UserProfile,
  input: { fullName: string; universityOrOrg: string; skills: string; bio: string; requestedRole?: string }
): Promise<UserProfile> {
  const me = requireVerifiedProfile(profile);
  const fullName = clean(input.fullName, 120);
  if (fullName.length < 2) throw new Error('Full name must be at least 2 characters.');
  const requestedRole: SignupRole = (SIGNUP_ROLES as readonly string[]).includes(input.requestedRole || '')
    ? (input.requestedRole as SignupRole)
    : me.requestedRole;
  const path = `users/${me.uid}`;
  try {
    await updateDoc(doc(db, 'users', me.uid), {
      fullName,
      universityOrOrg: clean(input.universityOrOrg, 160),
      skills: clean(input.skills, 300),
      bio: clean(input.bio, 500),
      requestedRole,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return {
    ...me,
    fullName,
    universityOrOrg: clean(input.universityOrOrg, 160),
    skills: clean(input.skills, 300),
    bio: clean(input.bio, 500),
    requestedRole,
  };
}

export async function deleteMyAccount(profile: UserProfile): Promise<void> {
  const me = requireVerifiedProfile(profile);
  const user = auth.currentUser!;
  try {
    const pmSnap = await getDocs(
      query(collection(db, 'users', me.uid, 'paymentMethods'), where('userId', '==', me.uid), limit(50))
    ).catch(() => null);
    if (pmSnap && !pmSnap.empty) {
      const batch = writeBatch(db);
      pmSnap.forEach((d) => batch.delete(d.ref));
      await batch.commit().catch(() => undefined);
    }
    await deleteDoc(doc(db, 'users', me.uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${me.uid}`);
  }
  await deleteUser(user);
}

/* =========================================================================
   USER RELATIONS & NOTIFICATIONS
   ========================================================================= */

export function emptyRelations(): UserRelationState {
  return {
    joinedCommunityIds: new Set(),
    applicationStatusByInternship: new Map(),
    collabStatusByProject: new Map(),
    inquiryStatusByAccommodation: new Map(),
    bookmarkKeys: new Set(),
    unreadNotifications: 0,
    isPremium: false,
    activePlanName: '',
  };
}

export async function fetchUserRelations(uid: string): Promise<UserRelationState> {
  const state = emptyRelations();
  try {
    const [memSnap, appSnap, colSnap, inqSnap, bmSnap, notifSnap, subSnap] = await Promise.all([
      getDocs(query(collection(db, 'communityMemberships'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'internshipApplications'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'projectCollaborations'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'accommodationInquiries'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'users', uid, 'bookmarks'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'users', uid, 'notifications'), where('userId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'subscriptions'), where('userId', '==', uid), limit(25))),
    ]);

    memSnap.forEach((d) => state.joinedCommunityIds.add(String(d.data().communityId)));
    appSnap.forEach((d) => state.applicationStatusByInternship.set(String(d.data().internshipId), String(d.data().status)));
    colSnap.forEach((d) => state.collabStatusByProject.set(String(d.data().projectId), String(d.data().status)));
    inqSnap.forEach((d) => state.inquiryStatusByAccommodation.set(String(d.data().accommodationId), String(d.data().status)));
    bmSnap.forEach((d) => state.bookmarkKeys.add(`${String(d.data().itemType)}_${String(d.data().itemId)}`));
    let unread = 0;
    notifSnap.forEach((d) => {
      if (d.data().isRead === false) unread += 1;
    });
    state.unreadNotifications = unread;
    let latestActiveMs = -1;
    subSnap.forEach((d) => {
      const r = d.data();
      if (r.status === 'Active') {
        const ms = tsToMs(r.updatedAt) || tsToMs(r.createdAt);
        if (ms >= latestActiveMs) {
          latestActiveMs = ms;
          state.isPremium = true;
          state.activePlanName = String(r.planName || 'Premium');
        }
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/relations`);
  }
  return state;
}

async function sendNotificationBestEffort(
  targetUid: string,
  senderUid: string,
  title: string,
  body: string,
  refType: 'application' | 'collaboration' | 'inquiry' | 'subscription' | 'system',
  refId: string
): Promise<void> {
  if (!targetUid) return;
  try {
    await addDoc(collection(db, 'users', targetUid, 'notifications'), {
      userId: targetUid,
      senderId: senderUid,
      title: clean(title, 160),
      body: clean(body, 500),
      refType,
      refId: clean(refId, 128),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking: recipient profile may have been deleted
  }
}

interface EmailNotifyApiResponse {
  ok?: boolean;
  mode?: 'resend' | 'logged';
  referenceCode?: string;
  publisherEmail?: string;
  stage?: EmailStage;
  message?: string;
  userEmailPayload?: {
    recipientEmail: string;
    recipientRole: 'user';
    subject: string;
    bodyText: string;
    hasCvAttachment: boolean;
    cvFileName: string;
    cvUrl: string;
    deliveryStatus: 'Sent' | 'Queued' | 'Failed';
  };
  publisherEmailPayload?: {
    recipientEmail: string;
    recipientRole: 'publisher';
    subject: string;
    bodyText: string;
    hasCvAttachment: boolean;
    cvFileName: string;
    cvUrl: string;
    deliveryStatus: 'Sent' | 'Queued' | 'Failed';
  };
}

async function dispatchVerificationEmails(params: {
  actor: UserProfile;
  targetUserId: string;
  targetUserName: string;
  targetUserEmail: string;
  eventType: EmailEventType;
  stage: EmailStage;
  refType: EmailRefType;
  refId: string;
  listingTitle: string;
  summary?: string;
  statusLabel?: string;
  portfolioUrl?: string;
  cvUrl?: string;
  cvSummary?: string;
  cvFile?: CvUploadInput | null;
}): Promise<{ referenceCode: string; note: string; deliveryMode: 'resend' | 'logged' }> {
  try {
    const idToken = await getCurrentIdToken();
    const res = await fetch('/api/emails/notify', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        eventType: params.eventType,
        stage: params.stage,
        listingTitle: clean(params.listingTitle, 160),
        userName: clean(params.targetUserName, 120),
        userEmail: clean(params.targetUserEmail, 254).toLowerCase(),
        summary: clean(params.summary, 1800),
        statusLabel: clean(params.statusLabel, 60),
        portfolioUrl: clean(params.portfolioUrl, 300),
        cvUrl: clean(params.cvUrl, 500),
        cvSummary: clean(params.cvSummary, 1500),
        cvFile: params.cvFile || undefined,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as EmailNotifyApiResponse;
    if (!res.ok || !data.ok || !data.referenceCode || !data.userEmailPayload || !data.publisherEmailPayload) {
      return {
        referenceCode: '',
        note: `Saved in HUB (verification email will be queued for ${PUBLISHER_EMAIL}).`,
        deliveryMode: 'logged',
      };
    }

    const now = serverTimestamp();
    const publisherEmail = clean(data.publisherEmail || PUBLISHER_EMAIL, 254).toLowerCase();
    const batch = writeBatch(db);
    const makeDocPayload = (p: NonNullable<EmailNotifyApiResponse['userEmailPayload']> | NonNullable<EmailNotifyApiResponse['publisherEmailPayload']>) => ({
      referenceCode: data.referenceCode!,
      userId: params.targetUserId,
      actorId: params.actor.uid,
      userEmail: clean(params.targetUserEmail, 254).toLowerCase(),
      publisherEmail,
      recipientEmail: clean(p.recipientEmail, 254).toLowerCase(),
      recipientRole: p.recipientRole,
      eventType: params.eventType,
      stage: params.stage,
      refType: params.refType,
      refId: clean(params.refId, 128),
      listingTitle: clean(params.listingTitle, 160),
      subject: clean(p.subject, 200),
      bodyText: clean(p.bodyText, 4000),
      hasCvAttachment: Boolean(p.hasCvAttachment),
      cvFileName: clean(p.cvFileName, 180),
      cvUrl: p.cvUrl && isHttpUrl(p.cvUrl) ? clean(p.cvUrl, 500) : '',
      deliveryStatus: p.deliveryStatus,
      createdAt: now,
    });

    batch.set(doc(collection(db, 'emailLogs')), makeDocPayload(data.userEmailPayload));
    batch.set(doc(collection(db, 'emailLogs')), makeDocPayload(data.publisherEmailPayload));
    await batch.commit().catch(() => undefined);

    return {
      referenceCode: data.referenceCode,
      note: data.message || `Confirmation prepared for ${params.targetUserEmail} and ${publisherEmail}.`,
      deliveryMode: data.mode === 'resend' ? 'resend' : 'logged',
    };
  } catch {
    return {
      referenceCode: '',
      note: `Saved in HUB. Verification copy queued for ${PUBLISHER_EMAIL}.`,
      deliveryMode: 'logged',
    };
  }
}

export async function fetchEmailLogs(profile: UserProfile): Promise<EmailLogRecord[]> {
  const me = requireVerifiedProfile(profile);
  const isAdmin = me.role === 'Admin';
  try {
    const snap = await getDocs(
      isAdmin
        ? query(collection(db, 'emailLogs'), limit(150))
        : query(collection(db, 'emailLogs'), where('userId', '==', me.uid), limit(100))
    );
    return snap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          referenceCode: String(r.referenceCode || ''),
          userId: String(r.userId || ''),
          actorId: String(r.actorId || ''),
          userEmail: String(r.userEmail || ''),
          publisherEmail: String(r.publisherEmail || PUBLISHER_EMAIL),
          recipientEmail: String(r.recipientEmail || ''),
          recipientRole: (r.recipientRole === 'publisher' ? 'publisher' : 'user') as 'user' | 'publisher',
          eventType: (String(r.eventType || 'internship_application') as EmailEventType),
          stage: (['Received', 'Processing', 'Confirmed', 'Declined'].includes(String(r.stage))
            ? String(r.stage)
            : 'Received') as EmailStage,
          refType: String(r.refType || 'project') as EmailRefType,
          refId: String(r.refId || ''),
          listingTitle: String(r.listingTitle || ''),
          subject: String(r.subject || ''),
          bodyText: String(r.bodyText || ''),
          hasCvAttachment: r.hasCvAttachment === true,
          cvFileName: String(r.cvFileName || ''),
          cvUrl: String(r.cvUrl || ''),
          deliveryStatus: (['Sent', 'Queued', 'Failed'].includes(String(r.deliveryStatus))
            ? String(r.deliveryStatus)
            : 'Queued') as 'Sent' | 'Queued' | 'Failed',
          createdAt: tsToIso(r.createdAt),
          ms: tsToMs(r.createdAt),
        };
      })
      .sort((a, b) => b.ms - a.ms);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'emailLogs');
  }
}

/* =========================================================================
   PUBLIC CATALOG READS (Bounded with limit, filtered/sorted safely)
   ========================================================================= */

export async function listCommunities(
  profile: UserProfile | null,
  relations: UserRelationState,
  filters: { q?: string; category?: string; sort?: string }
): Promise<CommunityItem[]> {
  const path = 'communities';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('isPublic', '==', true), limit(80)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
  const qText = clean(filters.q, 120).toLowerCase();
  const cat = clean(filters.category, 40);
  const items: CommunityItem[] = snap.docs
    .map((d) => {
      const r = d.data();
      return {
        id: d.id,
        name: String(r.name || ''),
        category: String(r.category || ''),
        description: String(r.description || ''),
        image: String(r.imageUrl || DEFAULT_IMAGES.community),
        authorId: String(r.authorId || ''),
        authorName: String(r.authorName || 'HUB Member'),
        memberCount: Number(r.memberCount || 0),
        isJoined: relations.joinedCommunityIds.has(d.id),
        isBookmarked: relations.bookmarkKeys.has(`community_${d.id}`),
        canManage: canUserManage(profile, String(r.authorId || '')),
        createdAtMs: tsToMs(r.createdAt),
      };
    })
    .filter((c) => {
      if (cat && cat !== 'all' && c.category !== cat) return false;
      if (qText && !c.name.toLowerCase().includes(qText) && !c.description.toLowerCase().includes(qText)) {
        return false;
      }
      return true;
    });

  if (filters.sort === 'popular') items.sort((a, b) => b.memberCount - a.memberCount);
  else if (filters.sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name));
  else if (filters.sort === 'newest') items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  else items.sort((a, b) => a.createdAtMs - b.createdAtMs);
  return items;
}

export async function listInternships(
  profile: UserProfile | null,
  relations: UserRelationState,
  filters: { q?: string; type?: string; sort?: string }
): Promise<InternshipItem[]> {
  const path = 'internships';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('isPublic', '==', true), limit(80)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }

  let premDocs: typeof snap.docs = [];
  if (profile && profile.isPremium) {
    try {
      const premSnap = await getDocs(
        query(collection(db, 'premiumInternships'), where('isPublic', '==', true), limit(50))
      );
      premDocs = premSnap.docs;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'premiumInternships');
    }
  }

  const mapDoc = (d: (typeof snap.docs)[number], isPremium: boolean): InternshipItem => {
    const r = d.data();
    return {
      id: d.id,
      title: String(r.title || ''),
      company: String(r.company || ''),
      type: String(r.type || ''),
      location: String(r.location || ''),
      stipend: String(r.stipend || ''),
      description: String(r.description || ''),
      image: String(r.imageUrl || DEFAULT_IMAGES.internship),
      authorId: String(r.authorId || ''),
      authorName: String(r.authorName || 'HUB Member'),
      myApplicationStatus: relations.applicationStatusByInternship.get(d.id) || null,
      isBookmarked: relations.bookmarkKeys.has(`internship_${d.id}`),
      isPremium,
      canManage: canUserManage(profile, String(r.authorId || '')),
      createdAtMs: tsToMs(r.createdAt),
    };
  };

  const qText = clean(filters.q, 120).toLowerCase();
  const type = clean(filters.type, 30);
  const items: InternshipItem[] = [
    ...premDocs.map((d) => mapDoc(d, true)),
    ...snap.docs.map((d) => mapDoc(d, false)),
  ].filter((i) => {
    if (type && type !== 'all' && i.type !== type) return false;
    if (
      qText &&
      !i.title.toLowerCase().includes(qText) &&
      !i.company.toLowerCase().includes(qText) &&
      !i.description.toLowerCase().includes(qText) &&
      !i.location.toLowerCase().includes(qText)
    ) {
      return false;
    }
    return true;
  });

  if (filters.sort === 'title') items.sort((a, b) => a.title.localeCompare(b.title));
  else if (filters.sort === 'company') items.sort((a, b) => a.company.localeCompare(b.company));
  else if (filters.sort === 'newest') items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  else items.sort((a, b) => Number(Boolean(b.isPremium)) - Number(Boolean(a.isPremium)) || a.createdAtMs - b.createdAtMs);
  return items;
}

export async function listProjects(
  profile: UserProfile | null,
  relations: UserRelationState,
  filters: { q?: string; category?: string; status?: string }
): Promise<ProjectItem[]> {
  const path = 'projects';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('isPublic', '==', true), limit(80)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
  const qText = clean(filters.q, 120).toLowerCase();
  const cat = clean(filters.category, 60);
  const status = clean(filters.status, 30);
  const items: ProjectItem[] = snap.docs
    .map((d) => {
      const r = d.data();
      return {
        id: d.id,
        title: String(r.title || ''),
        category: String(r.category || ''),
        description: String(r.description || ''),
        skills: String(r.skills || 'Not specified'),
        status: String(r.status || 'Open'),
        authorId: String(r.authorId || ''),
        authorName: String(r.authorName || 'HUB Member'),
        myRequestStatus: relations.collabStatusByProject.get(d.id) || null,
        contactEmail: null,
        isBookmarked: relations.bookmarkKeys.has(`project_${d.id}`),
        canManage: canUserManage(profile, String(r.authorId || '')),
        createdAtMs: tsToMs(r.createdAt),
      };
    })
    .filter((p) => {
      if (cat && cat !== 'all' && p.category !== cat) return false;
      if (status && status !== 'all' && p.status !== status) return false;
      if (
        qText &&
        !p.title.toLowerCase().includes(qText) &&
        !p.description.toLowerCase().includes(qText) &&
        !p.skills.toLowerCase().includes(qText)
      ) {
        return false;
      }
      return true;
    });

  items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return items;
}

export async function fetchProjectContactEmail(projectId: string): Promise<string | null> {
  const path = `projects/${projectId}/private/contact`;
  try {
    const snap = await getDoc(doc(db, 'projects', projectId, 'private', 'contact'));
    return snap.exists() ? String(snap.data().contactEmail || '') || null : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function listAccommodations(
  profile: UserProfile | null,
  relations: UserRelationState,
  filters: { q?: string; city?: string; area?: string; type?: string; sort?: string }
): Promise<AccommodationItem[]> {
  const path = 'accommodations';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('isPublic', '==', true), limit(80)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
  const qText = clean(filters.q, 120).toLowerCase();
  const cityFilter = clean(filters.city, 80).toLowerCase();
  const areaFilter = clean(filters.area, 120).toLowerCase();
  const type = clean(filters.type, 30);
  const items: AccommodationItem[] = snap.docs
    .map((d) => {
      const r = d.data();
      const area = String(r.area || '');
      const city = inferPakistanCity(area, String(r.city || ''));
      return {
        id: d.id,
        title: String(r.title || ''),
        city,
        area,
        type: String(r.type || ''),
        monthlyRent: formatAroundPkrRent(String(r.monthlyRent || '')),
        facilities: String(r.facilities || ''),
        contactInfo: String(r.contactInfo || ''),
        description: String(r.description || ''),
        image: String(r.imageUrl || DEFAULT_IMAGES.accommodation),
        authorId: String(r.authorId || ''),
        authorName: String(r.authorName || 'HUB Member'),
        myInquiryStatus: relations.inquiryStatusByAccommodation.get(d.id) || null,
        isBookmarked: relations.bookmarkKeys.has(`accommodation_${d.id}`),
        canManage: canUserManage(profile, String(r.authorId || '')),
        createdAtMs: tsToMs(r.createdAt),
      };
    })
    .filter((a) => {
      if (type && type !== 'all' && a.type !== type) return false;
      if (cityFilter && a.city.toLowerCase() !== cityFilter) return false;
      if (areaFilter) {
        const aArea = a.area.toLowerCase();
        if (aArea !== areaFilter && !aArea.includes(areaFilter) && !areaFilter.includes(aArea)) {
          return false;
        }
      }
      if (
        qText &&
        !a.title.toLowerCase().includes(qText) &&
        !a.city.toLowerCase().includes(qText) &&
        !a.area.toLowerCase().includes(qText) &&
        !a.description.toLowerCase().includes(qText)
      ) {
        return false;
      }
      return true;
    });

  if (filters.sort === 'city') items.sort((a, b) => a.city.localeCompare(b.city) || a.area.localeCompare(b.area));
  else if (filters.sort === 'area') items.sort((a, b) => a.area.localeCompare(b.area));
  else if (filters.sort === 'newest') items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  else items.sort((a, b) => a.createdAtMs - b.createdAtMs);
  return items;
}

/* =========================================================================
   CRUD MUTATIONS (Strict Blueprint Validation + handleFirestoreError)
   ========================================================================= */

export async function saveCommunity(
  profile: UserProfile | null,
  existing: CommunityItem | null,
  input: { name: string; category: string; description: string; imageUrl?: string }
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const name = clean(input.name, 120);
  const category = clean(input.category, 40);
  const description = clean(input.description, 1000);
  const imageUrl = clean(input.imageUrl, 500) || (existing ? existing.image : DEFAULT_IMAGES.community);

  if (name.length < 2) throw new Error('Community name must be at least 2 characters.');
  if (!COMMUNITY_CATEGORIES.has(category)) throw new Error('Choose a valid category.');
  if (description.length < 5) throw new Error('Description must be at least 5 characters.');
  if (!isHttpUrl(imageUrl)) throw new Error('Image URL must start with http:// or https://.');

  if (existing) {
    const path = `communities/${existing.id}`;
    try {
      await updateDoc(doc(db, 'communities', existing.id), {
        name,
        category,
        description,
        imageUrl,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    return 'Community updated.';
  }

  try {
    await addDoc(collection(db, 'communities'), {
      name,
      category,
      description,
      imageUrl,
      isPublic: true,
      authorId: me.uid,
      authorName: me.fullName,
      memberCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'communities');
  }
  return 'Community created.';
}

export async function deleteCommunity(profile: UserProfile | null, id: string): Promise<string> {
  requireVerifiedProfile(profile);
  try {
    await deleteDoc(doc(db, 'communities', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `communities/${id}`);
  }
  return 'Community deleted.';
}

export async function toggleCommunityJoin(
  profile: UserProfile | null,
  community: { id: string; name: string; category: string; authorId?: string },
  currentlyJoined: boolean
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const memId = `${community.id}_${me.uid}`;
  const memRef = doc(db, 'communityMemberships', memId);
  const commRef = doc(db, 'communities', community.id);
  const batch = writeBatch(db);

  if (currentlyJoined) {
    const commSnap = await getDoc(commRef).catch(() => null);
    batch.delete(memRef);
    if (commSnap && commSnap.exists()) {
      batch.update(commRef, {
        memberCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }
  } else {
    const authEmail = (auth.currentUser?.email || me.email).trim().toLowerCase();
    const memberPayload: Record<string, unknown> = {
      communityId: community.id,
      communityName: clean(community.name, 120),
      communityCategory: community.category,
      userId: me.uid,
      userName: clean(me.fullName, 120) || 'HUB Member',
      userEmail: authEmail,
      createdAt: serverTimestamp(),
    };
    const ownerId = clean(community.authorId, 128);
    if (ownerId) {
      memberPayload.communityOwnerId = ownerId;
    }
    batch.set(memRef, memberPayload);
    batch.update(commRef, {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `communityMemberships/${memId}`);
  }
  if (currentlyJoined) {
    return `Left ${community.name}.`;
  }
  const authEmail = (auth.currentUser?.email || me.email).trim().toLowerCase();
  const mail = await dispatchVerificationEmails({
    actor: me,
    targetUserId: me.uid,
    targetUserName: me.fullName,
    targetUserEmail: authEmail,
    eventType: 'community_joined',
    stage: 'Confirmed',
    refType: 'community',
    refId: community.id,
    listingTitle: community.name,
    summary: `Joined "${community.name}" (${community.category}). Member: ${me.fullName} (${authEmail}).`,
  });
  await sendNotificationBestEffort(
    me.uid,
    me.uid,
    `Community Confirmed: ${community.name}`,
    `You have joined ${community.name}. ${mail.referenceCode ? `Ref: ${mail.referenceCode}. ` : ''}Verification logged for ${PUBLISHER_EMAIL}.`,
    'system',
    community.id
  );
  if (community.authorId && community.authorId !== me.uid) {
    await sendNotificationBestEffort(
      community.authorId,
      me.uid,
      'New community member',
      `${me.fullName} (${authEmail}) joined ${community.name}.`,
      'system',
      community.id
    );
  }
  return `Joined ${community.name}! ${mail.note}`;
}

export async function saveInternship(
  profile: UserProfile | null,
  existing: InternshipItem | null,
  input: {
    title: string;
    company: string;
    type: string;
    location?: string;
    stipend?: string;
    description: string;
    imageUrl?: string;
    isPremium?: boolean;
  }
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const title = clean(input.title, 140);
  const company = clean(input.company, 140);
  const type = clean(input.type, 30);
  const location = clean(input.location, 120);
  const stipend = clean(input.stipend, 80);
  const description = clean(input.description, 1500);
  const imageUrl = clean(input.imageUrl, 500) || (existing ? existing.image : DEFAULT_IMAGES.internship);

  if (title.length < 2 || company.length < 2 || description.length < 5) {
    throw new Error('Please enter title, company, and description.');
  }
  if (!INTERNSHIP_TYPES.has(type)) throw new Error('Choose Remote, On-site, or Hybrid.');
  if (!isHttpUrl(imageUrl)) throw new Error('Image URL must start with http:// or https://.');

  if (existing) {
    const colName = existing.isPremium ? 'premiumInternships' : 'internships';
    const path = `${colName}/${existing.id}`;
    try {
      await updateDoc(doc(db, colName, existing.id), {
        title,
        company,
        type,
        location,
        stipend,
        description,
        imageUrl,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    return existing.isPremium ? 'Premium internship updated.' : 'Internship updated.';
  }

  const isPremium = Boolean(input.isPremium && me.role === 'Admin');
  const colName = isPremium ? 'premiumInternships' : 'internships';
  try {
    await addDoc(collection(db, colName), {
      title,
      company,
      type,
      location,
      stipend,
      description,
      imageUrl,
      isPublic: true,
      authorId: me.uid,
      authorName: me.fullName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, colName);
  }
  return isPremium ? 'Premium internship posted.' : 'Internship posted.';
}

export async function deleteInternship(
  profile: UserProfile | null,
  id: string,
  isPremium = false
): Promise<string> {
  requireVerifiedProfile(profile);
  const colName = isPremium ? 'premiumInternships' : 'internships';
  try {
    await deleteDoc(doc(db, colName, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${colName}/${id}`);
  }
  return isPremium ? 'Premium internship deleted.' : 'Internship deleted.';
}

function normalizeCvMethod(raw: unknown): CvMethod {
  const val = String(raw || 'none');
  if (val === 'uploaded' || val === 'link' || val === 'text' || val === 'multiple') return val;
  return 'none';
}

export async function applyToInternship(
  profile: UserProfile | null,
  internship: InternshipItem,
  input: {
    coverNote: string;
    portfolioUrl?: string;
    cvUrl?: string;
    cvSummary?: string;
    cvFile?: CvUploadInput | null;
  }
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const coverNote = clean(input.coverNote, 1500);
  const portfolioUrl = clean(input.portfolioUrl, 300);
  const cvUrl = clean(input.cvUrl, 500);
  const cvSummary = clean(input.cvSummary, 3000);
  if (coverNote.length < 5) throw new Error('Please write a short cover note (at least 5 characters).');
  if (portfolioUrl && !isHttpUrl(portfolioUrl)) {
    throw new Error('Portfolio URL must start with http:// or https://.');
  }
  if (cvUrl && !isHttpUrl(cvUrl)) {
    throw new Error('CV link must start with http:// or https://.');
  }

  let validFile: CvUploadInput | null = null;
  if (input.cvFile) {
    const fileName = clean(input.cvFile.fileName, 180) || 'cv.pdf';
    const mimeType = clean(input.cvFile.mimeType, 120);
    const fileSize = Math.floor(Number(input.cvFile.fileSize || 0));
    const base64Data = typeof input.cvFile.base64Data === 'string' ? input.cvFile.base64Data.trim() : '';
    if (!CV_ALLOWED_MIMES.has(mimeType)) {
      throw new Error('CV file must be a PDF, DOC, DOCX, or TXT document.');
    }
    if (fileSize < 1 || fileSize > CV_MAX_BYTES) {
      throw new Error('CV file must be 450 KB or smaller. For larger files, share a CV link instead.');
    }
    if (base64Data.length < 1 || base64Data.length > 620000) {
      throw new Error('Encoded CV file is too large. Please upload a smaller file or share a CV link.');
    }
    validFile = { fileName, mimeType, fileSize, base64Data };
  }

  const methods: CvMethod[] = [];
  if (validFile) methods.push('uploaded');
  if (cvUrl) methods.push('link');
  if (cvSummary) methods.push('text');
  const cvMethod: CvMethod = methods.length === 0 ? 'none' : methods.length === 1 ? methods[0] : 'multiple';

  const appId = `${internship.id}_${me.uid}`;
  const isPriority = Boolean(me.isPremium);
  const authEmail = (auth.currentUser?.email || me.email).trim().toLowerCase();
  const now = serverTimestamp();
  const batch = writeBatch(db);
  batch.set(doc(db, 'internshipApplications', appId), {
    internshipId: internship.id,
    internshipTitle: clean(internship.title, 140),
    company: clean(internship.company, 140),
    internshipType: internship.type,
    ownerId: internship.authorId,
    userId: me.uid,
    applicantName: me.fullName,
    applicantEmail: authEmail,
    coverNote,
    portfolioUrl,
    cvUrl,
    cvFileName: validFile ? validFile.fileName : '',
    cvMimeType: validFile ? validFile.mimeType : '',
    cvFileSize: validFile ? validFile.fileSize : 0,
    hasCvFile: Boolean(validFile),
    cvSummary,
    cvMethod,
    status: 'Pending',
    isPriority,
    createdAt: now,
    updatedAt: now,
  });
  if (validFile) {
    batch.set(doc(db, 'internshipApplications', appId, 'cv', 'file'), {
      applicationId: appId,
      userId: me.uid,
      ownerId: internship.authorId,
      fileName: validFile.fileName,
      mimeType: validFile.mimeType,
      fileSize: validFile.fileSize,
      base64Data: validFile.base64Data,
      createdAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `internshipApplications/${appId}`);
  }

  const mail = await dispatchVerificationEmails({
    actor: me,
    targetUserId: me.uid,
    targetUserName: me.fullName,
    targetUserEmail: authEmail,
    eventType: 'internship_application',
    stage: 'Received',
    refType: 'application',
    refId: appId,
    listingTitle: `${internship.title} — ${internship.company}`,
    summary: `Cover Note: ${coverNote}`,
    portfolioUrl,
    cvUrl,
    cvSummary,
    cvFile: validFile,
  });

  await sendNotificationBestEffort(
    me.uid,
    me.uid,
    `Application Received: ${internship.title}`,
    `Your application${validFile ? ` and CV (${validFile.fileName})` : ''} for ${internship.title} has been received and is processing.${mail.referenceCode ? ` Ref: ${mail.referenceCode}.` : ''}`,
    'application',
    appId
  );
  if (internship.authorId && internship.authorId !== me.uid) {
    await sendNotificationBestEffort(
      internship.authorId,
      me.uid,
      'New internship application',
      `${me.fullName} applied for ${internship.title}${validFile ? ` (CV attached: ${validFile.fileName})` : ''}.`,
      'application',
      appId
    );
  }
  return validFile
    ? `Application and CV (${validFile.fileName}) submitted! ${mail.note}`
    : `Application submitted! ${mail.note}`;
}

export async function downloadApplicationCv(
  applicationId: string
): Promise<{ fileName: string; mimeType: string; base64Data: string }> {
  const path = `internshipApplications/${applicationId}/cv/file`;
  try {
    const snap = await getDoc(doc(db, 'internshipApplications', applicationId, 'cv', 'file'));
    if (!snap.exists()) {
      throw new Error('No uploaded CV file was found for this application.');
    }
    const r = snap.data();
    return {
      fileName: String(r.fileName || 'cv.pdf'),
      mimeType: String(r.mimeType || 'application/octet-stream'),
      base64Data: String(r.base64Data || ''),
    };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('No uploaded CV file')) throw err;
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateApplicationStatus(
  profile: UserProfile | null,
  appId: string,
  applicantUid: string,
  listingTitle: string,
  status: string,
  applicantEmail?: string,
  applicantName?: string
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  if (!APPLICATION_STATUSES.has(status)) throw new Error('Invalid status.');
  try {
    await updateDoc(doc(db, 'internshipApplications', appId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `internshipApplications/${appId}`);
  }
  const emailStage: EmailStage =
    status === 'Accepted'
      ? 'Confirmed'
      : status === 'Rejected'
        ? 'Declined'
        : status === 'Reviewed'
          ? 'Processing'
          : 'Received';
  const stageCopy =
    emailStage === 'Confirmed'
      ? 'Your application is confirmed and accepted!'
      : emailStage === 'Declined'
        ? 'Your application was marked as not selected.'
        : emailStage === 'Processing'
          ? 'Your application is now being reviewed and processed.'
          : 'Your application is pending review.';
  let mailNote = '';
  if (applicantEmail) {
    const mail = await dispatchVerificationEmails({
      actor: me,
      targetUserId: applicantUid,
      targetUserName: applicantName || 'Applicant',
      targetUserEmail: applicantEmail,
      eventType: 'internship_status',
      stage: emailStage,
      refType: 'application',
      refId: appId,
      listingTitle,
      statusLabel: status,
      summary: stageCopy,
    });
    mailNote = ` ${mail.note}`;
  }
  await sendNotificationBestEffort(
    applicantUid,
    me.uid,
    `Application ${emailStage}: ${listingTitle}`,
    `${stageCopy} Status: ${status}.`,
    'application',
    appId
  );
  return `Application updated to ${status}.${mailNote}`;
}

export async function withdrawApplication(profile: UserProfile | null, appId: string): Promise<string> {
  requireVerifiedProfile(profile);
  const appRef = doc(db, 'internshipApplications', appId);
  const cvRef = doc(db, 'internshipApplications', appId, 'cv', 'file');
  try {
    const cvSnap = await getDoc(cvRef).catch(() => null);
    const batch = writeBatch(db);
    if (cvSnap && cvSnap.exists()) {
      batch.delete(cvRef);
    }
    batch.delete(appRef);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `internshipApplications/${appId}`);
  }
  return 'Application withdrawn.';
}

export async function createProject(
  profile: UserProfile | null,
  input: { title: string; category: string; description: string; skills?: string; contactEmail: string }
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const title = clean(input.title, 160);
  const category = clean(input.category, 60);
  const description = clean(input.description, 2000);
  const skills = clean(input.skills, 300) || 'Not specified';
  const contactEmail = clean(input.contactEmail, 254).toLowerCase();

  if (title.length < 2 || description.length < 5) {
    throw new Error('Please enter a project title and description.');
  }
  if (!PROJECT_CATEGORIES.has(category)) throw new Error('Please choose a valid category.');
  if (!isEmail(contactEmail)) throw new Error('Please enter a valid contact email.');

  const projRef = doc(collection(db, 'projects'));
  const contactRef = doc(db, 'projects', projRef.id, 'private', 'contact');
  const batch = writeBatch(db);
  batch.set(projRef, {
    title,
    category,
    description,
    skills,
    status: 'Open',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(contactRef, {
    contactEmail,
    authorId: me.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `projects/${projRef.id}`);
  }
  const authEmail = (auth.currentUser?.email || me.email).trim().toLowerCase();
  const mail = await dispatchVerificationEmails({
    actor: me,
    targetUserId: me.uid,
    targetUserName: me.fullName,
    targetUserEmail: authEmail,
    eventType: 'project_shared',
    stage: 'Confirmed',
    refType: 'project',
    refId: projRef.id,
    listingTitle: title,
    summary: `Category: ${category}\nSkills: ${skills}\nContact Email: ${contactEmail}\nDescription: ${description}`,
  });
  await sendNotificationBestEffort(
    me.uid,
    me.uid,
    `Project Shared: ${title}`,
    `Your project idea has been received and published on HUB.${mail.referenceCode ? ` Ref: ${mail.referenceCode}.` : ''}`,
    'system',
    projRef.id
  );
  return `Your project has been saved to Firestore! ${mail.note}`;
}

export async function updateProject(
  profile: UserProfile | null,
  project: ProjectItem,
  input: { title: string; category: string; status: string; description: string; skills?: string; contactEmail?: string }
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const title = clean(input.title, 160);
  const category = clean(input.category, 60);
  const status = clean(input.status, 30);
  const description = clean(input.description, 2000);
  const skills = clean(input.skills, 300) || 'Not specified';
  const contactEmail = clean(input.contactEmail, 254).toLowerCase();

  if (title.length < 2 || description.length < 5) throw new Error('Please provide valid project details.');
  if (!PROJECT_CATEGORIES.has(category) || !PROJECT_STATUSES.has(status)) {
    throw new Error('Choose a valid category and status.');
  }
  if (contactEmail && !isEmail(contactEmail)) throw new Error('Please enter a valid contact email.');

  try {
    await updateDoc(doc(db, 'projects', project.id), {
      title,
      category,
      status,
      description,
      skills,
      updatedAt: serverTimestamp(),
    });
    if (contactEmail) {
      const contactRef = doc(db, 'projects', project.id, 'private', 'contact');
      const snap = await getDoc(contactRef);
      if (snap.exists()) {
        await updateDoc(contactRef, { contactEmail, updatedAt: serverTimestamp() });
      } else if (project.authorId === me.uid) {
        await setDoc(contactRef, {
          contactEmail,
          authorId: me.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `projects/${project.id}`);
  }
  return 'Project updated.';
}

export async function deleteProject(profile: UserProfile | null, projectId: string): Promise<string> {
  requireVerifiedProfile(profile);
  const contactRef = doc(db, 'projects', projectId, 'private', 'contact');
  const projectRef = doc(db, 'projects', projectId);
  try {
    const contactSnap = await getDoc(contactRef).catch(() => null);
    const batch = writeBatch(db);
    if (contactSnap && contactSnap.exists()) {
      batch.delete(contactRef);
    }
    batch.delete(projectRef);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}`);
  }
  return 'Project deleted.';
}

export async function connectToProject(
  profile: UserProfile | null,
  project: ProjectItem,
  message: string
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  if (project.authorId === me.uid) {
    throw new Error('You cannot send a collaboration request to your own project.');
  }
  const cleanMsg = clean(message, 1000);
  if (cleanMsg.length < 5) throw new Error('Please write a short message (at least 5 characters).');

  const collabId = `${project.id}_${me.uid}`;
  try {
    await setDoc(doc(db, 'projectCollaborations', collabId), {
      projectId: project.id,
      projectTitle: clean(project.title, 160),
      projectCategory: project.category,
      ownerId: project.authorId,
      userId: me.uid,
      senderName: me.fullName,
      senderEmail: me.email,
      message: cleanMsg,
      status: 'Pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `projectCollaborations/${collabId}`);
  }

  const authEmail = (auth.currentUser?.email || me.email).trim().toLowerCase();
  const mail = await dispatchVerificationEmails({
    actor: me,
    targetUserId: me.uid,
    targetUserName: me.fullName,
    targetUserEmail: authEmail,
    eventType: 'project_collaboration',
    stage: 'Received',
    refType: 'collaboration',
    refId: collabId,
    listingTitle: project.title,
    summary: `Project Owner: ${project.authorName}\nCategory: ${project.category}\nMessage: ${cleanMsg}`,
  });

  await sendNotificationBestEffort(
    me.uid,
    me.uid,
    `Request Received: ${project.title}`,
    `Your collaboration request for "${project.title}" has been received and is processing.${mail.referenceCode ? ` Ref: ${mail.referenceCode}.` : ''}`,
    'collaboration',
    collabId
  );
  if (project.authorId && project.authorId !== me.uid) {
    await sendNotificationBestEffort(
      project.authorId,
      me.uid,
      'New FYP collaboration request',
      `${me.fullName} requested to join "${project.title}".`,
      'collaboration',
      collabId
    );
  }
  return `Collaboration request sent! ${mail.note}`;
}

export async function updateCollaborationStatus(
  profile: UserProfile | null,
  collabId: string,
  senderUid: string,
  projectTitle: string,
  status: string,
  senderEmail?: string,
  senderName?: string
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  if (!COLLAB_STATUSES.has(status)) throw new Error('Invalid status.');
  try {
    await updateDoc(doc(db, 'projectCollaborations', collabId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `projectCollaborations/${collabId}`);
  }
  const emailStage: EmailStage =
    status === 'Accepted' ? 'Confirmed' : status === 'Declined' ? 'Declined' : 'Processing';
  const stageCopy =
    emailStage === 'Confirmed'
      ? 'Your collaboration request has been confirmed! You can now reveal the project contact email.'
      : emailStage === 'Declined'
        ? 'Your collaboration request was declined.'
        : 'Your collaboration request is being processed.';
  let mailNote = '';
  if (senderEmail) {
    const mail = await dispatchVerificationEmails({
      actor: me,
      targetUserId: senderUid,
      targetUserName: senderName || 'Collaborator',
      targetUserEmail: senderEmail,
      eventType: 'project_status',
      stage: emailStage,
      refType: 'collaboration',
      refId: collabId,
      listingTitle: projectTitle,
      statusLabel: status,
      summary: stageCopy,
    });
    mailNote = ` ${mail.note}`;
  }
  await sendNotificationBestEffort(
    senderUid,
    me.uid,
    `Collaboration ${emailStage}: ${projectTitle}`,
    `${stageCopy} Status: ${status}.`,
    'collaboration',
    collabId
  );
  return `Request marked as ${status}.${mailNote}`;
}

export async function saveAccommodation(
  profile: UserProfile | null,
  existing: AccommodationItem | null,
  input: {
    title: string;
    city?: string;
    area: string;
    type: string;
    monthlyRent?: string;
    facilities?: string;
    contactInfo?: string;
    description: string;
    imageUrl?: string;
  }
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const title = clean(input.title, 140);
  const area = clean(input.area, 120);
  const city = clean(input.city, 80) || inferPakistanCity(area);
  const type = clean(input.type, 30);
  const monthlyRent = clean(input.monthlyRent, 80) ? formatAroundPkrRent(clean(input.monthlyRent, 80)) : '';
  const facilities = clean(input.facilities, 400);
  const contactInfo = clean(input.contactInfo, 200);
  const description = clean(input.description, 1500);
  const imageUrl = clean(input.imageUrl, 500) || (existing ? existing.image : DEFAULT_IMAGES.accommodation);

  if (title.length < 2 || city.length < 2 || area.length < 2 || description.length < 5) {
    throw new Error('Please enter title, city, area, and description.');
  }
  if (!ACCOMMODATION_TYPES.has(type)) throw new Error('Choose Hostel, Shared Room, or Apartment.');
  if (!isHttpUrl(imageUrl)) throw new Error('Image URL must start with http:// or https://.');

  if (existing) {
    try {
      await updateDoc(doc(db, 'accommodations', existing.id), {
        title,
        city,
        area,
        type,
        monthlyRent,
        facilities,
        contactInfo,
        description,
        imageUrl,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `accommodations/${existing.id}`);
    }
    return 'Accommodation updated.';
  }

  try {
    await addDoc(collection(db, 'accommodations'), {
      title,
      city,
      area,
      type,
      monthlyRent,
      facilities,
      contactInfo,
      description,
      imageUrl,
      isPublic: true,
      authorId: me.uid,
      authorName: me.fullName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'accommodations');
  }
  return 'Accommodation listed.';
}

export async function deleteAccommodation(profile: UserProfile | null, id: string): Promise<string> {
  requireVerifiedProfile(profile);
  try {
    await deleteDoc(doc(db, 'accommodations', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `accommodations/${id}`);
  }
  return 'Accommodation deleted.';
}

export async function sendAccommodationInquiry(
  profile: UserProfile | null,
  place: AccommodationItem,
  input: { message: string; moveInDate?: string }
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const message = clean(input.message, 1000);
  const moveInDate = clean(input.moveInDate, 30);
  if (message.length < 5) throw new Error('Please write a short inquiry (at least 5 characters).');

  let createdId = '';
  try {
    const ref = await addDoc(collection(db, 'accommodationInquiries'), {
      accommodationId: place.id,
      accommodationTitle: clean(place.title, 140),
      city: clean(place.city, 80),
      area: clean(place.area, 120),
      ownerId: place.authorId,
      userId: me.uid,
      senderName: me.fullName,
      senderEmail: (auth.currentUser?.email || me.email).trim().toLowerCase(),
      message,
      moveInDate,
      status: 'Pending',
      isPriority: Boolean(me.isPremium),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createdId = ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'accommodationInquiries');
  }

  const authEmail = (auth.currentUser?.email || me.email).trim().toLowerCase();
  const mail = await dispatchVerificationEmails({
    actor: me,
    targetUserId: me.uid,
    targetUserName: me.fullName,
    targetUserEmail: authEmail,
    eventType: 'accommodation_inquiry',
    stage: 'Received',
    refType: 'inquiry',
    refId: createdId,
    listingTitle: `${place.title} (${place.city ? `${place.city} — ${place.area}` : place.area})`,
    summary: `Move-in Date: ${moveInDate || 'Flexible'}\nRent Range: ${place.monthlyRent || 'Not listed'}\nMessage: ${message}`,
  });

  await sendNotificationBestEffort(
    me.uid,
    me.uid,
    `Inquiry Received: ${place.title}`,
    `Your student accommodation inquiry for ${place.title} has been received and is processing.${mail.referenceCode ? ` Ref: ${mail.referenceCode}.` : ''}`,
    'inquiry',
    createdId
  );
  if (place.authorId && place.authorId !== me.uid) {
    await sendNotificationBestEffort(
      place.authorId,
      me.uid,
      'New accommodation inquiry',
      `${me.fullName} inquired about ${place.title} (${place.area}).`,
      'inquiry',
      createdId
    );
  }
  return `Inquiry sent successfully! ${mail.note}`;
}

export async function updateInquiryStatus(
  profile: UserProfile | null,
  inquiryId: string,
  senderUid: string,
  listingTitle: string,
  status: string,
  senderEmail?: string,
  senderName?: string
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  if (!INQUIRY_STATUSES.has(status)) throw new Error('Invalid status.');
  try {
    await updateDoc(doc(db, 'accommodationInquiries', inquiryId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `accommodationInquiries/${inquiryId}`);
  }
  const emailStage: EmailStage =
    status === 'Replied' ? 'Confirmed' : status === 'Closed' ? 'Declined' : 'Processing';
  const stageCopy =
    emailStage === 'Confirmed'
      ? 'Your accommodation inquiry has been reviewed and confirmed/replied to!'
      : emailStage === 'Declined'
        ? 'Your accommodation inquiry has been closed.'
        : 'Your accommodation inquiry is currently being processed.';
  let mailNote = '';
  if (senderEmail) {
    const mail = await dispatchVerificationEmails({
      actor: me,
      targetUserId: senderUid,
      targetUserName: senderName || 'Student',
      targetUserEmail: senderEmail,
      eventType: 'accommodation_status',
      stage: emailStage,
      refType: 'inquiry',
      refId: inquiryId,
      listingTitle,
      statusLabel: status,
      summary: stageCopy,
    });
    mailNote = ` ${mail.note}`;
  }
  await sendNotificationBestEffort(
    senderUid,
    me.uid,
    `Inquiry ${emailStage}: ${listingTitle}`,
    `${stageCopy} Status: ${status}.`,
    'inquiry',
    inquiryId
  );
  return `Inquiry updated to ${status}.${mailNote}`;
}

export async function toggleBookmark(
  profile: UserProfile | null,
  item: { itemType: BookmarkItemType; itemId: string; title: string; subtitle: string },
  currentlyBookmarked: boolean
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const bmId = `${item.itemType}_${item.itemId}`;
  const ref = doc(db, 'users', me.uid, 'bookmarks', bmId);
  try {
    if (currentlyBookmarked) {
      await deleteDoc(ref);
      return 'Removed from saved items.';
    }
    await setDoc(ref, {
      userId: me.uid,
      itemType: item.itemType,
      itemId: item.itemId,
      title: clean(item.title, 160),
      subtitle: clean(item.subtitle, 160),
      createdAt: serverTimestamp(),
    });
    return 'Saved to your dashboard.';
  } catch (err) {
    handleFirestoreError(err, currentlyBookmarked ? OperationType.DELETE : OperationType.CREATE, `users/${me.uid}/bookmarks/${bmId}`);
  }
}

export async function markAllNotificationsRead(profile: UserProfile | null): Promise<void> {
  const me = requireVerifiedProfile(profile);
  try {
    const snap = await getDocs(
      query(collection(db, 'users', me.uid, 'notifications'), where('userId', '==', me.uid), limit(50))
    );
    const batch = writeBatch(db);
    let count = 0;
    snap.forEach((d) => {
      if (d.data().isRead === false) {
        batch.update(d.ref, { isRead: true });
        count += 1;
      }
    });
    if (count > 0) await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${me.uid}/notifications`);
  }
}

/* =========================================================================
   DASHBOARD, ADMIN & ONE-TIME STARTER SEED (<= 10 docs total)
   ========================================================================= */

export async function fetchDashboardData(profile: UserProfile) {
  const uid = profile.uid;
  const isAdmin = profile.role === 'Admin';
  try {
    const [
      memSnap,
      myAppSnap,
      myColSnap,
      myInqSnap,
      inAppSnap,
      inColSnap,
      inInqSnap,
      inMemSnap,
      bmSnap,
      notifSnap,
      commCatSnap,
      intCatSnap,
      projCatSnap,
      accCatSnap,
      seedSnap,
      premiumSeedSnap,
      projectsSeedSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'communityMemberships'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'internshipApplications'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'projectCollaborations'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'accommodationInquiries'), where('userId', '==', uid), limit(100))),
      getDocs(
        isAdmin
          ? query(collection(db, 'internshipApplications'), limit(100))
          : query(collection(db, 'internshipApplications'), where('ownerId', '==', uid), limit(100))
      ),
      getDocs(
        isAdmin
          ? query(collection(db, 'projectCollaborations'), limit(100))
          : query(collection(db, 'projectCollaborations'), where('ownerId', '==', uid), limit(100))
      ),
      getDocs(
        isAdmin
          ? query(collection(db, 'accommodationInquiries'), limit(100))
          : query(collection(db, 'accommodationInquiries'), where('ownerId', '==', uid), limit(100))
      ),
      getDocs(
        isAdmin
          ? query(collection(db, 'communityMemberships'), limit(150))
          : query(collection(db, 'communityMemberships'), where('communityOwnerId', '==', uid), limit(100))
      ),
      getDocs(query(collection(db, 'users', uid, 'bookmarks'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'users', uid, 'notifications'), where('userId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'communities'), where('isPublic', '==', true), limit(150))),
      getDocs(query(collection(db, 'internships'), where('isPublic', '==', true), limit(150))),
      getDocs(query(collection(db, 'projects'), where('isPublic', '==', true), limit(150))),
      getDocs(query(collection(db, 'accommodations'), where('isPublic', '==', true), limit(150))),
      isAdmin ? getDoc(doc(db, 'meta', 'seedStatus')).catch(() => null) : Promise.resolve(null),
      isAdmin ? getDoc(doc(db, 'meta', 'premiumSeedStatus')).catch(() => null) : Promise.resolve(null),
      isAdmin ? getDoc(doc(db, 'meta', 'projectsSeedStatus')).catch(() => null) : Promise.resolve(null),
    ]);

    const joinedCommunities = memSnap.docs
      .map((d) => ({
        id: d.id,
        communityId: String(d.data().communityId),
        name: String(d.data().communityName),
        category: String(d.data().communityCategory),
        createdAt: tsToIso(d.data().createdAt),
        ms: tsToMs(d.data().createdAt),
      }))
      .sort((a, b) => b.ms - a.ms);

    const myApplications = myAppSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          internshipId: String(r.internshipId),
          title: String(r.internshipTitle),
          company: String(r.company),
          type: String(r.internshipType),
          cvUrl: String(r.cvUrl || ''),
          cvFileName: String(r.cvFileName || ''),
          cvMimeType: String(r.cvMimeType || ''),
          cvFileSize: Number(r.cvFileSize || 0),
          hasCvFile: r.hasCvFile === true,
          cvSummary: String(r.cvSummary || ''),
          cvMethod: normalizeCvMethod(r.cvMethod),
          status: String(r.status),
          isPriority: r.isPriority === true,
          createdAt: tsToIso(r.createdAt),
          ms: tsToMs(r.createdAt),
        };
      })
      .sort((a, b) => b.ms - a.ms);

    const myCollaborations = myColSnap.docs
      .map((d) => ({
        id: d.id,
        projectId: String(d.data().projectId),
        title: String(d.data().projectTitle),
        category: String(d.data().projectCategory),
        status: String(d.data().status),
        createdAt: tsToIso(d.data().createdAt),
        ms: tsToMs(d.data().createdAt),
      }))
      .sort((a, b) => b.ms - a.ms);

    const myInquiries = myInqSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          title: String(r.accommodationTitle),
          city: String(r.city || ''),
          area: String(r.area),
          message: String(r.message),
          status: String(r.status),
          isPriority: r.isPriority === true,
          createdAt: tsToIso(r.createdAt),
          ms: tsToMs(r.createdAt),
        };
      })
      .sort((a, b) => b.ms - a.ms);

    const incomingApplications = inAppSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          userId: String(r.userId),
          senderName: String(r.applicantName),
          senderEmail: String(r.applicantEmail),
          listingTitle: String(r.internshipTitle),
          coverNote: String(r.coverNote),
          portfolioUrl: String(r.portfolioUrl || ''),
          cvUrl: String(r.cvUrl || ''),
          cvFileName: String(r.cvFileName || ''),
          cvMimeType: String(r.cvMimeType || ''),
          cvFileSize: Number(r.cvFileSize || 0),
          hasCvFile: r.hasCvFile === true,
          cvSummary: String(r.cvSummary || ''),
          cvMethod: normalizeCvMethod(r.cvMethod),
          status: String(r.status),
          isPriority: r.isPriority === true,
          ms: tsToMs(r.createdAt),
        };
      })
      .sort((a, b) => Number(b.isPriority) - Number(a.isPriority) || b.ms - a.ms);

    const incomingCollaborations = inColSnap.docs
      .map((d) => ({
        id: d.id,
        userId: String(d.data().userId),
        senderName: String(d.data().senderName),
        senderEmail: String(d.data().senderEmail),
        listingTitle: String(d.data().projectTitle),
        message: String(d.data().message),
        status: String(d.data().status),
        ms: tsToMs(d.data().createdAt),
      }))
      .sort((a, b) => b.ms - a.ms);

    const incomingInquiries = inInqSnap.docs
      .map((d) => ({
        id: d.id,
        userId: String(d.data().userId),
        senderName: String(d.data().senderName),
        senderEmail: String(d.data().senderEmail),
        listingTitle: String(d.data().accommodationTitle),
        message: String(d.data().message),
        moveInDate: String(d.data().moveInDate || ''),
        status: String(d.data().status),
        isPriority: d.data().isPriority === true,
        ms: tsToMs(d.data().createdAt),
      }))
      .sort((a, b) => Number(b.isPriority) - Number(a.isPriority) || b.ms - a.ms);

    const incomingMembers: CommunityMemberRecord[] = inMemSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          communityId: String(r.communityId || ''),
          communityName: String(r.communityName || ''),
          communityCategory: String(r.communityCategory || ''),
          userId: String(r.userId || ''),
          userName: String(r.userName || 'HUB Member'),
          userEmail: String(r.userEmail || ''),
          createdAt: tsToIso(r.createdAt),
          ms: tsToMs(r.createdAt),
        };
      })
      .sort((a, b) => b.ms - a.ms);

    const bookmarks = bmSnap.docs
      .map((d) => ({
        itemType: String(d.data().itemType) as BookmarkItemType,
        itemId: String(d.data().itemId),
        title: String(d.data().title),
        subtitle: String(d.data().subtitle || ''),
        ms: tsToMs(d.data().createdAt),
      }))
      .sort((a, b) => b.ms - a.ms);

    const notifications = notifSnap.docs
      .map((d) => ({
        id: d.id,
        title: String(d.data().title),
        body: String(d.data().body),
        isRead: d.data().isRead === true,
        createdAt: tsToIso(d.data().createdAt),
        ms: tsToMs(d.data().createdAt),
      }))
      .sort((a, b) => b.ms - a.ms);

    const uniqueAppIds = new Set([...myApplications.map((a) => a.id), ...incomingApplications.map((a) => a.id)]);
    const uniqueColIds = new Set([...myCollaborations.map((c) => c.id), ...incomingCollaborations.map((c) => c.id)]);
    const uniqueInqIds = new Set([...myInquiries.map((q) => q.id), ...incomingInquiries.map((q) => q.id)]);

    return {
      isSeeded: Boolean(seedSnap && seedSnap.exists()),
      isPremiumSeeded: Boolean(premiumSeedSnap && premiumSeedSnap.exists()),
      isMoreProjectsSeeded: Boolean(projectsSeedSnap && projectsSeedSnap.exists()),
      counts: {
        totalCommunities: commCatSnap.size,
        totalInternships: intCatSnap.size,
        totalProjects: projCatSnap.size,
        totalAccommodations: accCatSnap.size,
        joinedCommunities: joinedCommunities.length,
        applications: uniqueAppIds.size,
        collaborations: uniqueColIds.size,
        inquiries: uniqueInqIds.size,
        bookmarks: bookmarks.length,
        unreadNotifications: notifications.filter((n) => !n.isRead).length,
        incomingTotal:
          incomingApplications.length + incomingCollaborations.length + incomingInquiries.length,
      },
      joinedCommunities,
      myApplications,
      myCollaborations,
      myInquiries,
      incomingApplications,
      incomingCollaborations,
      incomingInquiries,
      incomingMembers,
      bookmarks,
      notifications,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'dashboard');
  }
}

export async function fetchAdminDatabaseRecords(admin: UserProfile): Promise<AdminDatabaseSnapshot> {
  const me = requireVerifiedProfile(admin);
  if (me.role !== 'Admin') throw new Error('Only Admin can inspect full database records.');
  try {
    const [commSnap, intSnap, premIntSnap, appSnap, memSnap, projSnap, colSnap, accSnap, inqSnap] = await Promise.all([
      getDocs(query(collection(db, 'communities'), limit(150))),
      getDocs(query(collection(db, 'internships'), limit(150))),
      getDocs(query(collection(db, 'premiumInternships'), limit(100))),
      getDocs(query(collection(db, 'internshipApplications'), limit(150))),
      getDocs(query(collection(db, 'communityMemberships'), limit(200))),
      getDocs(query(collection(db, 'projects'), limit(150))),
      getDocs(query(collection(db, 'projectCollaborations'), limit(150))),
      getDocs(query(collection(db, 'accommodations'), limit(150))),
      getDocs(query(collection(db, 'accommodationInquiries'), limit(150))),
    ]);

    return {
      communities: commSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            name: String(r.name || ''),
            category: String(r.category || ''),
            description: String(r.description || ''),
            memberCount: Number(r.memberCount || 0),
            authorId: String(r.authorId || ''),
            authorName: String(r.authorName || 'HUB Member'),
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => b.ms - a.ms),
      internships: [
        ...premIntSnap.docs.map((d) => {
          const r = d.data();
          return {
            id: d.id,
            title: String(r.title || ''),
            company: String(r.company || ''),
            type: String(r.type || ''),
            location: String(r.location || ''),
            stipend: String(r.stipend || ''),
            authorId: String(r.authorId || ''),
            authorName: String(r.authorName || 'HUB Member'),
            isPremium: true,
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        }),
        ...intSnap.docs.map((d) => {
          const r = d.data();
          return {
            id: d.id,
            title: String(r.title || ''),
            company: String(r.company || ''),
            type: String(r.type || ''),
            location: String(r.location || ''),
            stipend: String(r.stipend || ''),
            authorId: String(r.authorId || ''),
            authorName: String(r.authorName || 'HUB Member'),
            isPremium: false,
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        }),
      ].sort((a, b) => Number(b.isPremium) - Number(a.isPremium) || b.ms - a.ms),
      applications: appSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            internshipTitle: String(r.internshipTitle || ''),
            company: String(r.company || ''),
            internshipType: String(r.internshipType || ''),
            applicantName: String(r.applicantName || ''),
            applicantEmail: String(r.applicantEmail || ''),
            coverNote: String(r.coverNote || ''),
            portfolioUrl: String(r.portfolioUrl || ''),
            cvUrl: String(r.cvUrl || ''),
            cvFileName: String(r.cvFileName || ''),
            cvFileSize: Number(r.cvFileSize || 0),
            hasCvFile: r.hasCvFile === true,
            cvSummary: String(r.cvSummary || ''),
            cvMethod: normalizeCvMethod(r.cvMethod),
            status: String(r.status || 'Pending'),
            isPriority: r.isPriority === true,
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => Number(b.isPriority) - Number(a.isPriority) || b.ms - a.ms),
      memberships: memSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            communityId: String(r.communityId || ''),
            communityName: String(r.communityName || ''),
            communityCategory: String(r.communityCategory || ''),
            userId: String(r.userId || ''),
            userName: String(r.userName || 'HUB Member'),
            userEmail: String(r.userEmail || ''),
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => b.ms - a.ms),
      projects: projSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            title: String(r.title || ''),
            category: String(r.category || ''),
            skills: String(r.skills || ''),
            status: String(r.status || 'Open'),
            description: String(r.description || ''),
            authorName: String(r.authorName || 'HUB Member'),
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => b.ms - a.ms),
      collaborations: colSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            projectTitle: String(r.projectTitle || ''),
            projectCategory: String(r.projectCategory || ''),
            senderName: String(r.senderName || ''),
            senderEmail: String(r.senderEmail || ''),
            message: String(r.message || ''),
            status: String(r.status || 'Pending'),
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => b.ms - a.ms),
      accommodations: accSnap.docs
        .map((d) => {
          const r = d.data();
          const area = String(r.area || '');
          return {
            id: d.id,
            title: String(r.title || ''),
            city: inferPakistanCity(area, String(r.city || '')),
            area,
            type: String(r.type || ''),
            monthlyRent: formatAroundPkrRent(String(r.monthlyRent || '')),
            authorName: String(r.authorName || 'HUB Member'),
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => b.ms - a.ms),
      inquiries: inqSnap.docs
        .map((d) => {
          const r = d.data();
          const area = String(r.area || '');
          return {
            id: d.id,
            accommodationTitle: String(r.accommodationTitle || ''),
            city: inferPakistanCity(area, String(r.city || '')),
            area,
            senderName: String(r.senderName || ''),
            senderEmail: String(r.senderEmail || ''),
            message: String(r.message || ''),
            moveInDate: String(r.moveInDate || ''),
            status: String(r.status || 'Pending'),
            isPriority: r.isPriority === true,
            createdAt: tsToIso(r.createdAt),
            ms: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => Number(b.isPriority) - Number(a.isPriority) || b.ms - a.ms),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin/records');
  }
}

export async function listAllUsersAdmin(profile: UserProfile): Promise<UserProfile[]> {
  requireVerifiedProfile(profile);
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(150)));
    return snap.docs
      .map((d) => {
        const r = d.data();
        const isPremium = r.isPremium === true;
        return {
          uid: d.id,
          fullName: String(r.fullName || ''),
          email: String(r.email || ''),
          role: (r.role as UserRole) || 'Student',
          requestedRole: (r.requestedRole as SignupRole) || 'Student',
          bio: String(r.bio || ''),
          universityOrOrg: String(r.universityOrOrg || ''),
          skills: String(r.skills || ''),
          isActive: r.isActive !== false,
          isPremium,
          premiumPlan: isPremium ? String(r.premiumPlan || 'Premium') : '',
          premiumBenefits: isPremium && Array.isArray(r.premiumBenefits)
            ? r.premiumBenefits.filter((b): b is string => typeof b === 'string').slice(0, 5)
            : [],
          emailVerified: true,
          createdAt: tsToIso(r.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function adminUpdateUser(
  admin: UserProfile,
  targetUid: string,
  changes: { role?: UserRole; isActive?: boolean }
): Promise<string> {
  const me = requireVerifiedProfile(admin);
  if (targetUid === me.uid && changes.isActive === false) {
    throw new Error('You cannot deactivate your own account.');
  }
  const batch = writeBatch(db);
  const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (changes.role) {
    updatePayload.role = changes.role;
    const adminRef = doc(db, 'admins', targetUid);
    const adminSnap = await getDoc(adminRef).catch(() => null);
    if (changes.role === 'Admin') {
      if (!adminSnap || !adminSnap.exists()) {
        batch.set(adminRef, { uid: targetUid, grantedBy: me.uid, createdAt: serverTimestamp() });
      }
    } else if (adminSnap && adminSnap.exists()) {
      batch.delete(adminRef);
    }
  }
  if (typeof changes.isActive === 'boolean') {
    updatePayload.isActive = changes.isActive;
  }
  batch.update(doc(db, 'users', targetUid), updatePayload);
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
  return 'User updated.';
}

export async function checkIsSeeded(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'meta', 'seedStatus'));
    return snap.exists();
  } catch {
    return false;
  }
}

// Explicit one-time admin seed (strictly <= 10 docs total including sentinel doc).
export async function seedStarterCatalog(profile: UserProfile | null): Promise<string> {
  const me = requireVerifiedProfile(profile);
  if (me.role !== 'Admin') throw new Error('Only Admin can initialize starter listings.');
  const sentinelRef = doc(db, 'meta', 'seedStatus');
  const existing = await getDoc(sentinelRef).catch(() => null);
  if (existing && existing.exists()) {
    return 'Starter listings were already initialized.';
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();

  // 1 sentinel + 3 communities + 2 internships + 2 projects + 2 accommodations = 10 docs total
  batch.set(sentinelRef, { seeded: true, seededBy: me.uid, createdAt: now });

  batch.set(doc(collection(db, 'communities')), {
    name: 'University Students',
    category: 'students',
    description: 'Connect with students and discuss university life.',
    imageUrl: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    memberCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'communities')), {
    name: 'Career Guidance',
    category: 'career',
    description: 'Share career advice, CV tips, and interview preparation.',
    imageUrl: 'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    memberCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'communities')), {
    name: 'FYP Support',
    category: 'projects',
    description: 'Find project partners and exchange final-year project ideas.',
    imageUrl: 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    memberCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(collection(db, 'internships')), {
    title: 'Web Development Intern',
    company: 'Sample Technology Company',
    type: 'Remote',
    location: 'Remote',
    stipend: 'PKR 30,000/mo',
    description: 'Practice HTML, CSS, JavaScript, and website development.',
    imageUrl: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'internships')), {
    title: 'Business Analyst Intern',
    company: 'Sample Business Company',
    type: 'Hybrid',
    location: 'Karachi',
    stipend: 'PKR 25,000/mo',
    description: 'Learn about business research, reports, and data analysis.',
    imageUrl: 'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(collection(db, 'projects')), {
    title: 'Student Community Platform',
    category: 'Web Development',
    description: 'A website that connects students for learning and support.',
    skills: 'HTML, CSS, JavaScript, Firebase',
    status: 'Open',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'projects')), {
    title: 'Business Sales Dashboard',
    category: 'Data Analytics',
    description: 'A dashboard that helps businesses understand their sales.',
    skills: 'Excel, Power BI, Data Analysis',
    status: 'Open',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(collection(db, 'accommodations')), {
    title: 'Student Hostel',
    city: 'Karachi',
    area: 'University Road',
    type: 'Hostel',
    monthlyRent: 'Around PKR 15,000 – 20,000 / mo',
    description: 'A sample hostel listing for students looking for accommodation.',
    imageUrl: 'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'accommodations')), {
    title: 'Shared Student Room',
    city: 'Karachi',
    area: 'Gulshan-e-Iqbal',
    type: 'Shared Room',
    monthlyRent: 'Around PKR 10,000 – 15,000 / mo',
    description: 'A sample shared-room listing for students who prefer sharing costs.',
    imageUrl: 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/seedStatus');
  }
  return 'Starter catalog initialized in Firestore!';
}

// Explicit one-time admin seed for Premium-exclusive internships (1 sentinel + 4 docs = 5 docs total).
export async function seedPremiumInternships(profile: UserProfile | null): Promise<string> {
  const me = requireVerifiedProfile(profile);
  if (me.role !== 'Admin') throw new Error('Only Admin can add starter Premium internships.');
  const sentinelRef = doc(db, 'meta', 'premiumSeedStatus');
  const existing = await getDoc(sentinelRef).catch(() => null);
  if (existing && existing.exists()) {
    return 'Starter Premium internships were already added.';
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(sentinelRef, { seeded: true, seededBy: me.uid, createdAt: now });

  batch.set(doc(collection(db, 'premiumInternships')), {
    title: 'Software Engineering Intern (AI)',
    company: 'Systems Plus Labs',
    type: 'Hybrid',
    location: 'Karachi',
    stipend: 'PKR 75,000/mo',
    description:
      'Premium-only mentored internship building full-stack TypeScript and AI-assisted web tools with weekly senior code reviews.',
    imageUrl: 'https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'premiumInternships')), {
    title: 'Product Management Intern',
    company: 'Indus Fintech Group',
    type: 'Remote',
    location: 'Remote (Pakistan)',
    stipend: 'PKR 65,000/mo',
    description:
      'Work directly with product leads on user research, sprint planning, and digital wallet onboarding metrics.',
    imageUrl: 'https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'premiumInternships')), {
    title: 'Data Science & Analytics Intern',
    company: 'Crescent Cloud Ventures',
    type: 'Hybrid',
    location: 'Lahore / Remote',
    stipend: 'PKR 70,000/mo',
    description:
      'Exclusive placement analyzing growth cohorts, SQL pipelines, and executive KPI dashboards with fast-track interviews.',
    imageUrl: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(collection(db, 'premiumInternships')), {
    title: 'UX/UI Design Intern',
    company: 'Karachi Digital Studio',
    type: 'On-site',
    location: 'Clifton, Karachi',
    stipend: 'PKR 60,000/mo',
    description:
      'Design responsive interfaces, interactive prototypes, and design systems alongside senior product designers.',
    imageUrl: 'https://images.unsplash.com/photo-1561070791-2526d30994b5?auto=format&fit=crop&w=800&q=80',
    isPublic: true,
    authorId: me.uid,
    authorName: me.fullName,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/premiumSeedStatus');
  }
  return me.isPremium
    ? '4 starter Premium internships added and are now visible under Internships!'
    : '4 starter Premium internships added! Activate a Premium subscription to view them under Internships.';
}

const SHARED_PROJECT_IDEAS_SEED: ReadonlyArray<{
  title: string;
  category: 'Business' | 'Web Development' | 'Artificial Intelligence' | 'Data Analytics' | 'Other';
  description: string;
  skills: string;
  authorName: string;
  contactEmail: string;
}> = [
  {
    title: 'Smart Campus Lost & Found Portal',
    category: 'Web Development',
    description:
      'A centralized campus web portal where students report lost items, upload photos, match found belongings, and receive instant verification updates.',
    skills: 'React, TypeScript, Firebase, Tailwind CSS',
    authorName: 'Yousra Khan',
    contactEmail: 'khanyousra2005@gmail.com',
  },
  {
    title: 'AI Resume Screener & Career Coach',
    category: 'Artificial Intelligence',
    description:
      'An AI-powered tool that analyzes student CVs against internship job descriptions, highlights missing skills, and suggests tailored improvements.',
    skills: 'Python, NLP, Machine Learning, FastAPI',
    authorName: 'Yousra Khan',
    contactEmail: 'khanyousra2005@gmail.com',
  },
  {
    title: 'Freelance Student Marketplace',
    category: 'Business',
    description:
      'A trusted platform connecting university students with local startups and SMEs for micro-projects in design, coding, tutoring, and writing.',
    skills: 'Product Strategy, UX Design, Node.js, Payment Integration',
    authorName: 'Yousra Khan',
    contactEmail: 'khanyousra2005@gmail.com',
  },
  {
    title: 'Hostel Finder & Roommate Matcher',
    category: 'Web Development',
    description:
      'Helps students moving to new cities across Pakistan compare verified hostels by area, approximate PKR rent, and compatible roommate study habits.',
    skills: 'HTML, CSS, JavaScript, Firestore, Maps',
    authorName: 'Tooba Durrani',
    contactEmail: 'toobadur34@gmail.com',
  },
  {
    title: 'Mental Wellness & Study Planner App',
    category: 'Other',
    description:
      'A student-friendly planner combining exam timelines, Pomodoro focus sessions, stress check-ins, and peer support community prompts.',
    skills: 'Flutter, Firebase Auth, UI/UX, Push Notifications',
    authorName: 'Tooba Durrani',
    contactEmail: 'toobadur34@gmail.com',
  },
  {
    title: 'University Enrollment Analytics Hub',
    category: 'Data Analytics',
    description:
      'Visualizes department enrollment trends, graduation rates, and scholarship utilization to help university administrators plan resources better.',
    skills: 'SQL, Python, Power BI, Data Visualization',
    authorName: 'Tooba Durrani',
    contactEmail: 'toobadur34@gmail.com',
  },
  {
    title: 'Smart Attendance with Face Recognition',
    category: 'Artificial Intelligence',
    description:
      'Automates classroom attendance logging with privacy-aware face verification and exports real-time attendance summaries for faculty dashboards.',
    skills: 'Python, OpenCV, Deep Learning, REST APIs',
    authorName: 'Adam Khan',
    contactEmail: 'adamkhn267@gmail.com',
  },
  {
    title: 'Local E-Commerce Inventory Optimizer',
    category: 'Business',
    description:
      'Forecasts seasonal demand and automates reorder alerts for small Pakistani online stores to reduce stockouts and lower warehouse holding costs.',
    skills: 'Excel, Forecasting, Express.js, PostgreSQL',
    authorName: 'Adam Khan',
    contactEmail: 'adamkhn267@gmail.com',
  },
  {
    title: 'Pakistan Weather & Flood Alert Tracker',
    category: 'Data Analytics',
    description:
      'Aggregates historical rainfall and regional risk data across major cities in Pakistan to display early flood warnings and preparedness tips.',
    skills: 'Python, Pandas, API Integration, GIS Mapping',
    authorName: 'Adam Khan',
    contactEmail: 'adamkhn267@gmail.com',
  },
];

// Explicit one-time admin seed for 9 additional shared project ideas (1 sentinel + 9 projects + 9 isolated contacts = 19 docs).
export async function seedMoreSharedProjects(profile: UserProfile | null): Promise<string> {
  const me = requireVerifiedProfile(profile);
  if (me.role !== 'Admin') throw new Error('Only Admin can add starter shared project ideas.');
  const sentinelRef = doc(db, 'meta', 'projectsSeedStatus');
  const existing = await getDoc(sentinelRef).catch(() => null);
  if (existing && existing.exists()) {
    return 'Additional shared project ideas were already added.';
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(sentinelRef, { seeded: true, seededBy: me.uid, createdAt: now });
  for (const p of SHARED_PROJECT_IDEAS_SEED) {
    const projRef = doc(collection(db, 'projects'));
    batch.set(projRef, {
      title: p.title,
      category: p.category,
      description: p.description,
      skills: p.skills,
      status: 'Open',
      isPublic: true,
      authorId: me.uid,
      authorName: p.authorName,
      createdAt: now,
      updatedAt: now,
    });
    batch.set(doc(db, 'projects', projRef.id, 'private', 'contact'), {
      contactEmail: p.contactEmail.toLowerCase(),
      authorId: me.uid,
      createdAt: now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/projectsSeedStatus');
  }
  return '9 new shared project ideas added by Yousra Khan, Tooba Durrani, and Adam Khan!';
}

export async function checkAreMoreProjectsSeeded(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'meta', 'projectsSeedStatus'));
    return snap.exists();
  } catch {
    return false;
  }
}

export function buildActivityCsv(dash: Awaited<ReturnType<typeof fetchDashboardData>>): string {
  const esc = (v: unknown): string => {
    const s = String(v ?? '');
    const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
  };
  const rows: Array<[string, string, string, string]> = [['Type', 'Title', 'Status', 'Date']];
  for (const a of dash.myApplications) rows.push(['Internship Application', a.title, a.status, a.createdAt]);
  for (const c of dash.myCollaborations) rows.push(['FYP Collaboration', c.title, c.status, c.createdAt]);
  for (const q of dash.myInquiries) rows.push(['Accommodation Inquiry', q.title, q.status, q.createdAt]);
  return rows.map((r) => r.map(esc).join(',')).join('\r\n');
}

/* =========================================================================
   PAYMENT METHODS (STRICTLY OWNER-ONLY, MASKED LAST-4 ONLY) & SUBSCRIPTIONS
   ========================================================================= */

export function formatPaymentMethodSummary(
  method: Pick<PaymentMethodItem, 'brand' | 'last4' | 'label'>
): string {
  const base = `${method.brand} •••• ${method.last4}`;
  const label = method.label.trim();
  if (label && label.toLowerCase() !== method.brand.toLowerCase()) {
    return clean(`${base} (${label})`, 120);
  }
  return clean(base, 120);
}

export function paymentIdFromRef(refCode: string): string {
  return refCode.replace(/^HUB-SUB-/, 'HUB-PAY-');
}

export function receiptNoFromRef(refCode: string): string {
  return refCode.replace(/^HUB-SUB-/, 'HUB-RCT-');
}

function normalizeProvider(rawType: unknown, rawBrand?: unknown): PaymentMethodType {
  const t = String(rawType || '');
  const b = String(rawBrand || '');
  if ((PAYMENT_METHOD_TYPES as readonly string[]).includes(t)) return t as PaymentMethodType;
  if ((PAYMENT_METHOD_TYPES as readonly string[]).includes(b)) return b as PaymentMethodType;
  if (t === 'Visa' || b === 'Visa') return 'Visa Card';
  if (t === 'Card' && b === 'Mastercard') return 'Mastercard';
  return 'Visa Card';
}

function mapPaymentMethodDoc(id: string, r: Record<string, unknown>): PaymentMethodItem {
  const provider = normalizeProvider(r.methodType, r.brand);
  return {
    id,
    userId: String(r.userId || ''),
    methodType: provider,
    brand: provider,
    holderName: String(r.holderName || ''),
    label: String(r.label || ''),
    last4: String(r.last4 || ''),
    expMonth: String(r.expMonth || ''),
    expYear: String(r.expYear || ''),
    isDefault: r.isDefault === true,
    createdAt: tsToIso(r.createdAt),
    updatedAt: tsToIso(r.updatedAt),
    createdAtMs: tsToMs(r.createdAt),
  };
}

function mapSubscriptionDoc(id: string, r: Record<string, unknown>): SubscriptionItem {
  return {
    id,
    userId: String(r.userId || ''),
    userEmail: String(r.userEmail || ''),
    userName: String(r.userName || ''),
    planId: r.planId === 'premium_yearly' ? 'premium_yearly' : 'premium_monthly',
    planName: r.planId === 'premium_yearly' ? 'Premium Yearly' : 'Premium Monthly',
    interval: r.interval === 'yearly' ? 'yearly' : 'monthly',
    amountPkr: Number(r.amountPkr || 0),
    currency: 'PKR',
    paymentMethodId: String(r.paymentMethodId || ''),
    paymentMethodSummary: String(r.paymentMethodSummary || ''),
    billingMode: r.billingMode === 'stripe' ? 'stripe' : 'sandbox',
    referenceCode: String(r.referenceCode || id),
    status: (SUBSCRIPTION_STATUSES as readonly string[]).includes(String(r.status))
      ? (r.status as SubscriptionStatus)
      : 'Pending',
    createdAt: tsToIso(r.createdAt),
    updatedAt: tsToIso(r.updatedAt),
    createdAtMs: tsToMs(r.createdAt),
  };
}

function mapPaymentDoc(id: string, r: Record<string, unknown>): PaymentRecord {
  const refCode = String(r.referenceCode || r.subscriptionId || '');
  return {
    id,
    paymentId: String(r.paymentId || id),
    subscriptionId: String(r.subscriptionId || refCode),
    referenceCode: refCode,
    receiptNumber: String(r.receiptNumber || receiptNoFromRef(refCode)),
    userId: String(r.userId || ''),
    userEmail: String(r.userEmail || ''),
    userName: String(r.userName || ''),
    planId: r.planId === 'premium_yearly' ? 'premium_yearly' : 'premium_monthly',
    planName: r.planId === 'premium_yearly' ? 'Premium Yearly' : 'Premium Monthly',
    amountPkr: Number(r.amountPkr || 0),
    currency: 'PKR',
    provider: normalizeProvider(r.provider),
    paymentMethodId: String(r.paymentMethodId || ''),
    maskedLast4: String(r.maskedLast4 || ''),
    paymentMethodSummary: String(r.paymentMethodSummary || ''),
    billingMode: r.billingMode === 'stripe' ? 'stripe' : 'sandbox',
    status: (PAYMENT_STATUSES as readonly string[]).includes(String(r.status))
      ? (r.status as PaymentStatus)
      : 'Pending',
    createdAt: tsToIso(r.createdAt),
    updatedAt: tsToIso(r.updatedAt),
    createdAtMs: tsToMs(r.createdAt),
  };
}

export async function fetchBillingPlans(): Promise<{
  currency: string;
  mode: 'sandbox' | 'stripe';
  plans: BillingPlan[];
}> {
  const res = await fetch('/api/billing/plans', { headers: { Accept: 'application/json' } });
  const data = (await res.json().catch(() => ({}))) as {
    currency?: string;
    mode?: 'sandbox' | 'stripe';
    plans?: BillingPlan[];
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.plans)) {
    throw new Error(data.error || 'Unable to load Premium plans right now.');
  }
  return {
    currency: data.currency || 'PKR',
    mode: data.mode === 'stripe' ? 'stripe' : 'sandbox',
    plans: data.plans,
  };
}

export async function fetchPaymentMethods(uid: string): Promise<PaymentMethodItem[]> {
  const path = `users/${uid}/paymentMethods`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'paymentMethods'), where('userId', '==', uid), limit(30))
    );
    return snap.docs
      .map((d) => mapPaymentMethodDoc(d.id, d.data()))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function savePaymentMethod(
  profile: UserProfile | null,
  existing: PaymentMethodItem | null,
  input: {
    methodType: string;
    brand?: string;
    holderName: string;
    label: string;
    last4: string;
    expMonth: string;
    expYear: string;
    isDefault: boolean;
  },
  currentMethods: PaymentMethodItem[]
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const methodType = (PAYMENT_METHOD_TYPES as readonly string[]).includes(input.methodType)
    ? (input.methodType as PaymentMethodType)
    : null;
  if (!methodType) {
    throw new Error('Please choose JazzCash, EasyPaisa, Mastercard, or Visa Card.');
  }
  const brand: PaymentBrand = methodType;

  const holderName = clean(input.holderName, 120);
  if (holderName.length < 2) throw new Error('Account or cardholder name must be at least 2 characters.');
  const label = clean(input.label, 80);
  if (label.length < 1) throw new Error('Please add a short display label (e.g. Personal JazzCash).');

  const rawLast4 = typeof input.last4 === 'string' ? input.last4.trim() : '';
  if (!/^[0-9]{4}$/.test(rawLast4)) {
    throw new Error('Please enter only the last 4 digits (never enter a full card number, MPIN, PIN, or CVV).');
  }

  let expMonth = clean(input.expMonth, 2);
  let expYear = clean(input.expYear, 4);
  if (CARD_PAYMENT_TYPES.has(methodType)) {
    if (expMonth && /^[1-9]$/.test(expMonth)) expMonth = `0${expMonth}`;
    if (!/^(0[1-9]|1[0-2])$/.test(expMonth)) {
      throw new Error('Please enter a valid expiry month (01–12).');
    }
    if (!/^20(2[6-9]|[3-4][0-9])$/.test(expYear)) {
      throw new Error('Please enter a valid expiry year (2026–2049).');
    }
  } else {
    expMonth = '';
    expYear = '';
  }

  const otherMethods = currentMethods.filter((m) => !existing || m.id !== existing.id);
  const makeDefault = otherMethods.length === 0 ? true : Boolean(input.isDefault);
  const now = serverTimestamp();
  const batch = writeBatch(db);

  if (makeDefault) {
    for (const m of otherMethods) {
      if (m.isDefault) {
        batch.update(doc(db, 'users', me.uid, 'paymentMethods', m.id), {
          isDefault: false,
          updatedAt: now,
        });
      }
    }
  }

  const colRef = collection(db, 'users', me.uid, 'paymentMethods');
  if (existing) {
    batch.update(doc(colRef, existing.id), {
      methodType,
      brand,
      holderName,
      label,
      last4: rawLast4,
      expMonth,
      expYear,
      isDefault: makeDefault,
      updatedAt: now,
    });
  } else {
    batch.set(doc(colRef), {
      userId: me.uid,
      methodType,
      brand,
      holderName,
      label,
      last4: rawLast4,
      expMonth,
      expYear,
      isDefault: makeDefault,
      createdAt: now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, `users/${me.uid}/paymentMethods`);
  }
  return existing ? 'Payment method updated.' : 'Payment method saved (masked last 4 digits only).';
}

export async function setDefaultPaymentMethod(
  profile: UserProfile | null,
  methodId: string,
  currentMethods: PaymentMethodItem[]
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const now = serverTimestamp();
  const batch = writeBatch(db);
  for (const m of currentMethods) {
    const shouldBeDefault = m.id === methodId;
    if (m.isDefault !== shouldBeDefault) {
      batch.update(doc(db, 'users', me.uid, 'paymentMethods', m.id), {
        isDefault: shouldBeDefault,
        updatedAt: now,
      });
    }
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${me.uid}/paymentMethods/${methodId}`);
  }
  return 'Default payment method updated.';
}

export async function deletePaymentMethod(
  profile: UserProfile | null,
  methodId: string,
  currentMethods: PaymentMethodItem[]
): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const target = currentMethods.find((m) => m.id === methodId);
  const remaining = currentMethods.filter((m) => m.id !== methodId);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', me.uid, 'paymentMethods', methodId));
  if (target?.isDefault && remaining.length > 0 && !remaining.some((m) => m.isDefault)) {
    batch.update(doc(db, 'users', me.uid, 'paymentMethods', remaining[0].id), {
      isDefault: true,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${me.uid}/paymentMethods/${methodId}`);
  }
  return 'Payment method removed.';
}

export async function fetchMySubscriptions(uid: string): Promise<SubscriptionItem[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'subscriptions'), where('userId', '==', uid), limit(30))
    );
    return snap.docs
      .map((d) => mapSubscriptionDoc(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'subscriptions');
  }
}

export async function listAllSubscriptionsAdmin(profile: UserProfile): Promise<SubscriptionItem[]> {
  const me = requireVerifiedProfile(profile);
  if (me.role !== 'Admin') throw new Error('Only Admin can view all subscriptions.');
  try {
    const snap = await getDocs(query(collection(db, 'subscriptions'), limit(100)));
    return snap.docs
      .map((d) => mapSubscriptionDoc(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'subscriptions');
  }
}

export async function fetchMyPayments(uid: string): Promise<PaymentRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'payments'), where('userId', '==', uid), limit(30))
    );
    return snap.docs
      .map((d) => mapPaymentDoc(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
}

export async function listAllPaymentsAdmin(profile: UserProfile): Promise<PaymentRecord[]> {
  const me = requireVerifiedProfile(profile);
  if (me.role !== 'Admin') throw new Error('Only Admin can view all payments.');
  try {
    const snap = await getDocs(query(collection(db, 'payments'), limit(100)));
    return snap.docs
      .map((d) => mapPaymentDoc(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
}

export async function createSubscriptionCheckout(
  profile: UserProfile | null,
  input: { planId: 'premium_monthly' | 'premium_yearly'; method: PaymentMethodItem }
): Promise<{
  referenceCode: string;
  paymentId: string;
  receiptNumber: string;
  mode: 'sandbox' | 'stripe';
  message: string;
  stripeCheckoutUrl?: string;
}> {
  const me = requireVerifiedProfile(profile);
  const token = await getCurrentIdToken();
  const provider = input.method.methodType;
  if (!(PAYMENT_METHOD_TYPES as readonly string[]).includes(provider)) {
    throw new Error('Please choose a saved JazzCash, EasyPaisa, Mastercard, or Visa Card payment method.');
  }
  const summary = formatPaymentMethodSummary(input.method);

  const res = await fetch('/api/billing/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      planId: input.planId,
      paymentMethodId: input.method.id,
      paymentMethodSummary: summary,
      provider,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    mode?: 'sandbox' | 'stripe';
    referenceCode?: string;
    paymentId?: string;
    receiptNumber?: string;
    provider?: PaymentMethodType;
    planId?: 'premium_monthly' | 'premium_yearly';
    planName?: 'Premium Monthly' | 'Premium Yearly';
    interval?: 'monthly' | 'yearly';
    amountPkr?: number;
    currency?: 'PKR';
    stripeCheckoutUrl?: string;
    message?: string;
    error?: string;
  };
  if (
    !res.ok ||
    !data.referenceCode ||
    !data.paymentId ||
    !data.receiptNumber ||
    !data.planId ||
    !data.planName ||
    !data.amountPkr
  ) {
    throw new Error(data.error || 'Unable to start subscription checkout.');
  }

  const now = serverTimestamp();
  const authEmail = (auth.currentUser?.email || me.email).trim().toLowerCase();
  const displayName = clean(me.fullName, 120) || 'HUB Member';
  const billingMode = data.mode === 'stripe' ? 'stripe' : 'sandbox';
  const subPath = `subscriptions/${data.referenceCode}`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'subscriptions', data.referenceCode), {
    userId: me.uid,
    userEmail: authEmail,
    userName: displayName,
    planId: data.planId,
    planName: data.planName,
    interval: data.interval === 'yearly' ? 'yearly' : 'monthly',
    amountPkr: data.amountPkr,
    currency: 'PKR',
    paymentMethodId: input.method.id,
    paymentMethodSummary: summary,
    billingMode,
    referenceCode: data.referenceCode,
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(db, 'payments', data.paymentId), {
    paymentId: data.paymentId,
    subscriptionId: data.referenceCode,
    referenceCode: data.referenceCode,
    receiptNumber: data.receiptNumber,
    userId: me.uid,
    userEmail: authEmail,
    userName: displayName,
    planId: data.planId,
    planName: data.planName,
    amountPkr: data.amountPkr,
    currency: 'PKR',
    provider,
    paymentMethodId: input.method.id,
    maskedLast4: input.method.last4,
    paymentMethodSummary: summary,
    billingMode,
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, subPath);
  }

  return {
    referenceCode: data.referenceCode,
    paymentId: data.paymentId,
    receiptNumber: data.receiptNumber,
    mode: billingMode,
    message: data.message || 'Payment & subscription checkout submitted.',
    stripeCheckoutUrl: data.stripeCheckoutUrl,
  };
}

export async function cancelMySubscription(profile: UserProfile | null, subId: string): Promise<string> {
  const me = requireVerifiedProfile(profile);
  const now = serverTimestamp();
  const payRef = doc(db, 'payments', paymentIdFromRef(subId));
  const [paySnap, mySubsSnap] = await Promise.all([
    getDoc(payRef).catch(() => null),
    getDocs(query(collection(db, 'subscriptions'), where('userId', '==', me.uid), limit(30))).catch(() => null),
  ]);
  const hasOtherActive = Boolean(
    mySubsSnap && mySubsSnap.docs.some((d) => d.id !== subId && d.data().status === 'Active')
  );

  const batch = writeBatch(db);
  batch.update(doc(db, 'subscriptions', subId), {
    status: 'Cancelled',
    updatedAt: now,
  });
  if (paySnap && paySnap.exists() && paySnap.data().status === 'Pending') {
    batch.update(payRef, {
      status: 'Cancelled',
      updatedAt: now,
    });
  }
  if (!hasOtherActive && me.isPremium) {
    batch.update(doc(db, 'users', me.uid), {
      isPremium: false,
      premiumPlan: '',
      premiumBenefits: [],
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `subscriptions/${subId}`);
  }
  return 'Subscription cancelled.';
}

export async function deletePendingSubscription(profile: UserProfile | null, subId: string): Promise<string> {
  requireVerifiedProfile(profile);
  const payRef = doc(db, 'payments', paymentIdFromRef(subId));
  const paySnap = await getDoc(payRef).catch(() => null);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'subscriptions', subId));
  if (paySnap && paySnap.exists() && paySnap.data().status === 'Pending') {
    batch.delete(payRef);
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `subscriptions/${subId}`);
  }
  return 'Pending subscription request removed.';
}

export async function adminUpdateSubscriptionStatus(
  admin: UserProfile | null,
  sub: SubscriptionItem,
  status: SubscriptionStatus
): Promise<string> {
  const me = requireVerifiedProfile(admin);
  if (me.role !== 'Admin') throw new Error('Only Admin can update subscription status.');
  const now = serverTimestamp();
  const payRef = doc(db, 'payments', paymentIdFromRef(sub.referenceCode || sub.id));
  const userRef = doc(db, 'users', sub.userId);
  const [paySnap, userSnap, userSubsSnap] = await Promise.all([
    getDoc(payRef).catch(() => null),
    getDoc(userRef).catch(() => null),
    status !== 'Active'
      ? getDocs(query(collection(db, 'subscriptions'), where('userId', '==', sub.userId), limit(30))).catch(() => null)
      : Promise.resolve(null),
  ]);

  const batch = writeBatch(db);
  batch.update(doc(db, 'subscriptions', sub.id), {
    status,
    updatedAt: now,
  });

  if (paySnap && paySnap.exists()) {
    const payStatus: PaymentStatus =
      status === 'Active'
        ? 'Completed'
        : status === 'Rejected'
          ? 'Failed'
          : status === 'Cancelled'
            ? 'Cancelled'
            : 'Pending';
    batch.update(payRef, {
      status: payStatus,
      updatedAt: now,
    });
  }

  if (userSnap && userSnap.exists()) {
    if (status === 'Active') {
      batch.update(userRef, {
        isPremium: true,
        premiumPlan: sub.planName,
        premiumBenefits: [...PREMIUM_BENEFITS],
        updatedAt: now,
      });
    } else {
      let otherPlan = '';
      if (userSubsSnap) {
        let latestMs = -1;
        userSubsSnap.forEach((d) => {
          if (d.id !== sub.id && d.data().status === 'Active') {
            const ms = tsToMs(d.data().updatedAt) || tsToMs(d.data().createdAt);
            if (ms >= latestMs) {
              latestMs = ms;
              otherPlan = String(d.data().planName || 'Premium');
            }
          }
        });
      }
      if (otherPlan) {
        batch.update(userRef, {
          isPremium: true,
          premiumPlan: otherPlan,
          premiumBenefits: [...PREMIUM_BENEFITS],
          updatedAt: now,
        });
      } else {
        batch.update(userRef, {
          isPremium: false,
          premiumPlan: '',
          premiumBenefits: [],
          updatedAt: now,
        });
      }
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `subscriptions/${sub.id}`);
  }
  const body =
    status === 'Active'
      ? `Your ${sub.planName} (${sub.referenceCode}) is now active. Your Gold Premium badge, priority review, receipts, and Premium internships are unlocked!`
      : `Your ${sub.planName} (${sub.referenceCode}) status was updated to ${status}.`;
  await sendNotificationBestEffort(
    sub.userId,
    me.uid,
    `Subscription ${status}: ${sub.planName}`,
    body,
    'subscription',
    sub.id
  );
  return status === 'Active'
    ? 'Subscription activated, payment marked Completed, and Premium benefits unlocked!'
    : `Subscription marked as ${status}.`;
}

export function buildReceiptText(
  sub: SubscriptionItem,
  profile: UserProfile,
  payment?: PaymentRecord | null
): string {
  const payId = payment?.paymentId || paymentIdFromRef(sub.referenceCode);
  const receiptNo = payment?.receiptNumber || receiptNoFromRef(sub.referenceCode);
  const provider = payment?.provider || sub.paymentMethodSummary.split('•')[0].trim();
  const payStatus = payment?.status || (sub.status === 'Active' ? 'Completed' : sub.status);
  const lines = [
    '================================================',
    '    HUB | Connect, Learn, Grow — Payment Receipt',
    '================================================',
    `Receipt Number : ${receiptNo}`,
    `Payment ID     : ${payId}`,
    `Reference Code : ${sub.referenceCode}`,
    `Subscription   : ${sub.status}`,
    `Payment Status : ${payStatus}`,
    `Billing Mode   : ${sub.billingMode === 'stripe' ? 'Stripe Checkout' : 'Sandbox (No Real Charge)'}`,
    `Date           : ${payment?.createdAt || sub.createdAt || new Date().toISOString()}`,
    '------------------------------------------------',
    `Member Name    : ${sub.userName || profile.fullName}`,
    `Member Email   : ${sub.userEmail || profile.email}`,
    '------------------------------------------------',
    `Plan           : ${sub.planName} (${sub.interval})`,
    `Amount         : ${sub.currency} ${sub.amountPkr.toLocaleString()}`,
    `Provider       : ${provider}`,
    `Payment Method : ${payment?.paymentMethodSummary || sub.paymentMethodSummary}`,
  ];
  if (sub.status === 'Active') {
    lines.push('------------------------------------------------');
    lines.push('Included Premium Profile Benefits:');
    for (const benefit of PREMIUM_BENEFITS) {
      lines.push(`  - ${benefit}`);
    }
    lines.push('  - Access to exclusive Premium internships');
  }
  lines.push('================================================');
  lines.push('Note: Full card numbers, MPIN, PIN, and CVV are never stored by HUB.');
  return lines.join('\r\n');
}
