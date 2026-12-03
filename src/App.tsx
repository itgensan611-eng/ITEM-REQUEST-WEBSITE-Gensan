import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { api, setAdminToken } from './lib/api';
import {
  checkIsFirebaseAdmin,
  deleteFirestoreRequest,
  isBootstrappedFirebaseAdmin,
  signInWithFirebaseGoogle,
  signOutFirebase,
  subscribeAllFirestoreRequests,
  syncKanbanRequestToFirestore,
  type FirestoreSyncedRequest,
} from './lib/firebase';
import {
  clearGmailAccessToken,
  connectGmailAccount,
  disconnectGmailAccount,
  initGmailAuth,
} from './lib/gmail';
import { AdminAuthPanel } from './components/AdminAuthPanel';
import { EmailLogsView } from './components/EmailLogsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FuturisticBackground } from './components/FuturisticBackground';
import { ItAdminManagement } from './components/ItAdminManagement';
import { KanbanBoard } from './components/KanbanBoard';
import { PublicRequestForm } from './components/PublicRequestForm';
import type { ItAdmin, ItemRequest, ItTeamMember } from './types';

type ActiveTab = 'request_form' | 'kanban' | 'it_management' | 'email_logs';

function getTabFromPathname(pathname: string): ActiveTab {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/it-admin/management') return 'it_management';
  if (normalized === '/it-admin/email-logs') return 'email_logs';
  if (
    normalized === '/it-admin' ||
    normalized === '/it-admin/login' ||
    normalized === '/it-admin/kanban' ||
    normalized === '/admin'
  ) {
    return 'kanban';
  }
  return 'request_form';
}

