import type { User } from 'firebase/auth';
import { auth } from './firebase';
import { formatFriendlyError } from './firestoreErrors';
import {
  ALL_ROLES,
  CARD_PAYMENT_TYPES,
  CV_ALLOWED_MIMES,
  CV_MAX_BYTES,
  PAYMENT_METHOD_TYPES,
  PREMIUM_BENEFITS,
  PUBLISHER_EMAIL,
  SUBSCRIPTION_STATUSES,
  adminUpdateSubscriptionStatus,
  adminUpdateUser,
  applyToInternship,
  buildActivityCsv,
  buildReceiptText,
  canUserPublish,
  cancelMySubscription,
  checkAreMoreProjectsSeeded,
  connectToProject,
  createProject,
  createSubscriptionCheckout,
  deleteAccommodation,
  deleteCommunity,
  deleteInternship,
  deleteMyAccount,
  deletePaymentMethod,
  deletePendingSubscription,
  deleteProject,
  downloadApplicationCv,
  emptyRelations,
  ensureUserProfile,
  fetchAdminDatabaseRecords,
  fetchBillingPlans,
  fetchDashboardData,
  fetchEmailLogs,
  fetchMyPayments,
  fetchMySubscriptions,
  fetchPaymentMethods,
  fetchProjectContactEmail,
  fetchUserRelations,
  formatPaymentMethodSummary,
  listAccommodations,
  listAllPaymentsAdmin,
  listAllSubscriptionsAdmin,
  listAllUsersAdmin,
  listCommunities,
  listInternships,
  listProjects,
  loginWithApple,
  loginWithEmail,
  loginWithGoogle,
  logoutUser,
  markAllNotificationsRead,
  paymentIdFromRef,
  refreshAuthVerification,
  registerWithEmail,
  resendVerificationEmail,
  saveAccommodation,
  saveCommunity,
  saveInternship,
  savePaymentMethod,
  seedMoreSharedProjects,
  seedPremiumInternships,
  seedStarterCatalog,
  sendAccommodationInquiry,
  setDefaultPaymentMethod,
  subscribeAuth,
  toggleBookmark,
  toggleCommunityJoin,
  updateApplicationStatus,
  updateCollaborationStatus,
  updateInquiryStatus,
  updateMyProfile,
  updateProject,
} from './hub-api';
import type {
  AccommodationItem,
  AdminDatabaseSnapshot,
  BillingPlan,
  CommunityItem,
  CvUploadInput,
  EmailLogRecord,
  InternshipItem,
  PaymentMethodItem,
  PaymentRecord,
  ProjectItem,
  SubscriptionItem,
  SubscriptionStatus,
  UserProfile,
  UserRelationState,
  UserRole,
} from './hub-api';
import {
  ACCOMMODATION_RENT_RANGES,
  PAKISTAN_CITIES,
  formatAroundPkrRent,
  getAreasForCity,
} from './pakistan-locations';

declare global {
  interface Window {
    filterCommunities: () => void;
    filterInternships: () => void;
    filterAccommodation: () => void;
    displayCommunities: (list: CommunityItem[]) => void;
    displayInternships: (list: InternshipItem[]) => void;
    displayAccommodation: (list: AccommodationItem[]) => void;
    displayProjects: () => void;
    openModal?: (id: string) => void;
  }
}

let currentUser: UserProfile | null = null;
let relations: UserRelationState = emptyRelations();
let selectedAccCity = '';
let selectedAccArea = '';
let drawerActiveCity = '';
let drawerSearchQuery = '';
let adminRecordsSection: 'all' | 'internships' | 'communities' | 'fyp' | 'accommodations' = 'all';
const originalHeaderNodes: Node[] = [];
const timers: Record<string, ReturnType<typeof setTimeout>> = {};
let authInitialized = false;
let pendingSignupMeta: { name?: string; role?: string } | null = null;
let authSyncChain: Promise<void> = Promise.resolve();
let lastAuthError: unknown = null;
let lastCheckoutNotice = '';
let lastStripeCheckoutUrl = '';
let selectedPaymentMethodId = '';
let autoProjectSeedAttempted = false;
let authActionInFlight = false;
let lastVerifyModalMessage = '';
let lastVerifyModalIsError = false;
let selectedPreviewPaymentType = '';

async function applyAuthState(user: User | null): Promise<void> {
  lastAuthError = null;
  if (user) {
    if (
      authInitialized &&
      currentUser &&
      currentUser.uid === user.uid &&
      currentUser.emailVerified === Boolean(user.emailVerified)
    ) {
      return;
    }
    try {
      const meta = pendingSignupMeta;
      currentUser = await ensureUserProfile(user, meta?.name, meta?.role);
      if (currentUser.emailVerified) {
        pendingSignupMeta = null;
        relations = await fetchUserRelations(currentUser.uid);
        relations.isPremium = Boolean(currentUser.isPremium);
        relations.activePlanName = currentUser.isPremium
          ? currentUser.premiumPlan || relations.activePlanName || 'Premium'
          : '';
      } else {
        relations = emptyRelations();
      }
    } catch (err) {
      lastAuthError = err;
      currentUser = null;
      relations = emptyRelations();
    }
  } else {
    pendingSignupMeta = null;
    if (authInitialized && currentUser === null) {
      return;
    }
    currentUser = null;
    relations = emptyRelations();
    lastCheckoutNotice = '';
    lastStripeCheckoutUrl = '';
    selectedPaymentMethodId = '';
    closeHubModal('hbDashboardModal');
    closeHubModal('hbVerifyModal');
  }
  authInitialized = true;
  renderHeaderAuth();
  updatePublisherToolbars();
  prefillFypEmail();
  if (currentUser && !currentUser.emailVerified) {
    if (!authActionInFlight) {
      openVerifyEmailModal(
        currentUser.email,
        lastVerifyModalMessage || `A verification link has been sent to ${currentUser.email}. Open your email to verify, then click "I have verified".`,
        lastVerifyModalIsError
      );
    }
  } else if (currentUser && currentUser.emailVerified) {
    lastVerifyModalMessage = '';
    lastVerifyModalIsError = false;
    closeHubModal('hbVerifyModal');
    closeHubModal('loginModal');
    closeHubModal('signupModal');
  }
  if (currentUser?.role === 'Admin' && currentUser.emailVerified && !autoProjectSeedAttempted) {
    autoProjectSeedAttempted = true;
    try {
      const alreadySeeded = await checkAreMoreProjectsSeeded();
      if (!alreadySeeded) {
        const msg = await seedMoreSharedProjects(currentUser);
        showToast(msg);
      }
    } catch {
      // Non-blocking: Admin can also trigger manually from Dashboard -> Overview
    }
  }
  await loadAllSections();
}

function enqueueAuthSync(user: User | null): Promise<void> {
  authSyncChain = authSyncChain.then(() => applyAuthState(user));
  return authSyncChain;
}

function safeUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const u = new URL(raw.trim(), window.location.origin);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

type Child = Node | string | number | null | undefined | false;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, unknown>,
  children?: Child | Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === 'className') node.className = String(val);
      else if (key === 'text') node.textContent = String(val);
      else if (key === 'value') (node as HTMLInputElement).value = String(val);
      else if (key === 'selected') (node as HTMLOptionElement).selected = Boolean(val);
      else if (key === 'checked') (node as HTMLInputElement).checked = Boolean(val);
      else if (key === 'disabled') (node as HTMLButtonElement).disabled = Boolean(val);
      else if (key === 'required') (node as HTMLInputElement).required = Boolean(val);
      else if (key === 'style' && typeof val === 'object') {
        Object.assign(node.style, val);
      } else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val as EventListener);
      } else if (key === 'href' || key === 'src') {
        const checked = safeUrl(val);
        if (checked) node.setAttribute(key, checked);
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  if (children !== undefined && children !== null) {
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === undefined || child === null || child === false) continue;
      node.appendChild(
        typeof child === 'string' || typeof child === 'number'
          ? document.createTextNode(String(child))
          : child
      );
    }
  }
  return node;
}

function clearNode(node: Element | null): void {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

function debounce(key: string, fn: () => void, delay = 200): void {
  if (timers[key]) clearTimeout(timers[key]);
  timers[key] = setTimeout(fn, delay);
}

function showToast(text: string, isError = false): void {
  const host = document.getElementById('hbToast');
  if (!host) return;
  host.textContent = text;
  host.className = `hb-toast hb-toast-show ${isError ? 'hb-toast-err' : 'hb-toast-ok'}`;
  if (timers.toast) clearTimeout(timers.toast);
  timers.toast = setTimeout(() => {
    host.className = 'hb-toast';
  }, 4000);
}

function setFormMessage(elementId: string, text: string, isError = false): void {
  const box = document.getElementById(elementId);
  if (!box) return;
  if (!text) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = text;
  box.style.display = 'block';
  box.style.background = isError ? '#fee2e2' : '#d1fae5';
  box.style.color = isError ? '#991b1b' : '#065f46';
  box.style.border = isError ? '1px solid #fecaca' : '1px solid #a7f3d0';
}

function openHubModal(id: string): void {
  const m = document.getElementById(id);
  if (m) m.style.display = 'flex';
}

function closeHubModal(id: string): void {
  const m = document.getElementById(id);
  if (m) m.style.display = 'none';
}

function promptLogin(reason?: string): void {
  if (currentUser && currentUser.emailVerified) {
    goToHubHome();
    return;
  }
  if (currentUser && !currentUser.emailVerified) {
    openVerifyEmailModal(currentUser.email, lastVerifyModalMessage || undefined, lastVerifyModalIsError);
    return;
  }
  setFormMessage('loginMessage', reason || 'Please sign in to continue.', true);
  openHubModal('loginModal');
}

function statusClass(status: string): string {
  const s = status.toLowerCase();
  if (s === 'open' || s === 'accepted' || s === 'replied' || s === 'active' || s === 'completed' || s === 'confirmed') {
    return 'hb-status hb-status-accepted';
  }
  if (s === 'rejected' || s === 'declined' || s === 'closed' || s === 'cancelled' || s === 'failed' || s === 'refunded') {
    return 'hb-status hb-status-rejected';
  }
  return 'hb-status hb-status-pending';
}

function formatDate(raw: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function getInputVal(id: string): string {
  const node = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  return node ? node.value : '';
}


/* =========================================================================
   STYLES & SHELL
   ========================================================================= */

function injectStyles(): void {
  if (document.getElementById('hub-bridge-style')) return;
  const css = [
    '.hb-toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;}',
    '.hb-toolbar-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}',
    '.hb-sort{padding:9px 12px;border:1px solid #cbd5e1;border-radius:5px;background:#fff;color:#172b4d;font-size:14px;}',
    '.hb-btn-sm{padding:7px 12px;font-size:13px;}',
    '.hb-btn-ghost{background:#f1f5f9;color:#0b2545;border:1px solid #cbd5e1;}',
    '.hb-btn-ghost:hover{background:#e2e8f0;}',
    '.hb-btn-danger{background:#fee2e2;color:#991b1b;border:1px solid #fecaca;}',
    '.hb-btn-danger:hover{background:#fecaca;}',
    '.hb-btn-google{width:100%;background:#ffffff;color:#1f2937;border:1px solid #dadce0;margin-bottom:10px;display:flex;align-items:center;justify-content:center;gap:10px;font-weight:600;}',
    '.hb-btn-google:hover{background:#f8fafc;border-color:#cbd5e1;}',
    '.hb-btn-apple{width:100%;background:#000000;color:#ffffff;border:1px solid #000000;margin-bottom:12px;display:flex;align-items:center;justify-content:center;gap:10px;font-weight:600;}',
    '.hb-btn-apple:hover{background:#1f2937;}',
    '.hb-auth-icon{width:18px;height:18px;flex:0 0 18px;display:block;}',
    '.hb-btn-premium{background:linear-gradient(135deg,#f59e0b,#d97706);color:#0b2545;border:1px solid #f59e0b;font-weight:bold;}',
    '.hb-btn-premium:hover{filter:brightness(1.06);}',
    '.hb-premium-tag{background:rgba(245,158,11,0.22);color:#fde68a;border:1px solid rgba(245,158,11,0.55);padding:2px 7px;border-radius:4px;font-size:11px;font-weight:bold;}',
    '.hb-divider{text-align:center;color:#64748b;font-size:12px;margin:10px 0 14px;position:relative;}',
    '.hb-divider::before,.hb-divider::after{content:"";position:absolute;top:50%;width:40%;height:1px;background:#dce4ec;}',
    '.hb-divider::before{left:0;}.hb-divider::after{right:0;}',
    '.hb-card-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px;}',
    '.hb-card-actions .btn{margin-top:0;}',
    '.hb-meta{font-size:13px;color:#475569;margin-bottom:8px;}',
    '.hb-status{display:inline-block;font-size:12px;font-weight:bold;padding:3px 8px;border-radius:4px;background:#e2e8f0;color:#1e293b;margin-bottom:8px;}',
    '.hb-status-accepted{background:#d1fae5;color:#065f46;}',
    '.hb-status-pending{background:#fef3c7;color:#92400e;}',
    '.hb-status-rejected{background:#fee2e2;color:#991b1b;}',
    '.hb-user-label{color:#e2e8f0;font-size:13px;display:inline-flex;align-items:center;gap:6px;margin-right:4px;white-space:nowrap;}',
    '.hb-role-tag{background:rgba(20,184,166,0.18);color:#5eead4;border:1px solid rgba(20,184,166,0.4);padding:2px 7px;border-radius:4px;font-size:11px;font-weight:bold;}',
    '.hb-badge{background:#f59e0b;color:#0b2545;font-size:11px;font-weight:bold;padding:1px 6px;border-radius:10px;margin-left:5px;}',
    '.hb-modal-wide{max-width:920px;}',
    '.hb-tabs{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #dce4ec;padding-bottom:10px;margin-bottom:18px;}',
    '.hb-tab{padding:8px 13px;border:1px solid #cbd5e1;background:#f8fafc;color:#0b2545;border-radius:5px;font-size:13px;font-weight:bold;}',
    '.hb-tab-active{background:#0b2545;color:#14b8a6;border-color:#0b2545;}',
    '.hb-stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin-bottom:18px;}',
    '.hb-stat{background:#f8fafc;border:1px solid #dce4ec;border-radius:6px;padding:12px;text-align:center;}',
    '.hb-stat strong{display:block;font-size:22px;color:#0b2545;}',
    '.hb-stat span{font-size:12px;color:#64748b;}',
    '.hb-list-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:12px;border:1px solid #e2e8f0;border-radius:6px;margin-bottom:10px;background:#fff;}',
    '.hb-list-row-unread{background:#f0fdfa;border-color:#99f6e4;}',
    '.hb-list-title{font-weight:bold;color:#0b2545;margin-bottom:3px;}',
    '.hb-list-sub{font-size:13px;color:#52627a;}',
    '.hb-subhead{font-size:16px;color:#0b2545;margin:16px 0 8px;border-bottom:1px solid #e2e8f0;padding-bottom:4px;}',
    '.hb-banner-warn{background:#fef3c7;color:#92400e;border:1px solid #fde68a;border-radius:6px;padding:12px 14px;margin-bottom:14px;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;}',
    '.hb-toast{position:fixed;bottom:20px;right:20px;z-index:2000;max-width:380px;padding:12px 16px;border-radius:6px;font-size:14px;font-weight:bold;box-shadow:0 8px 24px rgba(11,37,69,0.2);opacity:0;pointer-events:none;transform:translateY(10px);transition:opacity .2s,transform .2s;}',
    '.hb-toast-show{opacity:1;pointer-events:auto;transform:translateY(0);}',
    '.hb-toast-ok{background:#0b2545;color:#5eead4;border:1px solid #14b8a6;}',
    '.hb-toast-err{background:#991b1b;color:#fff;}',
    '#hbVerifyModal{z-index:1800;}',
    '#hbVerifyModal .modal-content{max-width:440px;border-top:4px solid #14b8a6;border-radius:10px;padding:28px 28px 24px;box-shadow:0 20px 50px rgba(11,37,69,0.25);}',
    '#hbVerifyModal h2{color:#0b2545;font-size:22px;font-weight:700;margin:0 0 12px;}',
    '.hb-verify-lead{color:#475569;font-size:14px;line-height:1.6;margin:0 0 16px;}',
    '.hb-verify-email{color:#0d9488;font-weight:700;word-break:break-word;}',
    '.hb-verify-box{border-radius:8px;padding:14px 16px;margin:0 0 18px;font-size:14px;line-height:1.55;display:block;}',
    '.hb-verify-box-ok{background:#ecfdf5;border:1px solid #86efac;color:#065f46;}',
    '.hb-verify-box-err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;}',
    '.hb-verify-btn-primary{width:100%;background:#14b8a6;color:#0b2545;border:none;border-radius:6px;padding:12px 16px;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;}',
    '.hb-verify-btn-primary:hover{background:#0d9488;color:#ffffff;}',
    '.hb-verify-btn-primary:disabled{opacity:0.65;cursor:not-allowed;}',
    '.hb-verify-btn-secondary{width:100%;background:#ffffff;color:#0b2545;border:1px solid #cbd5e1;border-radius:6px;padding:11px 16px;font-size:14px;font-weight:600;margin-top:10px;cursor:pointer;font-family:inherit;}',
    '.hb-verify-btn-secondary:hover{background:#f8fafc;border-color:#94a3b8;}',
    '.hb-verify-btn-secondary:disabled{opacity:0.65;cursor:not-allowed;}',
    '.hb-verify-link-out{display:block;margin:14px auto 0;background:none;border:none;color:#0d9488;text-decoration:underline;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;}',
    '.hb-verify-link-out:hover{color:#0f766e;}',
    '.hb-link-btn{background:none;border:none;color:#0d9488;font-weight:bold;font-size:13px;padding:0;text-decoration:underline;cursor:pointer;}',
    '.hb-footer-link{display:inline-block;margin:10px 8px 0;color:#14b8a6;font-size:13px;text-decoration:underline;background:none;border:none;cursor:pointer;}',
    '.hb-table{width:100%;border-collapse:collapse;font-size:13px;}',
    '.hb-table th,.hb-table td{padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top;}',
    '.hb-table th{background:#f1f5f9;color:#0b2545;white-space:nowrap;}',
    '.hb-table-wrap{overflow-x:auto;margin-bottom:14px;}',
    '.hb-search-3{grid-template-columns:2fr 1fr 1fr;}',
    '.search-row.hb-search-4{grid-template-columns:1.5fr 1.35fr 1fr auto;align-items:stretch;}',
    '.hb-loc-wrap{position:relative;display:flex;align-items:stretch;min-width:0;}',
    '.hb-loc-btn{width:100%;padding:11px 32px 11px 12px;border:1px solid #cbd5e1;border-radius:5px;background:#fff;color:#172b4d;font-size:14px;text-align:left;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;font-family:inherit;}',
    '.hb-loc-btn:hover,.hb-loc-btn:focus{border-color:#14b8a6;outline:none;}',
    '.hb-loc-btn-active{background:#f0fdfa;border-color:#0d9488;color:#0b2545;font-weight:bold;}',
    '.hb-loc-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.hb-loc-caret{color:#64748b;font-size:12px;flex-shrink:0;}',
    '.hb-loc-clear{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:22px;height:22px;border-radius:50%;border:none;background:#e2e8f0;color:#0b2545;font-size:14px;line-height:1;cursor:pointer;display:none;align-items:center;justify-content:center;padding:0;}',
    '.hb-loc-clear:hover{background:#cbd5e1;}',
    '.hb-drawer-backdrop{position:fixed;inset:0;background:rgba(11,37,69,0.45);z-index:1600;opacity:0;pointer-events:none;transition:opacity .22s ease;}',
    '.hb-drawer-backdrop-open{opacity:1;pointer-events:auto;}',
    '.hb-drawer{position:fixed;top:0;right:0;bottom:0;width:min(620px,96vw);background:#fff;z-index:1601;display:flex;flex-direction:column;box-shadow:-12px 0 32px rgba(11,37,69,0.22);transform:translateX(100%);transition:transform .24s ease;}',
    '.hb-drawer-open{transform:translateX(0);}',
    '.hb-drawer-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:16px 18px;background:#0b2545;color:#fff;border-bottom:3px solid #14b8a6;}',
    '.hb-drawer-head h3{margin:0;font-size:18px;color:#fff;}',
    '.hb-drawer-head p{margin:2px 0 0;font-size:12.5px;color:#cbd5e1;}',
    '.hb-drawer-close{background:rgba(255,255,255,0.12);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:5px;width:32px;height:32px;font-size:20px;line-height:1;cursor:pointer;flex:0 0 32px;}',
    '.hb-drawer-close:hover{background:rgba(255,255,255,0.22);}',
    '.hb-drawer-search{padding:12px 16px;border-bottom:1px solid #e2e8f0;background:#f8fafc;display:flex;gap:8px;align-items:center;}',
    '.hb-drawer-search input{flex:1;padding:10px 12px;border:1px solid #cbd5e1;border-radius:5px;font-size:14px;background:#fff;color:#172b4d;font-family:inherit;}',
    '.hb-drawer-search input:focus{outline:2px solid #14b8a6;border-color:#14b8a6;}',
    '.hb-drawer-cols{display:grid;grid-template-columns:1fr 1.15fr;flex:1;min-height:0;}',
    '.hb-drawer-col{overflow-y:auto;padding:10px;border-right:1px solid #e2e8f0;}',
    '.hb-drawer-col:last-child{border-right:none;background:#fafcfe;}',
    '.hb-drawer-col-title{font-size:11px;font-weight:bold;text-transform:uppercase;letter-spacing:0.4px;color:#64748b;padding:4px 8px 8px;border-bottom:1px solid #e2e8f0;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;}',
    '.hb-drawer-item{width:100%;text-align:left;background:transparent;border:1px solid transparent;border-radius:5px;padding:9px 10px;margin-bottom:4px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13.5px;color:#172b4d;font-family:inherit;}',
    '.hb-drawer-item:hover{background:#f0fdfa;border-color:#99f6e4;}',
    '.hb-drawer-item-active{background:#0b2545;color:#fff;border-color:#0b2545;font-weight:bold;}',
    '.hb-drawer-item-active:hover{background:#12355e;border-color:#12355e;}',
    '.hb-drawer-prov{font-size:10.5px;font-weight:bold;padding:2px 6px;border-radius:3px;background:#e2e8f0;color:#475569;flex-shrink:0;}',
    '.hb-drawer-item-active .hb-drawer-prov{background:rgba(20,184,166,0.25);color:#99f6e4;}',
    '.hb-drawer-back{display:none;background:#e2e8f0;color:#0b2545;border:none;border-radius:4px;padding:5px 10px;font-size:12px;font-weight:bold;cursor:pointer;margin-bottom:8px;}',
    '.hb-drawer-empty{font-size:13px;color:#64748b;padding:18px 10px;text-align:center;}',
    '.hb-cv-box{background:#f8fafc;border:1px solid #dce4ec;border-radius:6px;padding:12px;margin:10px 0 14px;}',
    '.hb-cv-box-title{font-size:13px;font-weight:bold;color:#0b2545;margin-bottom:4px;}',
    '.hb-cv-hint{font-size:12px;color:#64748b;margin-bottom:10px;line-height:1.4;}',
    '.hb-cv-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px;}',
    '.hb-cv-badge{display:inline-block;background:#e0f2fe;color:#075985;border:1px solid #bae6fd;font-size:11.5px;font-weight:bold;padding:2px 7px;border-radius:4px;}',
    '.hb-cv-summary{font-size:12.5px;color:#334155;background:#f8fafc;border-left:3px solid #14b8a6;padding:6px 9px;margin-top:6px;border-radius:0 4px 4px 0;white-space:pre-wrap;word-break:break-word;}',
    '.hb-file-row{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px;padding:7px 10px;background:#f0fdfa;border:1px solid #99f6e4;border-radius:4px;font-size:12.5px;color:#0f766e;}',
    '.hb-subtabs{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 14px;}',
    '.hb-subtab{padding:6px 11px;border:1px solid #cbd5e1;background:#fff;color:#0b2545;border-radius:4px;font-size:12.5px;font-weight:bold;cursor:pointer;}',
    '.hb-subtab-active{background:#0d9488;color:#fff;border-color:#0d9488;}',
    '.hb-rent-tag{font-size:13.5px;font-weight:bold;color:#0f766e;margin-bottom:6px;}',
    '.hb-banner-info{background:#f0fdfa;color:#115e59;border:1px solid #99f6e4;border-radius:6px;padding:11px 14px;margin-bottom:14px;font-size:13px;line-height:1.45;}',
    '.hb-banner-premium{background:linear-gradient(135deg,#0b2545,#12355e);color:#fff;border:1px solid #f59e0b;border-radius:8px;padding:16px 18px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;}',
    '.hb-plan-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin-bottom:18px;}',
    '.hb-plan-card{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;}',
    '.hb-plan-card-featured{border:2px solid #0d9488;background:#f8fffe;}',
    '.hb-plan-price{font-size:26px;font-weight:bold;color:#0b2545;margin:6px 0;}',
    '.hb-plan-price span{font-size:13px;font-weight:normal;color:#64748b;}',
    '.hb-plan-list{margin:8px 0 0 18px;padding:0;font-size:13px;color:#334155;line-height:1.6;}',
    '.hb-pm-badge{display:inline-block;background:#e0f2fe;color:#075985;font-size:11px;font-weight:bold;padding:2px 7px;border-radius:4px;margin-left:6px;}',
    '.hb-form-row-2{display:grid;grid-template-columns:1fr 1fr;gap:12px;}',
    '.hb-check-row{display:flex;align-items:center;gap:8px;margin:10px 0 14px;font-size:13px;color:#0b2545;}',
    '.hb-card-premium{border:1px solid #f59e0b;}',
    '.hb-profile-premium{background:linear-gradient(135deg,#fffbeb,#fef3c7);border:1px solid #f59e0b;border-radius:8px;padding:16px 18px;margin-bottom:16px;}',
    '.hb-priority-tag{display:inline-block;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:bold;margin-left:6px;}',
    '@media(max-width:780px){.search-row.hb-search-4{grid-template-columns:1fr;}}',
    '@media(max-width:650px){.hb-user-label{display:none;}.hb-search-3,.hb-form-row-2{grid-template-columns:1fr;}.hb-toast{left:14px;right:14px;bottom:14px;}.hb-drawer-cols{grid-template-columns:1fr;}.hb-drawer-col-areas{display:none;}.hb-drawer-sub-open .hb-drawer-col-cities{display:none;}.hb-drawer-sub-open .hb-drawer-col-areas{display:block;}.hb-drawer-sub-open .hb-drawer-back{display:inline-block;}}',
  ].join('\n');
  document.head.appendChild(el('style', { id: 'hub-bridge-style', text: css }));
}

function createDynamicModals(): void {
  if (!document.getElementById('hbToast')) {
    document.body.appendChild(el('div', { id: 'hbToast', className: 'hb-toast', role: 'status', 'aria-live': 'polite' }));
  }

  const makeModal = (id: string, wide: boolean) => {
    if (document.getElementById(id)) return;
    document.body.appendChild(
      el(
        'div',
        { id, className: 'modal' },
        el('div', { className: wide ? 'modal-content hb-modal-wide' : 'modal-content' }, [
          el('button', {
            className: 'close-modal',
            type: 'button',
            'aria-label': 'Close',
            text: '\u00D7',
            onClick: () => closeHubModal(id),
          }),
          el('div', { id: `${id}Body` }),
        ])
      )
    );
  };

  makeModal('hbFormModal', false);
  makeModal('hbConfirmModal', false);
  makeModal('hbVerifyModal', false);
  const verifyClose = document.querySelector('#hbVerifyModal .close-modal') as HTMLElement | null;
  if (verifyClose) verifyClose.id = 'hbVerifyCloseBtn';
  makeModal('hbMemberPaymentsModal', true);
  makeModal('hbDashboardModal', true);
  createLocationDrawer();
}

/* =========================================================================
   AUTH UI & INTERCEPTORS
   ========================================================================= */

function renderHeaderAuth(): void {
  const box = document.querySelector('.header-buttons');
  if (!box) return;
  if (originalHeaderNodes.length === 0) {
    for (const n of Array.from(box.childNodes)) {
      originalHeaderNodes.push(n.cloneNode(true));
    }
  }
  clearNode(box);
  if (!currentUser) {
    for (const n of originalHeaderNodes) box.appendChild(n.cloneNode(true));
    return;
  }

  const firstName = currentUser.fullName.split(' ')[0] || currentUser.fullName;
  const labelChildren: Child[] = [
    `${firstName} `,
    el('span', { className: 'hb-role-tag', text: currentUser.role }),
  ];
  if (relations.isPremium) {
    labelChildren.push(el('span', { className: 'hb-premium-tag', text: '\u2605 Premium' }));
  }
  box.appendChild(el('span', { className: 'hb-user-label' }, labelChildren));
  box.appendChild(
    el('button', {
      className: 'btn hb-btn-premium hb-btn-sm',
      type: 'button',
      text: relations.isPremium ? '\u2605 Billing' : 'Premium',
      onClick: () => void openDashboard('billing'),
    })
  );
  const dashChildren: Child[] = ['Dashboard'];
  if (relations.unreadNotifications > 0) {
    dashChildren.push(el('span', { className: 'hb-badge', text: String(relations.unreadNotifications) }));
  }
  box.appendChild(
    el(
      'button',
      {
        className: 'btn btn-primary hb-btn-sm',
        type: 'button',
        onClick: () => void openDashboard('overview'),
      },
      dashChildren
    )
  );
  box.appendChild(
    el('button', {
      className: 'btn btn-outline hb-btn-sm',
      type: 'button',
      text: 'Logout',
      onClick: () => void handleLogout(),
    })
  );
}

function makeGoogleIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'hb-auth-icon');
  const paths: Array<[string, string]> = [
    ['#4285F4', 'M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z'],
    ['#34A853', 'M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z'],
    ['#FBBC05', 'M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z'],
    ['#EA4335', 'M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z'],
  ];
  for (const [fill, d] of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('fill', fill);
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

function makeAppleIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'hb-auth-icon');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('fill', '#ffffff');
  p.setAttribute(
    'd',
    'M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z'
  );
  svg.appendChild(p);
  return svg;
}

