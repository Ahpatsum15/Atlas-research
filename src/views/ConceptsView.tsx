import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BookOpen, Link2, Pin, Plus, Search, Sigma } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { MathRenderer } from '../components/MathRenderer';
import {
  Button,
  EmptyState,
  Input,
  LoadingSkeleton,
  Modal,
  ProvenanceLabel,
  Select,
  Textarea,
} from '../components/ui';

interface ConceptDetail {
  id: string;
  canonicalName: string;
  definition: string;
  mathematicalExpression: string | null;
  equivalentTerminology: string[];
  userNotes: string;
  sourceProvenance: string;
  verificationStatus: string;
  isPinned: boolean;
  parentConcept: { id: string; canonicalName: string } | null;
  childConcepts: Array<{ id: string; canonicalName: string }>;
  introducingPapers: Array<{ id: string; title: string; publicationYear: number | null }>;
  applyingPapers: Array<{ id: string; title: string; publicationYear: number | null }>;
  relatedConcepts: Array<{
    id: string;
    direction: 'outgoing' | 'incoming';
    relationshipType: string;
    description: string;
    confidence: number;
    userVerified: boolean;
    conceptId: string;
    conceptName: string;
  }>;
  relatedTheorems: Array<{
    id: string;
    paperId: string;
    paperTitle: string;
    kind: string;
    label: string;
    title: string;
    latexExpression: string | null;
    pageNumber: number | null;
  }>;
}

interface SearchResults {
  mode: 'natural' | 'mathematical';
  usedVectorEmbeddings: boolean;
  papers: Array<{
    id: string;
    title: string;
    publicationYear: number | null;
    journal: string;
    score: number;
  }>;
  concepts: Array<{
    id: string;
    canonicalName: string;
    definition: string;
    mathematicalExpression: string | null;
    score: number;
  }>;
  mathematicalResults: Array<{
    id: string;
    paperId: string;
    paperTitle: string;
    label: string;
    title: string;
    latexExpression: string | null;
    pageNumber: number | null;
    score: number;
  }>;
  passages: Array<{
    id: string;
    paperId: string | null;
    paperTitle: string;
    pageNumber: number | null;
    section: string | null;
    passage: string;
    score: number;
  }>;
}

