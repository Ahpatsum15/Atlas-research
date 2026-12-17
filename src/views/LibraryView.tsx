import React, { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  FileUp,
  GitCompare,
  Link2,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, apiUploadPdfs, openPaperPdfBlob } from '../lib/api';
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

interface PaperSummary {
  id: string;
  title: string;
  abstract: string;
  doi: string | null;
  arxivId: string | null;
  publicationYear: number | null;
  publishedDate: string | null;
  preprintDate: string | null;
  journal: string;
  keywords: string[];
  citationCount: number | null;
  fullTextAvailable: boolean;
  readingStatus: string;
  importSource: string;
  extractionStatus: string;
  verificationStatus: string;
  isPinned: boolean;
  pageCount: number;
  authors: Array<{ id: string; name: string }>;
  topics: Array<{ id: string; name: string }>;
  hasAnalysis: boolean;
  mathResultsCount: number;
  annotationCount: number;
  pdfStoragePath: string | null;
  pdfOriginalName?: string | null;
}

interface MathResult {
  id: string;
  paperId: string;
  kind: string;
  label: string;
  title: string;
  content: string;
  latexExpression: string | null;
  assumptions: string | null;
  section: string;
  pageNumber: number | null;
  sourcePassage: string;
  confidence: number;
  originType: string;
  verificationStatus: string;
  isPinned: boolean;
}

interface PaperDetail extends PaperSummary {
  extractedPages: Array<{ page: number; text: string }>;
  analysis: {
    researchProblem: string;
    researchMotivation: string;
    mainContributions: Array<{
      content: string;
      pageNumber?: number;
      section?: string;
      quotation?: string;
      confidence: number;
      originType: string;
    }>;
    researchObjectives: string[];
    mainAssumptions: Array<{
      content: string;
      pageNumber?: number;
      section?: string;
      quotation?: string;
      confidence: number;
      originType: string;
    }>;
    limitations: Array<{
      content: string;
      pageNumber?: number;
      section?: string;
      quotation?: string;
      confidence: number;
      originType: string;
    }>;
    previousWork: string[];
    theoreticalFoundations: string[];
    openProblems: Array<{
      content: string;
      pageNumber?: number;
      quotation?: string;
      originType: string;
    }>;
    futureDirections: string[];
    mathematicalFramework: string;
    computationalMethods: string[];
    algorithms: string[];
    experimentalMethodology: string;
    modelUsed: string;
    originType: string;
  } | null;
  mathematicalResults: MathResult[];
  citations: Array<{
    id: string;
    citedPaperId: string | null;
    citedTitle: string;
    citedYear: number | null;
    citedDoi: string | null;
    pageNumber: number | null;
    contextPassage: string | null;
  }>;
  citedBy: Array<{
    id: string;
    citingPaperId: string;
    contextPassage: string | null;
  }>;
  annotations: Array<{
    id: string;
    pageNumber: number | null;
    section: string | null;
    quotedText: string | null;
    note: string;
    annotationType: string;
    createdAt: string;
  }>;
  concepts: Array<{
    id: string;
    canonicalName: string;
    definition: string;
    role: string;
  }>;
}

const READING_LABELS: Record<string, string> = {
  unread: 'Unread',
  reading: 'Reading',
  read: 'Read',
  awaiting_review: 'Awaiting review',
};