function enhanceAuthModals(): void {
  const loginForm = document.getElementById('loginForm');
  if (loginForm && !document.getElementById('hbGoogleLoginBtn')) {
    const gBtn = el(
      'button',
      {
        id: 'hbGoogleLoginBtn',
        type: 'button',
        className: 'btn hb-btn-google',
        onClick: () => void handleGoogleAuth('loginMessage', 'loginModal'),
      },
      [makeGoogleIcon(), el('span', { text: 'Continue with Google' })]
    );
    const aBtn = el(
      'button',
      {
        id: 'hbAppleLoginBtn',
        type: 'button',
        className: 'btn hb-btn-apple',
        onClick: () => void handleAppleAuth('loginMessage', 'loginModal'),
      },
      [makeAppleIcon(), el('span', { text: 'Continue with Apple' })]
    );
    loginForm.parentNode?.insertBefore(gBtn, loginForm);
    loginForm.parentNode?.insertBefore(aBtn, loginForm);
    loginForm.parentNode?.insertBefore(el('div', { className: 'hb-divider', text: 'or continue with email' }), loginForm);
    const notes = loginForm.parentNode?.querySelectorAll('p');
    const last = notes && notes[notes.length - 1];
    if (last && last.textContent?.includes('Demonstration only')) {
      last.textContent = 'Secured with Firebase Authentication (Google, Apple & Email).';
    }
  }

  const signupForm = document.getElementById('signupForm');
  if (signupForm && !document.getElementById('hbGoogleSignupBtn')) {
    const gBtn = el(
      'button',
      {
        id: 'hbGoogleSignupBtn',
        type: 'button',
        className: 'btn hb-btn-google',
        onClick: () => void handleGoogleAuth('signupMessage', 'signupModal', getInputVal('signupRole')),
      },
      [makeGoogleIcon(), el('span', { text: 'Sign up with Google' })]
    );
    const aBtn = el(
      'button',
      {
        id: 'hbAppleSignupBtn',
        type: 'button',
        className: 'btn hb-btn-apple',
        onClick: () => void handleAppleAuth('signupMessage', 'signupModal', getInputVal('signupRole')),
      },
      [makeAppleIcon(), el('span', { text: 'Sign up with Apple' })]
    );
    signupForm.parentNode?.insertBefore(gBtn, signupForm);
    signupForm.parentNode?.insertBefore(aBtn, signupForm);
    signupForm.parentNode?.insertBefore(el('div', { className: 'hb-divider', text: 'or sign up with email' }), signupForm);
    const notes = signupForm.parentNode?.querySelectorAll('p');
    const last = notes && notes[notes.length - 1];
    if (last && last.textContent?.includes('Demonstration only')) {
      last.textContent = 'Choose Student, Entrepreneur, Professional, or Organization. Admin access is reserved for authorized administrators.';
    }
  }
}

async function handleGoogleAuth(msgId: string, modalId: string, preferredRole?: string): Promise<void> {
  setFormMessage(msgId, '');
  pendingSignupMeta = preferredRole ? { role: preferredRole } : null;
  authActionInFlight = true;
  try {
    const result = await loginWithGoogle();
    await enqueueAuthSync(result.user);
    if (lastAuthError || !currentUser) throw lastAuthError || new Error('Unable to load your profile.');
    closeHubModal(modalId);
    if (!currentUser.emailVerified) {
      const msg = result.verificationEmailSent
        ? `A verification link has been sent to ${currentUser.email}. Open your email to verify, then click "I have verified".`
        : result.verificationEmailError || 'Please click "Resend Verification Link" to receive your verification email.';
      openVerifyEmailModal(currentUser.email, msg, !result.verificationEmailSent);
    } else {
      showToast(`Welcome, ${currentUser.fullName}!`);
    }
  } catch (err) {
    pendingSignupMeta = null;
    setFormMessage(msgId, formatFriendlyError(err, 'google'), true);
  } finally {
    authActionInFlight = false;
  }
}

async function handleAppleAuth(msgId: string, modalId: string, preferredRole?: string): Promise<void> {
  setFormMessage(msgId, '');
  pendingSignupMeta = preferredRole ? { role: preferredRole } : null;
  authActionInFlight = true;
  try {
    const result = await loginWithApple();
    await enqueueAuthSync(result.user);
    if (lastAuthError || !currentUser) throw lastAuthError || new Error('Unable to load your profile.');
    closeHubModal(modalId);
    if (!currentUser.emailVerified) {
      const msg = result.verificationEmailSent
        ? `A verification link has been sent to ${currentUser.email}. Open your email to verify, then click "I have verified".`
        : result.verificationEmailError || 'Please click "Resend Verification Link" to receive your verification email.';
      openVerifyEmailModal(currentUser.email, msg, !result.verificationEmailSent);
    } else {
      showToast(`Welcome, ${currentUser.fullName}!`);
    }
  } catch (err) {
    pendingSignupMeta = null;
    setFormMessage(msgId, formatFriendlyError(err, 'apple'), true);
  } finally {
    authActionInFlight = false;
  }
}

async function handleLogout(): Promise<void> {
  try {
    await logoutUser();
  } catch {
    // ignore
  }
  await enqueueAuthSync(null);
  showToast('You have been logged out.');
}

function prefillFypEmail(): void {
  const input = document.getElementById('projectEmail') as HTMLInputElement | null;
  if (input && currentUser && !input.value.trim()) {
    input.value = currentUser.email;
  }
}

function bindFormInterceptors(): void {
  window.addEventListener(
    'submit',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target || !target.id) return;
      if (target.id === 'loginForm') {
        event.preventDefault();
        event.stopPropagation();
        void handleLoginSubmit();
      } else if (target.id === 'signupForm') {
        event.preventDefault();
        event.stopPropagation();
        void handleSignupSubmit();
      } else if (target.id === 'fypForm') {
        event.preventDefault();
        event.stopPropagation();
        void handleFypSubmit();
      }
    },
    true
  );
}

async function handleLoginSubmit(): Promise<void> {
  setFormMessage('loginMessage', '');
  pendingSignupMeta = null;
  authActionInFlight = true;
  try {
    const result = await loginWithEmail(getInputVal('loginEmail'), getInputVal('loginPassword'));
    await enqueueAuthSync(result.user);
    if (lastAuthError || !currentUser) throw lastAuthError || new Error('Unable to load your profile.');
    (document.getElementById('loginForm') as HTMLFormElement | null)?.reset();
    closeHubModal('loginModal');
    if (!currentUser.emailVerified) {
      const msg = result.verificationEmailSent
        ? `A verification link has been sent to ${currentUser.email}. Open your email to verify, then click "I have verified".`
        : result.verificationEmailError || 'Please click "Resend Verification Link" to receive your verification email.';
      openVerifyEmailModal(currentUser.email, msg, !result.verificationEmailSent);
    } else {
      showToast(`Welcome back, ${currentUser.fullName}!`);
    }
  } catch (err) {
    setFormMessage('loginMessage', formatFriendlyError(err, 'email'), true);
  } finally {
    authActionInFlight = false;
  }
}

async function handleSignupSubmit(): Promise<void> {
  setFormMessage('signupMessage', '');
  const fullName = getInputVal('signupName').trim();
  const role = getInputVal('signupRole') || 'Student';
  pendingSignupMeta = { name: fullName, role };
  authActionInFlight = true;
  try {
    const result = await registerWithEmail(fullName, getInputVal('signupEmail'), getInputVal('signupPassword'), role);
    await enqueueAuthSync(result.user);
    if (lastAuthError || !currentUser) throw lastAuthError || new Error('Unable to initialize your profile.');
    if (currentUser.role !== role && currentUser.role !== 'Admin') {
      currentUser = { ...currentUser, role: role as UserRole, requestedRole: role as UserProfile['requestedRole'] };
      renderHeaderAuth();
    }
    (document.getElementById('signupForm') as HTMLFormElement | null)?.reset();
    closeHubModal('signupModal');
    if (!currentUser.emailVerified) {
      const msg = result.verificationEmailSent
        ? `Account created as ${role}! A verification link has been sent to ${currentUser.email}. Open your email to verify, then click "I have verified".`
        : result.verificationEmailError || `Account created as ${role}! Please click "Resend Verification Link" to receive your verification email.`;
      openVerifyEmailModal(currentUser.email, msg, !result.verificationEmailSent);
    } else {
      showToast(`Welcome to HUB, ${currentUser.fullName}!`);
    }
  } catch (err) {
    pendingSignupMeta = null;
    setFormMessage('signupMessage', formatFriendlyError(err, 'email'), true);
  } finally {
    authActionInFlight = false;
  }
}

function goToHubHome(): void {
  closeHubModal('hbVerifyModal');
  closeHubModal('loginModal');
  closeHubModal('signupModal');
  closeHubModal('hbMemberPaymentsModal');
  const home = document.getElementById('home');
  if (home) home.scrollIntoView({ behavior: 'smooth' });
  else window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setVerifyModalClosable(closable: boolean): void {
  const closeBtn = document.getElementById('hbVerifyCloseBtn');
  if (closeBtn) closeBtn.style.display = closable ? 'block' : 'none';
}

function setVerifyBoxMessage(text: string, isError = false): void {
  const box = document.getElementById('hbVerifyModalMsg');
  if (!box) return;
  if (!text) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.textContent = text;
  box.className = `hb-verify-box ${isError ? 'hb-verify-box-err' : 'hb-verify-box-ok'}`;
  box.style.display = 'block';
}

function openVerifyEmailModal(emailAddress: string, leadMessage?: string, isError = false): void {
  const body = document.getElementById('hbVerifyModalBody');
  clearNode(body);
  if (!body) return;
  const displayEmail = emailAddress || currentUser?.email || 'your registered email';
  const defaultMsg = `A verification link has been sent to ${displayEmail}. Open your email to verify, then click "I have verified".`;
  const initialMsg = leadMessage || defaultMsg;
  lastVerifyModalMessage = initialMsg;
  lastVerifyModalIsError = Boolean(isError);
  setVerifyModalClosable(false);

  const msgSlot = el('div', {
    id: 'hbVerifyModalMsg',
    className: `hb-verify-box ${isError ? 'hb-verify-box-err' : 'hb-verify-box-ok'}`,
    text: initialMsg,
  });

  const completeVerification = async () => {
    const refreshed = await refreshAuthVerification(pendingSignupMeta?.name, pendingSignupMeta?.role);
    if (!refreshed) {
      setVerifyBoxMessage('Please sign in again to continue.', true);
      return false;
    }
    if (!refreshed.emailVerified) {
      setVerifyBoxMessage(
        `Your email (${refreshed.email}) is not verified yet. Please open your email inbox (or spam folder), click the verification link, and then click "I have verified" again.`,
        true
      );
      return false;
    }
    currentUser = refreshed;
    pendingSignupMeta = null;
    lastVerifyModalMessage = '';
    lastVerifyModalIsError = false;
    setVerifyModalClosable(true);
    try {
      relations = await fetchUserRelations(refreshed.uid);
    } catch {
      relations = emptyRelations();
    }
    syncPremiumFromProfile(refreshed);
    renderHeaderAuth();
    updatePublisherToolbars();
    prefillFypEmail();
    goToHubHome();
    showToast(`Email verified! Welcome to HUB, ${refreshed.fullName}!`);
    void loadAllSections();
    return true;
  };

  const verifyBtn = el('button', {
    type: 'button',
    className: 'hb-verify-btn-primary',
    text: 'I have verified',
    onClick: async () => {
      verifyBtn.disabled = true;
      verifyBtn.textContent = 'Checking verification...';
      try {
        await completeVerification();
      } catch (err) {
        setVerifyBoxMessage(formatFriendlyError(err), true);
      } finally {
        verifyBtn.disabled = false;
        verifyBtn.textContent = 'I have verified';
      }
    },
  });

  const resendBtn = el('button', {
    type: 'button',
    className: 'hb-verify-btn-secondary',
    text: 'Resend Verification Link',
    onClick: async () => {
      resendBtn.disabled = true;
      try {
        const res = await resendVerificationEmail();
        if (res === 'already-verified') {
          await completeVerification();
          return;
        }
        lastVerifyModalMessage = `A fresh verification link has been sent to ${displayEmail}. Open your inbox (and spam folder), then click "I have verified".`;
        lastVerifyModalIsError = false;
        setVerifyBoxMessage(lastVerifyModalMessage, false);
      } catch (err) {
        setVerifyBoxMessage(formatFriendlyError(err), true);
      } finally {
        resendBtn.disabled = false;
      }
    },
  });

  const logoutBtn = el('button', {
    type: 'button',
    className: 'hb-verify-link-out',
    text: 'Sign Out / Use Different Email',
    onClick: async () => {
      lastVerifyModalMessage = '';
      lastVerifyModalIsError = false;
      setVerifyModalClosable(true);
      closeHubModal('hbVerifyModal');
      await handleLogout();
    },
  });

  body.appendChild(el('h2', { text: 'Verify Your Email' }));
  body.appendChild(
    el('p', { className: 'hb-verify-lead' }, [
      'We sent a verification link to ',
      el('span', { className: 'hb-verify-email', text: displayEmail }),
      '. Open your inbox (and spam folder), click the link to verify your email, then return here and click ',
      el('strong', { text: '"I have verified"' }),
      ' to continue.',
    ])
  );
  body.appendChild(msgSlot);
  body.appendChild(verifyBtn);
  body.appendChild(resendBtn);
  body.appendChild(logoutBtn);
  openHubModal('hbVerifyModal');
}

async function openBecomeMemberPaymentsModal(): Promise<void> {
  if (currentUser && currentUser.emailVerified) {
    await openDashboard('billing');
    return;
  }
  if (currentUser && !currentUser.emailVerified) {
    openVerifyEmailModal(currentUser.email, 'Please verify your email once before managing payment methods.');
    return;
  }
  if (!selectedPreviewPaymentType) {
    selectedPreviewPaymentType = PAYMENT_METHOD_TYPES[0];
  }
  const renderPreview = () => {
    const body = document.getElementById('hbMemberPaymentsModalBody');
    clearNode(body);
    if (!body) return;
    body.appendChild(el('h2', { text: 'Become a Member — Payment Methods' }));
    body.appendChild(
      el('p', {
        className: 'hb-list-sub',
        text: 'Select a supported payment method for your HUB Premium membership:',
      })
    );

    const methodCards = PAYMENT_METHOD_TYPES.map((type) => {
      const isSelected = selectedPreviewPaymentType === type;
      return el(
        'button',
        {
          type: 'button',
          className: `hb-plan-card ${isSelected ? 'hb-plan-card-featured' : ''}`,
          style: {
            padding: '14px 16px',
            textAlign: 'left',
            cursor: 'pointer',
            width: '100%',
            background: isSelected ? '#f0fdfa' : '#ffffff',
            fontFamily: 'inherit',
          },
          onClick: () => {
            selectedPreviewPaymentType = type;
            renderPreview();
          },
        },
        [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } }, [
            el('strong', { style: { fontSize: '15px', color: '#0b2545' }, text: type }),
            el('span', {
              className: 'hb-status hb-status-accepted',
              style: { marginBottom: '0' },
              text: isSelected ? 'Selected' : CARD_PAYMENT_TYPES.has(type) ? 'Card' : 'Mobile Wallet',
            }),
          ]),
          el('p', {
            className: 'hb-list-sub',
            style: { marginTop: '6px' },
            text: CARD_PAYMENT_TYPES.has(type)
              ? `Pay using your ${type}. Only masked last 4 digits and expiry are stored.`
              : `Pay via ${type} wallet. Only masked last 4 digits are stored; PINs are never collected.`,
          }),
        ]
      );
    });
    body.appendChild(el('div', { className: 'hb-plan-grid', style: { marginTop: '14px' } }, methodCards));

    const plansHost = el('div', { style: { marginTop: '18px' } });
    plansHost.appendChild(el('h3', { className: 'hb-subhead', text: 'Premium Membership Plans' }));
    plansHost.appendChild(
      el('div', { className: 'hb-plan-grid' }, [
        el('div', { className: 'hb-plan-card' }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, [
            el('strong', { text: 'Premium Monthly' }),
            el('span', { className: 'hb-status hb-status-accepted', text: 'Flexible' }),
          ]),
          el('div', { className: 'hb-plan-price' }, ['PKR 999 ', el('span', { text: '/ month' })]),
          el('ul', { className: 'hb-plan-list' }, PREMIUM_BENEFITS.map((b) => el('li', { text: b }))),
        ]),
        el('div', { className: 'hb-plan-card hb-plan-card-featured' }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, [
            el('strong', { text: 'Premium Yearly' }),
            el('span', { className: 'hb-status hb-status-accepted', text: 'Save 33%' }),
          ]),
          el('div', { className: 'hb-plan-price' }, ['PKR 7,999 ', el('span', { text: '/ year' })]),
          el('ul', { className: 'hb-plan-list' }, [
            el('li', { text: 'Everything in Premium Monthly for 12 full months' }),
            el('li', { text: 'Save PKR 3,989 compared to paying month-to-month' }),
            el('li', { text: 'Downloadable payment receipts and dedicated billing history' }),
          ]),
        ]),
      ])
    );
    body.appendChild(plansHost);
    body.appendChild(
      el('div', { className: 'hb-banner-info', style: { marginTop: '14px' } }, [
        el('strong', { text: `Selected Payment Method: ${selectedPreviewPaymentType}. ` }),
        'Full card numbers, PINs, and CVVs are never collected or stored.',
      ])
    );
  };
  renderPreview();
  openHubModal('hbMemberPaymentsModal');
}

