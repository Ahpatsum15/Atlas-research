import { create } from 'zustand';

export type NavSection =
  | 'dashboard'
  | 'library'
  | 'graph'
  | 'concepts'
  | 'comparison'
  | 'discovery'
  | 'projects'
  | 'reviews'
  | 'assistant'
  | 'settings';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
}

interface AtlasState {
  activeSection: NavSection;
  selectedPaperId: string | null;
  graphProjectId: string | null;
  comparePaperIds: string[];
  theme: 'light' | 'dark';
  mobileNavOpen: boolean;
  toasts: ToastMessage[];
  setActiveSection: (section: NavSection) => void;
  openPaper: (paperId: string) => void;
  closePaper: () => void;
  openProjectGraph: (projectId: string) => void;
  clearGraphProject: () => void;
  toggleComparePaper: (paperId: string) => void;
  setComparePaperIds: (ids: string[]) => void;
  setTheme: (theme: 'light' | 'dark') => void;
  toggleTheme: () => void;
  setMobileNavOpen: (open: boolean) => void;
  pushToast: (kind: ToastMessage['kind'], message: string) => void;
  dismissToast: (id: string) => void;
}

const getInitialTheme = (): 'light' | 'dark' => {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('research-atlas-theme');
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

export const useAtlasStore = create<AtlasState>((set) => ({
  activeSection: 'dashboard',
  selectedPaperId: null,
  graphProjectId: null,
  comparePaperIds: [],
  theme: getInitialTheme(),
  mobileNavOpen: false,
  toasts: [],
  setActiveSection: (section) =>
    set({ activeSection: section, mobileNavOpen: false }),
  openPaper: (paperId) =>
    set({ activeSection: 'library', selectedPaperId: paperId, mobileNavOpen: false }),
  closePaper: () => set({ selectedPaperId: null }),
  openProjectGraph: (projectId) =>
    set({ activeSection: 'graph', graphProjectId: projectId, mobileNavOpen: false }),
  clearGraphProject: () => set({ graphProjectId: null }),
  toggleComparePaper: (paperId) =>
    set((state) => {
      const exists = state.comparePaperIds.includes(paperId);
      if (exists) {
        return { comparePaperIds: state.comparePaperIds.filter((id) => id !== paperId) };
      }
      if (state.comparePaperIds.length >= 6) return state;
      return { comparePaperIds: [...state.comparePaperIds, paperId] };
    }),
  setComparePaperIds: (ids) => set({ comparePaperIds: ids }),
  setTheme: (theme) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('research-atlas-theme', theme);
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    set({ theme });
  },
  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('research-atlas-theme', next);
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      return { theme: next };
    }),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  pushToast: (kind, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, kind, message }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 5000);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
