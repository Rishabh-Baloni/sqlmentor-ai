'use client';

import { useAuthActions } from '@convex-dev/auth/react';
import { useConvex, useConvexAuth, usePaginatedQuery, useQuery } from 'convex/react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { api } from '@/ai/convexRefs';

export interface SavedSession { title: string; summary: string; endedAt: number; concepts: string[] }
export interface AttemptInput {
  exerciseId: string; source: 'bank' | 'generated'; verified: boolean; mode: 'practice' | 'interview';
  concepts: string[]; verdict: string; solved: boolean; assisted: boolean;
}
export interface InterviewInput { length: string; difficulty: string; score: number; total: number; questionIds: string[]; weak: string[]; strong: string[] }

export interface Memory {
  /** false: no cloud backend configured or not signed in yet. The app still works for practice. */
  available: boolean;
  seen: Set<string>;
  recent: Set<string>;
  solved: Set<string>;
  failed: Set<string>;
  sessions: SavedSession[];
  canLoadMore: boolean;
  loadMore: () => void;
  recordAttempt: (a: AttemptInput) => void;
  saveSession: (s: { startedAt: number; title: string; summary: string; concepts: string[] }) => void;
  recordInterview: (i: InterviewInput) => void;
  deleteAll: () => Promise<void>;
  saveGenerated: (g: { hash: string; concepts: string[]; difficulty: string; verified: boolean; json: string }) => void;
  listGenerated: () => Promise<{ hash: string; concepts: string[]; difficulty: string; json: string }[]>;
}

const none: Memory = {
  available: false, seen: new Set(), recent: new Set(), solved: new Set(), failed: new Set(), sessions: [], canLoadMore: false, loadMore: () => {},
  recordAttempt: () => {}, saveSession: () => {}, recordInterview: () => {}, deleteAll: async () => {},
  saveGenerated: () => {}, listGenerated: async () => [],
};
const Ctx = createContext<Memory>(none);
export const useMemory = () => useContext(Ctx);
export const NullMemoryProvider = ({ children }: { children: ReactNode }) => <Ctx.Provider value={none}>{children}</Ctx.Provider>;

/** Creates an anonymous (but real, server-verified) identity on first visit so history can be saved. */
function AutoSignIn() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signIn } = useAuthActions();
  const tried = useRef(false);
  useEffect(() => {
    if (!isLoading && !isAuthenticated && !tried.current) {
      tried.current = true;
      void signIn('anonymous').catch(() => { tried.current = false; });
    }
  }, [isLoading, isAuthenticated, signIn]);
  return null;
}

export function ConvexMemoryProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const convex = useConvex();
  const seenRaw = useQuery(api.memory.seenIds, isAuthenticated ? {} : 'skip') as { seen: string[]; recent: string[]; solved: string[]; failed: string[] } | undefined;
  const hist = usePaginatedQuery(api.memory.sessions, isAuthenticated ? {} : 'skip', { initialNumItems: 5 });

  const quiet = useCallback((p: Promise<unknown>) => { p.catch((e) => console.warn('memory write failed', e)); }, []);
  const value = useMemo<Memory>(() => ({
    available: isAuthenticated,
    seen: new Set(seenRaw?.seen ?? []),
    recent: new Set(seenRaw?.recent ?? []),
    solved: new Set(seenRaw?.solved ?? []),
    failed: new Set(seenRaw?.failed ?? []),
    sessions: (hist.results ?? []) as SavedSession[],
    canLoadMore: hist.status === 'CanLoadMore',
    loadMore: () => hist.loadMore(5),
    recordAttempt: (a) => quiet(convex.mutation(api.memory.recordAttempt, a)),
    saveSession: (s) => quiet(convex.mutation(api.memory.saveSession, s)),
    recordInterview: (i) => quiet(convex.mutation(api.memory.recordInterview, i)),
    saveGenerated: (g) => quiet(convex.mutation(api.exercises.saveGenerated, g)),
    listGenerated: async () => (await convex.query(api.exercises.listGenerated, {})) as never,
    deleteAll: async () => {
      for (let i = 0; i < 40; i++) {
        const r = (await convex.mutation(api.memory.deleteMine, {})) as { done: boolean };
        if (r.done) return;
      }
    },
  }), [isAuthenticated, seenRaw, hist, convex, quiet]);
  return <Ctx.Provider value={value}><AutoSignIn />{children}</Ctx.Provider>;
}