async function handleFypSubmit(): Promise<void> {
  if (!currentUser) {
    setFormMessage('fypMessage', 'Please sign in to publish your project idea.', true);
    promptLogin('Sign in to publish your FYP project.');
    return;
  }
  setFormMessage('fypMessage', '');
  try {
    const msg = await createProject(currentUser, {
      title: getInputVal('projectTitle'),
      category: getInputVal('projectCategory'),
      description: getInputVal('projectDescription'),
      skills: getInputVal('projectSkills'),
      contactEmail: getInputVal('projectEmail'),
    });
    (document.getElementById('fypForm') as HTMLFormElement | null)?.reset();
    prefillFypEmail();
    setFormMessage('fypMessage', msg, false);
    showToast(msg);
    await loadProjects();
  } catch (err) {
    setFormMessage('fypMessage', formatFriendlyError(err), true);
  }
}

/* =========================================================================
   SECTION TOOLBARS, WEATHER & EXTERNAL JOBS
   ========================================================================= */

function mountSectionEnhancements(): void {
  const commSearchRow = document.querySelector('#communities .search-row');
  if (commSearchRow && !document.getElementById('hbCommToolbar')) {
    const sort = el(
      'select',
      { id: 'hbCommSort', className: 'hb-sort', 'aria-label': 'Sort communities', onChange: () => void loadCommunities() },
      [
        el('option', { value: '', text: 'Sort: Default' }),
        el('option', { value: 'popular', text: 'Most Members' }),
        el('option', { value: 'newest', text: 'Newest' }),
        el('option', { value: 'name', text: 'Name (A-Z)' }),
      ]
    );
    const createBtn = el('button', {
      id: 'hbCreateCommunityBtn',
      type: 'button',
      className: 'btn btn-primary hb-btn-sm',
      text: '+ Create Community',
      style: { display: 'none' },
      onClick: () => openCommunityForm(null),
    });
    const manageBtn = el('button', {
      id: 'hbManageCommunitiesBtn',
      type: 'button',
      className: 'btn hb-btn-ghost hb-btn-sm',
      text: 'Manage Communities',
      style: { display: 'none', borderColor: '#14b8a6', color: '#0f766e' },
      onClick: () => void openManageCommunitiesModal(),
    });
    commSearchRow.parentNode?.insertBefore(
      el('div', { id: 'hbCommToolbar', className: 'hb-toolbar' }, [
        el('div', { className: 'hb-toolbar-right' }, [createBtn, manageBtn]),
        el('div', { className: 'hb-toolbar-right' }, sort),
      ]),
      commSearchRow
    );
  }

  const intSearchRow = document.querySelector('#internships .search-row');
  if (intSearchRow && !document.getElementById('hbIntToolbar')) {
    const sort = el(
      'select',
      { id: 'hbIntSort', className: 'hb-sort', 'aria-label': 'Sort internships', onChange: () => void loadInternships() },
      [
        el('option', { value: '', text: 'Sort: Default' }),
        el('option', { value: 'newest', text: 'Newest' }),
        el('option', { value: 'title', text: 'Title (A-Z)' }),
        el('option', { value: 'company', text: 'Company (A-Z)' }),
      ]
    );
    const createBtn = el('button', {
      id: 'hbCreateInternshipBtn',
      type: 'button',
      className: 'btn btn-primary hb-btn-sm',
      text: '+ Post Internship',
      style: { display: 'none' },
      onClick: () => openInternshipForm(null),
    });
    intSearchRow.parentNode?.insertBefore(
      el('div', { id: 'hbIntToolbar', className: 'hb-toolbar' }, [
        el('div', { className: 'hb-toolbar-right' }, createBtn),
        el('div', { className: 'hb-toolbar-right' }, sort),
      ]),
      intSearchRow
    );
  }

  const projectList = document.getElementById('projectList');
  if (projectList && !document.getElementById('hbProjectSearchRow')) {
    const pSearch = el('input', {
      id: 'hbProjectSearch',
      type: 'text',
      placeholder: 'Search projects or skills...',
      onInput: () => debounce('projects', () => void loadProjects(), 200),
    });
    const pCat = el(
      'select',
      { id: 'hbProjectCategory', 'aria-label': 'Filter project category', onChange: () => void loadProjects() },
      ['all', 'Business', 'Web Development', 'Artificial Intelligence', 'Data Analytics', 'Other'].map((c) =>
        el('option', { value: c, text: c === 'all' ? 'All Categories' : c })
      )
    );
    const pStatus = el(
      'select',
      { id: 'hbProjectStatus', 'aria-label': 'Filter project status', onChange: () => void loadProjects() },
      ['all', 'Open', 'In Progress', 'Completed'].map((s) =>
        el('option', { value: s, text: s === 'all' ? 'All Statuses' : s })
      )
    );
    projectList.parentNode?.insertBefore(
      el('div', { id: 'hbProjectSearchRow', className: 'search-row hb-search-3' }, [pSearch, pCat, pStatus]),
      projectList
    );
  }

  const accSearchRow = document.querySelector('#accommodation .search-row');
  if (accSearchRow && !document.getElementById('hbAccToolbar')) {
    const accInput = document.getElementById('accommodationSearch') as HTMLInputElement | null;
    if (accInput) accInput.placeholder = 'Search by title or keyword...';
    accSearchRow.classList.add('hb-search-4');

    const accTypeSelect = document.getElementById('accommodationType');
    if (accTypeSelect && !document.getElementById('hbAccLocationWrap')) {
      const locBtn = el(
        'button',
        {
          id: 'hbAccLocationBtn',
          type: 'button',
          className: 'hb-loc-btn',
          'aria-haspopup': 'dialog',
          'aria-label': 'Select Location in Pakistan',
          onClick: () => openLocationDrawer(),
        },
        [
          el('span', { id: 'hbAccLocationLabel', className: 'hb-loc-label', text: 'All Pakistan Locations' }),
          el('span', { id: 'hbAccLocationCaret', className: 'hb-loc-caret', text: '\u25BE' }),
        ]
      );
      const clearBtn = el('button', {
        id: 'hbAccLocationClear',
        type: 'button',
        className: 'hb-loc-clear',
        'aria-label': 'Clear selected location',
        title: 'Clear location',
        text: '\u00D7',
        onClick: (e: Event) => {
          e.stopPropagation();
          selectedAccCity = '';
          selectedAccArea = '';
          updateLocationButton();
          void loadAccommodations();
        },
      });
      accSearchRow.insertBefore(
        el('div', { id: 'hbAccLocationWrap', className: 'hb-loc-wrap' }, [locBtn, clearBtn]),
        accTypeSelect
      );
    }

    const sort = el(
      'select',
      { id: 'hbAccSort', className: 'hb-sort', 'aria-label': 'Sort accommodations', onChange: () => void loadAccommodations() },
      [
        el('option', { value: '', text: 'Sort: Default' }),
        el('option', { value: 'newest', text: 'Newest' }),
        el('option', { value: 'city', text: 'City (A-Z)' }),
        el('option', { value: 'area', text: 'Area (A-Z)' }),
      ]
    );
    const createBtn = el('button', {
      id: 'hbCreateAccBtn',
      type: 'button',
      className: 'btn btn-primary hb-btn-sm',
      text: '+ List Accommodation',
      style: { display: 'none' },
      onClick: () => openAccommodationForm(null),
    });
    accSearchRow.parentNode?.insertBefore(
      el('div', { id: 'hbAccToolbar', className: 'hb-toolbar' }, [
        el('div', { className: 'hb-toolbar-right' }, createBtn),
        el('div', { className: 'hb-toolbar-right' }, sort),
      ]),
      accSearchRow
    );
  }

  const footer = document.querySelector('footer .container');
  if (footer && !document.getElementById('hbPremiumFooterBtn')) {
    footer.appendChild(
      el('button', {
        id: 'hbPremiumFooterBtn',
        type: 'button',
        className: 'hb-footer-link',
        text: 'Go Premium',
        onClick: () => {
          void openBecomeMemberPaymentsModal();
        },
      })
    );
  }

  updatePublisherToolbars();
}

function updatePublisherToolbars(): void {
  const display = canUserPublish(currentUser) ? 'inline-block' : 'none';
  for (const id of ['hbCreateCommunityBtn', 'hbManageCommunitiesBtn', 'hbCreateInternshipBtn', 'hbCreateAccBtn']) {
    const node = document.getElementById(id);
    if (node) node.style.display = display;
  }
}

function buildEmptyCatalogNotice(label: string): HTMLElement {
  const wrap = el('div', { className: 'empty-message' });
  wrap.appendChild(el('p', { text: `No ${label} in Firestore yet.` }));
  if (currentUser?.role === 'Admin') {
    wrap.appendChild(
      el('button', {
        type: 'button',
        className: 'btn btn-primary hb-btn-sm',
        style: { marginTop: '10px' },
        text: 'Initialize Starter Listings',
        onClick: async () => {
          try {
            const msg = await seedStarterCatalog(currentUser);
            showToast(msg);
            await loadAllSections();
          } catch (err) {
            showToast(formatFriendlyError(err), true);
          }
        },
      })
    );
  }
  if (!currentUser) {
    wrap.appendChild(
      el('p', {
        className: 'hb-meta',
        style: { marginTop: '6px' },
        text: 'Sign in with Google as Admin to initialize starter listings in Firestore.',
      })
    );
    wrap.appendChild(
      el('button', {
        type: 'button',
        className: 'btn btn-outline hb-btn-sm',
        style: { marginTop: '8px' },
        text: 'Sign In',
        onClick: () => promptLogin('Sign in with Google to get started.'),
      })
    );
  }
  return wrap;
}

/* =========================================================================
   RENDERERS
   ========================================================================= */

function openConfirmModal(
  title: string,
  message: string,
  onConfirm: () => Promise<void>,
  confirmLabel = 'Confirm Delete',
  isDanger = true
): void {
  const body = document.getElementById('hbConfirmModalBody');
  clearNode(body);
  body?.appendChild(el('h2', { text: title }));
  body?.appendChild(el('p', { className: 'hb-list-sub', style: { marginBottom: '20px' }, text: message }));
  body?.appendChild(
    el('div', { className: 'hb-card-actions', style: { justifyContent: 'flex-end' } }, [
      el('button', { type: 'button', className: 'btn hb-btn-ghost', text: 'Cancel', onClick: () => closeHubModal('hbConfirmModal') }),
      el('button', {
        type: 'button',
        className: `btn ${isDanger ? 'hb-btn-danger' : 'btn-primary'}`,
        text: confirmLabel,
        onClick: async () => {
          closeHubModal('hbConfirmModal');
          await onConfirm();
        },
      }),
    ])
  );
  openHubModal('hbConfirmModal');
}

function makeBookmarkBtn(
  itemType: 'community' | 'internship' | 'project' | 'accommodation',
  itemId: string,
  title: string,
  subtitle: string,
  isBookmarked: boolean,
  reloadFn: () => Promise<void>
): HTMLElement {
  return el('button', {
    type: 'button',
    className: `btn hb-btn-sm ${isBookmarked ? 'btn-orange' : 'hb-btn-ghost'}`,
    text: isBookmarked ? 'Saved' : 'Save',
    onClick: async () => {
      if (!currentUser) {
        promptLogin('Sign in to save listings to your dashboard.');
        return;
      }
      try {
        const msg = await toggleBookmark(currentUser, { itemType, itemId, title, subtitle }, isBookmarked);
        if (isBookmarked) relations.bookmarkKeys.delete(`${itemType}_${itemId}`);
        else relations.bookmarkKeys.add(`${itemType}_${itemId}`);
        showToast(msg);
        await reloadFn();
      } catch (err) {
        showToast(formatFriendlyError(err), true);
      }
    },
  });
}

async function loadCommunities(): Promise<void> {
  const container = document.getElementById('communityList');
  if (!container) return;
  try {
    const items = await listCommunities(currentUser, relations, {
      q: getInputVal('communitySearch'),
      category: getInputVal('communityCategory') || 'all',
      sort: getInputVal('hbCommSort'),
    });
    renderCommunities(items);
  } catch (err) {
    clearNode(container);
    container.appendChild(el('p', { className: 'empty-message', text: formatFriendlyError(err) }));
  }
}

function renderCommunities(list: CommunityItem[]): void {
  const container = document.getElementById('communityList');
  clearNode(container);
  if (!container) return;
  const hasFilter = Boolean(getInputVal('communitySearch').trim() || (getInputVal('communityCategory') || 'all') !== 'all');
  if (!list.length) {
    container.appendChild(
      hasFilter ? el('p', { className: 'empty-message', text: 'No communities match your search.' }) : buildEmptyCatalogNotice('communities')
    );
    return;
  }
  const isPublisher = canUserPublish(currentUser);
  for (const c of list) {
    const actions: Child[] = [
      el('button', {
        type: 'button',
        className: 'btn hb-btn-ghost hb-btn-sm',
        text: 'View',
        onClick: () => openCommunityDetailModal(c),
      }),
      c.isJoined
        ? el('span', { className: statusClass('Accepted'), text: 'Joined' })
        : el('button', {
            type: 'button',
            className: 'btn btn-primary hb-btn-sm',
            text: 'Join Community',
            onClick: async () => {
              if (!currentUser) {
                promptLogin('Sign in to join communities.');
                return;
              }
              try {
                const msg = await toggleCommunityJoin(currentUser, c, false);
                relations.joinedCommunityIds.add(c.id);
                showToast(msg);
                await loadCommunities();
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            },
          }),
      makeBookmarkBtn('community', c.id, c.name, c.category, c.isBookmarked, loadCommunities),
    ];
    if (c.canManage && isPublisher) {
      actions.push(
        el('button', { type: 'button', className: 'btn hb-btn-ghost hb-btn-sm', text: 'Edit', onClick: () => openCommunityForm(c) }),
        el('button', {
          type: 'button',
          className: 'btn hb-btn-danger hb-btn-sm',
          text: 'Delete',
          onClick: () =>
            openConfirmModal('Delete Community', `Remove "${c.name}" permanently from Firebase?`, async () => {
              try {
                showToast(await deleteCommunity(currentUser, c.id));
                await loadCommunities();
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            }),
        })
      );
    }
    container.appendChild(
      el('div', { className: 'card' }, [
        el('img', { src: c.image, alt: c.name }),
        el('div', { className: 'card-content' }, [
          el('h3', { text: c.name }),
          el('p', { text: c.description }),
          el('p', {}, el('strong', { text: `Category: ${c.category}` })),
          el('p', { className: 'hb-meta', text: `${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}` }),
          el('div', { className: 'hb-card-actions' }, actions),
        ]),
      ])
    );
  }
}

async function loadInternships(): Promise<void> {
  const container = document.getElementById('internshipList');
  if (!container) return;
  try {
    const items = await listInternships(currentUser, relations, {
      q: getInputVal('internshipSearch'),
      type: getInputVal('internshipType') || 'all',
      sort: getInputVal('hbIntSort'),
    });
    renderInternships(items);
  } catch (err) {
    clearNode(container);
    container.appendChild(el('p', { className: 'empty-message', text: formatFriendlyError(err) }));
  }
}

function renderInternships(list: InternshipItem[]): void {
  const container = document.getElementById('internshipList');
  clearNode(container);
  if (!container) return;
  const hasFilter = Boolean(getInputVal('internshipSearch').trim() || (getInputVal('internshipType') || 'all') !== 'all');
  if (!list.length) {
    container.appendChild(
      hasFilter ? el('p', { className: 'empty-message', text: 'No internships match your search.' }) : buildEmptyCatalogNotice('internships')
    );
    return;
  }
  const isPublisher = canUserPublish(currentUser);
  for (const item of list) {
    const actions: Child[] = [];
    if (item.myApplicationStatus) {
      actions.push(el('span', { className: statusClass(item.myApplicationStatus), text: `Applied · ${item.myApplicationStatus}` }));
    } else {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: currentUser ? 'Apply Now' : 'Apply / Sign Up',
          onClick: () => {
            if (!currentUser) {
              promptLogin('Sign in to apply for this internship.');
              return;
            }
            openApplyForm(item);
          },
        })
      );
    }
    actions.push(makeBookmarkBtn('internship', item.id, item.title, item.company, item.isBookmarked, loadInternships));
    if (item.canManage && isPublisher) {
      actions.push(
        el('button', { type: 'button', className: 'btn hb-btn-ghost hb-btn-sm', text: 'Edit', onClick: () => openInternshipForm(item) }),
        el('button', {
          type: 'button',
          className: 'btn hb-btn-danger hb-btn-sm',
          text: 'Delete',
          onClick: () =>
            openConfirmModal('Delete Internship', `Remove "${item.title}" permanently from Firebase?`, async () => {
              try {
                showToast(await deleteInternship(currentUser, item.id, Boolean(item.isPremium)));
                await loadInternships();
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            }),
        })
      );
    }
    const meta = [item.location, item.stipend].filter(Boolean).join(' · ');
    container.appendChild(
      el('div', { className: item.isPremium ? 'card hb-card-premium' : 'card' }, [
        el('img', { src: item.image, alt: item.title }),
        el('div', { className: 'card-content' }, [
          item.isPremium
            ? el('span', {
                className: 'hb-priority-tag',
                style: { marginLeft: '0', marginBottom: '6px', display: 'inline-block' },
                text: '\u2605 Premium Internship',
              })
            : null,
          el('h3', { text: item.title }),
          el('p', { text: item.description }),
          el('p', {}, el('strong', { text: `${item.company} | ${item.type}` })),
          meta ? el('p', { className: 'hb-meta', text: meta }) : null,
          el('div', { className: 'hb-card-actions' }, actions),
        ]),
      ])
    );
  }
}

async function loadProjects(): Promise<void> {
  const container = document.getElementById('projectList');
  if (!container) return;
  try {
    const items = await listProjects(currentUser, relations, {
      q: getInputVal('hbProjectSearch'),
      category: getInputVal('hbProjectCategory') || 'all',
      status: getInputVal('hbProjectStatus') || 'all',
    });
    renderProjects(items);
  } catch (err) {
    clearNode(container);
    container.appendChild(el('p', { className: 'empty-message', text: formatFriendlyError(err) }));
  }
}

function renderProjects(list: ProjectItem[]): void {
  const container = document.getElementById('projectList');
  clearNode(container);
  if (!container) return;
  const hasFilter = Boolean(
    getInputVal('hbProjectSearch').trim() ||
      (getInputVal('hbProjectCategory') || 'all') !== 'all' ||
      (getInputVal('hbProjectStatus') || 'all') !== 'all'
  );
  if (!list.length) {
    container.appendChild(
      hasFilter ? el('p', { className: 'empty-message', text: 'No shared projects match your search.' }) : buildEmptyCatalogNotice('FYP projects')
    );
    return;
  }
  const isPublisher = canUserPublish(currentUser);
  for (const project of list) {
    const actions: Child[] = [];
    const emailSlot = el('p', { className: 'hb-meta', style: { display: 'none' } });
    if (!currentUser || project.authorId !== currentUser.uid) {
      if (project.myRequestStatus) {
        actions.push(el('span', { className: statusClass(project.myRequestStatus), text: `Request · ${project.myRequestStatus}` }));
      } else {
        actions.push(
          el('button', {
            type: 'button',
            className: 'btn btn-primary hb-btn-sm',
            text: 'Connect',
            onClick: () => {
              if (!currentUser) {
                promptLogin('Sign in to connect with this project team.');
                return;
              }
              openConnectForm(project);
            },
          })
        );
      }
    }
    actions.push(
      el('button', {
        type: 'button',
        className: 'btn hb-btn-ghost hb-btn-sm',
        text: 'View Details',
        onClick: () => openProjectDetailModal(project),
      })
    );
    if (project.canManage || project.myRequestStatus === 'Accepted') {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn hb-btn-ghost hb-btn-sm',
          text: 'View Contact',
          onClick: async () => {
            try {
              const email = await fetchProjectContactEmail(project.id);
              emailSlot.textContent = email ? `Contact: ${email}` : 'No contact email on file.';
              emailSlot.style.display = 'block';
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          },
        })
      );
    }
    actions.push(makeBookmarkBtn('project', project.id, project.title, project.category, project.isBookmarked, loadProjects));
    if (project.canManage && isPublisher) {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn hb-btn-ghost hb-btn-sm',
          text: 'Edit',
          onClick: () => void openProjectEditForm(project),
        }),
        el('button', {
          type: 'button',
          className: 'btn hb-btn-danger hb-btn-sm',
          text: 'Delete',
          onClick: () =>
            openConfirmModal('Delete Project', `Remove "${project.title}" permanently from Firebase?`, async () => {
              try {
                showToast(await deleteProject(currentUser, project.id));
                await loadProjects();
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            }),
        })
      );
    }
    container.appendChild(
      el('div', { className: 'card' }, [
        el('div', { className: 'card-content' }, [
          el('span', { className: statusClass(project.status), text: project.status }),
          el('h3', { text: project.title }),
          el('p', { text: project.description }),
          el('p', {}, [el('strong', { text: 'Category: ' }), project.category]),
          el('p', {}, [el('strong', { text: 'Skills: ' }), project.skills]),
          el('p', { className: 'hb-meta', text: `By ${project.authorName}` }),
          emailSlot,
          el('div', { className: 'hb-card-actions' }, actions),
        ]),
      ])
    );
  }
}

