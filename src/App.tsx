import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  FilePlus2,
  History,
  LayoutDashboard,
  Loader2,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import {
  fetchDashboard,
  fetchMemories,
  fetchReviewWithFixes,
  fetchReviews,
  fetchSettings,
  submitReview,
} from './api';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NewReviewView } from './components/NewReviewView';
import { ReviewHistoryView } from './components/ReviewHistoryView';
import { ReviewReportView } from './components/ReviewReportView';
import { SettingsView } from './components/SettingsView';
import { TeamMemoryView } from './components/TeamMemoryView';
import { ToastContainer, type ToastMessage } from './components/Toast';
import type {
  AppPage,
  AppSettingsPayload,
  AutoFixRecord,
  DashboardData,
  MemoriesPayload,
  ReviewListItem,
  ReviewRecord,
} from './types';
import {
  getStoredTheme,
  persistTheme,
  type ThemeMode,
} from './utils/theme';

const PAGE_TITLES: Record<AppPage, string> = {
  dashboard: 'Workspace Overview',
  'new-review': 'New Code Review',
  report: 'Review Report',
  history: 'Review History',
  memory: 'Team Memory',
  settings: 'Settings',
};

export default function App() {
  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [reviews, setReviews] = useState<ReviewListItem[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);

  const [selectedReview, setSelectedReview] = useState<ReviewRecord | null>(null);
  const [selectedAutoFixes, setSelectedAutoFixes] = useState<AutoFixRecord[]>([]);
  const [openingReviewId, setOpeningReviewId] = useState<string | null>(null);
  const activeReviewRequestRef = useRef<string | null>(null);

  const [memories, setMemories] = useState<MemoriesPayload | null>(null);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [memoriesError, setMemoriesError] = useState<string | null>(null);

  const [settingsData, setSettingsData] = useState<AppSettingsPayload | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    persistTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast],
  );

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const data = await fetchDashboard();
      setDashboard(data);
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setReviewsLoading(true);
    setReviewsError(null);
    try {
      const list = await fetchReviews();
      setReviews(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load review history.';
      setReviewsError(msg);
    } finally {
      setReviewsLoading(false);
    }
  }, []);

  const loadMemories = useCallback(async () => {
    setMemoriesLoading(true);
    setMemoriesError(null);
    try {
      const payload = await fetchMemories();
      setMemories(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load team memories.';
      setMemoriesError(msg);
    } finally {
      setMemoriesLoading(false);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsError(null);
    try {
      const payload = await fetchSettings();
      setSettingsData(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load settings.';
      setSettingsError(msg);
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
    void loadSettings();
  }, [loadDashboard, loadSettings]);

  const navigate = (page: AppPage) => {
    activeReviewRequestRef.current = null;
    setOpeningReviewId(null);
    setActivePage(page);
    setMobileMenuOpen(false);
    if (page === 'dashboard') void loadDashboard();
    if (page === 'history') void loadHistory();
    if (page === 'memory') void loadMemories();
    if (page === 'settings') void loadSettings();
  };

  const openReview = async (reviewId: string) => {
    activeReviewRequestRef.current = reviewId;
    setOpeningReviewId(reviewId);
    try {
      const { review, autoFixes } = await fetchReviewWithFixes(reviewId);
      if (activeReviewRequestRef.current !== reviewId) return;
      setSelectedReview(review);
      setSelectedAutoFixes(autoFixes);
      setActivePage('report');
    } catch (err) {
      if (activeReviewRequestRef.current !== reviewId) return;
      addToast({
        type: 'error',
        title: 'Report Unavailable',
        description:
          err instanceof Error ? err.message : 'Could not load the selected review report.',
      });
      navigate('history');
    } finally {
      if (activeReviewRequestRef.current === reviewId) {
        setOpeningReviewId(null);
      }
    }
  };

  const handleRunFollowUpReview = async (params: {
    fileName: string;
    sourceCode: string;
    contextDescription: string;
    parentReviewId: string;
    sourceAutoFixId: string;
  }) => {
    try {
      const review = await submitReview({
        fileName: params.fileName,
        sourceCode: params.sourceCode,
        language: 'python',
        contextDescription: params.contextDescription,
        parentReviewId: params.parentReviewId,
        sourceAutoFixId: params.sourceAutoFixId,
      });
      setSelectedReview(review);
      setSelectedAutoFixes([]);
      setActivePage('report');
      void loadDashboard();
      const verifiedOk = (review.resolvedFindingCount ?? 0) > 0;
      addToast({
        type: verifiedOk ? 'success' : 'warning',
        title: verifiedOk ? 'Verification Passed — Verified Resolved' : 'Verification Failed — Issue Still Present',
        description: verifiedOk
          ? 'Follow-up review confirmed the original finding is resolved.'
          : 'Follow-up review detected that the original issue (or a cursor regression) is still present.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Verification Review Failed',
        description: err instanceof Error ? err.message : 'Unable to run follow-up verification review.',
      });
    }
  };

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const navItems: Array<{ id: AppPage; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'new-review', label: 'New Review', icon: FilePlus2 },
    { id: 'history', label: 'Review History', icon: History },
    { id: 'memory', label: 'Team Memory', icon: Brain },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const integrationStatus = settingsData?.status ?? dashboard?.integrationStatus;
  const groqConfigured = Boolean(integrationStatus?.groq.configured);
  const hindsightConfigured = Boolean(integrationStatus?.hindsight.configured);

  return (
    <div className="app-canvas min-h-screen flex transition-colors duration-200">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex md:flex-col md:fixed md:inset-y-0 z-30 border-r transition-all duration-200 ${
          sidebarCollapsed ? 'md:w-[72px]' : 'md:w-64'
        } bg-white/75 backdrop-blur-md border-stone-200/80 dark:bg-[#252526] dark:backdrop-blur-none dark:border-[#3E3E42]`}
      >
        <div
          className={`h-16 flex items-center border-b border-stone-200/80 dark:border-[#3E3E42] ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-5'
          }`}
        >
          <a
            href="#dashboard"
            onClick={(e) => {
              e.preventDefault();
              navigate('dashboard');
            }}
            aria-label="CodeMind AI Dashboard"
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <span className="h-8 w-8 rounded-lg bg-teal-600 dark:bg-[#0E639C] flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4 w-4 text-white" aria-hidden="true" />
            </span>
            {!sidebarCollapsed && <span>CodeMind AI</span>}
          </a>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              aria-expanded={true}
              title="Collapse sidebar"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-stone-100 dark:text-[#9D9D9D] dark:hover:text-white dark:hover:bg-[#3C3C3C] transition-colors"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <nav aria-label="Main navigation" className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activePage === item.id ||
              (item.id === 'history' && activePage === 'report');
            return (
              <div key={item.id} className="relative group">
                <button
                  type="button"
                  onClick={() => navigate(item.id)}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center ${
                    sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3'
                  } py-2.5 text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-teal-50/90 text-teal-800 border border-teal-200/70 dark:bg-[#37373D] dark:text-white dark:border-[#3E3E42]'
                      : 'text-slate-600 border border-transparent hover:text-slate-900 hover:bg-stone-100/80 dark:text-[#9D9D9D] dark:hover:text-white dark:hover:bg-[#2A2D2E]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-teal-700 dark:text-[#3794FF]' : ''
                    }`}
                    aria-hidden="true"
                  />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
                {sidebarCollapsed && (
                  <span
                    role="tooltip"
                    className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap z-50 bg-slate-900 text-white dark:bg-[#2D2D30] dark:border dark:border-[#3E3E42] shadow-md"
                  >
                    {item.label}
                  </span>
                )}
              </div>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-t border-stone-200/80 dark:border-[#3E3E42]">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              aria-expanded={false}
              title="Expand sidebar"
              className="w-full flex items-center justify-center p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-stone-100 dark:text-[#9D9D9D] dark:hover:text-white dark:hover:bg-[#3C3C3C] transition-colors"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <div className="px-2 py-1 text-xs text-slate-500 dark:text-[#9D9D9D] space-y-1">
              <div className="font-semibold text-slate-700 dark:text-[#D4D4D4]">
                Code Review That Learns
              </div>
              <div className="text-[11px] text-slate-500 dark:text-[#6A6A6A]">
                Python 3.11 AST · Groq · Hindsight
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/45"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#F7F6F2] dark:bg-[#252526] border-r border-stone-200 dark:border-[#3E3E42] flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-stone-200 dark:border-[#3E3E42]">
              <span className="flex items-center gap-2.5 text-base font-bold text-slate-900 dark:text-white">
                <span className="h-8 w-8 rounded-lg bg-teal-600 dark:bg-[#0E639C] flex items-center justify-center">
                  <ShieldCheck className="h-4 w-4 text-white" aria-hidden="true" />
                </span>
                <span>CodeMind AI</span>
              </span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-[#9D9D9D] dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="p-3 space-y-1 flex-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activePage === item.id ||
                  (item.id === 'history' && activePage === 'report');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      isActive
                        ? 'bg-teal-50 text-teal-800 border border-teal-200/70 dark:bg-[#37373D] dark:text-white dark:border-[#3E3E42]'
                        : 'text-slate-600 dark:text-[#9D9D9D] hover:bg-stone-200/60 dark:hover:bg-[#2A2D2E]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-stone-200 dark:border-[#3E3E42] text-xs text-slate-500 dark:text-[#9D9D9D]">
              Python 3.11 AST · Groq · Hindsight
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          sidebarCollapsed ? 'md:pl-[72px]' : 'md:pl-64'
        }`}
      >
        <header className="h-16 bg-white/70 backdrop-blur-md border-b border-stone-200/80 dark:bg-[#252526] dark:backdrop-blur-none dark:border-[#3E3E42] px-4 sm:px-8 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:text-slate-900 dark:text-[#D4D4D4] dark:hover:text-white"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-[#6A6A6A]">
                <span>CodeMind AI</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{PAGE_TITLES[activePage]}</span>
              </div>
              <h1 className="text-sm sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
                {PAGE_TITLES[activePage]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Real Backend Connection Indicators */}
            <div
              className="hidden lg:flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#F4F3EE]/80 dark:bg-[#2D2D30] border border-stone-200/80 dark:border-[#3E3E42] text-[11px]"
              aria-label="Backend integration status"
            >
              <span className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span>AST</span>
              </span>
              <span className="text-stone-300 dark:text-[#3E3E42]" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => navigate('settings')}
                className={`inline-flex items-center gap-1 font-medium hover:underline ${
                  groqConfigured
                    ? 'text-teal-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
                title={
                  groqConfigured
                    ? 'Groq Inference API configured'
                    : 'Groq API key required — open Settings'
                }
              >
                {groqConfigured ? (
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                )}
                <span>Groq: {groqConfigured ? 'Ready' : 'Key Required'}</span>
              </button>
              <span className="text-stone-300 dark:text-[#3E3E42]" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => navigate('settings')}
                className={`inline-flex items-center gap-1 font-medium hover:underline ${
                  hindsightConfigured
                    ? 'text-teal-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
                title={
                  hindsightConfigured
                    ? 'Hindsight Memory Bank connected'
                    : 'Hindsight credentials required — open Settings'
                }
              >
                {hindsightConfigured ? (
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                )}
                <span>Hindsight: {hindsightConfigured ? 'Ready' : 'Setup Required'}</span>
              </button>
            </div>

            {/* Theme Switcher */}
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                theme === 'light'
                  ? 'Switch to Dark Theme (VS Code Default)'
                  : 'Switch to Light Glass Theme'
              }
              title={
                theme === 'light'
                  ? 'Switch to Dark Theme (VS Code Default)'
                  : 'Switch to Light Glass Theme'
              }
              className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/85 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors whitespace-nowrap"
            >
              {theme === 'light' ? (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span className="hidden sm:inline">Light</span>
                </>
              )}
            </button>

            {/* Primary CTA */}
            <button
              type="button"
              onClick={() => navigate('new-review')}
              className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-4 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">New Review</span>
              <span className="hidden sm:inline">New Code Review</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {openingReviewId && (
            <div
              role="status"
              className="mb-4 surface-panel rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-slate-600 dark:text-[#D4D4D4]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 dark:text-[#3794FF]" aria-hidden="true" />
              <span>Loading review report...</span>
            </div>
          )}

          <ErrorBoundary resetKey={activePage} onReset={() => navigate('dashboard')}>
            {activePage === 'dashboard' && (
              <DashboardView
                data={dashboard}
                loading={dashboardLoading}
                error={dashboardError}
                onRetry={() => void loadDashboard()}
                onNavigate={navigate}
                onOpenReview={openReview}
              />
            )}

            {activePage === 'new-review' && (
              <NewReviewView
                theme={theme}
                onReviewCompleted={(review) => {
                  setSelectedReview(review);
                  setSelectedAutoFixes([]);
                  setActivePage('report');
                  void loadDashboard();
                  addToast({
                    type: 'success',
                    title: 'Code Review Completed',
                    description: `${review.fileName} · ${review.summary.totalFindings} ${review.summary.totalFindings === 1 ? 'finding' : 'findings'}`,
                  });
                }}
                hindsightConfigured={hindsightConfigured}
                groqConfigured={groqConfigured}
                activeModel={integrationStatus?.groq.defaultModel ?? 'openai/gpt-oss-120b'}
              />
            )}

            {activePage === 'report' &&
              (selectedReview ? (
                <ReviewReportView
                  review={selectedReview}
                  initialAutoFixes={selectedAutoFixes}
                  theme={theme}
                  onReviewUpdated={(updated) => {
                    setSelectedReview(updated);
                    void loadDashboard();
                  }}
                  onNavigateNewReview={() => navigate('new-review')}
                  onRunFollowUpReview={handleRunFollowUpReview}
                  onNotify={addToast}
                />
              ) : (
                <div className="surface-panel rounded-xl p-8 text-center space-y-3">
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    No review report selected
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('history')}
                    className="px-4 py-2 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB]"
                  >
                    Browse Review History
                  </button>
                </div>
              ))}

            {activePage === 'history' && (
              <ReviewHistoryView
                reviews={reviews}
                loading={reviewsLoading}
                error={reviewsError}
                onRetry={() => void loadHistory()}
                onOpenReview={openReview}
                onNavigateNew={() => navigate('new-review')}
              />
            )}

            {activePage === 'memory' && (
              <TeamMemoryView
                data={memories}
                loading={memoriesLoading}
                error={memoriesError}
                onRefresh={loadMemories}
                onOpenReview={openReview}
                onNotify={addToast}
              />
            )}

            {activePage === 'settings' && (
              <SettingsView
                data={settingsData}
                loading={settingsLoading}
                error={settingsError}
                onRetry={() => void loadSettings()}
                theme={theme}
                onChangeTheme={setTheme}
                onUpdated={(next) => {
                  setSettingsData(next);
                  void loadDashboard();
                }}
                onNotify={addToast}
              />
            )}
          </ErrorBoundary>
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
