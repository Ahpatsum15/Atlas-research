import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  BookOpen,
  Compass,
  FileText,
  FolderKanban,
  GitBranch,
  GitCompare,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Moon,
  Network,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useAtlasStore, type NavSection } from './store/useAtlasStore';
import { ToastStack } from './components/ui';
import { DashboardView } from './views/DashboardView';
import { LibraryView } from './views/LibraryView';
import { ResearchGraphView } from './views/ResearchGraphView';
import { ConceptsView } from './views/ConceptsView';
import { ComparisonView } from './views/ComparisonView';
import { DiscoveryView } from './views/DiscoveryView';
import { ProjectsView } from './views/ProjectsView';
import { LiteratureReviewView } from './views/LiteratureReviewView';
import { AssistantView } from './views/AssistantView';
import { SettingsView } from './views/SettingsView';

const LOGO_URL = '/assets/aistudio/Gemini_Generated_Image_bd360cc414554d5e_0b2db0ed.jpeg';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 25_000,
      retry: 1,
    },
  },
});

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'library', label: 'Library', Icon: BookOpen },
  { id: 'graph', label: 'Research Graph', Icon: GitBranch },
  { id: 'concepts', label: 'Topics & Concepts', Icon: Network },
  { id: 'comparison', label: 'Paper Comparison', Icon: GitCompare },
  { id: 'discovery', label: 'Research Discovery', Icon: Compass },
  { id: 'projects', label: 'Research Projects', Icon: FolderKanban },
  { id: 'reviews', label: 'Literature Review', Icon: FileText },
  { id: 'assistant', label: 'AI Research Assistant', Icon: MessageSquareText },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

const BrandLogo: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <span
    className={`inline-flex shrink-0 overflow-hidden rounded-md border border-slate-200 bg-[#f6f1e4] dark:border-slate-700 ${
      compact ? 'h-8 w-8' : 'h-9 w-9'
    }`}
  >
    <img
      src={LOGO_URL}
      alt="Research Atlas"
      className="h-full w-full scale-125 object-cover object-[50%_40%]"
    />
  </span>
);

const AtlasShell: React.FC = () => {
  const {
    activeSection,
    setActiveSection,
    closePaper,
    theme,
    toggleTheme,
    mobileNavOpen,
    setMobileNavOpen,
    toasts,
    dismissToast,
  } = useAtlasStore();

  // Apply theme class on mount & toggle
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Keyboard navigation shortcuts (Alt + 1..9 for sections, Escape to close mobile drawer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileNavOpen) {
        setMobileNavOpen(false);
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx >= 0 && idx < NAV_ITEMS.length) {
          e.preventDefault();
          closePaper();
          setActiveSection(NAV_ITEMS[idx].id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen, setMobileNavOpen, setActiveSection, closePaper]);

  const activeNav = NAV_ITEMS.find((i) => i.id === activeSection) ?? NAV_ITEMS[0];

  const handleNavClick = (id: NavSection) => {
    if (id !== 'library') closePaper();
    setActiveSection(id);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-16 items-center border-b border-slate-200 px-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="flex items-center gap-3 text-left whitespace-nowrap cursor-pointer"
          >
            <BrandLogo />
            <div className="min-w-0">
              <span className="block font-display text-base font-bold tracking-tight text-slate-950 dark:text-white">
                Research Atlas
              </span>
              <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Literature &amp; Knowledge
              </span>
            </div>
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.Icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <p className="truncate font-medium text-slate-800 dark:text-slate-200">
            Local Desktop Workspace
          </p>
          <p className="truncate text-[11px]">Single-user mode</p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white dark:bg-slate-900">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <BrandLogo compact />
                <span className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Research Atlas
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.Icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium ${
                      active
                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-400">Research Atlas</span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {activeNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-6 py-7">
          {activeSection === 'dashboard' && <DashboardView />}
          {activeSection === 'library' && <LibraryView />}
          {activeSection === 'graph' && <ResearchGraphView />}
          {activeSection === 'concepts' && <ConceptsView />}
          {activeSection === 'comparison' && <ComparisonView />}
          {activeSection === 'discovery' && <DiscoveryView />}
          {activeSection === 'projects' && <ProjectsView />}
          {activeSection === 'reviews' && <LiteratureReviewView />}
          {activeSection === 'assistant' && <AssistantView />}
          {activeSection === 'settings' && <SettingsView />}
        </main>
      </div>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AtlasShell />
    </QueryClientProvider>
  );
}