async function loadAccommodations(): Promise<void> {
  const container = document.getElementById('accommodationList');
  if (!container) return;
  try {
    const items = await listAccommodations(currentUser, relations, {
      q: getInputVal('accommodationSearch'),
      city: selectedAccCity,
      area: selectedAccArea,
      type: getInputVal('accommodationType') || 'all',
      sort: getInputVal('hbAccSort'),
    });
    renderAccommodations(items);
  } catch (err) {
    clearNode(container);
    container.appendChild(el('p', { className: 'empty-message', text: formatFriendlyError(err) }));
  }
}

function renderAccommodations(list: AccommodationItem[]): void {
  const container = document.getElementById('accommodationList');
  clearNode(container);
  if (!container) return;
  const hasFilter = Boolean(
    getInputVal('accommodationSearch').trim() ||
      selectedAccCity ||
      selectedAccArea ||
      (getInputVal('accommodationType') || 'all') !== 'all'
  );
  if (!list.length) {
    container.appendChild(
      hasFilter ? el('p', { className: 'empty-message', text: 'No accommodation listings match your search.' }) : buildEmptyCatalogNotice('accommodation listings')
    );
    return;
  }
  const isPublisher = canUserPublish(currentUser);
  for (const place of list) {
    const locLabel = place.city ? `${place.city} — ${place.area}` : place.area;
    const rentLabel = formatAroundPkrRent(place.monthlyRent);
    const actions: Child[] = [
      el('button', {
        type: 'button',
        className: 'btn btn-primary hb-btn-sm',
        text: currentUser ? 'Send Inquiry' : 'Contact / Sign Up',
        onClick: () => {
          if (!currentUser) {
            promptLogin('Sign in to inquire about accommodation.');
            return;
          }
          openInquiryForm(place);
        },
      }),
      makeBookmarkBtn('accommodation', place.id, place.title, locLabel, place.isBookmarked, loadAccommodations),
    ];
    if (place.canManage && isPublisher) {
      actions.push(
        el('button', { type: 'button', className: 'btn hb-btn-ghost hb-btn-sm', text: 'Edit', onClick: () => openAccommodationForm(place) }),
        el('button', {
          type: 'button',
          className: 'btn hb-btn-danger hb-btn-sm',
          text: 'Delete',
          onClick: () =>
            openConfirmModal('Delete Listing', `Remove "${place.title}" permanently from Firebase?`, async () => {
              try {
                showToast(await deleteAccommodation(currentUser, place.id));
                await loadAccommodations();
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            }),
        })
      );
    }
    container.appendChild(
      el('div', { className: 'card' }, [
        el('img', { src: place.image, alt: place.title }),
        el('div', { className: 'card-content' }, [
          el('h3', { text: place.title }),
          el('p', { text: place.description }),
          el('p', {}, el('strong', { text: `${locLabel} | ${place.type}` })),
          rentLabel ? el('p', { className: 'hb-rent-tag', text: rentLabel }) : null,
          place.facilities ? el('p', { className: 'hb-meta', text: `Facilities: ${place.facilities}` }) : null,
          place.contactInfo ? el('p', { className: 'hb-meta', text: `Contact: ${place.contactInfo}` }) : null,
          place.myInquiryStatus ? el('p', { className: 'hb-meta', text: `Last inquiry: ${place.myInquiryStatus}` }) : null,
          el('div', { className: 'hb-card-actions' }, actions),
        ]),
      ])
    );
  }
}

/* =========================================================================
   PAKISTAN LOCATION SLIDE-BAR DRAWER
   ========================================================================= */

function createLocationDrawer(): void {
  if (document.getElementById('hbLocDrawer')) return;
  const backdrop = el('div', {
    id: 'hbLocDrawerBackdrop',
    className: 'hb-drawer-backdrop',
    onClick: () => closeLocationDrawer(),
  });
  const searchInput = el('input', {
    id: 'hbLocDrawerSearch',
    type: 'search',
    placeholder: 'Search city or sub-area (e.g. Gulshan, F-10, DHA)...',
    'aria-label': 'Search Pakistan city or sub-area',
    onInput: (e: Event) => {
      drawerSearchQuery = (e.target as HTMLInputElement).value.trim();
      renderLocationDrawer();
    },
  });
  const drawer = el(
    'aside',
    {
      id: 'hbLocDrawer',
      className: 'hb-drawer',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Select Location',
    },
    [
      el('div', { className: 'hb-drawer-head' }, [
        el('div', {}, [
          el('h3', { text: 'Select Location' }),
          el('p', { text: `${PAKISTAN_CITIES.length} main cities in Pakistan and their sub-areas` }),
        ]),
        el('button', {
          type: 'button',
          className: 'hb-drawer-close',
          'aria-label': 'Close location sidebar',
          text: '\u00D7',
          onClick: () => closeLocationDrawer(),
        }),
      ]),
      el('div', { className: 'hb-drawer-search' }, [
        searchInput,
        el('button', {
          type: 'button',
          className: 'btn hb-btn-ghost hb-btn-sm',
          text: 'All Pakistan',
          onClick: () => {
            selectedAccCity = '';
            selectedAccArea = '';
            updateLocationButton();
            closeLocationDrawer();
            void loadAccommodations();
          },
        }),
      ]),
      el('div', { id: 'hbLocDrawerCols', className: 'hb-drawer-cols' }, [
        el('div', { id: 'hbLocDrawerCities', className: 'hb-drawer-col hb-drawer-col-cities' }),
        el('div', { id: 'hbLocDrawerAreas', className: 'hb-drawer-col hb-drawer-col-areas' }),
      ]),
    ]
  );
  document.body.appendChild(backdrop);
  document.body.appendChild(drawer);
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && drawer.classList.contains('hb-drawer-open')) {
      closeLocationDrawer();
    }
  });
}

function updateLocationButton(): void {
  const btn = document.getElementById('hbAccLocationBtn');
  const label = document.getElementById('hbAccLocationLabel');
  const caret = document.getElementById('hbAccLocationCaret');
  const clearBtn = document.getElementById('hbAccLocationClear');
  if (!btn || !label) return;
  const active = Boolean(selectedAccCity || selectedAccArea);
  if (selectedAccCity && selectedAccArea) {
    label.textContent = `${selectedAccCity} — ${selectedAccArea}`;
  } else if (selectedAccCity) {
    label.textContent = `${selectedAccCity} (All areas)`;
  } else {
    label.textContent = 'All Pakistan Locations';
  }
  btn.className = active ? 'hb-loc-btn hb-loc-btn-active' : 'hb-loc-btn';
  if (clearBtn) clearBtn.style.display = active ? 'inline-flex' : 'none';
  if (caret) caret.style.display = active ? 'none' : 'inline';
}

function openLocationDrawer(): void {
  createLocationDrawer();
  drawerActiveCity = selectedAccCity || PAKISTAN_CITIES[0].name;
  drawerSearchQuery = '';
  const searchInput = document.getElementById('hbLocDrawerSearch') as HTMLInputElement | null;
  if (searchInput) searchInput.value = '';
  const cols = document.getElementById('hbLocDrawerCols');
  cols?.classList.remove('hb-drawer-sub-open');
  renderLocationDrawer();
  document.getElementById('hbLocDrawerBackdrop')?.classList.add('hb-drawer-backdrop-open');
  document.getElementById('hbLocDrawer')?.classList.add('hb-drawer-open');
  setTimeout(() => searchInput?.focus(), 60);
}

function closeLocationDrawer(): void {
  document.getElementById('hbLocDrawerBackdrop')?.classList.remove('hb-drawer-backdrop-open');
  document.getElementById('hbLocDrawer')?.classList.remove('hb-drawer-open');
}

function renderLocationDrawer(): void {
  const citiesHost = document.getElementById('hbLocDrawerCities');
  const areasHost = document.getElementById('hbLocDrawerAreas');
  const cols = document.getElementById('hbLocDrawerCols');
  if (!citiesHost || !areasHost) return;
  clearNode(citiesHost);
  clearNode(areasHost);

  const q = drawerSearchQuery.toLowerCase();
  const matchingCities = q
    ? PAKISTAN_CITIES.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.province.toLowerCase().includes(q) ||
          c.areas.some((a) => a.toLowerCase().includes(q))
      )
    : PAKISTAN_CITIES;

  if (matchingCities.length > 0 && !matchingCities.some((c) => c.name === drawerActiveCity)) {
    drawerActiveCity = matchingCities[0].name;
  }

  citiesHost.appendChild(
    el('div', { className: 'hb-drawer-col-title' }, [
      el('span', { text: 'Main Cities' }),
      el('span', { text: String(matchingCities.length) }),
    ])
  );

  if (!q) {
    citiesHost.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: `hb-drawer-item ${!selectedAccCity ? 'hb-drawer-item-active' : ''}`,
          onClick: () => {
            selectedAccCity = '';
            selectedAccArea = '';
            updateLocationButton();
            closeLocationDrawer();
            void loadAccommodations();
          },
        },
        [el('span', { text: 'All Pakistan Locations' }), el('span', { className: 'hb-drawer-prov', text: 'ALL' })]
      )
    );
  }

  if (matchingCities.length === 0) {
    citiesHost.appendChild(el('p', { className: 'hb-drawer-empty', text: 'No matching cities found.' }));
    areasHost.appendChild(el('p', { className: 'hb-drawer-empty', text: 'Try another city or neighborhood name.' }));
    return;
  }

  for (const city of matchingCities) {
    const isActive = city.name === drawerActiveCity;
    citiesHost.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: `hb-drawer-item ${isActive ? 'hb-drawer-item-active' : ''}`,
          onClick: () => {
            drawerActiveCity = city.name;
            cols?.classList.add('hb-drawer-sub-open');
            renderLocationDrawer();
          },
        },
        [
          el('span', { text: city.name }),
          el('span', { className: 'hb-drawer-prov', text: city.province }),
        ]
      )
    );
  }

  const activeCityObj = matchingCities.find((c) => c.name === drawerActiveCity) || matchingCities[0];
  areasHost.appendChild(
    el('button', {
      type: 'button',
      className: 'hb-drawer-back',
      text: '\u2190 All Cities',
      onClick: () => cols?.classList.remove('hb-drawer-sub-open'),
    })
  );

  const cityMatchesDirectly = q ? activeCityObj.name.toLowerCase().includes(q) || activeCityObj.province.toLowerCase().includes(q) : true;
  const visibleAreas = q && !cityMatchesDirectly
    ? activeCityObj.areas.filter((a) => a.toLowerCase().includes(q))
    : activeCityObj.areas;

  areasHost.appendChild(
    el('div', { className: 'hb-drawer-col-title' }, [
      el('span', { text: `Sub-Areas — ${activeCityObj.name}` }),
      el('span', { text: String(visibleAreas.length) }),
    ])
  );

  areasHost.appendChild(
    el(
      'button',
      {
        type: 'button',
        className: `hb-drawer-item ${selectedAccCity === activeCityObj.name && !selectedAccArea ? 'hb-drawer-item-active' : ''}`,
        onClick: () => {
          selectedAccCity = activeCityObj.name;
          selectedAccArea = '';
          updateLocationButton();
          closeLocationDrawer();
          void loadAccommodations();
        },
      },
      [
        el('span', { text: `All areas in ${activeCityObj.name}` }),
        el('span', { className: 'hb-drawer-prov', text: 'CITY' }),
      ]
    )
  );

  for (const area of visibleAreas) {
    const isSelected = selectedAccCity === activeCityObj.name && selectedAccArea === area;
    areasHost.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: `hb-drawer-item ${isSelected ? 'hb-drawer-item-active' : ''}`,
          text: area,
          onClick: () => {
            selectedAccCity = activeCityObj.name;
            selectedAccArea = area;
            updateLocationButton();
            closeLocationDrawer();
            void loadAccommodations();
          },
        }
      )
    );
  }
}

/* =========================================================================
   FORM MODALS
   ========================================================================= */

interface FieldSpec {
  name: string;
  label: string;
  type?: 'text' | 'textarea' | 'select' | 'url' | 'email' | 'date';
  required?: boolean;
  placeholder?: string;
  value?: string;
  options?: Array<string | { value: string; label: string }>;
}

function renderFormModal(
  title: string,
  fields: FieldSpec[],
  submitLabel: string,
  onSubmit: (payload: Record<string, string>) => Promise<void>
): void {
  const body = document.getElementById('hbFormModalBody');
  clearNode(body);
  const msgId = 'hbFormModalMsg';
  const inputs: Record<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> = {};
  const formChildren: Child[] = [];

  for (const f of fields) {
    let control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    if (f.type === 'select') {
      control = el(
        'select',
        { required: Boolean(f.required) },
        (f.options || []).map((opt) => {
          const val = typeof opt === 'string' ? opt : opt.value;
          const label = typeof opt === 'string' ? opt : opt.label;
          return el('option', { value: val, text: label, selected: val === (f.value || '') });
        })
      );
    } else if (f.type === 'textarea') {
      control = el('textarea', { required: Boolean(f.required), placeholder: f.placeholder || '', value: f.value || '' });
    } else {
      control = el('input', { type: f.type || 'text', required: Boolean(f.required), placeholder: f.placeholder || '', value: f.value || '' });
    }
    inputs[f.name] = control;
    formChildren.push(el('div', { className: 'form-group' }, [el('label', { text: f.label }), control]));
  }
  formChildren.push(el('button', { type: 'submit', className: 'btn btn-primary', style: { width: '100%' }, text: submitLabel }));

  const form = el(
    'form',
    {
      onSubmit: async (e: Event) => {
        e.preventDefault();
        setFormMessage(msgId, '');
        const payload: Record<string, string> = {};
        for (const [k, input] of Object.entries(inputs)) payload[k] = input.value.trim();
        try {
          await onSubmit(payload);
          closeHubModal('hbFormModal');
        } catch (err) {
          setFormMessage(msgId, formatFriendlyError(err), true);
        }
      },
    },
    formChildren
  );

  body?.appendChild(el('h2', { text: title }));
  body?.appendChild(el('div', { id: msgId, className: 'message' }));
  body?.appendChild(form);
  openHubModal('hbFormModal');
}

function openCommunityForm(existing: CommunityItem | null): void {
  renderFormModal(
    existing ? 'Edit Community' : 'Create Community',
    [
      { name: 'name', label: 'Community Name', required: true, value: existing?.name },
      {
        name: 'category',
        label: 'Category',
        type: 'select',
        required: true,
        value: existing?.category || 'students',
        options: [
          { value: 'students', label: 'Students' },
          { value: 'career', label: 'Career' },
          { value: 'projects', label: 'Projects' },
          { value: 'support', label: 'Student Support' },
        ],
      },
      { name: 'description', label: 'Description', type: 'textarea', required: true, value: existing?.description },
      { name: 'imageUrl', label: 'Cover Image URL (optional)', type: 'url', placeholder: 'https://...', value: existing?.image },
    ],
    existing ? 'Save Changes' : 'Create Community',
    async (p) => {
      showToast(await saveCommunity(currentUser, existing, p as { name: string; category: string; description: string; imageUrl?: string }));
      await loadCommunities();
    }
  );
}

function openInternshipForm(existing: InternshipItem | null): void {
  const fields: FieldSpec[] = [
    { name: 'title', label: 'Role Title', required: true, value: existing?.title },
    { name: 'company', label: 'Company / Organization', required: true, value: existing?.company },
    { name: 'type', label: 'Work Type', type: 'select', required: true, value: existing?.type || 'Remote', options: ['Remote', 'On-site', 'Hybrid'] },
    { name: 'location', label: 'Location', placeholder: 'Example: Karachi', value: existing?.location },
    { name: 'stipend', label: 'Stipend (optional)', placeholder: 'Example: PKR 25,000/mo', value: existing?.stipend },
    { name: 'description', label: 'Description', type: 'textarea', required: true, value: existing?.description },
    { name: 'imageUrl', label: 'Cover Image URL (optional)', type: 'url', placeholder: 'https://...', value: existing?.image },
  ];
  if (!existing && canUserPublish(currentUser)) {
    const visibilityOpts =
      currentUser?.role === 'Admin'
        ? [
            { value: 'Standard', label: 'Standard (All Users)' },
            { value: 'Premium', label: 'Premium-Only (Subscribed Members)' },
          ]
        : [{ value: 'Standard', label: 'Standard (All Users)' }];
    fields.splice(3, 0, {
      name: 'tier',
      label: 'Internship Visibility',
      type: 'select',
      required: true,
      value: 'Standard',
      options: visibilityOpts,
    });
  }
  const title = existing
    ? existing.isPremium
      ? 'Edit Premium Internship'
      : 'Edit Internship'
    : 'Post Internship';
  renderFormModal(
    title,
    fields,
    existing ? 'Save Changes' : 'Post Internship',
    async (p) => {
      const payload = p as {
        title: string;
        company: string;
        type: string;
        location?: string;
        stipend?: string;
        description: string;
        imageUrl?: string;
        tier?: string;
      };
      showToast(
        await saveInternship(currentUser, existing, {
          ...payload,
          isPremium: payload.tier === 'Premium',
        })
      );
      await loadInternships();
    }
  );
}