export const LibraryView: React.FC = () => {
  const queryClient = useQueryClient();
  const {
    selectedPaperId,
    openPaper,
    closePaper,
    comparePaperIds,
    toggleComparePaper,
    setActiveSection,
    pushToast,
  } = useAtlasStore();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTab, setImportTab] = useState<'pdf' | 'doi' | 'arxiv' | 'manual'>('pdf');

  // Import state
  const [doiInput, setDoiInput] = useState('');
  const [arxivInput, setArxivInput] = useState('');
  const [fetchArxivPdf, setFetchArxivPdf] = useState(true);
  const [manualForm, setManualForm] = useState({
    title: '',
    authors: '',
    publicationYear: '',
    journal: '',
    doi: '',
    arxivId: '',
    abstract: '',
    topics: '',
  });
  const [uploadReport, setUploadReport] = useState<{
    imported: Array<{ id: string; title: string }>;
    duplicates: Array<{ fileName: string; existingTitle: string; reason: string }>;
    errors: Array<{ fileName: string; error: string }>;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['papers'],
    queryFn: () => apiRequest<{ papers: PaperSummary[] }>('/api/papers'),
  });

  const allPapers = data?.papers ?? [];

  const filteredPapers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPapers.filter((p) => {
      if (statusFilter !== 'all' && p.readingStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.journal.toLowerCase().includes(q) ||
        (p.doi ?? '').toLowerCase().includes(q) ||
        (p.arxivId ?? '').toLowerCase().includes(q) ||
        p.authors.some((a) => a.name.toLowerCase().includes(q)) ||
        p.topics.some((t) => t.name.toLowerCase().includes(q))
      );
    });
  }, [allPapers, search, statusFilter]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['papers'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['graph'] });
  };

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) =>
      apiUploadPdfs<{
        imported: Array<{ id: string; title: string }>;
        duplicates: Array<{ fileName: string; existingTitle: string; reason: string }>;
        errors: Array<{ fileName: string; error: string }>;
      }>(files),
    onSuccess: (res) => {
      setUploadReport(res);
      invalidateAll();
      if (res.imported.length > 0) {
        pushToast('success', `Imported ${res.imported.length} PDF publication(s).`);
      } else if (res.duplicates.length > 0) {
        pushToast('info', `${res.duplicates.length} duplicate publication(s) skipped.`);
      }
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const doiMutation = useMutation({
    mutationFn: (doi: string) =>
      apiRequest<{ paper: PaperSummary; fullTextNotice: string }>('/api/papers/import-doi', {
        method: 'POST',
        body: JSON.stringify({ doi }),
      }),
    onSuccess: (res) => {
      invalidateAll();
      pushToast('success', `Imported "${res.paper.title}". ${res.fullTextNotice}`);
      setDoiInput('');
      setImportModalOpen(false);
      openPaper(res.paper.id);
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const arxivMutation = useMutation({
    mutationFn: ({ arxivId, fetchPdf }: { arxivId: string; fetchPdf: boolean }) =>
      apiRequest<{ paper: PaperSummary; fullTextNotice: string }>('/api/papers/import-arxiv', {
        method: 'POST',
        body: JSON.stringify({ arxivId, fetchPdf }),
      }),
    onSuccess: (res) => {
      invalidateAll();
      pushToast('success', `Imported "${res.paper.title}". ${res.fullTextNotice}`);
      setArxivInput('');
      setImportModalOpen(false);
      openPaper(res.paper.id);
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const manualMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ paper: PaperSummary }>('/api/papers/manual', {
        method: 'POST',
        body: JSON.stringify({
          title: manualForm.title,
          authors: manualForm.authors
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          publicationYear: manualForm.publicationYear
            ? parseInt(manualForm.publicationYear, 10)
            : null,
          journal: manualForm.journal,
          doi: manualForm.doi || null,
          arxivId: manualForm.arxivId || null,
          abstract: manualForm.abstract,
          topics: manualForm.topics
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      }),
    onSuccess: (res) => {
      invalidateAll();
      pushToast('success', `Added "${res.paper.title}" to library.`);
      setManualForm({
        title: '',
        authors: '',
        publicationYear: '',
        journal: '',
        doi: '',
        arxivId: '',
        abstract: '',
        topics: '',
      });
      setImportModalOpen(false);
      openPaper(res.paper.id);
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const pinMutation = useMutation({
    mutationFn: ({ id, isPinned }: { id: string; isPinned: boolean }) =>
      apiRequest(`/api/papers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPinned }),
      }),
    onSuccess: invalidateAll,
  });

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dropped = Array.from(e.dataTransfer.files).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (dropped.length === 0) {
      pushToast('error', 'Please drop one or more valid PDF files.');
      return;
    }
    uploadMutation.mutate(dropped);
  };

  if (selectedPaperId) {
    return (
      <PaperDetailWorkspace
        paperId={selectedPaperId}
        allPapers={allPapers}
        onBack={closePaper}
        onOpenPaper={openPaper}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Publication Library
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Import PDFs, DOIs, or arXiv preprints with automatic duplicate detection and structured
            scientific extraction.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {comparePaperIds.length >= 2 && (
            <Button
              variant="secondary"
              onClick={() => setActiveSection('comparison')}
            >
              <GitCompare className="h-4 w-4" />
              Compare ({comparePaperIds.length})
            </Button>
          )}
          <Button onClick={() => { setUploadReport(null); setImportModalOpen(true); }}>
            <Plus className="h-4 w-4" />
            Import Paper
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by title, author, DOI, arXiv ID, journal, or topic..."
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-900">
          {[
            { id: 'all', label: 'All' },
            { id: 'unread', label: 'Unread' },
            { id: 'reading', label: 'Reading' },
            { id: 'read', label: 'Read' },
            { id: 'awaiting_review', label: 'Awaiting review' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-200">
          Failed to load library records. Please refresh.
        </div>
      ) : filteredPapers.length === 0 ? (
        <EmptyState
          title="No matching publications"
          description="Import academic PDFs, look up a DOI via Crossref/OpenAlex, or fetch a preprint from arXiv."
          action={
            <Button onClick={() => setImportModalOpen(true)}>
              <FileUp className="h-4 w-4" />
              Import First Publication
            </Button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                <th className="w-10 px-4 py-3">Cmp</th>
                <th className="px-4 py-3">Publication</th>
                <th className="w-20 px-4 py-3 text-right">Year</th>
                <th className="w-28 px-4 py-3 text-right">Citations</th>
                <th className="w-32 px-4 py-3">Status</th>
                <th className="w-32 px-4 py-3 text-right">Extracted</th>
                <th className="w-16 px-4 py-3 text-right">Pin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredPapers.map((p) => {
                const isSelectedCmp = comparePaperIds.includes(p.id);
                return (
                  <tr
                    key={p.id}
                    className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-4 py-3.5 align-top">
                      <input
                        type="checkbox"
                        checked={isSelectedCmp}
                        onChange={() => toggleComparePaper(p.id)}
                        aria-label={`Select ${p.title} for comparison`}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <button
                        type="button"
                        onClick={() => openPaper(p.id)}
                        className="text-left font-medium text-slate-900 hover:text-blue-700 dark:text-slate-100 dark:hover:text-blue-400 cursor-pointer"
                      >
                        {p.title}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>{p.authors.map((a) => a.name).join(', ') || 'Unknown authors'}</span>
                        {p.journal && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="italic">{p.journal}</span>
                          </>
                        )}
                        {p.doi && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{p.doi}</span>
                          </>
                        )}
                        {!p.fullTextAvailable && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">Metadata only</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {p.publicationYear ?? '—'}
                    </td>
                    <td className="px-4 py-3.5 align-top text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {p.citationCount != null ? p.citationCount.toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-3.5 align-top text-xs text-slate-700 dark:text-slate-300">
                      {READING_LABELS[p.readingStatus] ?? p.readingStatus}
                    </td>
                    <td className="px-4 py-3.5 align-top text-right text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {p.mathResultsCount} math · {p.hasAnalysis ? 'Analyzed' : 'Pending'}
                    </td>
                    <td className="px-4 py-3.5 align-top text-right">
                      <button
                        type="button"
                        onClick={() => pinMutation.mutate({ id: p.id, isPinned: !p.isPinned })}
                        aria-label={p.isPinned ? 'Unpin paper' : 'Pin paper'}
                        className={`rounded p-1.5 transition-colors cursor-pointer ${
                          p.isPinned
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                      >
                        <Pin className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Import Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Import Scientific Publication"
        subtitle="Upload PDFs, resolve a DOI via Crossref & OpenAlex, fetch an arXiv paper, or add manually."
      >
        <div className="mb-5 flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              { id: 'pdf', label: 'PDF Upload' },
              { id: 'doi', label: 'DOI Lookup' },
              { id: 'arxiv', label: 'arXiv Import' },
              { id: 'manual', label: 'Manual Entry' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setImportTab(t.id)}
              className={`flex-1 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                importTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {importTab === 'pdf' && (
          <div className="space-y-4">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDropFiles}
              onClick={() => fileInputRef.current?.click()}
              className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center hover:border-blue-600 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-blue-500"
            >
              <FileUp className="h-8 w-8 text-slate-400" />
              <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                Drop academic PDF files here, or click to browse
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Supports batch upload up to 10 PDFs (25 MB max per file). Extracts page-level text,
                DOI/arXiv identifiers, references, and detects duplicates automatically.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  if (list.length > 0) uploadMutation.mutate(list);
                  e.target.value = '';
                }}
              />
            </div>

            {uploadMutation.isPending && (
              <p className="text-sm text-blue-700 dark:text-blue-400">
                Extracting page-level text, computing SHA-256 fingerprint, and enriching metadata...
              </p>
            )}

            {uploadReport && (
              <div className="space-y-3 rounded-md border border-slate-200 p-4 text-sm dark:border-slate-800">
                {uploadReport.imported.length > 0 && (
                  <div>
                    <p className="font-medium text-emerald-700 dark:text-emerald-400">
                      Imported ({uploadReport.imported.length})
                    </p>
                    <ul className="mt-1 space-y-1">
                      {uploadReport.imported.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">{item.title}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setImportModalOpen(false);
                              openPaper(item.id);
                            }}
                            className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                          >
                            Open
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {uploadReport.duplicates.length > 0 && (
                  <div>
                    <p className="font-medium text-amber-700 dark:text-amber-400">
                      Duplicates skipped ({uploadReport.duplicates.length})
                    </p>
                    <ul className="mt-1 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {uploadReport.duplicates.map((d, idx) => (
                        <li key={idx}>
                          {d.fileName} — {d.reason} (matches &ldquo;{d.existingTitle}&rdquo;)
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {uploadReport.errors.length > 0 && (
                  <div>
                    <p className="font-medium text-red-700 dark:text-red-400">
                      Errors ({uploadReport.errors.length})
                    </p>
                    <ul className="mt-1 space-y-1 text-xs text-red-600 dark:text-red-400">
                      {uploadReport.errors.map((e, idx) => (
                        <li key={idx}>
                          {e.fileName}: {e.error}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {importTab === 'doi' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (doiInput.trim()) doiMutation.mutate(doiInput.trim());
            }}
            className="space-y-4"
          >
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Digital Object Identifier (DOI)
              </label>
              <Input
                value={doiInput}
                onChange={(e) => setDoiInput(e.target.value)}
                placeholder="e.g. 10.1109/TIT.2016.2546924"
                required
              />
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Queries Crossref and OpenAlex live for authors, abstract, references, and citation
                counts. If full text is paywalled, the record is clearly flagged as metadata-only.
              </p>
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={doiMutation.isPending}>
                {doiMutation.isPending ? 'Resolving DOI...' : 'Fetch & Import DOI'}
              </Button>
            </div>
          </form>
        )}

        {importTab === 'arxiv' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (arxivInput.trim()) {
                arxivMutation.mutate({ arxivId: arxivInput.trim(), fetchPdf: fetchArxivPdf });
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                arXiv Identifier
              </label>
              <Input
                value={arxivInput}
                onChange={(e) => setArxivInput(e.target.value)}
                placeholder="e.g. quant-ph/0304127 or 1603.07720"
                required
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={fetchArxivPdf}
                onChange={(e) => setFetchArxivPdf(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Attempt to download and extract page-level text from open-access arXiv PDF
            </label>
            <div className="flex justify-end">
              <Button type="submit" disabled={arxivMutation.isPending}>
                {arxivMutation.isPending ? 'Importing from arXiv...' : 'Import from arXiv'}
              </Button>
            </div>
          </form>
        )}

        {importTab === 'manual' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              manualMutation.mutate();
            }}
            className="space-y-3"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Publication Title *
              </label>
              <Input
                value={manualForm.title}
                onChange={(e) => setManualForm({ ...manualForm, title: e.target.value })}
                required
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Authors (comma-separated)
                </label>
                <Input
                  value={manualForm.authors}
                  onChange={(e) => setManualForm({ ...manualForm, authors: e.target.value })}
                  placeholder="Mark M. Wilde, Andreas Winter"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Publication Year
                </label>
                <Input
                  type="number"
                  value={manualForm.publicationYear}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, publicationYear: e.target.value })
                  }
                  placeholder="2024"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Journal / Conference
                </label>
                <Input
                  value={manualForm.journal}
                  onChange={(e) => setManualForm({ ...manualForm, journal: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  DOI / arXiv ID
                </label>
                <Input
                  value={manualForm.doi}
                  onChange={(e) => setManualForm({ ...manualForm, doi: e.target.value })}
                  placeholder="10.1109/..."
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Topics (comma-separated)
              </label>
              <Input
                value={manualForm.topics}
                onChange={(e) => setManualForm({ ...manualForm, topics: e.target.value })}
                placeholder="Quantum Information Theory, Secrecy Capacity"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Abstract
              </label>
              <Textarea
                rows={4}
                value={manualForm.abstract}
                onChange={(e) => setManualForm({ ...manualForm, abstract: e.target.value })}
              />
            </div>
            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={manualMutation.isPending}>
                {manualMutation.isPending ? 'Saving...' : 'Save Publication'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

// ============================================================
// PAPER DETAIL & SCIENTIFIC ANALYSIS WORKBENCH (MODULE 3)
// ============================================================
const PaperDetailWorkspace: React.FC<{
  paperId: string;
  allPapers: PaperSummary[];
  onBack: () => void;
  onOpenPaper: (id: string) => void;
}> = ({ paperId, allPapers, onBack, onOpenPaper }) => {
  const queryClient = useQueryClient();
  const { pushToast } = useAtlasStore();
  const [activeTab, setActiveTab] = useState<'analysis' | 'math' | 'pages' | 'metadata'>('analysis');
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaDraft, setMetaDraft] = useState({
    title: '',
    journal: '',
    publicationYear: '',
    doi: '',
    arxivId: '',
    abstract: '',
    authors: '',
    topics: '',
  });
  const [addMathOpen, setAddMathOpen] = useState(false);
  const [mathDraft, setMathDraft] = useState({
    kind: 'theorem',
    label: '',
    title: '',
    content: '',
    latexExpression: '',
    assumptions: '',
    section: '',
    pageNumber: '',
    sourcePassage: '',
  });
  const [annNote, setAnnNote] = useState('');
  const [annPage, setAnnPage] = useState('');
  const [annQuote, setAnnQuote] = useState('');
  const [annType, setAnnType] = useState<'note' | 'highlight' | 'critique' | 'question'>('note');
  const [citeTargetId, setCiteTargetId] = useState('');
  const [citeEdgeType, setCiteEdgeType] = useState('EXTENDS');
  const [citePassage, setCitePassage] = useState('');
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['paper', paperId],
    queryFn: () => apiRequest<{ paper: PaperDetail }>(`/api/papers/${paperId}`),
  });

  const paper = data?.paper;

  const refreshPaper = () => {
    queryClient.invalidateQueries({ queryKey: ['paper', paperId] });
    queryClient.invalidateQueries({ queryKey: ['papers'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['graph'] });
  };

  const analyzeMutation = useMutation({
    mutationFn: () => apiRequest(`/api/papers/${paperId}/analyze`, { method: 'POST' }),
    onSuccess: () => {
      refreshPaper();
      pushToast('success', 'Structured scientific analysis completed with provenance labels.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const updateMetaMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiRequest(`/api/papers/${paperId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      refreshPaper();
      setEditingMeta(false);
      pushToast('success', 'Publication metadata updated.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const deletePaperMutation = useMutation({
    mutationFn: () => apiRequest(`/api/papers/${paperId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['papers'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('info', 'Publication removed from library.');
      onBack();
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const mathVerifyMutation = useMutation({
    mutationFn: ({
      resultId,
      patch,
    }: {
      resultId: string;
      patch: Record<string, unknown>;
    }) =>
      apiRequest(`/api/papers/${paperId}/math-results/${resultId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      refreshPaper();
      pushToast('success', 'Mathematical result verification updated.');
    },
  });

  const createMathMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/papers/${paperId}/math-results`, {
        method: 'POST',
        body: JSON.stringify({
          ...mathDraft,
          pageNumber: mathDraft.pageNumber ? parseInt(mathDraft.pageNumber, 10) : null,
          latexExpression: mathDraft.latexExpression || null,
          assumptions: mathDraft.assumptions || null,
        }),
      }),
    onSuccess: () => {
      refreshPaper();
      setAddMathOpen(false);
      setMathDraft({
        kind: 'theorem',
        label: '',
        title: '',
        content: '',
        latexExpression: '',
        assumptions: '',
        section: '',
        pageNumber: '',
        sourcePassage: '',
      });
      pushToast('success', 'Added mathematical result.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const addAnnotationMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/papers/${paperId}/annotations`, {
        method: 'POST',
        body: JSON.stringify({
          note: annNote,
          pageNumber: annPage ? parseInt(annPage, 10) : null,
          quotedText: annQuote || null,
          annotationType: annType,
        }),
      }),
    onSuccess: () => {
      refreshPaper();
      setAnnNote('');
      setAnnPage('');
      setAnnQuote('');
      pushToast('success', 'Annotation saved.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const deleteAnnotationMutation = useMutation({
    mutationFn: (annId: string) =>
      apiRequest(`/api/papers/${paperId}/annotations/${annId}`, { method: 'DELETE' }),
    onSuccess: refreshPaper,
  });

  const addCitationMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/papers/${paperId}/citations`, {
        method: 'POST',
        body: JSON.stringify({
          citedPaperId: citeTargetId,
          edgeType: citeEdgeType,
          contextPassage: citePassage,
        }),
      }),
    onSuccess: () => {
      refreshPaper();
      setCiteTargetId('');
      setCitePassage('');
      pushToast('success', 'Citation relationship linked and added to Knowledge Graph.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const handleOpenPdf = async () => {
    try {
      const url = await openPaperPdfBlob(paperId);
      setPdfPreviewUrl(url);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'PDF preview unavailable.');
    }
  };

  if (isLoading || !paper) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </Button>
        <LoadingSkeleton rows={7} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={paper.readingStatus}
            onChange={(e) => updateMetaMutation.mutate({ readingStatus: e.target.value })}
            aria-label="Reading status"
          >
            <option value="unread">Unread</option>
            <option value="reading">Reading</option>
            <option value="read">Read</option>
            <option value="awaiting_review">Awaiting review</option>
          </Select>
          {paper.pdfStoragePath && (
            <Button variant="secondary" size="sm" onClick={handleOpenPdf}>
              <FileText className="h-4 w-4" />
              Inspect Original PDF
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => analyzeMutation.mutate()}
            disabled={analyzeMutation.isPending}
          >
            <Sparkles className="h-4 w-4" />
            {analyzeMutation.isPending
              ? 'Analyzing paper...'
              : paper.analysis
              ? 'Re-run Scientific Analysis'
              : 'Run Scientific Analysis'}
          </Button>
        </div>
      </div>

      {/* Paper Header */}
      <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-bold leading-snug text-slate-950 dark:text-white">
              {paper.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
              <span>{paper.authors.map((a) => a.name).join(', ') || 'Unknown authors'}</span>
              {paper.publicationYear && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{paper.publicationYear}</span>
                </>
              )}
              {paper.journal && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="italic">{paper.journal}</span>
                </>
              )}
              {paper.doi && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={`https://doi.org/${paper.doi}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs text-blue-700 hover:underline dark:text-blue-400"
                  >
                    DOI: {paper.doi}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </>
              )}
              {paper.arxivId && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={`https://arxiv.org/abs/${paper.arxivId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs text-blue-700 hover:underline dark:text-blue-400"
                  >
                    arXiv:{paper.arxivId}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </>
              )}
            </div>
            {!paper.fullTextAvailable && (
              <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                Metadata &amp; abstract only — upload the full PDF to enable page-by-page theorem extraction.
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => updateMetaMutation.mutate({ isPinned: !paper.isPinned })}
          >
            <Pin className={`h-4 w-4 ${paper.isPinned ? 'text-blue-700 dark:text-blue-400' : ''}`} />
            {paper.isPinned ? 'Pinned' : 'Pin'}
          </Button>
        </div>

        {paper.abstract && (
          <p className="mt-4 border-t border-slate-200 pt-4 text-sm leading-relaxed text-slate-700 dark:border-slate-800 dark:text-slate-300">
            {paper.abstract}
          </p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            { id: 'analysis', label: 'Structured Analysis' },
            { id: 'math', label: `Mathematical Results (${paper.mathematicalResults.length})` },
            {
              id: 'pages',
              label: `Pages & Annotations (${paper.extractedPages.length}p · ${paper.annotations.length})`,
            },
            { id: 'metadata', label: 'Metadata & Citations' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`border-b-2 px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'border-blue-700 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: STRUCTURED SCIENTIFIC ANALYSIS */}
      {activeTab === 'analysis' && (
        <div className="space-y-6">
          {!paper.analysis ? (
            <EmptyState
              title="No structured scientific analysis yet"
              description="Run structured analysis to extract research problems, assumptions, theorems in LaTeX, proof techniques, limitations, and open questions with explicit provenance."
              action={
                <Button onClick={() => analyzeMutation.mutate()} disabled={analyzeMutation.isPending}>
                  <Sparkles className="h-4 w-4" />
                  {analyzeMutation.isPending ? 'Analyzing...' : 'Generate Structured Analysis'}
                </Button>
              }
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-8">
                <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Research Problem &amp; Motivation
                    </h2>
                    <ProvenanceLabel originType={paper.analysis.originType} />
                  </div>
                  <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    <div>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Research Problem
                      </p>
                      <p className="mt-1">{paper.analysis.researchProblem}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Motivation
                      </p>
                      <p className="mt-1">{paper.analysis.researchMotivation}</p>
                    </div>
                  </div>
                </section>

                <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Main Contributions (with Source Grounding)
                  </h2>
                  <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                    {paper.analysis.mainContributions.map((item, idx) => (
                      <div key={idx} className="py-3.5 first:pt-0 last:pb-0">
                        <p className="text-sm text-slate-900 dark:text-slate-100">{item.content}</p>
                        {item.quotation && (
                          <p className="mt-1.5 text-xs italic text-slate-600 dark:text-slate-400">
                            &ldquo;{item.quotation}&rdquo;
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <ProvenanceLabel
                            originType={item.originType}
                            confidence={item.confidence}
                          />
                          {item.pageNumber && (
                            <span className="font-mono tabular-nums">p. {item.pageNumber}</span>
                          )}
                          {item.section && <span>{item.section}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Main Assumptions &amp; Limitations
                  </h2>
                  <div className="mt-4 grid gap-6 md:grid-cols-2">
                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Assumptions
                      </h3>
                      {paper.analysis.mainAssumptions.map((a, idx) => (
                        <div
                          key={idx}
                          className="border-b border-slate-100 pb-3 last:border-none dark:border-slate-800"
                        >
                          <p className="text-sm text-slate-800 dark:text-slate-200">{a.content}</p>
                          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                            <ProvenanceLabel originType={a.originType} confidence={a.confidence} />
                            {a.pageNumber && <span className="font-mono">p. {a.pageNumber}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Limitations
                      </h3>
                      {paper.analysis.limitations.map((l, idx) => (
                        <div
                          key={idx}
                          className="border-b border-slate-100 pb-3 last:border-none dark:border-slate-800"
                        >
                          <p className="text-sm text-slate-800 dark:text-slate-200">{l.content}</p>
                          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                            <ProvenanceLabel originType={l.originType} confidence={l.confidence} />
                            {l.pageNumber && <span className="font-mono">p. {l.pageNumber}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              </div>

              <div className="space-y-6 lg:col-span-4">
                <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Methodology &amp; Framework
                  </h3>
                  <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
                    {paper.analysis.mathematicalFramework || 'Not specified'}
                  </p>
                  {paper.analysis.computationalMethods.length > 0 && (
                    <div className="mt-4">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Methods &amp; Techniques
                      </p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300">
                        {paper.analysis.computationalMethods.map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {paper.analysis.theoreticalFoundations.length > 0 && (
                    <div className="mt-4">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Theoretical Foundations
                      </p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300">
                        {paper.analysis.theoreticalFoundations.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Open Problems &amp; Future Directions
                  </h3>
                  <div className="mt-3 space-y-3">
                    {paper.analysis.openProblems.map((op, i) => (
                      <div key={i} className="text-sm text-slate-700 dark:text-slate-300">
                        <p>{op.content}</p>
                        <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                          <ProvenanceLabel originType={op.originType} />
                          {op.pageNumber && <span className="font-mono">p. {op.pageNumber}</span>}
                        </div>
                      </div>
                    ))}
                    {paper.analysis.futureDirections.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-400">
                        {paper.analysis.futureDirections.map((fd, i) => (
                          <li key={i}>{fd}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MATHEMATICAL RESULTS */}
      {activeTab === 'math' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Verify, approve, reject, or pin extracted definitions, theorems, lemmas, and
              inequalities. Every statement links back to its page citation.
            </p>
            <Button size="sm" variant="secondary" onClick={() => setAddMathOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Mathematical Result
            </Button>
          </div>

          {paper.mathematicalResults.length === 0 ? (
            <EmptyState
              title="No mathematical results recorded yet"
              description="Run structured scientific analysis or add a theorem, definition, or inequality manually."
            />
          ) : (
            <div className="space-y-4">
              {paper.mathematicalResults.map((mr) => (
                <div
                  key={mr.id}
                  className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold capitalize text-slate-800 dark:text-slate-200">
                          {mr.kind.replace('_', ' ')}
                        </span>
                        {mr.label && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{mr.label}</span>
                          </>
                        )}
                        {mr.pageNumber && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">Page {mr.pageNumber}</span>
                          </>
                        )}
                        {mr.section && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{mr.section}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <ProvenanceLabel originType={mr.originType} confidence={mr.confidence} />
                      </div>
                      <h3 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-white">
                        {mr.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-xs font-medium ${
                          mr.verificationStatus === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : mr.verificationStatus === 'rejected'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {mr.verificationStatus === 'approved'
                          ? 'Verified'
                          : mr.verificationStatus === 'rejected'
                          ? 'Rejected'
                          : 'Pending verification'}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          mathVerifyMutation.mutate({
                            resultId: mr.id,
                            patch: { verificationStatus: 'approved' },
                          })
                        }
                        title="Approve result"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Approve
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          mathVerifyMutation.mutate({
                            resultId: mr.id,
                            patch: { verificationStatus: 'rejected' },
                          })
                        }
                        title="Reject result"
                      >
                        <X className="h-3.5 w-3.5 text-red-600" />
                        Reject
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          mathVerifyMutation.mutate({
                            resultId: mr.id,
                            patch: { isPinned: !mr.isPinned },
                          })
                        }
                        title="Pin to Dashboard"
                      >
                        <Pin
                          className={`h-3.5 w-3.5 ${
                            mr.isPinned ? 'text-blue-700 dark:text-blue-400' : ''
                          }`}
                        />
                      </Button>
                    </div>
                  </div>

                  <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {mr.content}
                  </p>

                  {mr.latexExpression && (
                    <div className="mt-3 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
                      <MathRenderer expression={mr.latexExpression} displayMode />
                    </div>
                  )}

                  {mr.assumptions && (
                    <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Assumptions:
                      </span>{' '}
                      {mr.assumptions}
                    </p>
                  )}

                  {mr.sourcePassage && (
                    <p className="mt-2 border-t border-slate-100 pt-2 text-xs italic text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      Source quotation: &ldquo;{mr.sourcePassage}&rdquo;
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SOURCE PAGES & USER ANNOTATIONS */}
      {activeTab === 'pages' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Extracted Page-Level Text
            </h2>
            {paper.extractedPages.length === 0 ? (
              <EmptyState
                title="No extracted pages available"
                description="This record was imported from metadata only."
              />
            ) : (
              paper.extractedPages.map((pg) => (
                <div
                  key={pg.page}
                  className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="mb-2 flex items-center justify-between text-xs font-mono text-slate-500 dark:text-slate-400">
                    <span>Page {pg.page}</span>
                    <span>{pg.text.length} chars</span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {pg.text}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="space-y-5 lg:col-span-5">
            <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Add Researcher Annotation
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (annNote.trim()) addAnnotationMutation.mutate();
                }}
                className="mt-3 space-y-3"
              >
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    value={annType}
                    onChange={(e) =>
                      setAnnType(e.target.value as 'note' | 'highlight' | 'critique' | 'question')
                    }
                  >
                    <option value="note">Research Note</option>
                    <option value="highlight">Key Passage</option>
                    <option value="critique">Critique / Gap</option>
                    <option value="question">Open Question</option>
                  </Select>
                  <Input
                    type="number"
                    placeholder="Page #"
                    value={annPage}
                    onChange={(e) => setAnnPage(e.target.value)}
                  />
                </div>
                <Input
                  placeholder="Optional quoted passage..."
                  value={annQuote}
                  onChange={(e) => setAnnQuote(e.target.value)}
                />
                <Textarea
                  rows={3}
                  placeholder="Write your scientific annotation..."
                  value={annNote}
                  onChange={(e) => setAnnNote(e.target.value)}
                  required
                />
                <Button type="submit" size="sm" disabled={addAnnotationMutation.isPending}>
                  Save Annotation
                </Button>
              </form>
            </div>

            <div className="space-y-3">
              {paper.annotations.map((ann) => (
                <div
                  key={ann.id}
                  className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <div className="flex items-center gap-2">
                      <ProvenanceLabel originType="user_created" />
                      <span className="capitalize">· {ann.annotationType}</span>
                      {ann.pageNumber && <span className="font-mono">· p. {ann.pageNumber}</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteAnnotationMutation.mutate(ann.id)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="Delete annotation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {ann.quotedText && (
                    <p className="mt-2 text-xs italic text-slate-500 dark:text-slate-400">
                      &ldquo;{ann.quotedText}&rdquo;
                    </p>
                  )}
                  <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-200">{ann.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: METADATA CORRECTIONS & CITATION LINKING */}
      {activeTab === 'metadata' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Bibliographic Metadata
              </h2>
              {!editingMeta ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setMetaDraft({
                      title: paper.title,
                      journal: paper.journal,
                      publicationYear: paper.publicationYear ? String(paper.publicationYear) : '',
                      doi: paper.doi ?? '',
                      arxivId: paper.arxivId ?? '',
                      abstract: paper.abstract,
                      authors: paper.authors.map((a) => a.name).join(', '),
                      topics: paper.topics.map((t) => t.name).join(', '),
                    });
                    setEditingMeta(true);
                  }}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Correct Metadata
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setEditingMeta(false)}>
                  Cancel
                </Button>
              )}
            </div>

            {editingMeta ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateMetaMutation.mutate({
                    title: metaDraft.title,
                    journal: metaDraft.journal,
                    publicationYear: metaDraft.publicationYear
                      ? parseInt(metaDraft.publicationYear, 10)
                      : null,
                    doi: metaDraft.doi || null,
                    arxivId: metaDraft.arxivId || null,
                    abstract: metaDraft.abstract,
                    authors: metaDraft.authors
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                    topics: metaDraft.topics
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                    verificationStatus: 'verified',
                  });
                }}
                className="mt-4 space-y-3"
              >
                <Input
                  value={metaDraft.title}
                  onChange={(e) => setMetaDraft({ ...metaDraft, title: e.target.value })}
                  placeholder="Title"
                  required
                />
                <Input
                  value={metaDraft.authors}
                  onChange={(e) => setMetaDraft({ ...metaDraft, authors: e.target.value })}
                  placeholder="Authors (comma-separated)"
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    value={metaDraft.journal}
                    onChange={(e) => setMetaDraft({ ...metaDraft, journal: e.target.value })}
                    placeholder="Journal / Venue"
                  />
                  <Input
                    type="number"
                    value={metaDraft.publicationYear}
                    onChange={(e) =>
                      setMetaDraft({ ...metaDraft, publicationYear: e.target.value })
                    }
                    placeholder="Year"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    value={metaDraft.doi}
                    onChange={(e) => setMetaDraft({ ...metaDraft, doi: e.target.value })}
                    placeholder="DOI"
                  />
                  <Input
                    value={metaDraft.arxivId}
                    onChange={(e) => setMetaDraft({ ...metaDraft, arxivId: e.target.value })}
                    placeholder="arXiv ID"
                  />
                </div>
                <Input
                  value={metaDraft.topics}
                  onChange={(e) => setMetaDraft({ ...metaDraft, topics: e.target.value })}
                  placeholder="Topics (comma-separated)"
                />
                <Textarea
                  rows={4}
                  value={metaDraft.abstract}
                  onChange={(e) => setMetaDraft({ ...metaDraft, abstract: e.target.value })}
                />
                <div className="flex justify-end">
                  <Button type="submit" disabled={updateMetaMutation.isPending}>
                    <CheckCircle2 className="h-4 w-4" />
                    Save Verified Metadata
                  </Button>
                </div>
              </form>
            ) : (
              <dl className="mt-4 divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {[
                  ['Import Source', paper.importSource],
                  ['Verification Status', paper.verificationStatus],
                  ['Published Date', paper.publishedDate || String(paper.publicationYear ?? '—')],
                  ['Preprint Date', paper.preprintDate || '—'],
                  ['Topics', paper.topics.map((t) => t.name).join(', ') || 'None assigned'],
                  ['Keywords', paper.keywords.join(', ') || 'None'],
                  ['Citation Count', paper.citationCount?.toLocaleString() ?? 'Unavailable'],
                ].map(([label, val]) => (
                  <div key={label} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="text-right font-medium text-slate-900 dark:text-slate-100">
                      {val}
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
              <Button
                variant="danger"
                size="sm"
                onClick={() => deletePaperMutation.mutate()}
                disabled={deletePaperMutation.isPending}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Publication
              </Button>
            </div>
          </div>

          <div className="space-y-5 lg:col-span-5">
            <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Link Citation / Semantic Relationship
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (citeTargetId) addCitationMutation.mutate();
                }}
                className="mt-3 space-y-3"
              >
                <Select
                  value={citeTargetId}
                  onChange={(e) => setCiteTargetId(e.target.value)}
                  className="w-full"
                  required
                >
                  <option value="">Select target paper in library...</option>
                  {allPapers
                    .filter((p) => p.id !== paper.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.publicationYear ?? 'n.d.'})
                      </option>
                    ))}
                </Select>
                <Select
                  value={citeEdgeType}
                  onChange={(e) => setCiteEdgeType(e.target.value)}
                  className="w-full"
                >
                  <option value="CITES">CITES (Bibliographic citation)</option>
                  <option value="EXTENDS">EXTENDS</option>
                  <option value="GENERALIZES">GENERALIZES</option>
                  <option value="SPECIALIZES">SPECIALIZES</option>
                  <option value="USES_METHOD">USES_METHOD</option>
                  <option value="CONTRADICTS">CONTRADICTS</option>
                </Select>
                <Input
                  value={citePassage}
                  onChange={(e) => setCitePassage(e.target.value)}
                  placeholder="Supporting passage or rationale..."
                />
                <Button type="submit" size="sm" disabled={addCitationMutation.isPending}>
                  <Link2 className="h-3.5 w-3.5" />
                  Add Citation Link
                </Button>
              </form>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Outgoing Citations ({paper.citations.length})
              </h3>
              <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {paper.citations.map((c) => (
                  <li key={c.id} className="py-2.5">
                    {c.citedPaperId ? (
                      <button
                        type="button"
                        onClick={() => onOpenPaper(c.citedPaperId!)}
                        className="text-left font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        {c.citedTitle} {c.citedYear ? `(${c.citedYear})` : ''}
                      </button>
                    ) : (
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {c.citedTitle}
                      </span>
                    )}
                    {c.contextPassage && (
                      <p className="mt-1 text-slate-500 dark:text-slate-400">{c.contextPassage}</p>
                    )}
                  </li>
                ))}
                {paper.citations.length === 0 && (
                  <li className="py-2 text-slate-500">No outgoing citations recorded.</li>
                )}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Manual Math Result Modal */}
      <Modal
        open={addMathOpen}
        onClose={() => setAddMathOpen(false)}
        title="Add Mathematical Result"
        subtitle="Record a definition, theorem, lemma, inequality, or proof technique with LaTeX and page reference."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMathMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <Select
              value={mathDraft.kind}
              onChange={(e) => setMathDraft({ ...mathDraft, kind: e.target.value })}
            >
              <option value="definition">Definition</option>
              <option value="theorem">Theorem</option>
              <option value="lemma">Lemma</option>
              <option value="proposition">Proposition</option>
              <option value="corollary">Corollary</option>
              <option value="inequality">Inequality</option>
              <option value="equation">Equation</option>
              <option value="optimization">Optimization Problem</option>
              <option value="proof_technique">Proof Technique</option>
            </Select>
            <Input
              placeholder="Label (e.g. Theorem 2)"
              value={mathDraft.label}
              onChange={(e) => setMathDraft({ ...mathDraft, label: e.target.value })}
            />
          </div>
          <Input
            placeholder="Title *"
            value={mathDraft.title}
            onChange={(e) => setMathDraft({ ...mathDraft, title: e.target.value })}
            required
          />
          <Textarea
            rows={3}
            placeholder="Formal statement or description *"
            value={mathDraft.content}
            onChange={(e) => setMathDraft({ ...mathDraft, content: e.target.value })}
            required
          />
          <Input
            placeholder="LaTeX Expression (e.g. Q(\mathcal{N}) = \max_\rho I_c(\rho, \mathcal{N}))"
            value={mathDraft.latexExpression}
            onChange={(e) => setMathDraft({ ...mathDraft, latexExpression: e.target.value })}
          />
          {mathDraft.latexExpression && (
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
              <MathRenderer expression={mathDraft.latexExpression} displayMode />
            </div>
          )}
          <Input
            placeholder="Key assumptions"
            value={mathDraft.assumptions}
            onChange={(e) => setMathDraft({ ...mathDraft, assumptions: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              placeholder="Section (e.g. Section III)"
              value={mathDraft.section}
              onChange={(e) => setMathDraft({ ...mathDraft, section: e.target.value })}
            />
            <Input
              type="number"
              placeholder="Page number"
              value={mathDraft.pageNumber}
              onChange={(e) => setMathDraft({ ...mathDraft, pageNumber: e.target.value })}
            />
          </div>
          <Textarea
            rows={2}
            placeholder="Supporting quotation from paper"
            value={mathDraft.sourcePassage}
            onChange={(e) => setMathDraft({ ...mathDraft, sourcePassage: e.target.value })}
          />
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={createMathMutation.isPending}>
              Save Mathematical Result
            </Button>
          </div>
        </form>
      </Modal>

      {/* PDF Viewer Modal */}
      <Modal
        open={Boolean(pdfPreviewUrl)}
        onClose={() => {
          if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
          setPdfPreviewUrl(null);
        }}
        title={paper.pdfOriginalName || paper.title}
        maxWidthClass="max-w-5xl"
      >
        {pdfPreviewUrl && (
          <iframe
            src={pdfPreviewUrl}
            title="Original PDF Document"
            className="h-[72vh] w-full rounded border border-slate-200 dark:border-slate-800"
          />
        )}
      </Modal>
    </div>
  );
};
