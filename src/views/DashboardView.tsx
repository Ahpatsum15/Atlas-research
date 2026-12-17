import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Clock, FolderKanban, Pin, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { MathRenderer } from '../components/MathRenderer';
import { Button, Input, LoadingSkeleton, Modal, Select } from '../components/ui';

interface DashboardData {
  metrics: {
    totalPapers: number;
    papersRead: number;
    papersReading: number;
    papersAwaitingReview: number;
    totalConcepts: number;
    totalMathResults: number;
    activeProjectsCount: number;
  };
  papersByYear: Array<{ year: number; count: number }>;
  papersByTopic: Array<{ id: string; name: string; discipline: string; count: number }>;
  mostCitedPapers: Array<{
    id: string;
    title: string;
    publicationYear: number | null;
    journal: string;
    inCollectionCitations: number;
    globalCitations: number;
  }>;
  recentlyAdded: Array<{
    id: string;
    title: string;
    publicationYear: number | null;
    journal: string;
    readingStatus: string;
    importSource: string;
    createdAt: string;
  }>;
  recentlyStudiedConcepts: Array<{
    id: string;
    canonicalName: string;
    definition: string;
    mathematicalExpression: string | null;
  }>;
  activeProjects: Array<{
    id: string;
    title: string;
    status: string;
    discipline: string;
    paperCount: number;
  }>;
  activityTimeline: Array<{
    id: string;
    actionType: string;
    summary: string;
    createdAt: string;
  }>;
  pinnedWorkspace: {
    papers: Array<{ id: string; title: string; publicationYear: number | null; journal: string }>;
    researchQuestions: Array<{ id: string; question: string; status: string }>;
    mathematicalResults: Array<{
      id: string;
      paperId: string;
      paperTitle: string;
      label: string;
      title: string;
      latexExpression: string | null;
      pageNumber: number | null;
    }>;
    literatureReviews: Array<{ id: string; title: string; topic: string; status: string }>;
    concepts: Array<{
      id: string;
      canonicalName: string;
      mathematicalExpression: string | null;
    }>;
  };
  filterOptions: {
    projects: Array<{ id: string; title: string }>;
    topics: Array<{ id: string; name: string }>;
  };
}

