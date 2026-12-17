import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookPlus,
  Check,
  Compass,
  ExternalLink,
  FolderPlus,
  Lightbulb,
  Search,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { Button, EmptyState, Input, LoadingSkeleton, Select } from '../components/ui';

interface ExternalPaper {
  title: string;
  authors: string[];
  abstract: string;
  doi?: string;
  arxivId?: string;
  publicationYear?: number;
  publishedDate?: string;
  preprintDate?: string;
  journal: string;
  keywords: string[];
  citationCount?: number;
  importSource: string;
  sourceUrl?: string;
  inLibrary: boolean;
  matchReason: string;
}

interface DiscoveryResponse {
  query: string;
  seedPaper: { id: string; title: string; year: number | null } | null;
  categories: {
    foundational: ExternalPaper[];
    followUp: ExternalPaper[];
    potentiallyRelevant: ExternalPaper[];
  };
  localRelated: Array<{
    id: string;
    title: string;
    publicationYear: number | null;
    journal: string;
    score: number;
  }>;
  provenanceNote: string;
}

interface ResearchGap {
  id: string;
  researchQuestion: string;
  motivation: string;
  relevantPaperIds: string[];
  existingResults: string;
  whatAppearsMissing: string;
  possibleMathematicalApproach: string;
  potentialObstacles: string;
  preliminaryExperiments: string;
  confidenceLevel: string;
  evidenceLevel: string;
  hypothesisLabel: string;
  status: string;
  createdAt: string;
}