function getPathForTab(tab: ActiveTab, isAuthenticated: boolean): string {
  switch (tab) {
    case 'request_form':
      return '/request';
    case 'kanban':
      return isAuthenticated ? '/it-admin/kanban' : '/it-admin';
    case 'it_management':
      return isAuthenticated ? '/it-admin/management' : '/it-admin';
    case 'email_logs':
      return isAuthenticated ? '/it-admin/email-logs' : '/it-admin';
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    getTabFromPathname(window.location.pathname)
  );
  const [hasAdmins, setHasAdmins] = useState<boolean | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentAdmin, setCurrentAdmin] = useState<ItAdmin | null>(null);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [logoFailed, setLogoFailed] = useState(false);

  const [requests, setRequests] = useState<ItemRequest[]>([]);
  const [itTeam, setItTeam] = useState<ItTeamMember[]>([]);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardLoadedOnce, setBoardLoadedOnce] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Firebase Auth & Gmail OAuth in-memory state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [isFirebaseAdmin, setIsFirebaseAdmin] = useState(false);
  const [cloudRequests, setCloudRequests] = useState<FirestoreSyncedRequest[] | null>(null);
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(null);
  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const restoredCodesRef = useRef<Set<string>>(new Set());
  const backedUpCodesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const handlePopState = () => {
      setActiveTab(getTabFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const unsubscribe = initGmailAuth(
      (user, token) => {
        setFirebaseUser(user);
        setFirebaseAuthReady(true);
        setGmailEmail(user.email || null);
        setGmailAccessToken(token);
      },
      () => {
        setFirebaseUser(null);
        setFirebaseAuthReady(true);
        setIsFirebaseAdmin(false);
        setCloudRequests(null);
        setGmailEmail(null);
        setGmailAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    let active = true;
    if (!firebaseUser || !currentAdmin) {
      setIsFirebaseAdmin(false);
      return;
    }
    checkIsFirebaseAdmin(firebaseUser)
      .then((ok) => {
        if (active) setIsFirebaseAdmin(ok);
      })
      .catch(() => {
        if (active) setIsFirebaseAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [firebaseUser, currentAdmin]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 5000);
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    setAuthError(null);
    try {
      const status = await api.getAuthStatus();
      setHasAdmins(status.hasAdmins);
      setCurrentAdmin(status.admin);
      setSmtpConfigured(status.smtpConfigured);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setInitializing(false);
    }
  }, []);

  const loadBoardData = useCallback(async () => {
    setBoardLoading(true);
    try {
      const data = await api.getRequests();
      setRequests(data.requests);
      setItTeam(data.itTeam);
      setBoardLoadedOnce(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to refresh board.');
    } finally {
      setBoardLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    refreshAuthStatus();
  }, [refreshAuthStatus]);

  useEffect(() => {
    if (currentAdmin) {
      loadBoardData();
    } else {
      setBoardLoadedOnce(false);
    }
  }, [currentAdmin, loadBoardData]);

  // Subscribe to Cloud Firestore requests for the bootstrapped Google IT Admin
  useEffect(() => {
    if (!currentAdmin || !isBootstrappedFirebaseAdmin(firebaseUser)) {
      setCloudRequests(null);
      return;
    }
    const unsubscribe = subscribeAllFirestoreRequests(
      (items) => setCloudRequests(items),
      () => {
        // Ignore transient listener errors; SQLite remains responsive
      }
    );
    return () => unsubscribe();
  }, [currentAdmin, firebaseUser]);

  // Reconcile SQLite <-> Cloud Firestore so container restarts never wipe requests
  useEffect(() => {
    if (
      !currentAdmin ||
      !firebaseUser ||
      !isFirebaseAdmin ||
      !boardLoadedOnce ||
      cloudRequests === null
    ) {
      return;
    }

    const sqliteByCode = new Set(requests.map((r) => r.ticketCode));
    const cloudByCode = new Set(cloudRequests.map((c) => c.ticketCode));

    const missingInSqlite = cloudRequests.filter(
      (c) => !sqliteByCode.has(c.ticketCode) && !restoredCodesRef.current.has(c.ticketCode)
    );
    if (missingInSqlite.length > 0) {
      for (const item of missingInSqlite) {
        restoredCodesRef.current.add(item.ticketCode);
      }
      void api
        .restoreRequestsFromCloud(
          missingInSqlite.map((c) => ({ ...c }) as Record<string, unknown>)
        )
        .then((res) => {
          if (res.restored > 0) {
            void loadBoardData();
          }
        })
        .catch(() => {
          for (const item of missingInSqlite) {
            restoredCodesRef.current.delete(item.ticketCode);
          }
        });
    }

    const missingInCloud = requests.filter(
      (r) => !cloudByCode.has(r.ticketCode) && !backedUpCodesRef.current.has(r.ticketCode)
    );
    if (missingInCloud.length > 0) {
      for (const item of missingInCloud) {
        backedUpCodesRef.current.add(item.ticketCode);
        void syncKanbanRequestToFirestore(firebaseUser, item).catch(() => {
          backedUpCodesRef.current.delete(item.ticketCode);
        });
      }
    }
  }, [currentAdmin, firebaseUser, isFirebaseAdmin, boardLoadedOnce, requests, cloudRequests, loadBoardData]);

  const navigateToTab = (tab: ActiveTab, authenticatedOverride?: boolean) => {
    const isAuth = authenticatedOverride ?? Boolean(currentAdmin);
    const nextPath = getPathForTab(tab, isAuth);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setActiveTab(tab);
    if (tab !== 'request_form' && !isAuth) {
      refreshAuthStatus();
    }
  };

  const handleConnectGmail = async () => {
    try {
      const res = await connectGmailAccount();
      if (res) {
        setGmailAccessToken(res.accessToken);
        setGmailEmail(res.user.email || null);
        showToast(`Connected Gmail sender: ${res.user.email || 'Authorized'}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gmail sign-in cancelled.');
    }
  };

  const handleDisconnectGmail = async () => {
    await disconnectGmailAccount();
    setGmailAccessToken(null);
    setGmailEmail(null);
    showToast('Disconnected Gmail sender.');
  };

  const handleGmailExpired = () => {
    clearGmailAccessToken();
    setGmailAccessToken(null);
    showToast('Gmail authorization expired. Please reconnect Gmail.');
  };

  const handleAdminAuthenticated = (admin: ItAdmin) => {
    setHasAdmins(true);
    setCurrentAdmin(admin);
    const targetTab = activeTab === 'request_form' ? 'kanban' : activeTab;
    navigateToTab(targetTab, true);
  };

  const handleSignOut = async () => {
    try {
      await api.logoutAdmin();
    } catch {
      // Ignore network errors on sign out
    }
    setAdminToken(null);
    setCurrentAdmin(null);
    setRequests([]);
    setBoardLoadedOnce(false);
    restoredCodesRef.current.clear();
    backedUpCodesRef.current.clear();
    window.history.pushState({}, '', '/it-admin');
    setActiveTab('kanban');
  };

  const handleRequestUpdated = (updated: ItemRequest, msg?: string) => {
    setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    if (firebaseUser && isFirebaseAdmin) {
      void syncKanbanRequestToFirestore(firebaseUser, updated).catch(() => {
        // Primary SQLite update already succeeded
      });
    }
    if (msg) showToast(msg);
  };

  const handleRequestDeleted = (deletedId: number) => {
    const target = requests.find((r) => r.id === deletedId);
    setRequests((prev) => prev.filter((r) => r.id !== deletedId));
    if (target && firebaseUser && isFirebaseAdmin) {
      void deleteFirestoreRequest(target.ticketCode).catch(() => {
        // Ignore if not present in Firestore
      });
    }
    showToast('Request card deleted.');
  };

  const handleCopyEmployeeLink = async () => {
    const url = `${window.location.origin}/request`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`Copied Employee Request Form link: ${url}`);
    } catch {
      showToast(`Employee Request Form link: ${url}`);
    }
  };

  const isAdminView = activeTab !== 'request_form';

  return (
    <div className="relative min-h-screen bg-[#040D1A] text-slate-100">
      <FuturisticBackground />

      <div className="relative z-10 flex min-h-screen flex-col">
        {/* Top Bar Contract: Single-row 3-zone header */}
        <header className="sticky top-0 z-30 border-b border-cyan-500/20 bg-[#061326]/85 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-8 px-4 py-3 sm:px-6">
            {/* Zone 1: Brand mark + single-line title */}
            <button
              type="button"
              onClick={() => navigateToTab(currentAdmin ? 'kanban' : 'request_form')}
              className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md whitespace-nowrap shrink-0"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-emerald-400/50 bg-white p-0.5">
                {!logoFailed ? (
                  <img
                    src="/assets/aistudio/LOGO_IT_2025_Transparent_83b8ea51.png"
                    alt="IT Department Gensan logo"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="font-display text-xs font-bold text-[#0F4C81]">IT</span>
                )}
              </span>
              <span className="font-display text-sm font-bold tracking-wide text-white sm:text-base whitespace-nowrap shrink-0">
                GENSAN IT - ONLINE ITEM REQUEST
              </span>
            </button>

            {currentAdmin ? (
              <>
                {/* Zone 2: IT Admin Navigation */}
                <nav
                  aria-label="IT Admin navigation"
                  className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
                >
                  <button
                    type="button"
                    onClick={() => navigateToTab('request_form')}
                    className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'request_form'
                        ? 'border-emerald-400 text-emerald-300'
                        : 'border-transparent text-slate-300 hover:text-white'
                    }`}
                  >
                    Request Form
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToTab('kanban')}
                    className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'kanban'
                        ? 'border-emerald-400 text-emerald-300'
                        : 'border-transparent text-slate-300 hover:text-white'
                    }`}
                  >
                    Kanban Board
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToTab('it_management')}
                    className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'it_management'
                        ? 'border-emerald-400 text-emerald-300'
                        : 'border-transparent text-slate-300 hover:text-white'
                    }`}
                  >
                    IT Management
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToTab('email_logs')}
                    className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'email_logs'
                        ? 'border-emerald-400 text-emerald-300'
                        : 'border-transparent text-slate-300 hover:text-white'
                    }`}
                  >
                    Email Logs
                  </button>
                </nav>

                {/* Zone 3: Sign Out */}
                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="rounded-lg border border-cyan-500/35 bg-[#091D38] px-4 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-cyan-400/70 hover:bg-[#0D284C] whitespace-nowrap shrink-0"
                  >
                    Sign Out ({currentAdmin.username})
                  </button>
                </div>
              </>
            ) : isAdminView ? (
              <>
                <span className="hidden text-sm font-medium text-cyan-200/80 sm:inline whitespace-nowrap shrink-0">
                  IT Admin Portal
                </span>
                <div className="flex items-center shrink-0">
                  <a
                    href="/request"
                    onClick={(e) => {
                      e.preventDefault();
                      navigateToTab('request_form');
                    }}
                    className="rounded-lg border border-cyan-500/35 bg-[#091D38] px-4 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-emerald-400/60 hover:bg-[#0D284C] whitespace-nowrap shrink-0"
                  >
                    Employee Request Form
                  </a>
                </div>
              </>
            ) : (
              <>
                <span className="hidden text-sm font-medium text-cyan-200/80 md:inline whitespace-nowrap shrink-0">
                  SixEleven BPO Operations
                </span>
                <div className="flex items-center shrink-0">
                  <a
                    href="/it-admin"
                    onClick={(e) => {
                      e.preventDefault();
                      navigateToTab('kanban');
                    }}
                    className="rounded-lg border border-cyan-500/35 bg-[#091D38] px-4 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-emerald-400/60 hover:bg-[#0D284C] whitespace-nowrap shrink-0"
                  >
                    IT Admin Portal
                  </a>
                </div>
              </>
            )}
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div
            role="status"
            className="fixed bottom-5 right-5 z-50 max-w-md rounded-lg border border-emerald-400/40 bg-[#081A33]/95 px-4 py-3 text-sm text-slate-100 backdrop-blur-md shadow-xl"
          >
            {toast}
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1">
          <ErrorBoundary>
            {activeTab === 'request_form' ? (
              <PublicRequestForm
                firebaseUser={firebaseUser}
                authReady={firebaseAuthReady}
                onGoogleSignIn={async () => {
                  const signedIn = await signInWithFirebaseGoogle();
                  setFirebaseUser(signedIn);
                  setFirebaseAuthReady(true);
                  showToast(`Signed in as ${signedIn.email || signedIn.displayName || 'Google User'}`);
                }}
                onGoogleSignOut={async () => {
                  await signOutFirebase();
                  setFirebaseUser(null);
                  showToast('Signed out of Google account.');
                }}
              />
            ) : initializing || (hasAdmins === null && !authError) ? (
              <div className="mx-auto max-w-md px-4 py-16 text-center text-sm text-slate-300">
                Loading IT Admin workspace...
              </div>
            ) : authError || hasAdmins === null ? (
              <div className="mx-auto max-w-md px-4 py-16 text-center">
                <div className="rounded-lg border border-red-500/35 bg-[#0A192F]/90 p-6 backdrop-blur-md">
                  <p className="text-sm text-red-300">
                    {authError || 'Could not verify IT Admin status.'}
                  </p>
                  <button
                    type="button"
                    onClick={refreshAuthStatus}
                    className="mt-4 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500"
                  >
                    Retry Connection
                  </button>
                </div>
              </div>
            ) : !currentAdmin && isAdminView ? (
              <AdminAuthPanel onAuthenticated={handleAdminAuthenticated} />
            ) : activeTab === 'kanban' && currentAdmin ? (
              <KanbanBoard
                requests={requests}
                itTeam={itTeam}
                currentAdminName={currentAdmin.fullName}
                loading={boardLoading}
                gmailAccessToken={gmailAccessToken}
                gmailEmail={gmailEmail}
                smtpConfigured={smtpConfigured}
                onConnectGmail={handleConnectGmail}
                onDisconnectGmail={handleDisconnectGmail}
                onGmailExpired={handleGmailExpired}
                onRefresh={loadBoardData}
                onOpenPublicForm={() => navigateToTab('request_form')}
                onCopyFormLink={handleCopyEmployeeLink}
                onRequestUpdated={handleRequestUpdated}
                onRequestDeleted={handleRequestDeleted}
              />
            ) : activeTab === 'it_management' && currentAdmin ? (
              <ItAdminManagement
                currentAdmin={currentAdmin}
                onTeamChanged={loadBoardData}
              />
            ) : activeTab === 'email_logs' && currentAdmin ? (
              <EmailLogsView
                gmailAccessToken={gmailAccessToken}
                gmailEmail={gmailEmail}
                smtpConfigured={smtpConfigured}
                onConnectGmail={handleConnectGmail}
                onGmailExpired={handleGmailExpired}
              />
            ) : null}
          </ErrorBoundary>
        </main>

        <footer className="border-t border-cyan-500/15 bg-[#061326]/75 px-4 py-4 backdrop-blur-md sm:px-6">
          <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-between gap-2 text-xs text-slate-400 sm:flex-row">
            <span>GENSAN IT - ONLINE ITEM REQUEST · SixEleven BPO Operations</span>
            <div className="flex items-center gap-4">
              <a
                href="/request"
                onClick={(e) => {
                  e.preventDefault();
                  navigateToTab('request_form');
                }}
                className="transition-colors hover:text-cyan-300"
              >
                Employee Request Form
              </a>
              <a
                href="/it-admin"
                onClick={(e) => {
                  e.preventDefault();
                  navigateToTab('kanban');
                }}
                className="transition-colors hover:text-emerald-300"
              >
                IT Admin Portal
              </a>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