function openAccommodationForm(existing: AccommodationItem | null): void {
  const body = document.getElementById('hbFormModalBody');
  clearNode(body);
  if (!body) return;
  const msgId = 'hbFormModalMsg';

  const titleInput = el('input', { type: 'text', required: true, value: existing?.title || '', placeholder: 'e.g. Comfort Student Hostel' });

  const initialCity = existing?.city || 'Karachi';
  const knownCityNames = new Set(PAKISTAN_CITIES.map((c) => c.name));
  const cityOptions: HTMLOptionElement[] = PAKISTAN_CITIES.map((c) =>
    el('option', { value: c.name, text: `${c.name} (${c.province})`, selected: c.name === initialCity })
  );
  if (initialCity && !knownCityNames.has(initialCity)) {
    cityOptions.unshift(el('option', { value: initialCity, text: initialCity, selected: true }));
  }
  const citySelect = el('select', { required: true }, cityOptions);
  const areaSelect = el('select', { required: true });
  const customAreaInput = el('input', { type: 'text', placeholder: 'Enter neighborhood or sub-area name' });
  const customAreaGroup = el('div', { className: 'form-group', style: { display: 'none' } }, [
    el('label', { text: 'Other Sub-Area / Neighborhood' }),
    customAreaInput,
  ]);

  const populateAreas = (cityName: string, preferredArea?: string) => {
    clearNode(areaSelect);
    const areas = getAreasForCity(cityName);
    const pref = (preferredArea || '').trim();
    const matched = pref ? areas.find((a) => a.toLowerCase() === pref.toLowerCase()) || '' : '';
    areaSelect.appendChild(el('option', { value: '', text: 'Select sub-area...', selected: !matched && !pref }));
    for (const a of areas) {
      areaSelect.appendChild(el('option', { value: a, text: a, selected: a === matched }));
    }
    const useOther = Boolean(pref && !matched);
    areaSelect.appendChild(el('option', { value: '__other__', text: 'Other (type area below)', selected: useOther }));
    customAreaGroup.style.display = useOther ? 'block' : 'none';
    customAreaInput.required = useOther;
    customAreaInput.value = useOther ? pref : '';
  };

  populateAreas(initialCity, existing?.area);
  citySelect.addEventListener('change', () => populateAreas(citySelect.value, ''));
  areaSelect.addEventListener('change', () => {
    const isOther = areaSelect.value === '__other__';
    customAreaGroup.style.display = isOther ? 'block' : 'none';
    customAreaInput.required = isOther;
    if (isOther) customAreaInput.focus();
  });

  const typeSelect = el(
    'select',
    { required: true },
    ['Hostel', 'Shared Room', 'Apartment'].map((t) =>
      el('option', { value: t, text: t, selected: t === (existing?.type || 'Hostel') })
    )
  );

  const normalizedRent = formatAroundPkrRent(existing?.monthlyRent || '');
  const rentSelect = el('select', {}, [
    el('option', { value: '', text: 'Select approximate PKR range (optional)', selected: !normalizedRent }),
    ...ACCOMMODATION_RENT_RANGES.map((r) => el('option', { value: r, text: r, selected: r === normalizedRent })),
  ]);

  const facilitiesInput = el('input', { type: 'text', value: existing?.facilities || '', placeholder: 'Wi-Fi, Mess, AC, Study Room, Parking...' });
  const contactInput = el('input', { type: 'text', value: existing?.contactInfo || '', placeholder: 'Phone or email for direct coordination' });
  const descInput = el('textarea', { required: true, value: existing?.description || '', placeholder: 'Distance to campus, rules, room details...' });
  const imgInput = el('input', { type: 'url', value: existing?.image || '', placeholder: 'https://...' });
  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn-primary',
    style: { width: '100%' },
    text: existing ? 'Save Changes' : 'Publish Listing',
  });

  const form = el(
    'form',
    {
      onSubmit: async (e: Event) => {
        e.preventDefault();
        setFormMessage(msgId, '');
        const resolvedArea = areaSelect.value === '__other__' ? customAreaInput.value.trim() : areaSelect.value.trim();
        if (!resolvedArea) {
          setFormMessage(msgId, 'Please select or enter a sub-area.', true);
          return;
        }
        submitBtn.disabled = true;
        try {
          showToast(
            await saveAccommodation(currentUser, existing, {
              title: titleInput.value.trim(),
              city: citySelect.value.trim(),
              area: resolvedArea,
              type: typeSelect.value,
              monthlyRent: rentSelect.value,
              facilities: facilitiesInput.value.trim(),
              contactInfo: contactInput.value.trim(),
              description: descInput.value.trim(),
              imageUrl: imgInput.value.trim(),
            })
          );
          closeHubModal('hbFormModal');
          await loadAccommodations();
        } catch (err) {
          setFormMessage(msgId, formatFriendlyError(err), true);
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    [
      el('div', { className: 'form-group' }, [el('label', { text: 'Property / Listing Title' }), titleInput]),
      el('div', { className: 'hb-form-row-2' }, [
        el('div', { className: 'form-group' }, [el('label', { text: 'City (Pakistan)' }), citySelect]),
        el('div', { className: 'form-group' }, [el('label', { text: 'Sub-Area / Neighborhood' }), areaSelect]),
      ]),
      customAreaGroup,
      el('div', { className: 'hb-form-row-2' }, [
        el('div', { className: 'form-group' }, [el('label', { text: 'Accommodation Type' }), typeSelect]),
        el('div', { className: 'form-group' }, [el('label', { text: 'Monthly Rent (Around PKR)' }), rentSelect]),
      ]),
      el('div', { className: 'hb-form-row-2' }, [
        el('div', { className: 'form-group' }, [el('label', { text: 'Available Facilities (optional)' }), facilitiesInput]),
        el('div', { className: 'form-group' }, [el('label', { text: 'Contact Information (optional)' }), contactInput]),
      ]),
      el('div', { className: 'form-group' }, [el('label', { text: 'Description' }), descInput]),
      el('div', { className: 'form-group' }, [el('label', { text: 'Cover Image URL (optional)' }), imgInput]),
      submitBtn,
    ]
  );

  body.appendChild(el('h2', { text: existing ? 'Edit Accommodation' : 'List Accommodation' }));
  body.appendChild(el('div', { id: msgId, className: 'message' }));
  body.appendChild(form);
  openHubModal('hbFormModal');
}

function openCommunityDetailModal(c: CommunityItem): void {
  const body = document.getElementById('hbFormModalBody');
  clearNode(body);
  if (!body) return;
  const actions: Child[] = [
    c.isJoined
      ? el('span', { className: statusClass('Accepted'), text: 'Joined' })
      : el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: 'Join Community',
          onClick: async () => {
            if (!currentUser) {
              closeHubModal('hbFormModal');
              promptLogin('Sign in to join communities.');
              return;
            }
            try {
              const msg = await toggleCommunityJoin(currentUser, c, false);
              relations.joinedCommunityIds.add(c.id);
              showToast(msg);
              closeHubModal('hbFormModal');
              await loadCommunities();
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          },
        }),
    makeBookmarkBtn('community', c.id, c.name, c.category, c.isBookmarked, async () => {
      await loadCommunities();
      closeHubModal('hbFormModal');
    }),
  ];
  if (c.canManage && canUserPublish(currentUser)) {
    actions.push(
      el('button', { type: 'button', className: 'btn hb-btn-ghost hb-btn-sm', text: 'Edit', onClick: () => openCommunityForm(c) }),
      el('button', {
        type: 'button',
        className: 'btn hb-btn-danger hb-btn-sm',
        text: 'Delete',
        onClick: () =>
          openConfirmModal('Delete Community', `Remove "${c.name}" permanently from Firebase?`, async () => {
            try {
              showToast(await deleteCommunity(currentUser, c.id));
              await loadCommunities();
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          }),
      })
    );
  }
  body.appendChild(el('h2', { text: c.name }));
  body.appendChild(el('img', { src: c.image, alt: c.name, style: { width: '100%', maxHeight: '220px', objectFit: 'cover', borderRadius: '8px', margin: '10px 0' } }));
  body.appendChild(el('p', {}, [el('strong', { text: 'Category: ' }), c.category]));
  body.appendChild(el('p', { className: 'hb-meta', text: `${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'} · Created by ${c.authorName}` }));
  body.appendChild(el('p', { style: { marginTop: '10px', lineHeight: '1.6' }, text: c.description }));
  body.appendChild(el('div', { className: 'hb-card-actions', style: { marginTop: '16px' } }, actions));
  openHubModal('hbFormModal');
}

async function openManageCommunitiesModal(): Promise<void> {
  if (!currentUser || !canUserPublish(currentUser)) {
    showToast('Only Entrepreneur, Publisher, or Admin accounts can manage communities.', true);
    return;
  }
  const body = document.getElementById('hbFormModalBody');
  clearNode(body);
  if (!body) return;
  body.appendChild(el('h2', { text: 'Manage Communities' }));
  body.appendChild(el('p', { className: 'hb-list-sub', text: 'Loading communities from Firebase...' }));
  openHubModal('hbFormModal');
  try {
    const all = await listCommunities(currentUser, relations, {});
    const mine = all.filter((c) => c.canManage);
    clearNode(body);
    body.appendChild(
      el('div', { className: 'hb-toolbar', style: { marginBottom: '12px' } }, [
        el('h2', { style: { margin: '0' }, text: `Manage Communities (${mine.length})` }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: '+ Create Community',
          onClick: () => openCommunityForm(null),
        }),
      ])
    );
    if (!mine.length) {
      body.appendChild(el('p', { className: 'hb-list-sub', text: 'You have not created any communities yet.' }));
      return;
    }
    for (const c of mine) {
      body.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', minWidth: '0', flex: '1' } }, [
            el('img', { src: c.image, alt: c.name, style: { width: '56px', height: '42px', objectFit: 'cover', borderRadius: '6px', flexShrink: '0' } }),
            el('div', { style: { minWidth: '0' } }, [
              el('div', { className: 'hb-list-title', text: c.name }),
              el('div', { className: 'hb-list-sub', text: `Category: ${c.category} · ${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}` }),
            ]),
          ]),
          el('div', { className: 'hb-toolbar-right' }, [
            el('button', { type: 'button', className: 'btn hb-btn-ghost hb-btn-sm', text: 'View', onClick: () => openCommunityDetailModal(c) }),
            el('button', { type: 'button', className: 'btn hb-btn-ghost hb-btn-sm', text: 'Edit', onClick: () => openCommunityForm(c) }),
            el('button', {
              type: 'button',
              className: 'btn hb-btn-danger hb-btn-sm',
              text: 'Delete',
              onClick: () =>
                openConfirmModal('Delete Community', `Remove "${c.name}" permanently from Firebase?`, async () => {
                  try {
                    showToast(await deleteCommunity(currentUser, c.id));
                    await loadCommunities();
                    await openManageCommunitiesModal();
                  } catch (err) {
                    showToast(formatFriendlyError(err), true);
                  }
                }),
            }),
          ]),
        ])
      );
    }
  } catch (err) {
    clearNode(body);
    body.appendChild(el('h2', { text: 'Manage Communities' }));
    body.appendChild(el('p', { className: 'hb-list-sub', text: formatFriendlyError(err) }));
  }
}

function openProjectDetailModal(project: ProjectItem): void {
  const body = document.getElementById('hbFormModalBody');
  clearNode(body);
  if (!body) return;
  const emailSlot = el('p', { className: 'hb-meta', style: { display: 'none', marginTop: '8px' } });
  const actions: Child[] = [];
  if (!currentUser || project.authorId !== currentUser.uid) {
    if (project.myRequestStatus) {
      actions.push(el('span', { className: statusClass(project.myRequestStatus), text: `Request · ${project.myRequestStatus}` }));
    } else {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: 'Connect',
          onClick: () => {
            if (!currentUser) {
              closeHubModal('hbFormModal');
              promptLogin('Sign in to connect with this project team.');
              return;
            }
            openConnectForm(project);
          },
        })
      );
    }
  }
  if (project.canManage || project.myRequestStatus === 'Accepted') {
    actions.push(
      el('button', {
        type: 'button',
        className: 'btn hb-btn-ghost hb-btn-sm',
        text: 'View Contact',
        onClick: async () => {
          try {
            const email = await fetchProjectContactEmail(project.id);
            emailSlot.textContent = email ? `Contact: ${email}` : 'No contact email on file.';
            emailSlot.style.display = 'block';
          } catch (err) {
            showToast(formatFriendlyError(err), true);
          }
        },
      })
    );
  }
  actions.push(
    makeBookmarkBtn('project', project.id, project.title, project.category, project.isBookmarked, async () => {
      await loadProjects();
      closeHubModal('hbFormModal');
    })
  );
  if (project.canManage && canUserPublish(currentUser)) {
    actions.push(
      el('button', { type: 'button', className: 'btn hb-btn-ghost hb-btn-sm', text: 'Edit', onClick: () => void openProjectEditForm(project) }),
      el('button', {
        type: 'button',
        className: 'btn hb-btn-danger hb-btn-sm',
        text: 'Delete',
        onClick: () =>
          openConfirmModal('Delete Project', `Remove "${project.title}" permanently from Firebase?`, async () => {
            try {
              showToast(await deleteProject(currentUser, project.id));
              await loadProjects();
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          }),
      })
    );
  }
  body.appendChild(el('span', { className: statusClass(project.status), text: project.status }));
  body.appendChild(el('h2', { style: { marginTop: '8px' }, text: project.title }));
  body.appendChild(el('p', { style: { marginTop: '8px', lineHeight: '1.6' }, text: project.description }));
  body.appendChild(el('p', { style: { marginTop: '10px' } }, [el('strong', { text: 'Category: ' }), project.category]));
  body.appendChild(el('p', {}, [el('strong', { text: 'Required Skills: ' }), project.skills]));
  body.appendChild(
    el('p', {
      className: 'hb-meta',
      text: `By ${project.authorName}${project.createdAtMs ? ` · Created ${formatDate(new Date(project.createdAtMs).toISOString())}` : ''}`,
    })
  );
  body.appendChild(emailSlot);
  body.appendChild(el('div', { className: 'hb-card-actions', style: { marginTop: '16px' } }, actions));
  openHubModal('hbFormModal');
}

async function openProjectEditForm(project: ProjectItem): Promise<void> {
  let existingEmail = '';
  try {
    existingEmail = (await fetchProjectContactEmail(project.id)) || '';
  } catch {
    existingEmail = '';
  }
  renderFormModal(
    'Edit FYP Project',
    [
      { name: 'title', label: 'Project Title', required: true, value: project.title },
      {
        name: 'category',
        label: 'Category',
        type: 'select',
        required: true,
        value: project.category,
        options: ['Business', 'Web Development', 'Artificial Intelligence', 'Data Analytics', 'Other'],
      },
      { name: 'status', label: 'Status', type: 'select', required: true, value: project.status, options: ['Open', 'In Progress', 'Completed'] },
      { name: 'description', label: 'Description', type: 'textarea', required: true, value: project.description },
      { name: 'skills', label: 'Skills Needed', value: project.skills },
      { name: 'contactEmail', label: 'Private Contact Email (optional)', type: 'email', value: existingEmail },
    ],
    'Save Changes',
    async (p) => {
      showToast(await updateProject(currentUser, project, p as { title: string; category: string; status: string; description: string; skills?: string; contactEmail?: string }));
      await loadProjects();
    }
  );
}

function inferCvMime(file: File): string {
  if (file.type && CV_ALLOWED_MIMES.has(file.type)) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.txt')) return 'text/plain';
  return '';
}