export const DiscoveryView: React.FC = () => {
  const queryClient = useQueryClient();
  const { openPaper, setActiveSection, pushToast } = useAtlasStore();
  const [subTab, setSubTab] = useState<'discovery' | 'gaps'>('discovery');

  // Discovery controls
  const [inputType, setInputType] = useState<'paper' | 'topic' | 'concept' | 'question' | 'math'>('paper');
  const [selectedPaperId, setSelectedPaperId] = useState('');
  const [queryText, setQueryText] = useState('');
  const [afterYear, setAfterYear] = useState('');
  const [discoveryResult, setDiscoveryResult] = useState<DiscoveryResponse | null>(null);

  // Gap analysis controls
  const [gapFocusTopic, setGapFocusTopic] = useState('');

  const { data: papersData } = useQuery({
    queryKey: ['papers'],
    queryFn: () =>
      apiRequest<{
        papers: Array<{ id: string; title: string; publicationYear: number | null }>;
      }>('/api/papers'),
  });

  const { data: gapsData, isLoading: gapsLoading } = useQuery({
    queryKey: ['gaps'],
    queryFn: () => apiRequest<{ gaps: ResearchGap[] }>('/api/gaps'),
  });

  const papers = papersData?.papers ?? [];
  const gaps = gapsData?.gaps ?? [];

  const discoverMutation = useMutation({
    mutationFn: () =>
      apiRequest<DiscoveryResponse>('/api/discovery', {
        method: 'POST',
        body: JSON.stringify({
          inputType,
          paperId: inputType === 'paper' ? selectedPaperId || papers[0]?.id : undefined,
          query: inputType !== 'paper' ? queryText : undefined,
          afterYear: afterYear ? parseInt(afterYear, 10) : undefined,
        }),
      }),
    onSuccess: (res) => setDiscoveryResult(res),
    onError: (err: Error) => pushToast('error', err.message),
  });

  const importExternalMutation = useMutation({
    mutationFn: (ext: ExternalPaper) =>
      apiRequest<{ paper: { id: string; title: string } }>('/api/papers/manual', {
        method: 'POST',
        body: JSON.stringify({
          title: ext.title,
          authors: ext.authors,
          abstract: ext.abstract,
          doi: ext.doi ?? null,
          arxivId: ext.arxivId ?? null,
          publicationYear: ext.publicationYear ?? null,
          publishedDate: ext.publishedDate ?? null,
          preprintDate: ext.preprintDate ?? null,
          journal: ext.journal,
          keywords: ext.keywords,
          citationCount: ext.citationCount ?? null,
          importSource: ext.importSource,
        }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['papers'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', `Imported "${res.paper.title}" into your library.`);
      // Mark as inLibrary locally
      setDiscoveryResult((prev) => {
        if (!prev) return prev;
        const mark = (list: ExternalPaper[]) =>
          list.map((p) => (p.title === res.paper.title ? { ...p, inLibrary: true } : p));
        return {
          ...prev,
          categories: {
            foundational: mark(prev.categories.foundational),
            followUp: mark(prev.categories.followUp),
            potentiallyRelevant: mark(prev.categories.potentiallyRelevant),
          },
        };
      });
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const analyzeGapsMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/gaps/analyze', {
        method: 'POST',
        body: JSON.stringify({ focusTopic: gapFocusTopic.trim() || undefined }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gaps'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', 'Generated research gap hypotheses requiring manual verification.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const updateGapStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/api/gaps/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['gaps'] }),
  });

  const convertGapMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ project: { id: string; title: string } }>(
        `/api/gaps/${id}/convert-to-project`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['gaps'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', `Created project "${res.project.title}".`);
      setActiveSection('projects');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const paperTitleMap = new Map(papers.map((p) => [p.id, p.title]));

  const renderExternalSection = (title: string, description: string, list: ExternalPaper[]) => (
    <section className="space-y-3">
      <div>
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          {title} ({list.length})
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      {list.length === 0 ? (
        <p className="rounded-md border border-slate-200 bg-white p-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          No verifiable records returned in this category for the current query.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {list.map((item, idx) => (
            <div key={idx} className="flex flex-wrap items-start justify-between gap-4 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h4>
                  {item.sourceUrl && (
                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-slate-400 hover:text-blue-700 dark:hover:text-blue-400"
                      aria-label="Open external publication record"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>{item.authors.slice(0, 5).join(', ') || 'Authors unavailable'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="italic">{item.journal}</span>
                  {item.publishedDate && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Published: {item.publishedDate}
                      </span>
                    </>
                  )}
                  {item.preprintDate && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Preprint: {item.preprintDate}
                      </span>
                    </>
                  )}
                  {!item.publishedDate && !item.preprintDate && item.publicationYear && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{item.publicationYear}</span>
                    </>
                  )}
                  {typeof item.citationCount === 'number' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {item.citationCount.toLocaleString()} citations
                      </span>
                    </>
                  )}
                </div>
                <p className="mt-1 text-xs text-blue-700 dark:text-blue-400">{item.matchReason}</p>
                {item.abstract && (
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                    {item.abstract}
                  </p>
                )}
              </div>
              <div className="shrink-0">
                {item.inLibrary ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                    In Library
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={importExternalMutation.isPending}
                    onClick={() => importExternalMutation.mutate(item)}
                  >
                    <BookPlus className="h-3.5 w-3.5" />
                    Import
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Research Discovery &amp; Gap Analysis
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Discover real foundational and follow-up literature via live academic indexes, and
            explore cross-paper research gap hypotheses.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setSubTab('discovery')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium cursor-pointer ${
              subTab === 'discovery'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            Literature Discovery
          </button>
          <button
            type="button"
            onClick={() => setSubTab('gaps')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium cursor-pointer ${
              subTab === 'gaps'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            Research Gap Analysis ({gaps.length})
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: LITERATURE DISCOVERY */}
      {subTab === 'discovery' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              discoverMutation.mutate();
            }}
            className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="grid gap-3 md:grid-cols-12">
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Discovery Input Type
                </label>
                <Select
                  value={inputType}
                  onChange={(e) =>
                    setInputType(
                      e.target.value as 'paper' | 'topic' | 'concept' | 'question' | 'math'
                    )
                  }
                  className="w-full"
                >
                  <option value="paper">Seed Publication (from Library)</option>
                  <option value="topic">Research Topic</option>
                  <option value="concept">Scientific Concept</option>
                  <option value="question">Research Question</option>
                  <option value="math">Mathematical Expression / Model</option>
                </Select>
              </div>

              <div className="md:col-span-5">
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  {inputType === 'paper' ? 'Select Seed Paper' : 'Query'}
                </label>
                {inputType === 'paper' ? (
                  <Select
                    value={selectedPaperId || papers[0]?.id || ''}
                    onChange={(e) => setSelectedPaperId(e.target.value)}
                    className="w-full"
                  >
                    {papers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.publicationYear ?? 'n.d.'})
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    placeholder="e.g. approximate degradability quantum wiretap channel secrecy capacity"
                    required
                  />
                )}
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Published After Year
                </label>
                <Input
                  type="number"
                  value={afterYear}
                  onChange={(e) => setAfterYear(e.target.value)}
                  placeholder="e.g. 2015"
                />
              </div>

              <div className="flex items-end md:col-span-2">
                <Button type="submit" disabled={discoverMutation.isPending} className="w-full">
                  <Search className="h-4 w-4" />
                  {discoverMutation.isPending ? 'Querying...' : 'Discover'}
                </Button>
              </div>
            </div>
          </form>

          {discoverMutation.isPending ? (
            <LoadingSkeleton rows={6} />
          ) : discoveryResult ? (
            <div className="space-y-6">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {discoveryResult.provenanceNote}
              </p>
              {renderExternalSection(
                'Follow-Up Publications',
                'Subsequent papers citing or extending the seed work, with published vs. preprint dates.',
                discoveryResult.categories.followUp
              )}
              {renderExternalSection(
                'Foundational Publications',
                'Highly cited landmark works introducing key models, definitions, and theoretical results.',
                discoveryResult.categories.foundational
              )}
              {renderExternalSection(
                'Potentially Relevant Publications',
                'Works with conceptual or mathematical proximity worth investigating.',
                discoveryResult.categories.potentiallyRelevant
              )}
            </div>
          ) : (
            <EmptyState
              title="Discover verifiable scientific literature"
              description="Select a foundational paper from your library or enter a topic, concept, or mathematical model to retrieve real citing and related works from OpenAlex, Crossref, arXiv, and Semantic Scholar."
            />
          )}
        </div>
      )}

      {/* SUB-TAB 2: RESEARCH GAP ANALYSIS */}
      {subTab === 'gaps' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-3">
              <Input
                value={gapFocusTopic}
                onChange={(e) => setGapFocusTopic(e.target.value)}
                placeholder="Optional focus area (e.g. non-degradable wiretap channels, finite-blocklength bounds)..."
                className="min-w-[260px] flex-1"
              />
              <Button
                onClick={() => analyzeGapsMutation.mutate()}
                disabled={analyzeGapsMutation.isPending}
              >
                <Sparkles className="h-4 w-4" />
                {analyzeGapsMutation.isPending
                  ? 'Analyzing Collection...'
                  : 'Analyze Collection for Research Gaps'}
              </Button>
            </div>
            <p className="mt-2.5 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              All automatically generated research gaps are explicitly labeled as hypotheses
              requiring manual literature verification. Absence from your library does not prove
              global novelty.
            </p>
          </div>

          {gapsLoading ? (
            <LoadingSkeleton rows={4} />
          ) : gaps.length === 0 ? (
            <EmptyState
              title="No research gap hypotheses yet"
              description="Run cross-paper gap analysis to identify shared assumptions, restricted conditions, missing generalizations, and open problems across your collection."
            />
          ) : (
            <div className="space-y-4">
              {gaps.map((g) => (
                <article
                  key={g.id}
                  className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                          <AlertCircle className="h-3.5 w-3.5" />
                          {g.hypothesisLabel}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600 capitalize dark:text-slate-400">
                          Confidence: {g.confidenceLevel}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600 capitalize dark:text-slate-400">
                          Evidence: {g.evidenceLevel}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-medium capitalize text-slate-700 dark:text-slate-300">
                          Status: {g.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <h3 className="mt-2 font-display text-lg font-semibold text-slate-950 dark:text-white">
                        {g.researchQuestion}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {g.status !== 'converted_to_project' && (
                        <Button
                          size="sm"
                          onClick={() => convertGapMutation.mutate(g.id)}
                          disabled={convertGapMutation.isPending}
                        >
                          <FolderPlus className="h-3.5 w-3.5" />
                          Convert to Project
                        </Button>
                      )}
                      {g.status === 'hypothesis' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            updateGapStatusMutation.mutate({ id: g.id, status: 'verified' })
                          }
                        >
                          Mark Verified
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 grid gap-4 text-sm text-slate-700 md:grid-cols-2 dark:text-slate-300">
                    <div>
                      <p className="text-xs font-semibold text-slate-500">1. Motivation</p>
                      <p className="mt-1">{g.motivation}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        2. Existing Theoretical Results
                      </p>
                      <p className="mt-1">{g.existingResults}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        3. What Appears Missing
                      </p>
                      <p className="mt-1">{g.whatAppearsMissing}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        4. Possible Mathematical Approach
                      </p>
                      <p className="mt-1">{g.possibleMathematicalApproach}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        5. Potential Obstacles
                      </p>
                      <p className="mt-1">{g.potentialObstacles}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        6. Suggested Preliminary Experiments
                      </p>
                      <p className="mt-1">{g.preliminaryExperiments}</p>
                    </div>
                  </div>

                  {g.relevantPaperIds.length > 0 && (
                    <div className="mt-4 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                      <span className="font-medium text-slate-500">Relevant Publications: </span>
                      {g.relevantPaperIds.map((pid, idx) => (
                        <React.Fragment key={pid}>
                          {idx > 0 && <span className="mx-1.5 text-slate-400">·</span>}
                          <button
                            type="button"
                            onClick={() => openPaper(pid)}
                            className="font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                          >
                            {paperTitleMap.get(pid) ?? 'Open Paper'}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