export const DashboardView: React.FC = () => {
  const queryClient = useQueryClient();
  const { openPaper, setActiveSection, openProjectGraph, pushToast } = useAtlasStore();

  const [projectId, setProjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [readingStatus, setReadingStatus] = useState('all');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');

  const [addQuestionOpen, setAddQuestionOpen] = useState(false);
  const [newQuestion, setNewQuestion] = useState('');
  const [newRationale, setNewRationale] = useState('');

  const queryStr = useMemo(() => {
    const p = new URLSearchParams();
    if (projectId) p.set('projectId', projectId);
    if (topicId) p.set('topicId', topicId);
    if (readingStatus !== 'all') p.set('readingStatus', readingStatus);
    if (yearFrom) p.set('yearFrom', yearFrom);
    if (yearTo) p.set('yearTo', yearTo);
    return p.toString();
  }, [projectId, topicId, readingStatus, yearFrom, yearTo]);

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', queryStr],
    queryFn: () => apiRequest<DashboardData>(`/api/dashboard${queryStr ? `?${queryStr}` : ''}`),
  });

  const addQuestionMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/questions', {
        method: 'POST',
        body: JSON.stringify({
          question: newQuestion,
          rationale: newRationale,
          projectId: projectId || null,
          isPinned: true,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      setAddQuestionOpen(false);
      setNewQuestion('');
      setNewRationale('');
      pushToast('success', 'Research question pinned to workspace.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  if (isLoading || !data) {
    return <LoadingSkeleton rows={8} />;
  }

  const maxYearCount = Math.max(1, ...data.papersByYear.map((y) => y.count));
  const maxTopicCount = Math.max(1, ...data.papersByTopic.map((t) => t.count));

  return (
    <div className="space-y-8">
      {/* Header & Filters */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Research Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Live metrics, citation distribution, pinned theorems, and recent activity across your
            scientific library.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            aria-label="Filter by project"
            className="h-8 text-xs"
          >
            <option value="">All Projects</option>
            {data.filterOptions.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title.slice(0, 38)}
              </option>
            ))}
          </Select>
          <Select
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            aria-label="Filter by topic"
            className="h-8 text-xs"
          >
            <option value="">All Topics</option>
            {data.filterOptions.topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Select
            value={readingStatus}
            onChange={(e) => setReadingStatus(e.target.value)}
            aria-label="Filter by reading status"
            className="h-8 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="unread">Unread</option>
            <option value="reading">Reading</option>
            <option value="read">Read</option>
            <option value="awaiting_review">Awaiting review</option>
          </Select>
          <Input
            type="number"
            placeholder="From yr"
            value={yearFrom}
            onChange={(e) => setYearFrom(e.target.value)}
            className="h-8 w-20 text-xs"
          />
          <Input
            type="number"
            placeholder="To yr"
            value={yearTo}
            onChange={(e) => setYearTo(e.target.value)}
            className="h-8 w-20 text-xs"
          />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        {[
          { label: 'Total Papers Imported', value: data.metrics.totalPapers, sub: `${data.metrics.papersReading} currently reading` },
          { label: 'Papers Read', value: data.metrics.papersRead, sub: `${data.metrics.totalPapers ? Math.round((data.metrics.papersRead / data.metrics.totalPapers) * 100) : 0}% completion` },
          { label: 'Awaiting Review', value: data.metrics.papersAwaitingReview, sub: 'Needs verification or reading' },
          { label: 'Math Results & Concepts', value: data.metrics.totalMathResults, sub: `${data.metrics.totalConcepts} indexed concepts` },
        ].map((kpi) => (
          <div key={kpi.label} className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-slate-950 dark:text-white">
              {kpi.value}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Row: Papers by Publication Year & Papers by Research Topic */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Publications by Year
          </h2>
          {data.papersByYear.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No dated publications match current filters.</p>
          ) : (
            <div className="mt-6 flex h-44 items-end gap-3 overflow-x-auto pb-2">
              {data.papersByYear.map((row) => {
                const heightPct = Math.max(12, Math.round((row.count / maxYearCount) * 100));
                return (
                  <div
                    key={row.year}
                    className="flex min-w-[44px] flex-1 flex-col items-center justify-end gap-1.5"
                  >
                    <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {row.count}
                    </span>
                    <div
                      className="w-full max-w-[44px] rounded-t bg-blue-700/85 dark:bg-blue-500/85"
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {row.year}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Publications by Research Topic
          </h2>
          {data.papersByTopic.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No topics assigned for current filters.</p>
          ) : (
            <div className="mt-4 space-y-3.5">
              {data.papersByTopic.map((t) => (
                <div key={t.id}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{t.name}</span>
                    <span className="font-mono tabular-nums text-slate-500">{t.count}</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-2 rounded-full bg-slate-700 dark:bg-blue-500"
                      style={{ width: `${Math.round((t.count / maxTopicCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Pinned Configurable Research Workspace */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Pin className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Pinned Research Workspace
            </h2>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setAddQuestionOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Pin Research Question
          </Button>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-3">
          {/* Pinned Papers & Reviews */}
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Pinned Publications
              </h3>
              <ul className="mt-2 space-y-2 text-sm">
                {data.pinnedWorkspace.papers.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => openPaper(p.id)}
                      className="text-left font-medium text-slate-900 hover:text-blue-700 dark:text-slate-100 dark:hover:text-blue-400 cursor-pointer"
                    >
                      {p.title}
                    </button>
                    <p className="text-xs text-slate-500">
                      {p.publicationYear ?? 'n.d.'} · {p.journal}
                    </p>
                  </li>
                ))}
                {data.pinnedWorkspace.papers.length === 0 && (
                  <li className="text-xs text-slate-500">Pin papers from the Library to keep them here.</li>
                )}
              </ul>
            </div>

            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Pinned Literature Reviews
              </h3>
              <ul className="mt-2 space-y-2 text-sm">
                {data.pinnedWorkspace.literatureReviews.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setActiveSection('reviews')}
                      className="text-left font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      {r.title}
                    </button>
                    <p className="text-xs text-slate-500 capitalize">
                      {r.topic} · {r.status}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Pinned Mathematical Results */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Pinned Mathematical Results
            </h3>
            <div className="mt-2 space-y-3">
              {data.pinnedWorkspace.mathematicalResults.slice(0, 3).map((m) => (
                <div
                  key={m.id}
                  className="border-b border-slate-100 pb-3 last:border-none dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => openPaper(m.paperId)}
                    className="text-left text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                  >
                    {m.label} — {m.title}
                  </button>
                  <p className="text-[11px] text-slate-500">
                    {m.paperTitle} {m.pageNumber ? `· p. ${m.pageNumber}` : ''}
                  </p>
                  {m.latexExpression && (
                    <div className="mt-1.5 overflow-x-auto text-xs">
                      <MathRenderer expression={m.latexExpression} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Pinned Research Questions & Concepts */}
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Active Research Questions
              </h3>
              <ul className="mt-2 space-y-2 text-xs text-slate-800 dark:text-slate-200">
                {data.pinnedWorkspace.researchQuestions.map((q) => (
                  <li key={q.id} className="leading-relaxed">
                    <span className="font-medium">{q.question}</span>
                    <span className="ml-1.5 text-slate-500 capitalize">({q.status})</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Pinned Concepts
              </h3>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {data.pinnedWorkspace.concepts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveSection('concepts')}
                    className="font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                  >
                    {c.canonicalName}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Row: Most Cited, Active Projects, Activity Timeline */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Most Cited Publications in Collection
          </h2>
          <div className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {data.mostCitedPapers.map((p) => (
              <div key={p.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => openPaper(p.id)}
                    className="text-left font-medium text-slate-900 hover:text-blue-700 dark:text-slate-100 dark:hover:text-blue-400 cursor-pointer"
                  >
                    {p.title}
                  </button>
                  <p className="mt-0.5 text-slate-500">
                    {p.publicationYear ?? 'n.d.'} · {p.journal}
                  </p>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  <div>{p.inCollectionCitations} local</div>
                  <div className="text-[11px] text-slate-400">
                    {p.globalCitations.toLocaleString()} global
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Active Research Projects
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection('projects')}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
            >
              View all
            </button>
          </div>
          <div className="mt-3 space-y-3 text-xs">
            {data.activeProjects.map((pr) => (
              <div
                key={pr.id}
                className="border-b border-slate-100 pb-3 last:border-none dark:border-slate-800"
              >
                <p className="font-semibold text-slate-900 dark:text-slate-100">{pr.title}</p>
                <p className="mt-0.5 text-slate-500 capitalize">
                  {pr.status} · {pr.paperCount} papers
                </p>
                <button
                  type="button"
                  onClick={() => openProjectGraph(pr.id)}
                  className="mt-1 inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  <FolderKanban className="h-3 w-3" />
                  Open project graph
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-slate-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Research Activity Timeline
            </h2>
          </div>
          <ol className="mt-3 space-y-3 text-xs">
            {data.activityTimeline.slice(0, 8).map((log) => (
              <li
                key={log.id}
                className="border-b border-slate-100 pb-2.5 last:border-none dark:border-slate-800"
              >
                <p className="text-slate-800 dark:text-slate-200">{log.summary}</p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {new Date(log.createdAt).toLocaleString()}
                </p>
              </li>
            ))}
            {data.activityTimeline.length === 0 && (
              <li className="text-slate-500">No recorded activity yet.</li>
            )}
          </ol>
        </section>
      </div>

      {/* Pin Research Question Modal */}
      <Modal
        open={addQuestionOpen}
        onClose={() => setAddQuestionOpen(false)}
        title="Pin Research Question"
        maxWidthClass="max-w-lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newQuestion.trim().length >= 4) addQuestionMutation.mutate();
          }}
          className="space-y-3"
        >
          <Input
            placeholder="Research question *"
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
            required
          />
          <Input
            placeholder="Motivation / rationale (optional)"
            value={newRationale}
            onChange={(e) => setNewRationale(e.target.value)}
          />
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={addQuestionMutation.isPending}>
              Pin Question
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