function openApplyForm(internship: InternshipItem): void {
  const body = document.getElementById('hbFormModalBody');
  clearNode(body);
  if (!body) return;
  const msgId = 'hbFormModalMsg';

  let selectedCvFile: CvUploadInput | null = null;
  let readingFile = false;

  const coverInput = el('textarea', {
    required: true,
    placeholder: 'Introduce yourself and why you are interested...',
  });
  const fileInput = el('input', {
    type: 'file',
    accept: '.pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain',
  });
  const fileInfoHost = el('div');
  const cvUrlInput = el('input', {
    type: 'url',
    placeholder: 'https://drive.google.com/... or hosted CV link',
  });
  const cvSummaryInput = el('textarea', {
    placeholder: 'Optional: paste your education, skills, experience, or CV highlights...',
  });
  const portfolioInput = el('input', {
    type: 'url',
    placeholder: 'https://linkedin.com/in/... or portfolio URL',
  });

  const renderFileInfo = () => {
    clearNode(fileInfoHost);
    if (!selectedCvFile) return;
    const kb = Math.max(1, Math.round(selectedCvFile.fileSize / 1024));
    fileInfoHost.appendChild(
      el('div', { className: 'hb-file-row' }, [
        el('span', { text: `Attached: ${selectedCvFile.fileName} (${kb} KB)` }),
        el('button', {
          type: 'button',
          className: 'hb-link-btn',
          text: 'Remove',
          onClick: () => {
            selectedCvFile = null;
            fileInput.value = '';
            renderFileInfo();
          },
        }),
      ])
    );
  };

  fileInput.addEventListener('change', () => {
    setFormMessage(msgId, '');
    const file = fileInput.files?.[0];
    if (!file) {
      selectedCvFile = null;
      renderFileInfo();
      return;
    }
    const mimeType = inferCvMime(file);
    if (!mimeType) {
      selectedCvFile = null;
      fileInput.value = '';
      renderFileInfo();
      setFormMessage(msgId, 'Please upload a PDF, DOC, DOCX, or TXT file.', true);
      return;
    }
    if (file.size < 1 || file.size > CV_MAX_BYTES) {
      selectedCvFile = null;
      fileInput.value = '';
      renderFileInfo();
      setFormMessage(msgId, 'CV file must be 450 KB or smaller. For larger files, paste a CV link below.', true);
      return;
    }
    readingFile = true;
    const reader = new FileReader();
    reader.onload = () => {
      readingFile = false;
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64Data = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!base64Data || base64Data.length > 620000) {
        selectedCvFile = null;
        fileInput.value = '';
        renderFileInfo();
        setFormMessage(msgId, 'CV file is too large after encoding. Please share a CV link instead.', true);
        return;
      }
      selectedCvFile = {
        fileName: file.name,
        mimeType,
        fileSize: file.size,
        base64Data,
      };
      renderFileInfo();
    };
    reader.onerror = () => {
      readingFile = false;
      selectedCvFile = null;
      fileInput.value = '';
      renderFileInfo();
      setFormMessage(msgId, 'Could not read the selected file. Please try again.', true);
    };
    reader.readAsDataURL(file);
  });

  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn-primary',
    style: { width: '100%' },
    text: 'Submit Application',
  });

  const form = el(
    'form',
    {
      onSubmit: async (e: Event) => {
        e.preventDefault();
        setFormMessage(msgId, '');
        if (readingFile) {
          setFormMessage(msgId, 'Please wait a moment while your CV file finishes loading.', true);
          return;
        }
        submitBtn.disabled = true;
        try {
          const msg = await applyToInternship(currentUser, internship, {
            coverNote: coverInput.value.trim(),
            portfolioUrl: portfolioInput.value.trim(),
            cvUrl: cvUrlInput.value.trim(),
            cvSummary: cvSummaryInput.value.trim(),
            cvFile: selectedCvFile,
          });
          relations.applicationStatusByInternship.set(internship.id, 'Pending');
          closeHubModal('hbFormModal');
          showToast(msg);
          await loadInternships();
        } catch (err) {
          setFormMessage(msgId, formatFriendlyError(err), true);
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    [
      el('div', { className: 'form-group' }, [el('label', { text: 'Short Cover Note' }), coverInput]),
      el('div', { className: 'hb-cv-box' }, [
        el('div', { className: 'hb-cv-box-title', text: 'CV / Resume (Optional — stored privately & sent to publisher)' }),
        el('p', {
          className: 'hb-cv-hint',
          text: `Upload a CV file, share a link, or enter your CV highlights below. A confirmation email is sent to you and your CV & submission verification are prepared for the HUB publisher (${PUBLISHER_EMAIL}).`,
        }),
        el('div', { className: 'form-group' }, [
          el('label', { text: 'Upload CV File (PDF, DOC, DOCX, TXT — max 450 KB)' }),
          fileInput,
          fileInfoHost,
        ]),
        el('div', { className: 'form-group' }, [el('label', { text: 'OR Share CV Link (optional)' }), cvUrlInput]),
        el('div', { className: 'form-group', style: { marginBottom: '0' } }, [
          el('label', { text: 'OR Enter CV Highlights / Summary (optional)' }),
          cvSummaryInput,
        ]),
      ]),
      el('div', { className: 'form-group' }, [el('label', { text: 'Portfolio / LinkedIn URL (optional)' }), portfolioInput]),
      submitBtn,
    ]
  );

  body.appendChild(el('h2', { text: `Apply: ${internship.title}` }));
  body.appendChild(el('div', { id: msgId, className: 'message' }));
  body.appendChild(form);
  openHubModal('hbFormModal');
}

function openConnectForm(project: ProjectItem): void {
  renderFormModal(
    `Connect: ${project.title}`,
    [{ name: 'message', label: 'Message to Project Owner', type: 'textarea', required: true, placeholder: 'Share your skills and how you want to collaborate...' }],
    'Send Request',
    async (p) => {
      const msg = await connectToProject(currentUser, project, p.message || '');
      relations.collabStatusByProject.set(project.id, 'Pending');
      showToast(msg);
      await loadProjects();
    }
  );
}

function openInquiryForm(place: AccommodationItem): void {
  renderFormModal(
    `Inquire: ${place.title}`,
    [
      { name: 'moveInDate', label: 'Preferred Move-in Date (optional)', type: 'date' },
      { name: 'message', label: 'Message', type: 'textarea', required: true, placeholder: 'Ask about availability, rent, or visiting times...' },
    ],
    'Send Inquiry',
    async (p) => {
      const msg = await sendAccommodationInquiry(currentUser, place, p as { message: string; moveInDate?: string });
      relations.inquiryStatusByAccommodation.set(place.id, 'Pending');
      showToast(msg);
      await loadAccommodations();
    }
  );
}

/* =========================================================================
   DASHBOARD MODAL
   ========================================================================= */

interface BillingTabData {
  plans: BillingPlan[];
  mode: 'sandbox' | 'stripe';
  methods: PaymentMethodItem[];
  subscriptions: SubscriptionItem[];
  payments: PaymentRecord[];
}

interface ProfileBillingData {
  subscriptions: SubscriptionItem[];
  payments: PaymentRecord[];
}

function syncPremiumFromProfile(profile: UserProfile): void {
  relations.isPremium = Boolean(profile.isPremium);
  relations.activePlanName = profile.isPremium ? profile.premiumPlan || 'Premium' : '';
}

function findMatchingPayment(sub: SubscriptionItem, payments: PaymentRecord[]): PaymentRecord | null {
  const expectedPayId = paymentIdFromRef(sub.referenceCode || sub.id);
  return (
    payments.find(
      (p) => p.subscriptionId === sub.id || p.referenceCode === sub.referenceCode || p.paymentId === expectedPayId
    ) || null
  );
}

function subscriptionFromPayment(p: PaymentRecord): SubscriptionItem {
  return {
    id: p.subscriptionId,
    userId: p.userId,
    userEmail: p.userEmail,
    userName: p.userName,
    planId: p.planId,
    planName: p.planName,
    interval: p.planId === 'premium_yearly' ? 'yearly' : 'monthly',
    amountPkr: p.amountPkr,
    currency: 'PKR',
    paymentMethodId: p.paymentMethodId,
    paymentMethodSummary: p.paymentMethodSummary,
    billingMode: p.billingMode,
    referenceCode: p.referenceCode,
    status: p.status === 'Completed' ? 'Active' : p.status === 'Failed' ? 'Rejected' : p.status === 'Cancelled' ? 'Cancelled' : 'Pending',
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    createdAtMs: p.createdAtMs,
  };
}

async function openDashboard(activeTab: string): Promise<void> {
  if (!currentUser) {
    promptLogin('Please sign in to open your dashboard.');
    return;
  }
  const body = document.getElementById('hbDashboardModalBody');
  clearNode(body);
  body?.appendChild(el('h2', { text: `${currentUser.fullName} — Dashboard` }));

  if (!currentUser.emailVerified) {
    body?.appendChild(
      el('div', { className: 'hb-banner-warn' }, [
        el('span', { text: `A verification link has been sent to ${currentUser.email}. Open your email, click the link, then click "I have verified" to continue.` }),
        el('div', { className: 'hb-toolbar-right' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary hb-btn-sm',
            text: 'I have verified',
            onClick: async () => {
              const refreshed = await refreshAuthVerification(pendingSignupMeta?.name, pendingSignupMeta?.role);
              if (refreshed) {
                currentUser = refreshed;
                if (refreshed.emailVerified) {
                  pendingSignupMeta = null;
                  relations = await fetchUserRelations(refreshed.uid);
                  syncPremiumFromProfile(refreshed);
                  closeHubModal('hbVerifyModal');
                  await loadAllSections();
                  showToast('Email verified! Welcome to HUB.');
                } else {
                  showToast('Email is not verified yet. Please click the link in your email first.', true);
                }
                renderHeaderAuth();
                updatePublisherToolbars();
                await openDashboard('overview');
              }
            },
          }),
          el('button', {
            type: 'button',
            className: 'btn hb-btn-ghost hb-btn-sm',
            text: 'Resend Email',
            onClick: async () => {
              try {
                const res = await resendVerificationEmail();
                if (res === 'already-verified') {
                  const refreshed = await refreshAuthVerification(pendingSignupMeta?.name, pendingSignupMeta?.role);
                  if (refreshed && refreshed.emailVerified) {
                    currentUser = refreshed;
                    pendingSignupMeta = null;
                    relations = await fetchUserRelations(refreshed.uid);
                    syncPremiumFromProfile(refreshed);
                    closeHubModal('hbVerifyModal');
                    renderHeaderAuth();
                    updatePublisherToolbars();
                    await loadAllSections();
                    showToast('Email verified! Welcome to HUB.');
                    await openDashboard('overview');
                  }
                } else {
                  showToast('Verification email sent.');
                }
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            },
          }),
        ]),
      ])
    );
    openHubModal('hbDashboardModal');
    return;
  }

  body?.appendChild(el('p', { className: 'hb-list-sub', text: 'Loading your account data from Firestore...' }));
  openHubModal('hbDashboardModal');

  try {
    const prevPremium = currentUser.isPremium;
    if (
      auth.currentUser &&
      (activeTab === 'billing' || activeTab === 'profile' || activeTab === 'admin-billing' || activeTab === 'overview')
    ) {
      currentUser = await ensureUserProfile(auth.currentUser);
      syncPremiumFromProfile(currentUser);
    }
    const me = currentUser;
    const [dash, adminUsers, billingData, profileBilling, adminBilling, adminRecords, emailLogs] = await Promise.all([
      fetchDashboardData(me),
      me.role === 'Admin' && activeTab === 'admin' ? listAllUsersAdmin(me) : Promise.resolve([]),
      activeTab === 'billing'
        ? Promise.all([
            fetchBillingPlans(),
            fetchPaymentMethods(me.uid),
            fetchMySubscriptions(me.uid),
            fetchMyPayments(me.uid),
          ]).then(([planRes, methods, subscriptions, payments]) => ({
            plans: planRes.plans,
            mode: planRes.mode,
            methods,
            subscriptions,
            payments,
          }))
        : Promise.resolve<BillingTabData | null>(null),
      activeTab === 'profile'
        ? Promise.all([fetchMySubscriptions(me.uid), fetchMyPayments(me.uid)]).then(([subscriptions, payments]) => ({
            subscriptions,
            payments,
          }))
        : Promise.resolve<ProfileBillingData | null>(null),
      me.role === 'Admin' && activeTab === 'admin-billing'
        ? Promise.all([listAllSubscriptionsAdmin(me), listAllPaymentsAdmin(me)]).then(([subscriptions, payments]) => ({
            subscriptions,
            payments,
          }))
        : Promise.resolve<{ subscriptions: SubscriptionItem[]; payments: PaymentRecord[] }>({
            subscriptions: [],
            payments: [],
          }),
      me.role === 'Admin' && activeTab === 'admin-records'
        ? fetchAdminDatabaseRecords(me)
        : Promise.resolve<AdminDatabaseSnapshot | null>(null),
      activeTab === 'emails' ? fetchEmailLogs(me) : Promise.resolve<EmailLogRecord[]>([]),
    ]);
    relations.unreadNotifications = dash.counts.unreadNotifications;
    renderHeaderAuth();
    if (prevPremium !== me.isPremium) {
      void loadInternships();
    }
    renderDashboardContent(
      dash,
      activeTab,
      adminUsers,
      billingData,
      profileBilling,
      adminBilling.subscriptions,
      adminBilling.payments,
      adminRecords,
      emailLogs
    );
  } catch (err) {
    clearNode(body);
    body?.appendChild(el('h2', { text: 'Dashboard' }));
    body?.appendChild(el('p', { className: 'hb-list-sub', text: formatFriendlyError(err) }));
  }
}

function renderDashboardContent(
  dash: Awaited<ReturnType<typeof fetchDashboardData>>,
  activeTab: string,
  adminUsers: UserProfile[],
  billingData: BillingTabData | null,
  profileBilling: ProfileBillingData | null,
  adminSubscriptions: SubscriptionItem[],
  adminPayments: PaymentRecord[],
  adminRecords: AdminDatabaseSnapshot | null,
  emailLogs: EmailLogRecord[]
): void {
  const me = currentUser!;
  const body = document.getElementById('hbDashboardModalBody');
  clearNode(body);
  if (!body) return;

  body.appendChild(
    el('div', { style: { marginBottom: '12px' } }, [
      el('h2', { style: { marginBottom: '4px' } }, [
        me.fullName,
        relations.isPremium
          ? el('span', {
              className: 'hb-premium-tag',
              style: { marginLeft: '8px', background: '#fef3c7', color: '#92400e', borderColor: '#f59e0b' },
              text: `\u2605 ${relations.activePlanName || 'Premium'}`,
            })
          : null,
      ]),
      el('p', {
        className: 'hb-list-sub',
        text: `${me.email} · Role: ${me.role}`,
      }),
    ])
  );

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'billing', label: relations.isPremium ? '\u2605 Premium & Billing' : 'Premium & Billing' },
    { id: 'activity', label: 'My Activity' },
    { id: 'inbox', label: `Inbox (${dash.counts.incomingTotal})` },
    { id: 'saved', label: `Saved (${dash.counts.bookmarks})` },
    { id: 'notifications', label: `Notifications (${dash.counts.unreadNotifications})` },
    { id: 'emails', label: 'Email Receipts' },
    { id: 'profile', label: 'Profile' },
  ];
  if (me.role === 'Admin') {
    tabs.push({ id: 'admin-records', label: 'Admin Records' });
    tabs.push({ id: 'admin-billing', label: 'Admin Billing' });
    tabs.push({ id: 'admin', label: 'Admin Users' });
  }

  body.appendChild(
    el(
      'div',
      { className: 'hb-tabs' },
      tabs.map((t) =>
        el('button', {
          type: 'button',
          className: `hb-tab ${activeTab === t.id ? 'hb-tab-active' : ''}`,
          text: t.label,
          onClick: () => void openDashboard(t.id),
        })
      )
    )
  );

  const panel = el('div');
  body.appendChild(panel);

  if (activeTab === 'overview') {
    panel.appendChild(
      el('div', { className: 'hb-stat-grid' }, [
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.totalCommunities }), el('span', { text: 'Communities' })]),
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.totalInternships }), el('span', { text: 'Internships' })]),
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.totalProjects }), el('span', { text: 'FYP Projects' })]),
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.totalAccommodations }), el('span', { text: 'Accommodations' })]),
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.applications }), el('span', { text: 'Applications' })]),
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.collaborations }), el('span', { text: 'FYP Requests' })]),
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.inquiries }), el('span', { text: 'Inquiries' })]),
        el('div', { className: 'hb-stat' }, [el('strong', { text: dash.counts.bookmarks }), el('span', { text: 'Saved Items' })]),
      ])
    );

    const actions: Child[] = [];
    if (canUserPublish(me)) {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn hb-btn-ghost hb-btn-sm',
          text: 'Manage Communities',
          style: { borderColor: '#14b8a6', color: '#0f766e' },
          onClick: () => void openManageCommunitiesModal(),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: '+ Create Community',
          onClick: () => openCommunityForm(null),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: '+ Post Internship',
          onClick: () => openInternshipForm(null),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: '+ List Accommodation',
          onClick: () => openAccommodationForm(null),
        })
      );
    }
    actions.push(
      el('button', {
        type: 'button',
        className: 'btn hb-btn-ghost hb-btn-sm',
        text: 'Export My Activity (CSV)',
        onClick: () => {
          const blob = new Blob([buildActivityCsv(dash)], { type: 'text/csv;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.setAttribute('href', url);
          link.setAttribute('download', 'hub-my-activity.csv');
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
      })
    );

    if (me.role === 'Admin' && !dash.isPremiumSeeded) {
      actions.unshift(
        el('button', {
          type: 'button',
          className: 'btn hb-btn-premium hb-btn-sm',
          text: 'Load 4 Starter Premium Internships',
          onClick: async () => {
            try {
              showToast(await seedPremiumInternships(me));
              await loadInternships();
              await openDashboard('overview');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          },
        })
      );
    }
    if (me.role === 'Admin' && !dash.isMoreProjectsSeeded) {
      actions.unshift(
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: 'Load 9 More Shared Projects',
          onClick: async () => {
            try {
              showToast(await seedMoreSharedProjects(me));
              await loadProjects();
              await openDashboard('overview');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          },
        })
      );
    }
    if (me.role === 'Admin' && !dash.isSeeded) {
      actions.unshift(
        el('button', {
          type: 'button',
          className: 'btn btn-orange hb-btn-sm',
          text: 'Initialize Starter Listings',
          onClick: async () => {
            try {
              showToast(await seedStarterCatalog(me));
              await loadAllSections();
              await openDashboard('overview');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          },
        })
      );
    }
    panel.appendChild(el('div', { className: 'hb-card-actions' }, actions));
    return;
  }

  if (activeTab === 'billing' && billingData) {
    renderBillingTab(panel, me, billingData);
    return;
  }

  if (activeTab === 'emails') {
    renderEmailLogsTab(panel, me, emailLogs);
    return;
  }

  if (activeTab === 'admin-records' && me.role === 'Admin' && adminRecords) {
    renderAdminRecordsTab(panel, adminRecords);
    return;
  }

  if (activeTab === 'admin-billing' && me.role === 'Admin') {
    renderAdminBillingTab(panel, me, adminSubscriptions, adminPayments, dash.isPremiumSeeded);
    return;
  }

  if (activeTab === 'activity') {
    panel.appendChild(el('h3', { className: 'hb-subhead', text: 'Joined Communities' }));
    if (!dash.joinedCommunities.length) panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No joined communities yet.' }));
    for (const c of dash.joinedCommunities) {
      panel.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', {}, [
            el('div', { className: 'hb-list-title', text: c.name }),
            el('div', { className: 'hb-list-sub', text: `Category: ${c.category} · Joined ${formatDate(c.createdAt)}` }),
          ]),
          el('span', { className: statusClass('Accepted'), text: 'Joined' }),
        ])
      );
    }

    panel.appendChild(el('h3', { className: 'hb-subhead', text: 'Internship Applications' }));
    if (!dash.myApplications.length) panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No applications submitted yet.' }));
    for (const a of dash.myApplications) {
      panel.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', {}, [
            el('div', { className: 'hb-list-title' }, [
              `${a.title} — ${a.company}`,
              a.isPriority ? el('span', { className: 'hb-priority-tag', text: '\u2605 Priority' }) : null,
            ]),
            el('div', { className: 'hb-list-sub', text: `${a.type} · ${formatDate(a.createdAt)}` }),
            buildCvRow(a),
          ]),
          el('div', { className: 'hb-toolbar-right' }, [
            el('span', { className: statusClass(a.status), text: a.status }),
          ]),
        ])
      );
    }

    panel.appendChild(el('h3', { className: 'hb-subhead', text: 'FYP Collaboration Requests' }));
    if (!dash.myCollaborations.length) panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No collaboration requests sent yet.' }));
    for (const p of dash.myCollaborations) {
      const contactSpan = el('span', { className: 'hb-list-sub' });
      panel.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', {}, [
            el('div', { className: 'hb-list-title', text: p.title }),
            el('div', { className: 'hb-list-sub', text: p.category }),
            contactSpan,
          ]),
          el('div', { className: 'hb-toolbar-right' }, [
            p.status === 'Accepted'
              ? el('button', {
                  type: 'button',
                  className: 'btn hb-btn-ghost hb-btn-sm',
                  text: 'Reveal Email',
                  onClick: async () => {
                    try {
                      const email = await fetchProjectContactEmail(p.projectId);
                      contactSpan.textContent = email ? `Contact: ${email}` : 'No contact email set.';
                    } catch (err) {
                      showToast(formatFriendlyError(err), true);
                    }
                  },
                })
              : null,
            el('span', { className: statusClass(p.status), text: p.status }),
          ]),
        ])
      );
    }

    panel.appendChild(el('h3', { className: 'hb-subhead', text: 'Accommodation Inquiries' }));
    if (!dash.myInquiries.length) panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No inquiries sent yet.' }));
    for (const q of dash.myInquiries) {
      panel.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', {}, [
            el('div', { className: 'hb-list-title' }, [
              `${q.title} (${q.city ? `${q.city} — ${q.area}` : q.area})`,
              q.isPriority ? el('span', { className: 'hb-priority-tag', text: '\u2605 Priority' }) : null,
            ]),
            el('div', { className: 'hb-list-sub', text: q.message }),
          ]),
          el('span', { className: statusClass(q.status), text: q.status }),
        ])
      );
    }
    return;
  }

  if (activeTab === 'inbox') {
    if (!dash.counts.incomingTotal && !dash.incomingMembers.length) {
      panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No incoming applications, collaboration requests, inquiries, or community joins yet.' }));
      return;
    }

    const statusSelect = (current: string, options: string[], onChange: (val: string) => Promise<void>) =>
      el(
        'select',
        {
          className: 'hb-sort',
          onChange: async (e: Event) => {
            try {
              await onChange((e.target as HTMLSelectElement).value);
              await openDashboard('inbox');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
              await openDashboard('inbox');
            }
          },
        },
        options.map((opt) => el('option', { value: opt, text: opt, selected: opt === current }))
      );

    if (dash.incomingApplications.length) {
      panel.appendChild(el('h3', { className: 'hb-subhead', text: 'Internship Applications Received' }));
      for (const a of dash.incomingApplications) {
        panel.appendChild(
          el('div', { className: 'hb-list-row' }, [
            el('div', { style: { flex: '1', minWidth: '220px' } }, [
              el('div', { className: 'hb-list-title' }, [
                `${a.senderName} → ${a.listingTitle}`,
                a.isPriority ? el('span', { className: 'hb-priority-tag', text: '\u2605 Priority' }) : null,
              ]),
              el('div', { className: 'hb-list-sub', text: `${a.senderEmail} · ${a.coverNote}` }),
              buildCvRow(a),
              a.cvSummary ? el('div', { className: 'hb-cv-summary', text: a.cvSummary }) : null,
              safeUrl(a.portfolioUrl)
                ? el('div', { style: { marginTop: '4px' } }, el('a', { className: 'hb-link-btn', href: a.portfolioUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Open Portfolio' }))
                : null,
            ]),
            statusSelect(a.status, ['Pending', 'Reviewed', 'Accepted', 'Rejected'], async (val) => {
              showToast(await updateApplicationStatus(me, a.id, a.userId, a.listingTitle, val, a.senderEmail, a.senderName));
            }),
          ])
        );
      }
    }

    if (dash.incomingCollaborations.length) {
      panel.appendChild(el('h3', { className: 'hb-subhead', text: 'FYP Collaboration Requests Received' }));
      for (const c of dash.incomingCollaborations) {
        panel.appendChild(
          el('div', { className: 'hb-list-row' }, [
            el('div', {}, [
              el('div', { className: 'hb-list-title', text: `${c.senderName} → ${c.listingTitle}` }),
              el('div', { className: 'hb-list-sub', text: `${c.senderEmail} · ${c.message}` }),
            ]),
            statusSelect(c.status, ['Pending', 'Accepted', 'Declined'], async (val) => {
              showToast(await updateCollaborationStatus(me, c.id, c.userId, c.listingTitle, val, c.senderEmail, c.senderName));
            }),
          ])
        );
      }
    }

    if (dash.incomingInquiries.length) {
      panel.appendChild(el('h3', { className: 'hb-subhead', text: 'Accommodation Inquiries Received' }));
      for (const q of dash.incomingInquiries) {
        panel.appendChild(
          el('div', { className: 'hb-list-row' }, [
            el('div', {}, [
              el('div', { className: 'hb-list-title' }, [
                `${q.senderName} → ${q.listingTitle}`,
                q.isPriority ? el('span', { className: 'hb-priority-tag', text: '\u2605 Priority' }) : null,
              ]),
              el('div', {
                className: 'hb-list-sub',
                text: `${q.senderEmail}${q.moveInDate ? ` · Move-in: ${q.moveInDate}` : ''} · ${q.message}`,
              }),
            ]),
            statusSelect(q.status, ['Pending', 'Replied', 'Closed'], async (val) => {
              showToast(await updateInquiryStatus(me, q.id, q.userId, q.listingTitle, val, q.senderEmail, q.senderName));
            }),
          ])
        );
      }
    }

    if (dash.incomingMembers.length) {
      panel.appendChild(el('h3', { className: 'hb-subhead', text: `Community Members (${dash.incomingMembers.length})` }));
      const mBody = el('tbody');
      for (const m of dash.incomingMembers) {
        mBody.appendChild(
          el('tr', {}, [
            el('td', { text: m.userName || 'HUB Member' }),
            el('td', { text: m.userEmail || '—' }),
            el('td', { text: m.communityName }),
            el('td', { text: formatDate(m.createdAt) }),
          ])
        );
      }
      panel.appendChild(
        el(
          'div',
          { className: 'hb-table-wrap' },
          el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Member' }),
              el('th', { text: 'Email' }),
              el('th', { text: 'Community' }),
              el('th', { text: 'Joined' }),
            ])),
            mBody,
          ])
        )
      );
    }
    return;
  }

  if (activeTab === 'saved') {
    if (!dash.bookmarks.length) {
      panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No saved items yet.' }));
      return;
    }
    const sectionMap: Record<string, string> = { community: '#communities', internship: '#internships', project: '#fyp', accommodation: '#accommodation' };
    for (const b of dash.bookmarks) {
      panel.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', {}, [
            el('div', { className: 'hb-list-title', text: b.title }),
            el('div', { className: 'hb-list-sub', text: `${b.itemType} · ${b.subtitle}` }),
          ]),
          el('div', { className: 'hb-toolbar-right' }, [
            el('a', { className: 'btn hb-btn-ghost hb-btn-sm', href: sectionMap[b.itemType] || '#home', text: 'View', onClick: () => closeHubModal('hbDashboardModal') }),
            el('button', {
              type: 'button',
              className: 'btn hb-btn-danger hb-btn-sm',
              text: 'Remove',
              onClick: async () => {
                await toggleBookmark(me, b, true);
                relations.bookmarkKeys.delete(`${b.itemType}_${b.itemId}`);
                await loadAllSections();
                await openDashboard('saved');
              },
            }),
          ]),
        ])
      );
    }
    return;
  }

  if (activeTab === 'notifications') {
    if (dash.counts.unreadNotifications > 0) {
      panel.appendChild(
        el(
          'div',
          { style: { marginBottom: '12px' } },
          el('button', {
            type: 'button',
            className: 'btn btn-primary hb-btn-sm',
            text: 'Mark All Read',
            onClick: async () => {
              await markAllNotificationsRead(me);
              await openDashboard('notifications');
            },
          })
        )
      );
    }
    if (!dash.notifications.length) {
      panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No notifications yet.' }));
      return;
    }
    for (const n of dash.notifications) {
      panel.appendChild(
        el('div', { className: `hb-list-row ${n.isRead ? '' : 'hb-list-row-unread'}` }, [
          el('div', {}, [el('div', { className: 'hb-list-title', text: n.title }), el('div', { className: 'hb-list-sub', text: n.body })]),
          el('span', { className: 'hb-list-sub', text: formatDate(n.createdAt) }),
        ])
      );
    }
    return;
  }

  if (activeTab === 'profile') {
    if (me.isPremium) {
      const mySubs = profileBilling?.subscriptions || [];
      const myPayments = profileBilling?.payments || [];
      const activeSub = mySubs.find((s) => s.status === 'Active') || null;
      const latestSub = activeSub || mySubs[0] || null;
      const matchedPay = latestSub ? findMatchingPayment(latestSub, myPayments) : myPayments[0] || null;
      const receiptSub = latestSub || (matchedPay ? subscriptionFromPayment(matchedPay) : null);
      const benefits = me.premiumBenefits.length > 0 ? me.premiumBenefits : [...PREMIUM_BENEFITS];
      const premActions: Child[] = [];
      if (receiptSub) {
        premActions.push(
          el('button', {
            type: 'button',
            className: 'btn hb-btn-ghost hb-btn-sm',
            text: 'Download Receipt (.txt)',
            onClick: () =>
              downloadTextFile(
                `${matchedPay?.receiptNumber || receiptSub.referenceCode}.txt`,
                buildReceiptText(receiptSub, me, matchedPay)
              ),
          })
        );
      }
      if (activeSub) {
        premActions.push(
          el('button', {
            type: 'button',
            className: 'btn hb-btn-danger hb-btn-sm',
            text: 'Cancel Subscription',
            onClick: () =>
              openConfirmModal(
                'Cancel Subscription',
                `Cancel ${activeSub.planName} (${activeSub.referenceCode})? Your Gold Premium badge, priority review visibility, and Premium internships will be removed.`,
                async () => {
                  try {
                    showToast(await cancelMySubscription(me, activeSub.id));
                    await openDashboard('profile');
                  } catch (err) {
                    showToast(formatFriendlyError(err), true);
                  }
                },
                'Confirm Cancel',
                true
              ),
          })
        );
      }
      premActions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: 'Manage Billing',
          onClick: () => void openDashboard('billing'),
        })
      );
      panel.appendChild(
        el('div', { className: 'hb-profile-premium' }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } }, [
            el('strong', { style: { fontSize: '16px', color: '#0b2545' }, text: me.premiumPlan || activeSub?.planName || 'Premium Membership' }),
            el('span', { className: 'hb-priority-tag', style: { marginLeft: '0' }, text: '\u2605 Gold Premium Member' }),
          ]),
          el(
            'ul',
            { className: 'hb-plan-list', style: { marginTop: '4px', marginBottom: '12px', color: '#78350f', listStyle: 'none', marginLeft: '0' } },
            benefits.map((b) => el('li', { text: `\u2713 ${b}` }))
          ),
          el('div', { className: 'hb-card-actions' }, premActions),
        ])
      );
    }
    const pMsg = el('div', { id: 'hbProfileMsg', className: 'message' });
    const fName = el('input', { type: 'text', required: true, value: me.fullName });
    const fRoleReq = el(
      'select',
      {},
      ['Student', 'Professional', 'Entrepreneur', 'Organization'].map((r) =>
        el('option', { value: r, text: r, selected: r === me.requestedRole })
      )
    );
    const fOrg = el('input', { type: 'text', value: me.universityOrOrg, placeholder: 'University or Organization' });
    const fSkills = el('input', { type: 'text', value: me.skills, placeholder: 'Example: SQL, Firebase, React' });
    const fBio = el('textarea', { value: me.bio, placeholder: 'Short bio' });
    panel.appendChild(pMsg);
    panel.appendChild(
      el(
        'form',
        {
          onSubmit: async (e: Event) => {
            e.preventDefault();
            setFormMessage('hbProfileMsg', '');
            try {
              currentUser = await updateMyProfile(currentUser || me, {
                fullName: fName.value,
                requestedRole: fRoleReq.value,
                universityOrOrg: fOrg.value,
                skills: fSkills.value,
                bio: fBio.value,
              });
              renderHeaderAuth();
              setFormMessage('hbProfileMsg', 'Profile updated.', false);
              showToast('Profile saved.');
            } catch (err) {
              setFormMessage('hbProfileMsg', formatFriendlyError(err), true);
            }
          },
        },
        [
          el('div', { className: 'form-group' }, [el('label', { text: 'Full Name' }), fName]),
          el('div', { className: 'form-group' }, [el('label', { text: 'Requested Role (Admin reviews upgrades)' }), fRoleReq]),
          el('div', { className: 'form-group' }, [el('label', { text: 'University / Organization' }), fOrg]),
          el('div', { className: 'form-group' }, [el('label', { text: 'Skills' }), fSkills]),
          el('div', { className: 'form-group' }, [el('label', { text: 'Bio' }), fBio]),
          el('button', { type: 'submit', className: 'btn btn-primary hb-btn-sm', text: 'Save Profile' }),
        ]
      )
    );

    panel.appendChild(el('h3', { className: 'hb-subhead', style: { marginTop: '22px' }, text: 'Delete Account' }));
    panel.appendChild(
      el('button', {
        type: 'button',
        className: 'btn hb-btn-danger hb-btn-sm',
        text: 'Delete My Account',
        onClick: () =>
          openConfirmModal('Delete Account', 'Permanently delete your profile and Firebase account? (Requires recent sign-in.)', async () => {
            try {
              await deleteMyAccount(currentUser || me);
              await enqueueAuthSync(null);
              showToast('Account deleted.');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          }),
      })
    );
    return;
  }

  if (activeTab === 'admin' && me.role === 'Admin') {
    if (!adminUsers.length) {
      panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No users found.' }));
      return;
    }
    const tbody = el('tbody');
    for (const u of adminUsers) {
      const roleSel = el(
        'select',
        {
          className: 'hb-sort',
          disabled: u.uid === me.uid,
          onChange: async (e: Event) => {
            try {
              showToast(await adminUpdateUser(me, u.uid, { role: (e.target as HTMLSelectElement).value as UserRole }));
              await openDashboard('admin');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
              await openDashboard('admin');
            }
          },
        },
        ALL_ROLES.map((r) => el('option', { value: r, text: r, selected: r === u.role }))
      );
      tbody.appendChild(
        el('tr', {}, [
          el('td', { text: u.fullName }),
          el('td', { text: u.email }),
          el('td', { text: u.requestedRole }),
          el('td', {}, roleSel),
          el('td', { text: u.isActive ? 'Active' : 'Disabled' }),
          el(
            'td',
            {},
            el('button', {
              type: 'button',
              className: `btn hb-btn-sm ${u.isActive ? 'hb-btn-danger' : 'btn-primary'}`,
              text: u.isActive ? 'Deactivate' : 'Activate',
              disabled: u.uid === me.uid,
              onClick: async () => {
                try {
                  showToast(await adminUpdateUser(me, u.uid, { isActive: !u.isActive }));
                  await openDashboard('admin');
                } catch (err) {
                  showToast(formatFriendlyError(err), true);
                }
              },
            })
          ),
        ])
      );
    }
    panel.appendChild(
      el(
        'div',
        { className: 'hb-table-wrap' },
        el('table', { className: 'hb-table' }, [
          el(
            'thead',
            {},
            el('tr', {}, [
              el('th', { text: 'Name' }),
              el('th', { text: 'Email' }),
              el('th', { text: 'Requested' }),
              el('th', { text: 'Assigned Role' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Action' }),
            ])
          ),
          tbody,
        ])
      )
    );
  }
}

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadCvFile(applicationId: string, fallbackName: string): Promise<void> {
  try {
    const file = await downloadApplicationCv(applicationId);
    const binary = atob(file.base64Data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: file.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', file.fileName || fallbackName || 'cv.pdf');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    showToast(formatFriendlyError(err), true);
  }
}

function buildCvRow(app: {
  id: string;
  hasCvFile?: boolean;
  cvFileName?: string;
  cvUrl?: string;
  cvSummary?: string;
}): HTMLElement | null {
  const items: Child[] = [];
  if (app.hasCvFile) {
    items.push(
      el('button', {
        type: 'button',
        className: 'btn hb-btn-ghost hb-btn-sm',
        text: `Download CV (${app.cvFileName || 'file'})`,
        onClick: () => void downloadCvFile(app.id, app.cvFileName || 'cv.pdf'),
      })
    );
  }
  if (app.cvUrl && safeUrl(app.cvUrl)) {
    items.push(
      el('a', {
        className: 'hb-link-btn',
        href: app.cvUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: 'Open CV Link',
      })
    );
  }
  if (app.cvSummary) {
    items.push(el('span', { className: 'hb-cv-badge', text: 'CV Entered' }));
  }
  if (items.length === 0) return null;
  return el('div', { className: 'hb-cv-row' }, items);
}

function renderAdminRecordsTab(panel: HTMLElement, records: AdminDatabaseSnapshot): void {
  panel.appendChild(
    el('div', { className: 'hb-stat-grid' }, [
      el('div', { className: 'hb-stat' }, [el('strong', { text: records.communities.length }), el('span', { text: 'Communities' })]),
      el('div', { className: 'hb-stat' }, [el('strong', { text: records.internships.length }), el('span', { text: 'Internships' })]),
      el('div', { className: 'hb-stat' }, [el('strong', { text: records.applications.length }), el('span', { text: 'Applications' })]),
      el('div', { className: 'hb-stat' }, [el('strong', { text: records.memberships.length }), el('span', { text: 'Community Joins' })]),
      el('div', { className: 'hb-stat' }, [el('strong', { text: records.projects.length }), el('span', { text: 'FYP Projects' })]),
      el('div', { className: 'hb-stat' }, [el('strong', { text: records.accommodations.length }), el('span', { text: 'Accommodations' })]),
    ])
  );

  const subtabsHost = el('div', { className: 'hb-subtabs' });
  const contentHost = el('div');
  panel.appendChild(subtabsHost);
  panel.appendChild(contentHost);

  const sections: Array<{ id: typeof adminRecordsSection; label: string }> = [
    { id: 'all', label: 'All Records' },
    { id: 'communities', label: `Communities (${records.communities.length})` },
    { id: 'internships', label: `Internships & CVs (${records.internships.length} / ${records.applications.length})` },
    { id: 'fyp', label: `FYP Projects (${records.projects.length})` },
    { id: 'accommodations', label: `Accommodations (${records.accommodations.length})` },
  ];

  const renderSection = () => {
    clearNode(subtabsHost);
    clearNode(contentHost);
    for (const s of sections) {
      subtabsHost.appendChild(
        el('button', {
          type: 'button',
          className: `hb-subtab ${adminRecordsSection === s.id ? 'hb-subtab-active' : ''}`,
          text: s.label,
          onClick: () => {
            adminRecordsSection = s.id;
            renderSection();
          },
        })
      );
    }

    if (adminRecordsSection === 'all' || adminRecordsSection === 'internships') {
      contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `Internship Listings (${records.internships.length})` }));
      if (!records.internships.length) {
        contentHost.appendChild(el('p', { className: 'hb-list-sub', text: 'No internship listings saved yet.' }));
      } else {
        const ibody = el('tbody');
        for (const item of records.internships) {
          ibody.appendChild(
            el('tr', {}, [
              el('td', {}, [
                el('strong', { text: item.title }),
                item.isPremium ? el('span', { className: 'hb-priority-tag', text: '\u2605 Premium' }) : null,
              ]),
              el('td', { text: item.company }),
              el('td', { text: `${item.type}${item.location ? ` · ${item.location}` : ''}` }),
              el('td', { text: item.authorName }),
              el('td', {}, el('button', {
                type: 'button',
                className: 'btn hb-btn-danger hb-btn-sm',
                text: 'Delete',
                onClick: () =>
                  openConfirmModal('Delete Internship (Admin)', `Remove "${item.title}" permanently from Firebase?`, async () => {
                    try {
                      showToast(await deleteInternship(currentUser, item.id, item.isPremium));
                      await loadInternships();
                      await openDashboard('admin-records');
                    } catch (err) {
                      showToast(formatFriendlyError(err), true);
                    }
                  }),
              })),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Role' }),
              el('th', { text: 'Company' }),
              el('th', { text: 'Type / Location' }),
              el('th', { text: 'Posted By' }),
              el('th', { text: 'Action' }),
            ])),
            ibody,
          ]))
        );
      }
    }

    if (adminRecordsSection === 'all' || adminRecordsSection === 'internships') {
      contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `Internship Applications & CVs (${records.applications.length})` }));
      if (!records.applications.length) {
        contentHost.appendChild(el('p', { className: 'hb-list-sub', text: 'No internship applications recorded yet.' }));
      } else {
        const tbody = el('tbody');
        for (const a of records.applications) {
          const cvCell = el('td');
          const cvRow = buildCvRow(a);
          if (cvRow) cvCell.appendChild(cvRow);
          if (a.cvSummary) cvCell.appendChild(el('div', { className: 'hb-cv-summary', text: a.cvSummary.slice(0, 260) }));
          if (!cvRow && !a.cvSummary) cvCell.appendChild(el('span', { className: 'hb-list-sub', text: 'No CV attached' }));
          tbody.appendChild(
            el('tr', {}, [
              el('td', {}, [
                el('strong', { text: a.applicantName }),
                a.isPriority ? el('span', { className: 'hb-priority-tag', text: '\u2605' }) : null,
                el('div', { className: 'hb-list-sub', text: a.applicantEmail }),
              ]),
              el('td', {}, [
                el('strong', { text: a.internshipTitle }),
                el('div', { className: 'hb-list-sub', text: `${a.company} · ${a.internshipType}` }),
              ]),
              cvCell,
              el('td', { text: a.coverNote.slice(0, 140) }),
              el('td', {}, el('span', { className: statusClass(a.status), text: a.status })),
              el('td', { text: formatDate(a.createdAt) }),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Applicant' }),
              el('th', { text: 'Internship' }),
              el('th', { text: 'CV Details' }),
              el('th', { text: 'Cover Note' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Date' }),
            ])),
            tbody,
          ]))
        );
      }
    }

    if (adminRecordsSection === 'all' || adminRecordsSection === 'communities') {
      contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `Community Listings (${records.communities.length})` }));
      if (!records.communities.length) {
        contentHost.appendChild(el('p', { className: 'hb-list-sub', text: 'No communities saved yet.' }));
      } else {
        const cbody = el('tbody');
        for (const c of records.communities) {
          cbody.appendChild(
            el('tr', {}, [
              el('td', { text: c.name }),
              el('td', { text: c.category }),
              el('td', { text: String(c.memberCount) }),
              el('td', { text: c.authorName }),
              el('td', {}, el('button', {
                type: 'button',
                className: 'btn hb-btn-danger hb-btn-sm',
                text: 'Delete',
                onClick: () =>
                  openConfirmModal('Delete Community (Admin)', `Remove "${c.name}" permanently from Firebase?`, async () => {
                    try {
                      showToast(await deleteCommunity(currentUser, c.id));
                      await loadCommunities();
                      await openDashboard('admin-records');
                    } catch (err) {
                      showToast(formatFriendlyError(err), true);
                    }
                  }),
              })),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Name' }),
              el('th', { text: 'Category' }),
              el('th', { text: 'Members' }),
              el('th', { text: 'Created By' }),
              el('th', { text: 'Action' }),
            ])),
            cbody,
          ]))
        );
      }
      contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `Community Memberships (${records.memberships.length})` }));
      if (!records.memberships.length) {
        contentHost.appendChild(el('p', { className: 'hb-list-sub', text: 'No community memberships recorded yet.' }));
      } else {
        const tbody = el('tbody');
        for (const m of records.memberships) {
          tbody.appendChild(
            el('tr', {}, [
              el('td', { text: m.userName || 'HUB Member' }),
              el('td', { text: m.userEmail || '—' }),
              el('td', { text: m.communityName }),
              el('td', { text: m.communityCategory }),
              el('td', { text: formatDate(m.createdAt) }),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Member Name' }),
              el('th', { text: 'Email' }),
              el('th', { text: 'Community' }),
              el('th', { text: 'Category' }),
              el('th', { text: 'Joined' }),
            ])),
            tbody,
          ]))
        );
      }
    }

    if (adminRecordsSection === 'all' || adminRecordsSection === 'fyp') {
      contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `FYP Projects (${records.projects.length})` }));
      if (!records.projects.length) {
        contentHost.appendChild(el('p', { className: 'hb-list-sub', text: 'No FYP projects saved yet.' }));
      } else {
        const tbody = el('tbody');
        for (const p of records.projects) {
          const contactCell = el('td');
          const revealBtn = el('button', {
            type: 'button',
            className: 'hb-link-btn',
            text: 'Reveal Email',
            onClick: async () => {
              try {
                const email = await fetchProjectContactEmail(p.id);
                clearNode(contactCell);
                contactCell.textContent = email || 'Not set';
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            },
          });
          contactCell.appendChild(revealBtn);
          tbody.appendChild(
            el('tr', {}, [
              el('td', {}, [
                el('strong', { text: p.title }),
                el('div', { className: 'hb-list-sub', text: p.description.slice(0, 140) }),
              ]),
              el('td', { text: p.category }),
              el('td', { text: p.authorName }),
              el('td', { text: p.skills }),
              el('td', {}, el('span', { className: statusClass(p.status), text: p.status })),
              contactCell,
              el('td', {}, el('button', {
                type: 'button',
                className: 'btn hb-btn-danger hb-btn-sm',
                text: 'Delete',
                onClick: () =>
                  openConfirmModal('Delete FYP Project (Admin)', `Remove "${p.title}" permanently from Firebase?`, async () => {
                    try {
                      showToast(await deleteProject(currentUser, p.id));
                      await loadProjects();
                      await openDashboard('admin-records');
                    } catch (err) {
                      showToast(formatFriendlyError(err), true);
                    }
                  }),
              })),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Project' }),
              el('th', { text: 'Category' }),
              el('th', { text: 'Author' }),
              el('th', { text: 'Skills' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Contact' }),
              el('th', { text: 'Action' }),
            ])),
            tbody,
          ]))
        );
      }

      if (records.collaborations.length) {
        contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `FYP Collaboration Requests (${records.collaborations.length})` }));
        const cBody = el('tbody');
        for (const c of records.collaborations) {
          cBody.appendChild(
            el('tr', {}, [
              el('td', {}, [el('strong', { text: c.senderName }), el('div', { className: 'hb-list-sub', text: c.senderEmail })]),
              el('td', { text: c.projectTitle }),
              el('td', { text: c.message.slice(0, 140) }),
              el('td', {}, el('span', { className: statusClass(c.status), text: c.status })),
              el('td', { text: formatDate(c.createdAt) }),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Sender' }),
              el('th', { text: 'Project' }),
              el('th', { text: 'Message' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Date' }),
            ])),
            cBody,
          ]))
        );
      }
    }

    if (adminRecordsSection === 'all' || adminRecordsSection === 'accommodations') {
      contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `Accommodations (${records.accommodations.length})` }));
      if (!records.accommodations.length) {
        contentHost.appendChild(el('p', { className: 'hb-list-sub', text: 'No accommodation listings saved yet.' }));
      } else {
        const tbody = el('tbody');
        for (const a of records.accommodations) {
          tbody.appendChild(
            el('tr', {}, [
              el('td', { text: a.title }),
              el('td', { text: a.city || '—' }),
              el('td', { text: a.area }),
              el('td', { text: a.type }),
              el('td', { text: formatAroundPkrRent(a.monthlyRent) || '—' }),
              el('td', { text: a.authorName }),
              el('td', {}, el('button', {
                type: 'button',
                className: 'btn hb-btn-danger hb-btn-sm',
                text: 'Delete',
                onClick: () =>
                  openConfirmModal('Delete Accommodation (Admin)', `Remove "${a.title}" permanently from Firebase?`, async () => {
                    try {
                      showToast(await deleteAccommodation(currentUser, a.id));
                      await loadAccommodations();
                      await openDashboard('admin-records');
                    } catch (err) {
                      showToast(formatFriendlyError(err), true);
                    }
                  }),
              })),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Listing' }),
              el('th', { text: 'City' }),
              el('th', { text: 'Sub-Area' }),
              el('th', { text: 'Type' }),
              el('th', { text: 'Rent (Approx.)' }),
              el('th', { text: 'Posted By' }),
              el('th', { text: 'Action' }),
            ])),
            tbody,
          ]))
        );
      }

      if (records.inquiries.length) {
        contentHost.appendChild(el('h3', { className: 'hb-subhead', text: `Accommodation Inquiries (${records.inquiries.length})` }));
        const iBody = el('tbody');
        for (const q of records.inquiries) {
          iBody.appendChild(
            el('tr', {}, [
              el('td', {}, [el('strong', { text: q.senderName }), el('div', { className: 'hb-list-sub', text: q.senderEmail })]),
              el('td', { text: q.accommodationTitle }),
              el('td', { text: q.city ? `${q.city} — ${q.area}` : q.area }),
              el('td', { text: q.moveInDate || '—' }),
              el('td', { text: q.message.slice(0, 120) }),
              el('td', {}, el('span', { className: statusClass(q.status), text: q.status })),
            ])
          );
        }
        contentHost.appendChild(
          el('div', { className: 'hb-table-wrap' }, el('table', { className: 'hb-table' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Sender' }),
              el('th', { text: 'Listing' }),
              el('th', { text: 'Location' }),
              el('th', { text: 'Move-In' }),
              el('th', { text: 'Message' }),
              el('th', { text: 'Status' }),
            ])),
            iBody,
          ]))
        );
      }
    }
  };

  renderSection();
}