export const ConceptsView: React.FC = () => {
  const queryClient = useQueryClient();
  const { openPaper, pushToast } = useAtlasStore();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');

  // Semantic & Mathematical Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'natural' | 'mathematical'>('natural');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);

  // Create concept modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newConcept, setNewConcept] = useState({
    canonicalName: '',
    definition: '',
    mathematicalExpression: '',
    equivalentTerminology: '',
    parentConceptId: '',
  });

  // Link concept modal
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkForm, setLinkForm] = useState({
    targetConceptId: '',
    relationshipType: 'RELATED_TO',
    description: '',
  });

  // User notes draft
  const [notesDraft, setNotesDraft] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['concepts'],
    queryFn: () =>
      apiRequest<{
        concepts: ConceptDetail[];
        topics: Array<{ id: string; name: string; discipline: string; description: string }>;
      }>('/api/concepts'),
  });

  const conceptList = data?.concepts ?? [];

  const filteredConcepts = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return conceptList;
    return conceptList.filter(
      (c) =>
        c.canonicalName.toLowerCase().includes(q) ||
        c.definition.toLowerCase().includes(q) ||
        c.equivalentTerminology.some((t) => t.toLowerCase().includes(q))
    );
  }, [conceptList, filterText]);

  const activeConcept =
    conceptList.find((c) => c.id === selectedId) ?? filteredConcepts[0] ?? null;

  const searchMutation = useMutation({
    mutationFn: ({ q, mode }: { q: string; mode: 'natural' | 'mathematical' }) =>
      apiRequest<SearchResults>('/api/search', {
        method: 'POST',
        body: JSON.stringify({ query: q, mode }),
      }),
    onSuccess: (res) => setSearchResults(res),
    onError: (err: Error) => pushToast('error', err.message),
  });

  const createConceptMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ concept: { id: string } }>('/api/concepts', {
        method: 'POST',
        body: JSON.stringify({
          canonicalName: newConcept.canonicalName,
          definition: newConcept.definition,
          mathematicalExpression: newConcept.mathematicalExpression || null,
          equivalentTerminology: newConcept.equivalentTerminology
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          parentConceptId: newConcept.parentConceptId || null,
        }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['concepts'] });
      queryClient.invalidateQueries({ queryKey: ['graph'] });
      setCreateOpen(false);
      setNewConcept({
        canonicalName: '',
        definition: '',
        mathematicalExpression: '',
        equivalentTerminology: '',
        parentConceptId: '',
      });
      setSelectedId(res.concept.id);
      pushToast('success', 'Concept added to knowledge base.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const updateConceptMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      apiRequest(`/api/concepts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['concepts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setNotesDraft(null);
      pushToast('success', 'Concept updated.');
    },
  });

  const linkConceptMutation = useMutation({
    mutationFn: () => {
      if (!activeConcept) throw new Error('Select a concept first.');
      return apiRequest('/api/concepts/relationships', {
        method: 'POST',
        body: JSON.stringify({
          sourceConceptId: activeConcept.id,
          targetConceptId: linkForm.targetConceptId,
          relationshipType: linkForm.relationshipType,
          description: linkForm.description,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['concepts'] });
      queryClient.invalidateQueries({ queryKey: ['graph'] });
      setLinkOpen(false);
      setLinkForm({ targetConceptId: '', relationshipType: 'RELATED_TO', description: '' });
      pushToast('success', 'Concept relationship linked.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Topics, Scientific Concepts &amp; Semantic Search
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Navigate structured mathematical concepts, inspect introducing papers, and run natural
            language or LaTeX expression search over your collection.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Concept
        </Button>
      </div>

      {/* Semantic + Mathematical Search Panel */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Semantic &amp; Mathematical Literature Search
          </h2>
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setSearchMode('natural')}
              className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                searchMode === 'natural'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Natural Language
            </button>
            <button
              type="button"
              onClick={() => setSearchMode('mathematical')}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                searchMode === 'mathematical'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sigma className="h-3.5 w-3.5" />
              Mathematical / LaTeX
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (searchQuery.trim().length >= 2) {
              searchMutation.mutate({ q: searchQuery.trim(), mode: searchMode });
            }
          }}
          className="mt-3 flex flex-wrap gap-2"
        >
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                searchMode === 'natural'
                  ? 'e.g. What conditions are required for the coherent information of a channel to be additive?'
                  : 'e.g. S(\\mathcal{N}(\\rho)) - S(\\mathcal{N}^c(\\rho)) or \\mathcal{N}^c = \\mathcal{D} \\circ \\mathcal{N}'
              }
              className="pl-9 font-sans"
            />
          </div>
          <Button type="submit" disabled={searchMutation.isPending}>
            {searchMutation.isPending ? 'Searching...' : 'Search Corpus'}
          </Button>
          {searchResults && (
            <Button variant="ghost" type="button" onClick={() => setSearchResults(null)}>
              Clear
            </Button>
          )}
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span>Try:</span>
          <button
            type="button"
            onClick={() => {
              const q =
                'What conditions are required for the coherent information of a channel to be additive?';
              setSearchMode('natural');
              setSearchQuery(q);
              searchMutation.mutate({ q, mode: 'natural' });
            }}
            className="text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
          >
            Additivity of coherent information
          </button>
          <button
            type="button"
            onClick={() => {
              const q = 'P^{(1)}(\\mathcal{N})';
              setSearchMode('mathematical');
              setSearchQuery(q);
              searchMutation.mutate({ q, mode: 'mathematical' });
            }}
            className="font-mono text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
          >
            P^(1)(\mathcal&#123;N&#125;)
          </button>
        </div>

        {/* Search Results */}
        {searchResults && (
          <div className="mt-5 grid gap-6 border-t border-slate-200 pt-5 lg:grid-cols-3 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Matching Mathematical Results ({searchResults.mathematicalResults.length})
              </h3>
              <div className="mt-2.5 space-y-3">
                {searchResults.mathematicalResults.map((m) => (
                  <div
                    key={m.id}
                    className="border-b border-slate-100 pb-3 text-xs last:border-none dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => openPaper(m.paperId)}
                      className="text-left font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      {m.label} {m.title}
                    </button>
                    <p className="mt-0.5 text-slate-500">
                      {m.paperTitle} {m.pageNumber ? `· p. ${m.pageNumber}` : ''}
                    </p>
                    {m.latexExpression && (
                      <div className="mt-1.5 overflow-x-auto">
                        <MathRenderer expression={m.latexExpression} />
                      </div>
                    )}
                  </div>
                ))}
                {searchResults.mathematicalResults.length === 0 && (
                  <p className="text-xs text-slate-500">No direct theorem matches.</p>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Matching Concepts ({searchResults.concepts.length})
              </h3>
              <div className="mt-2.5 space-y-3">
                {searchResults.concepts.map((c) => (
                  <div
                    key={c.id}
                    className="border-b border-slate-100 pb-3 text-xs last:border-none dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className="text-left font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      {c.canonicalName}
                    </button>
                    <p className="mt-0.5 line-clamp-2 text-slate-600 dark:text-slate-400">
                      {c.definition}
                    </p>
                  </div>
                ))}
                {searchResults.concepts.length === 0 && (
                  <p className="text-xs text-slate-500">No direct concept matches.</p>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Grounded Source Passages ({searchResults.passages.length})
              </h3>
              <div className="mt-2.5 space-y-3">
                {searchResults.passages.slice(0, 5).map((p) => (
                  <div
                    key={p.id}
                    className="border-b border-slate-100 pb-3 text-xs last:border-none dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      {p.paperId ? (
                        <button
                          type="button"
                          onClick={() => openPaper(p.paperId!)}
                          className="truncate text-left font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                        >
                          {p.paperTitle}
                        </button>
                      ) : (
                        <span className="font-semibold">{p.paperTitle}</span>
                      )}
                      {p.pageNumber && (
                        <span className="font-mono text-slate-400">p. {p.pageNumber}</span>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-3 text-slate-600 dark:text-slate-400">
                      {p.passage}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Split-Pane Concept Ontology Explorer */}
      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : conceptList.length === 0 ? (
        <EmptyState
          title="No concepts indexed yet"
          description="Create a scientific concept manually or run structured analysis on an imported paper."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Concept List */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
            <Input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter concepts..."
              className="mb-3 h-8 text-xs"
            />
            <div className="max-h-[600px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {filteredConcepts.map((c) => {
                const isSelected = activeConcept?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setNotesDraft(null);
                    }}
                    className={`w-full px-3 py-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/90 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{c.canonicalName}</span>
                      {c.isPinned && <Pin className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      {c.definition}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Concept Detail */}
          {activeConcept && (
            <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <ProvenanceLabel originType={activeConcept.sourceProvenance} />
                  <h2 className="mt-1 font-display text-2xl font-bold text-slate-950 dark:text-white">
                    {activeConcept.canonicalName}
                  </h2>
                  {activeConcept.equivalentTerminology.length > 0 && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Also known as: {activeConcept.equivalentTerminology.join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setLinkOpen(true)}>
                    <Link2 className="h-3.5 w-3.5" />
                    Link Related
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updateConceptMutation.mutate({
                        id: activeConcept.id,
                        patch: { isPinned: !activeConcept.isPinned },
                      })
                    }
                  >
                    <Pin
                      className={`h-4 w-4 ${
                        activeConcept.isPinned ? 'text-blue-700 dark:text-blue-400' : ''
                      }`}
                    />
                    {activeConcept.isPinned ? 'Pinned' : 'Pin'}
                  </Button>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {activeConcept.definition}
              </p>

              {activeConcept.mathematicalExpression && (
                <div className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950">
                  <MathRenderer expression={activeConcept.mathematicalExpression} displayMode />
                </div>
              )}

              {/* Hierarchy */}
              {(activeConcept.parentConcept || activeConcept.childConcepts.length > 0) && (
                <div className="flex flex-wrap items-center gap-6 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
                  {activeConcept.parentConcept && (
                    <div>
                      <span className="text-slate-500">Parent concept: </span>
                      <button
                        type="button"
                        onClick={() => setSelectedId(activeConcept.parentConcept!.id)}
                        className="font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        {activeConcept.parentConcept.canonicalName}
                      </button>
                    </div>
                  )}
                  {activeConcept.childConcepts.length > 0 && (
                    <div>
                      <span className="text-slate-500">Specializations: </span>
                      {activeConcept.childConcepts.map((ch, idx) => (
                        <React.Fragment key={ch.id}>
                          {idx > 0 && <span className="mx-1.5 text-slate-400">·</span>}
                          <button
                            type="button"
                            onClick={() => setSelectedId(ch.id)}
                            className="font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                          >
                            {ch.canonicalName}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Related Concepts Navigation */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Related Concepts ({activeConcept.relatedConcepts.length})
                </h3>
                {activeConcept.relatedConcepts.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No linked concepts yet.</p>
                ) : (
                  <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                    {activeConcept.relatedConcepts.map((rc) => (
                      <div key={rc.id} className="flex items-start justify-between gap-4 py-2.5">
                        <div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono text-slate-500">{rc.relationshipType}</span>
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                            <button
                              type="button"
                              onClick={() => setSelectedId(rc.conceptId)}
                              className="text-sm font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                            >
                              {rc.conceptName}
                            </button>
                          </div>
                          {rc.description && (
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                              {rc.description}
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-xs tabular-nums text-slate-400">
                          {Math.round(rc.confidence * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Introducing & Applying Publications */}
              <div className="grid gap-6 border-t border-slate-200 pt-5 sm:grid-cols-2 dark:border-slate-800">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Introducing Publications
                  </h3>
                  <ul className="mt-2 space-y-2 text-xs">
                    {activeConcept.introducingPapers.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => openPaper(p.id)}
                          className="inline-flex items-start gap-1.5 text-left font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                        >
                          <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            {p.title} ({p.publicationYear ?? 'n.d.'})
                          </span>
                        </button>
                      </li>
                    ))}
                    {activeConcept.introducingPapers.length === 0 && (
                      <li className="text-slate-500">None linked</li>
                    )}
                  </ul>
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Publications Applying This Concept
                  </h3>
                  <ul className="mt-2 space-y-2 text-xs">
                    {activeConcept.applyingPapers.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => openPaper(p.id)}
                          className="inline-flex items-start gap-1.5 text-left font-medium text-slate-800 hover:text-blue-700 dark:text-slate-200 dark:hover:text-blue-400 cursor-pointer"
                        >
                          <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span>
                            {p.title} ({p.publicationYear ?? 'n.d.'})
                          </span>
                        </button>
                      </li>
                    ))}
                    {activeConcept.applyingPapers.length === 0 && (
                      <li className="text-slate-500">None linked</li>
                    )}
                  </ul>
                </div>
              </div>

              {/* Related Theorems */}
              {activeConcept.relatedTheorems.length > 0 && (
                <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Related Mathematical Results
                  </h3>
                  <div className="mt-3 space-y-3">
                    {activeConcept.relatedTheorems.map((t) => (
                      <div
                        key={t.id}
                        className="border-b border-slate-100 pb-3 text-xs last:border-none dark:border-slate-800"
                      >
                        <button
                          type="button"
                          onClick={() => openPaper(t.paperId)}
                          className="font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                        >
                          {t.label} — {t.title}
                        </button>
                        <span className="ml-2 text-slate-500">
                          {t.paperTitle} {t.pageNumber ? `(p. ${t.pageNumber})` : ''}
                        </span>
                        {t.latexExpression && (
                          <div className="mt-1.5 overflow-x-auto">
                            <MathRenderer expression={t.latexExpression} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* User Notes */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Researcher Notes
                </h3>
                <Textarea
                  rows={3}
                  className="mt-2"
                  value={notesDraft ?? activeConcept.userNotes}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Record intuition, open questions, or connections to your research..."
                />
                {notesDraft !== null && notesDraft !== activeConcept.userNotes && (
                  <div className="mt-2 flex justify-end">
                    <Button
                      size="sm"
                      onClick={() =>
                        updateConceptMutation.mutate({
                          id: activeConcept.id,
                          patch: { userNotes: notesDraft },
                        })
                      }
                    >
                      Save Notes
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Concept Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Scientific Concept"
        subtitle="Define a formal concept with optional LaTeX notation and parent hierarchy."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createConceptMutation.mutate();
          }}
          className="space-y-3"
        >
          <Input
            placeholder="Canonical Name *"
            value={newConcept.canonicalName}
            onChange={(e) => setNewConcept({ ...newConcept, canonicalName: e.target.value })}
            required
          />
          <Textarea
            rows={3}
            placeholder="Formal definition *"
            value={newConcept.definition}
            onChange={(e) => setNewConcept({ ...newConcept, definition: e.target.value })}
            required
          />
          <Input
            placeholder="LaTeX expression (optional)"
            value={newConcept.mathematicalExpression}
            onChange={(e) =>
              setNewConcept({ ...newConcept, mathematicalExpression: e.target.value })
            }
          />
          {newConcept.mathematicalExpression && (
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
              <MathRenderer expression={newConcept.mathematicalExpression} displayMode />
            </div>
          )}
          <Input
            placeholder="Equivalent terminology (comma-separated)"
            value={newConcept.equivalentTerminology}
            onChange={(e) =>
              setNewConcept({ ...newConcept, equivalentTerminology: e.target.value })
            }
          />
          <Select
            value={newConcept.parentConceptId}
            onChange={(e) => setNewConcept({ ...newConcept, parentConceptId: e.target.value })}
            className="w-full"
          >
            <option value="">No parent concept</option>
            {conceptList.map((c) => (
              <option key={c.id} value={c.id}>
                Parent: {c.canonicalName}
              </option>
            ))}
          </Select>
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={createConceptMutation.isPending}>
              Create Concept
            </Button>
          </div>
        </form>
      </Modal>

      {/* Link Concept Modal */}
      <Modal
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        title={`Link Concept to "${activeConcept?.canonicalName ?? ''}"`}
        maxWidthClass="max-w-lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            linkConceptMutation.mutate();
          }}
          className="space-y-3"
        >
          <Select
            value={linkForm.targetConceptId}
            onChange={(e) => setLinkForm({ ...linkForm, targetConceptId: e.target.value })}
            className="w-full"
            required
          >
            <option value="">Select target concept...</option>
            {conceptList
              .filter((c) => c.id !== activeConcept?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.canonicalName}
                </option>
              ))}
          </Select>
          <Select
            value={linkForm.relationshipType}
            onChange={(e) => setLinkForm({ ...linkForm, relationshipType: e.target.value })}
            className="w-full"
          >
            {[
              'RELATED_TO',
              'GENERALIZES',
              'SPECIALIZES',
              'EXTENDS',
              'USES_METHOD',
              'PROVES',
              'APPLIES',
              'CONTRADICTS',
            ].map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
          <Input
            placeholder="Explanation of conceptual link"
            value={linkForm.description}
            onChange={(e) => setLinkForm({ ...linkForm, description: e.target.value })}
          />
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={linkConceptMutation.isPending}>
              Save Relationship
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