function renderEmailLogsTab(panel: HTMLElement, me: UserProfile, logs: EmailLogRecord[]): void {
  const isAdmin = me.role === 'Admin';
  panel.appendChild(
    el('div', { className: 'hb-banner-info' }, [
      el('strong', {
        text: isAdmin
          ? `Publisher Verification & User Confirmation Emails (${PUBLISHER_EMAIL})`
          : 'Your Verification & Confirmation Email Receipts',
      }),
      el('div', {
        style: { marginTop: '4px' },
        text: isAdmin
          ? 'Every internship application (with CV details), shared project idea, collaboration request, community join, accommodation inquiry, and status update logs a confirmation email for the user and a verification copy for the publisher.'
          : `Whenever you apply, share a project, join a community, or send an inquiry, HUB logs a confirmation receipt here (Received → Processing → Confirmed) and prepares a verification copy for ${PUBLISHER_EMAIL}.`,
      }),
    ])
  );

  if (!logs.length) {
    panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No verification or confirmation email receipts yet.' }));
    return;
  }

  for (const log of logs) {
    const detailsBox = el('pre', {
      className: 'hb-cv-summary',
      style: { display: 'none', whiteSpace: 'pre-wrap', fontFamily: 'inherit', marginTop: '8px' },
      text: log.bodyText,
    });
    const toggleBtn = el('button', {
      type: 'button',
      className: 'btn hb-btn-ghost hb-btn-sm',
      text: 'View Email',
      onClick: () => {
        const shown = detailsBox.style.display !== 'none';
        detailsBox.style.display = shown ? 'none' : 'block';
        toggleBtn.textContent = shown ? 'View Email' : 'Hide Email';
      },
    });
    const actions: Child[] = [
      el('span', { className: statusClass(log.stage), style: { marginBottom: '0' }, text: log.stage }),
      toggleBtn,
    ];
    if (log.cvUrl && safeUrl(log.cvUrl)) {
      actions.push(
        el('a', {
          className: 'hb-link-btn',
          href: log.cvUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: 'Open CV Link',
        })
      );
    }

    panel.appendChild(
      el('div', { className: 'hb-list-row', style: { flexDirection: 'column', alignItems: 'stretch' } }, [
        el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' } }, [
          el('div', { style: { flex: '1', minWidth: '220px' } }, [
            el('div', { className: 'hb-list-title', text: log.subject }),
            el('div', {
              className: 'hb-list-sub',
              text: `${log.recipientRole === 'publisher' ? 'To Publisher' : 'To Member'}: ${log.recipientEmail} · Ref: ${log.referenceCode} · ${log.deliveryStatus}${log.hasCvAttachment ? ` · CV: ${log.cvFileName}` : ''} · ${formatDate(log.createdAt)}`,
            }),
          ]),
          el('div', { className: 'hb-toolbar-right' }, actions),
        ]),
        detailsBox,
      ])
    );
  }
}

function renderBillingTab(panel: HTMLElement, me: UserProfile, data: BillingTabData): void {
  const activeSub = data.subscriptions.find((s) => s.status === 'Active');
  if (activeSub) {
    const activePayment = findMatchingPayment(activeSub, data.payments);
    panel.appendChild(
      el('div', { className: 'hb-banner-premium' }, [
        el('div', {}, [
          el('div', { style: { fontSize: '12px', color: '#fde68a', fontWeight: 'bold' }, text: 'MEMBERSHIP STATUS' }),
          el('div', { style: { fontSize: '19px', fontWeight: 'bold', marginTop: '2px' }, text: `\u2605 ${activeSub.planName} — Active` }),
          el('div', {
            style: { fontSize: '13px', color: '#cbd5e1', marginTop: '4px' },
            text: `PKR ${activeSub.amountPkr.toLocaleString()} / ${activeSub.interval} · Ref: ${activeSub.referenceCode} · ${activeSub.paymentMethodSummary}`,
          }),
        ]),
        el('button', {
          type: 'button',
          className: 'btn hb-btn-ghost hb-btn-sm',
          text: 'Download Receipt',
          onClick: () =>
            downloadTextFile(
              `${activePayment?.receiptNumber || activeSub.referenceCode}.txt`,
              buildReceiptText(activeSub, me, activePayment)
            ),
        }),
      ])
    );
  } else {
    panel.appendChild(
      el('div', { className: 'hb-banner-info' }, [
        el('strong', { text: 'Current Plan: Free. ' }),
        data.mode === 'stripe'
          ? 'Stripe Checkout is connected. Choose a Premium plan below with a saved payment method, then complete payment on Stripe.'
          : 'Billing is running in sandbox mode (no real charges are made). Submit a Premium checkout below and an Admin will activate it under Admin Billing.',
      ])
    );
  }

  if (lastCheckoutNotice || lastStripeCheckoutUrl) {
    const noticeChildren: Child[] = [
      el('span', { text: lastCheckoutNotice || 'Checkout ready.' }),
    ];
    if (lastStripeCheckoutUrl && lastStripeCheckoutUrl.startsWith('https://checkout.stripe.com/')) {
      noticeChildren.push(
        el('a', {
          className: 'btn btn-primary hb-btn-sm',
          href: lastStripeCheckoutUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: 'Proceed to Stripe Checkout',
        })
      );
    }
    noticeChildren.push(
      el('button', {
        type: 'button',
        className: 'hb-link-btn',
        text: 'Dismiss',
        onClick: () => {
          lastCheckoutNotice = '';
          lastStripeCheckoutUrl = '';
          void openDashboard('billing');
        },
      })
    );
    panel.appendChild(el('div', { className: 'hb-banner-warn' }, noticeChildren));
  }

  panel.appendChild(el('h3', { className: 'hb-subhead', text: 'Become Premium' }));

  const defaultMethod = data.methods.find((m) => m.isDefault) || data.methods[0] || null;
  if (!data.methods.some((m) => m.id === selectedPaymentMethodId)) {
    selectedPaymentMethodId = defaultMethod ? defaultMethod.id : '';
  }

  if (data.methods.length > 0) {
    const pmSelect = el(
      'select',
      {
        className: 'hb-sort',
        onChange: (e: Event) => {
          selectedPaymentMethodId = (e.target as HTMLSelectElement).value;
        },
      },
      data.methods.map((m) =>
        el('option', {
          value: m.id,
          selected: m.id === selectedPaymentMethodId,
          text: `${formatPaymentMethodSummary(m)}${m.isDefault ? ' [Default]' : ''}`,
        })
      )
    );
    panel.appendChild(
      el('div', { className: 'hb-toolbar', style: { marginBottom: '12px' } }, [
        el('label', { style: { fontSize: '13px', fontWeight: 'bold', color: '#0b2545' }, text: 'Pay with saved method:' }),
        pmSelect,
      ])
    );
  } else {
    panel.appendChild(
      el('div', { className: 'hb-toolbar', style: { marginBottom: '12px' } }, [
        el('span', { className: 'hb-list-sub', text: 'Add a payment method below before subscribing to Premium.' }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: '+ Add Payment Method',
          onClick: () => openPaymentMethodModal(null, data.methods),
        }),
      ])
    );
  }

  const paidPlans = data.plans.filter(
    (p): p is BillingPlan & { id: 'premium_monthly' | 'premium_yearly' } =>
      p.id === 'premium_monthly' || p.id === 'premium_yearly'
  );
  const grid = el('div', { className: 'hb-plan-grid' });
  for (const plan of paidPlans) {
    const isFeatured = plan.id === 'premium_yearly';
    const isCurrent = activeSub?.planId === plan.id;
    grid.appendChild(
      el('div', { className: `hb-plan-card ${isFeatured ? 'hb-plan-card-featured' : ''}` }, [
        el('div', {}, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } }, [
            el('strong', { style: { fontSize: '16px', color: '#0b2545' }, text: plan.name }),
            el('span', { className: 'hb-status hb-status-accepted', style: { marginBottom: '0' }, text: plan.badge }),
          ]),
          el('div', { className: 'hb-plan-price' }, [
            `PKR ${plan.amountPkr.toLocaleString()} `,
            el('span', { text: `/ ${plan.interval === 'yearly' ? 'year' : 'month'}` }),
          ]),
          el(
            'ul',
            { className: 'hb-plan-list' },
            plan.features.map((feat) => el('li', { text: feat }))
          ),
        ]),
        el('button', {
          type: 'button',
          className: `btn hb-btn-sm ${isCurrent ? 'hb-btn-ghost' : isFeatured ? 'btn-primary' : 'hb-btn-premium'}`,
          disabled: isCurrent,
          text: isCurrent ? 'Current Active Plan' : `Subscribe — PKR ${plan.amountPkr.toLocaleString()}`,
          onClick: () => {
            const chosen = data.methods.find((m) => m.id === selectedPaymentMethodId) || defaultMethod;
            if (!chosen) {
              showToast('Add a payment method first (last 4 digits only).', true);
              openPaymentMethodModal(null, data.methods);
              return;
            }
            const modeNote =
              data.mode === 'stripe'
                ? 'A Stripe Checkout link will be created for you.'
                : 'Sandbox mode: no real charge will be made. Your request will wait for Admin activation.';
            openConfirmModal(
              `Subscribe to ${plan.name}`,
              `Plan: ${plan.name} (PKR ${plan.amountPkr.toLocaleString()}/${plan.interval}). Method: ${formatPaymentMethodSummary(chosen)}. ${modeNote}`,
              async () => {
                try {
                  const res = await createSubscriptionCheckout(me, { planId: plan.id, method: chosen });
                  lastCheckoutNotice = `${res.message} Reference: ${res.referenceCode} · Payment ID: ${res.paymentId} · Receipt: ${res.receiptNumber}`;
                  lastStripeCheckoutUrl = res.stripeCheckoutUrl || '';
                  showToast(`Checkout submitted (${res.referenceCode}).`);
                  await openDashboard('billing');
                } catch (err) {
                  showToast(formatFriendlyError(err), true);
                }
              },
              'Confirm & Subscribe',
              false
            );
          },
        }),
      ])
    );
  }
  panel.appendChild(grid);

  panel.appendChild(
    el('div', { className: 'hb-toolbar', style: { marginTop: '18px', marginBottom: '8px' } }, [
      el('h3', { className: 'hb-subhead', style: { margin: '0', borderBottom: 'none', paddingBottom: '0' }, text: `Saved Payment Methods (${data.methods.length})` }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary hb-btn-sm',
        text: '+ Add Payment Method',
        onClick: () => openPaymentMethodModal(null, data.methods),
      }),
    ])
  );
  panel.appendChild(
    el('p', {
      className: 'hb-list-sub',
      style: { marginBottom: '10px' },
      text: 'Supported: JazzCash, EasyPaisa, Mastercard, Visa Card. Private to your account only. Full card numbers, MPINs, PINs, and CVVs are never collected or stored.',
    })
  );

  if (!data.methods.length) {
    panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No payment methods saved yet.' }));
  } else {
    for (const m of data.methods) {
      const expiry = m.expMonth && m.expYear ? ` · Exp ${m.expMonth}/${m.expYear}` : '';
      const rowActions: Child[] = [];
      if (!m.isDefault) {
        rowActions.push(
          el('button', {
            type: 'button',
            className: 'btn hb-btn-ghost hb-btn-sm',
            text: 'Set Default',
            onClick: async () => {
              try {
                showToast(await setDefaultPaymentMethod(me, m.id, data.methods));
                await openDashboard('billing');
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            },
          })
        );
      }
      rowActions.push(
        el('button', {
          type: 'button',
          className: 'btn hb-btn-ghost hb-btn-sm',
          text: 'Edit',
          onClick: () => openPaymentMethodModal(m, data.methods),
        }),
        el('button', {
          type: 'button',
          className: 'btn hb-btn-danger hb-btn-sm',
          text: 'Remove',
          onClick: () =>
            openConfirmModal('Remove Payment Method', `Remove ${m.brand} •••• ${m.last4} (${m.label})?`, async () => {
              try {
                showToast(await deletePaymentMethod(me, m.id, data.methods));
                await openDashboard('billing');
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            }),
        })
      );
      panel.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', {}, [
            el('div', { className: 'hb-list-title' }, [
              `${m.brand} •••• ${m.last4} — ${m.label}`,
              m.isDefault ? el('span', { className: 'hb-pm-badge', text: 'Default' }) : null,
            ]),
            el('div', { className: 'hb-list-sub', text: `${m.methodType} · ${m.holderName}${expiry}` }),
          ]),
          el('div', { className: 'hb-card-actions', style: { marginTop: '0' } }, rowActions),
        ])
      );
    }
  }

  panel.appendChild(el('h3', { className: 'hb-subhead', style: { marginTop: '20px' }, text: `Subscription & Payment History (${data.subscriptions.length})` }));
  if (!data.subscriptions.length) {
    panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No subscription requests yet.' }));
    return;
  }
  for (const s of data.subscriptions) {
    const matchedPayment = findMatchingPayment(s, data.payments);
    const acts: Child[] = [
      el('button', {
        type: 'button',
        className: 'btn hb-btn-ghost hb-btn-sm',
        text: 'Receipt (.txt)',
        onClick: () =>
          downloadTextFile(
            `${matchedPayment?.receiptNumber || s.referenceCode}.txt`,
            buildReceiptText(s, me, matchedPayment)
          ),
      }),
    ];
    if (me.role === 'Admin' && s.status === 'Pending') {
      acts.push(
        el('button', {
          type: 'button',
          className: 'btn btn-primary hb-btn-sm',
          text: 'Activate',
          onClick: async () => {
            try {
              showToast(await adminUpdateSubscriptionStatus(me, s, 'Active'));
              await openDashboard('billing');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
            }
          },
        })
      );
    }
    if (s.status === 'Pending' || s.status === 'Active') {
      acts.push(
        el('button', {
          type: 'button',
          className: 'btn hb-btn-danger hb-btn-sm',
          text: 'Cancel',
          onClick: () =>
            openConfirmModal(
              'Cancel Subscription',
              `Cancel ${s.planName} (${s.referenceCode})?`,
              async () => {
                try {
                  showToast(await cancelMySubscription(me, s.id));
                  await openDashboard('billing');
                } catch (err) {
                  showToast(formatFriendlyError(err), true);
                }
              },
              'Confirm Cancel',
              true
            ),
        })
      );
    }
    if (s.status === 'Pending') {
      acts.push(
        el('button', {
          type: 'button',
          className: 'btn hb-btn-ghost hb-btn-sm',
          text: 'Delete',
          onClick: () =>
            openConfirmModal('Delete Pending Request', `Delete pending request ${s.referenceCode}?`, async () => {
              try {
                showToast(await deletePendingSubscription(me, s.id));
                await openDashboard('billing');
              } catch (err) {
                showToast(formatFriendlyError(err), true);
              }
            }),
        })
      );
    }
    const payMeta = matchedPayment
      ? ` · Payment: ${matchedPayment.paymentId} (${matchedPayment.status}) · Receipt: ${matchedPayment.receiptNumber}`
      : '';
    panel.appendChild(
      el('div', { className: 'hb-list-row' }, [
        el('div', {}, [
          el('div', { className: 'hb-list-title' }, [
            `${s.planName} — PKR ${s.amountPkr.toLocaleString()} `,
            el('span', { className: statusClass(s.status), style: { marginBottom: '0', marginLeft: '6px' }, text: s.status }),
          ]),
          el('div', {
            className: 'hb-list-sub',
            text: `Ref: ${s.referenceCode} · ${s.paymentMethodSummary} · ${s.billingMode === 'stripe' ? 'Stripe' : 'Sandbox'} · ${formatDate(s.createdAt)}${payMeta}`,
          }),
        ]),
        el('div', { className: 'hb-card-actions', style: { marginTop: '0' } }, acts),
      ])
    );
  }

  if (data.payments.length > 0) {
    panel.appendChild(
      el('h3', {
        className: 'hb-subhead',
        style: { marginTop: '20px' },
        text: `Payment Transactions (${data.payments.length})`,
      })
    );
    for (const p of data.payments) {
      const matchingSub =
        data.subscriptions.find((s) => s.id === p.subscriptionId || s.referenceCode === p.referenceCode) ||
        subscriptionFromPayment(p);
      panel.appendChild(
        el('div', { className: 'hb-list-row' }, [
          el('div', {}, [
            el('div', { className: 'hb-list-title' }, [
              `${p.paymentId} — ${p.currency} ${p.amountPkr.toLocaleString()} `,
              el('span', { className: statusClass(p.status), style: { marginBottom: '0', marginLeft: '6px' }, text: p.status }),
            ]),
            el('div', {
              className: 'hb-list-sub',
              text: `${p.provider} •••• ${p.maskedLast4} · Receipt: ${p.receiptNumber} · ${p.planName} · ${formatDate(p.createdAt)}`,
            }),
          ]),
          el('button', {
            type: 'button',
            className: 'btn hb-btn-ghost hb-btn-sm',
            text: 'Receipt (.txt)',
            onClick: () => downloadTextFile(`${p.receiptNumber}.txt`, buildReceiptText(matchingSub, me, p)),
          }),
        ])
      );
    }
  }
}

function openPaymentMethodModal(existing: PaymentMethodItem | null, currentMethods: PaymentMethodItem[]): void {
  const me = currentUser;
  if (!me) return;
  const body = document.getElementById('hbFormModalBody');
  clearNode(body);
  if (!body) return;

  const initialType = existing ? existing.methodType : 'JazzCash';
  const msg = el('div', { id: 'hbPmFormMsg', className: 'message' });
  const fType = el(
    'select',
    { required: true },
    PAYMENT_METHOD_TYPES.map((t) => el('option', { value: t, text: t, selected: t === initialType }))
  );
  const fLabel = el('input', {
    type: 'text',
    required: true,
    maxlength: '80',
    value: existing?.label || '',
    placeholder: 'e.g. My JazzCash Wallet',
  });
  const fHolder = el('input', {
    type: 'text',
    required: true,
    maxlength: '120',
    value: existing?.holderName || me.fullName,
    placeholder: 'Name on card or wallet account',
  });
  const last4Label = el('label', { text: 'Last 4 Digits of Mobile / Wallet Number' });
  const fLast4 = el('input', {
    type: 'text',
    required: true,
    maxlength: '4',
    inputmode: 'numeric',
    autocomplete: 'off',
    pattern: '[0-9]{4}',
    value: existing?.last4 || '',
    placeholder: '0123',
  });
  const monthOpts: Child[] = [el('option', { value: '', text: '— Month —' })];
  for (let m = 1; m <= 12; m += 1) {
    const val = String(m).padStart(2, '0');
    monthOpts.push(el('option', { value: val, text: val, selected: existing?.expMonth === val }));
  }
  const fExpMonth = el('select', {}, monthOpts);
  const yearOpts: Child[] = [el('option', { value: '', text: '— Year —' })];
  for (let y = 2026; y <= 2036; y += 1) {
    const val = String(y);
    yearOpts.push(el('option', { value: val, text: val, selected: existing?.expYear === val }));
  }
  const fExpYear = el('select', {}, yearOpts);
  const expiryRow = el('div', { className: 'hb-form-row-2' }, [
    el('div', { className: 'form-group' }, [el('label', { text: 'Expiry Month' }), fExpMonth]),
    el('div', { className: 'form-group' }, [el('label', { text: 'Expiry Year' }), fExpYear]),
  ]);

  const syncMethodFields = (): void => {
    const isCard = CARD_PAYMENT_TYPES.has(fType.value);
    last4Label.textContent = isCard ? 'Last 4 Digits of Card' : 'Last 4 Digits of Mobile / Wallet Number';
    fLast4.placeholder = isCard ? '4242' : '0123';
    fLabel.placeholder = isCard ? `e.g. Personal ${fType.value}` : `e.g. My ${fType.value} Wallet`;
    expiryRow.style.display = isCard ? 'grid' : 'none';
    fExpMonth.required = isCard;
    fExpYear.required = isCard;
    if (!isCard) {
      fExpMonth.value = '';
      fExpYear.value = '';
    }
  };
  fType.addEventListener('change', syncMethodFields);
  syncMethodFields();

  const fDefault = el('input', {
    type: 'checkbox',
    checked: existing ? existing.isDefault : currentMethods.length === 0,
  });

  body.appendChild(el('h2', { text: existing ? 'Edit Payment Method' : 'Add Payment Method' }));
  body.appendChild(
    el('div', {
      className: 'hb-banner-info',
      text: 'For your security, never enter a full card number, MPIN, PIN, or CVV. Only the masked last 4 digits and display label are saved in Firebase.',
    })
  );
  body.appendChild(msg);
  body.appendChild(
    el(
      'form',
      {
        onSubmit: async (e: Event) => {
          e.preventDefault();
          setFormMessage('hbPmFormMsg', '');
          try {
            const feedback = await savePaymentMethod(
              me,
              existing,
              {
                methodType: fType.value,
                brand: fType.value,
                holderName: fHolder.value,
                label: fLabel.value,
                last4: fLast4.value,
                expMonth: fExpMonth.value,
                expYear: fExpYear.value,
                isDefault: fDefault.checked,
              },
              currentMethods
            );
            closeHubModal('hbFormModal');
            showToast(feedback);
            await openDashboard('billing');
          } catch (err) {
            setFormMessage('hbPmFormMsg', formatFriendlyError(err), true);
          }
        },
      },
      [
        el('div', { className: 'form-group' }, [el('label', { text: 'Payment Method' }), fType]),
        el('div', { className: 'form-group' }, [el('label', { text: 'Display Label' }), fLabel]),
        el('div', { className: 'form-group' }, [el('label', { text: 'Account / Cardholder Name' }), fHolder]),
        el('div', { className: 'form-group' }, [last4Label, fLast4]),
        expiryRow,
        el('label', { className: 'hb-check-row' }, [fDefault, 'Set as my default payment method']),
        el('div', { className: 'hb-card-actions' }, [
          el('button', { type: 'submit', className: 'btn btn-primary hb-btn-sm', text: existing ? 'Update Method' : 'Save Payment Method' }),
          el('button', {
            type: 'button',
            className: 'btn hb-btn-ghost hb-btn-sm',
            text: 'Cancel',
            onClick: () => closeHubModal('hbFormModal'),
          }),
        ]),
      ]
    )
  );
  openHubModal('hbFormModal');
}

function renderAdminBillingTab(
  panel: HTMLElement,
  me: UserProfile,
  subs: SubscriptionItem[],
  payments: PaymentRecord[],
  isPremiumSeeded: boolean
): void {
  const headerChildren: Child[] = [
    el('p', {
      className: 'hb-list-sub',
      style: { margin: '0', flex: '1' },
      text: 'Review Premium subscriptions and payment records. Activating a subscription marks its payment Completed, adds the 3 Premium benefits to the member profile, and unlocks Premium internships.',
    }),
  ];
  if (!isPremiumSeeded) {
    headerChildren.push(
      el('button', {
        type: 'button',
        className: 'btn hb-btn-premium hb-btn-sm',
        text: 'Load 4 Starter Premium Internships',
        onClick: async () => {
          try {
            showToast(await seedPremiumInternships(me));
            await loadInternships();
            await openDashboard('admin-billing');
          } catch (err) {
            showToast(formatFriendlyError(err), true);
          }
        },
      })
    );
  }
  panel.appendChild(el('div', { className: 'hb-toolbar', style: { marginBottom: '12px' } }, headerChildren));

  panel.appendChild(el('h3', { className: 'hb-subhead', text: `Subscriptions (${subs.length})` }));
  if (!subs.length) {
    panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No subscription records found yet.' }));
  } else {
    const tbody = el('tbody');
    for (const s of subs) {
      const statusSel = el(
        'select',
        {
          className: 'hb-sort',
          onChange: async (e: Event) => {
            const nextStatus = (e.target as HTMLSelectElement).value as SubscriptionStatus;
            try {
              showToast(await adminUpdateSubscriptionStatus(me, s, nextStatus));
              await openDashboard('admin-billing');
            } catch (err) {
              showToast(formatFriendlyError(err), true);
              await openDashboard('admin-billing');
            }
          },
        },
        SUBSCRIPTION_STATUSES.map((st) => el('option', { value: st, text: st, selected: st === s.status }))
      );
      tbody.appendChild(
        el('tr', {}, [
          el('td', {}, [
            el('div', { style: { fontWeight: 'bold', color: '#0b2545' }, text: s.userName }),
            el('div', { className: 'hb-list-sub', text: s.userEmail }),
          ]),
          el('td', { text: `${s.planName} (PKR ${s.amountPkr.toLocaleString()})` }),
          el('td', { text: s.referenceCode }),
          el('td', { text: s.paymentMethodSummary }),
          el('td', { text: s.billingMode === 'stripe' ? 'Stripe' : 'Sandbox' }),
          el('td', { text: formatDate(s.createdAt) }),
          el('td', {}, statusSel),
        ])
      );
    }
    panel.appendChild(
      el(
        'div',
        { className: 'hb-table-wrap' },
        el('table', { className: 'hb-table' }, [
          el(
            'thead',
            {},
            el('tr', {}, [
              el('th', { text: 'Member' }),
              el('th', { text: 'Plan' }),
              el('th', { text: 'Reference' }),
              el('th', { text: 'Method' }),
              el('th', { text: 'Mode' }),
              el('th', { text: 'Date' }),
              el('th', { text: 'Status' }),
            ])
          ),
          tbody,
        ])
      )
    );
  }

  panel.appendChild(
    el('h3', { className: 'hb-subhead', style: { marginTop: '22px' }, text: `Payment Database Records (payments) (${payments.length})` })
  );
  if (!payments.length) {
    panel.appendChild(el('p', { className: 'hb-list-sub', text: 'No payment records recorded yet.' }));
    return;
  }
  const pBody = el('tbody');
  for (const p of payments) {
    const matchedSub =
      subs.find((s) => s.id === p.subscriptionId || s.referenceCode === p.referenceCode) ||
      subscriptionFromPayment(p);
    pBody.appendChild(
      el('tr', {}, [
        el('td', { text: p.paymentId }),
        el('td', { text: p.receiptNumber }),
        el('td', {}, [
          el('div', { style: { fontWeight: 'bold', color: '#0b2545' }, text: p.userName }),
          el('div', { className: 'hb-list-sub', text: p.userEmail }),
        ]),
        el('td', { text: `${p.provider} •••• ${p.maskedLast4}` }),
        el('td', { text: `${p.currency} ${p.amountPkr.toLocaleString()}` }),
        el('td', {}, el('span', { className: statusClass(p.status), style: { marginBottom: '0' }, text: p.status })),
        el('td', { text: formatDate(p.createdAt) }),
        el(
          'td',
          {},
          el('button', {
            type: 'button',
            className: 'btn hb-btn-ghost hb-btn-sm',
            text: 'Receipt (.txt)',
            onClick: () => downloadTextFile(`${p.receiptNumber}.txt`, buildReceiptText(matchedSub, me, p)),
          })
        ),
      ])
    );
  }
  panel.appendChild(
    el(
      'div',
      { className: 'hb-table-wrap' },
      el('table', { className: 'hb-table' }, [
        el(
          'thead',
          {},
          el('tr', {}, [
            el('th', { text: 'Payment ID' }),
            el('th', { text: 'Receipt No' }),
            el('th', { text: 'Member' }),
            el('th', { text: 'Provider' }),
            el('th', { text: 'Amount' }),
            el('th', { text: 'Status' }),
            el('th', { text: 'Date' }),
            el('th', { text: 'Receipt' }),
          ])
        ),
        pBody,
      ])
    )
  );
}

/* =========================================================================
   BOOT
   ========================================================================= */

async function loadAllSections(): Promise<void> {
  await Promise.all([loadCommunities(), loadInternships(), loadProjects(), loadAccommodations()]);
}

function boot(): void {
  injectStyles();
  createDynamicModals();
  enhanceAuthModals();
  mountSectionEnhancements();
  bindFormInterceptors();

  const nativeOpenModal = window.openModal;
  window.openModal = (id: string) => {
    if (id === 'loginModal' || id === 'signupModal') {
      if (currentUser && currentUser.emailVerified) {
        goToHubHome();
        return;
      }
      if (currentUser && !currentUser.emailVerified) {
        openVerifyEmailModal(currentUser.email);
        return;
      }
    }
    if (typeof nativeOpenModal === 'function') nativeOpenModal(id);
    else openHubModal(id);
  };

  document.addEventListener(
    'click',
    (event) => {
      // Prevent closing the email verification modal via backdrop click while unverified
      if (
        event.target instanceof HTMLElement &&
        event.target.id === 'hbVerifyModal' &&
        currentUser &&
        !currentUser.emailVerified
      ) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      }
      const target = (event.target as HTMLElement | null)?.closest('button, a') as HTMLElement | null;
      if (!target) return;
      const label = (target.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (label === 'become a member') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        void openBecomeMemberPaymentsModal();
        return;
      }
      if (label === 'go to hub' || label === 'join hub') {
        if (currentUser && currentUser.emailVerified) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          goToHubHome();
        } else if (currentUser && !currentUser.emailVerified) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          openVerifyEmailModal(currentUser.email, lastVerifyModalMessage || undefined, lastVerifyModalIsError);
        }
      }
    },
    true
  );

  window.filterCommunities = () => debounce('communities', () => void loadCommunities(), 180);
  window.filterInternships = () => debounce('internships', () => void loadInternships(), 180);
  window.filterAccommodation = () => debounce('accommodations', () => void loadAccommodations(), 180);
  window.displayCommunities = renderCommunities;
  window.displayInternships = renderInternships;
  window.displayAccommodation = renderAccommodations;
  window.displayProjects = () => void loadProjects();

  const urlParams = new URLSearchParams(window.location.search);
  const billingReturn = urlParams.get('billing');
  const rawBillingRef = (urlParams.get('ref') || '').trim();
  const billingRef = /^HUB-SUB-[A-Z0-9]{1,40}$/.test(rawBillingRef) ? rawBillingRef : '';
  if (billingReturn === 'success') {
    lastCheckoutNotice = billingRef
      ? `Returned from Stripe Checkout for ${billingRef}. Once verified, an Admin will activate your Premium badge.`
      : 'Returned from Stripe Checkout. Once verified, an Admin will activate your Premium badge.';
    showToast('Stripe Checkout completed — check Premium & Billing in your Dashboard.');
    window.history.replaceState({}, document.title, window.location.pathname);
  } else if (billingReturn === 'cancelled') {
    showToast('Stripe Checkout was cancelled.', true);
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  subscribeAuth((user) => {
    void enqueueAuthSync(user).then(() => {
      if (lastAuthError) {
        showToast(formatFriendlyError(lastAuthError), true);
      }
    });
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
