import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, Pin, Plus, Printer, Save, Sparkles, Trash2 } from 'lucide-react';
import { apiRequest, downloadTextFile } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import {
  Button,
  EmptyState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  Textarea,
} from '../components/ui';

interface LiteratureReview {
  id: string;
  title: string;
  topic: string;
  scope: string;
  dateRangeStart: number | null;
  dateRangeEnd: number | null;
  selectedPaperIds: string[];
  markdownContent: string;
  bibtexContent: string;
  status: 'draft' | 'in_review' | 'approved';
  isPinned: boolean;
  updatedAt: string;
}

function markdownToLatex(title: string, md: string): string {
  const escaped = md
    .replace(/^# .+$/m, '')
    .replace(/^## (.+)$/gm, '\\section{$1}')
    .replace(/^### (.+)$/gm, '\\subsection{$1}')
    .replace(/\*\*(.+?)\*\*/g, '\\textbf{$1}')
    .replace(/\*(.+?)\*/g, '\\emph{$1}');

  return `\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath, amssymb}
\\usepackage{hyperref}

\\title{${title}}
\\date{\\today}

\\begin{document}
\\maketitle

${escaped.trim()}

\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`;
}

export const LiteratureReviewView: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useAtlasStore();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [draftContent, setDraftContent] = useState<string | null>(null);
  const [showBibtex, setShowBibtex] = useState(false);

  // Generation form
  const [genForm, setGenForm] = useState({
    title: '',
    topic: '',
    scope: '',
    desiredStructure:
      'Historical Development, Foundational Work, Main Research Directions, Theoretical Developments, Differences Between Approaches, Current Limitations, Open Research Questions',
    selectedPaperIds: [] as string[],
  });

  const { data, isLoading } = useQuery({
    queryKey: ['reviews'],
    queryFn: () => apiRequest<{ reviews: LiteratureReview[] }>('/api/reviews'),
  });

  const { data: papersData } = useQuery({
    queryKey: ['papers'],
    queryFn: () =>
      apiRequest<{ papers: Array<{ id: string; title: string; publicationYear: number | null }> }>(
        '/api/papers'
      ),
  });

  const reviews = data?.reviews ?? [];
  const papers = papersData?.papers ?? [];
  const activeReview = reviews.find((r) => r.id === selectedId) ?? reviews[0] ?? null;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['reviews'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const generateMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ review: LiteratureReview }>('/api/reviews/generate', {
        method: 'POST',
        body: JSON.stringify(genForm),
      }),
    onSuccess: (res) => {
      refresh();
      setSelectedId(res.review.id);
      setDraftContent(null);
      setGenerateOpen(false);
      pushToast('success', 'Thematic literature review draft generated with verifiable citations.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      apiRequest(`/api/reviews/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      refresh();
      setDraftContent(null);
      pushToast('success', 'Literature review saved.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/reviews/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      setSelectedId(null);
      pushToast('info', 'Literature review deleted.');
    },
  });

  const exportDocxCompatible = (review: LiteratureReview) => {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${review.title}</title></head><body style="font-family:Georgia,serif;line-height:1.6;"><h1>${review.title}</h1><pre style="white-space:pre-wrap;font-family:Georgia,serif;">${review.markdownContent.replace(/</g, '&lt;')}</pre><hr/><h2>BibTeX</h2><pre>${review.bibtexContent.replace(/</g, '&lt;')}</pre></body></html>`;
    downloadTextFile(
      `${review.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.doc`,
      html,
      'application/msword'
    );
    pushToast('success', 'Exported Word-compatible document.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Literature Review Generator
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Generate thematically structured literature reviews strictly citing your selected source
            papers, edit inline, approve, and export to Markdown, LaTeX, BibTeX, DOCX, or PDF.
          </p>
        </div>
        <Button
          onClick={() => {
            setGenForm((prev) => ({
              ...prev,
              selectedPaperIds:
                prev.selectedPaperIds.length > 0
                  ? prev.selectedPaperIds
                  : papers.slice(0, 5).map((p) => p.id),
            }));
            setGenerateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Generate Literature Review
        </Button>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : reviews.length === 0 ? (
        <EmptyState
          title="No literature reviews yet"
          description="Select papers from your library to synthesize a thematic literature review with BibTeX references."
          action={<Button onClick={() => setGenerateOpen(true)}>Generate First Review</Button>}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Review List */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
            {reviews.map((r) => {
              const selected = activeReview?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(r.id);
                    setDraftContent(null);
                  }}
                  className={`w-full rounded-md border p-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {r.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 capitalize">
                    {r.status.replace('_', ' ')} · {r.selectedPaperIds.length} source papers
                  </p>
                </button>
              );
            })}
          </div>

          {/* Review Editor & Export Workspace */}
          {activeReview && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div>
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                    {activeReview.topic}
                  </p>
                  <h2 className="mt-1 font-display text-xl font-bold text-slate-950 dark:text-white">
                    {activeReview.title}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={activeReview.status}
                    onChange={(e) =>
                      updateMutation.mutate({
                        id: activeReview.id,
                        patch: { status: e.target.value },
                      })
                    }
                    className="h-8 text-xs"
                  >
                    <option value="draft">Draft</option>
                    <option value="in_review">In Review</option>
                    <option value="approved">Approved</option>
                  </Select>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updateMutation.mutate({
                        id: activeReview.id,
                        patch: { isPinned: !activeReview.isPinned },
                      })
                    }
                  >
                    <Pin
                      className={`h-4 w-4 ${
                        activeReview.isPinned ? 'text-blue-700 dark:text-blue-400' : ''
                      }`}
                    />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => deleteMutation.mutate(activeReview.id)}
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              </div>

              {/* Export Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setShowBibtex(false)}
                    className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      !showBibtex
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Editable Manuscript
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBibtex(true)}
                    className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      showBibtex
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    BibTeX References
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      downloadTextFile(
                        `${activeReview.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
                        draftContent ?? activeReview.markdownContent,
                        'text/markdown'
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Markdown
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      downloadTextFile(
                        `${activeReview.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.tex`,
                        markdownToLatex(
                          activeReview.title,
                          draftContent ?? activeReview.markdownContent
                        )
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    LaTeX
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      downloadTextFile('references.bib', activeReview.bibtexContent)
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    BibTeX
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => exportDocxCompatible(activeReview)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    DOCX
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => window.print()}>
                    <Printer className="h-3.5 w-3.5" />
                    PDF
                  </Button>
                </div>
              </div>

              {!showBibtex ? (
                <div className="space-y-3">
                  <Textarea
                    rows={20}
                    className="font-mono text-xs leading-relaxed"
                    value={draftContent ?? activeReview.markdownContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      Edit text freely; all citations preserve links to actual library DOIs.
                    </span>
                    <div className="flex items-center gap-2">
                      {draftContent !== null && draftContent !== activeReview.markdownContent && (
                        <Button
                          size="sm"
                          onClick={() =>
                            updateMutation.mutate({
                              id: activeReview.id,
                              patch: { markdownContent: draftContent },
                            })
                          }
                        >
                          <Save className="h-3.5 w-3.5" />
                          Save Edits
                        </Button>
                      )}
                      {activeReview.status !== 'approved' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            updateMutation.mutate({
                              id: activeReview.id,
                              patch: {
                                markdownContent: draftContent ?? activeReview.markdownContent,
                                status: 'approved',
                              },
                            })
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          Approve Review
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <pre className="max-h-[480px] overflow-auto rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {activeReview.bibtexContent || 'No BibTeX entries generated.'}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* Generate Literature Review Modal */}
      <Modal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        title="Generate Thematic Literature Review"
        subtitle="Select publications from your library. Every substantive claim will cite only your chosen source papers."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            generateMutation.mutate();
          }}
          className="space-y-3"
        >
          <Input
            placeholder="Review Title *"
            value={genForm.title}
            onChange={(e) => setGenForm({ ...genForm, title: e.target.value })}
            required
          />
          <Input
            placeholder="Research Topic *"
            value={genForm.topic}
            onChange={(e) => setGenForm({ ...genForm, topic: e.target.value })}
            required
          />
          <Input
            placeholder="Scope (e.g. Memoryless quantum channels & additivity 1975–2015)"
            value={genForm.scope}
            onChange={(e) => setGenForm({ ...genForm, scope: e.target.value })}
          />
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Select Source Publications ({genForm.selectedPaperIds.length} selected)
            </label>
            <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-md border border-slate-200 p-2.5 dark:border-slate-800">
              {papers.map((p) => {
                const checked = genForm.selectedPaperIds.includes(p.id);
                return (
                  <label key={p.id} className="flex cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setGenForm((prev) => ({
                          ...prev,
                          selectedPaperIds: checked
                            ? prev.selectedPaperIds.filter((id) => id !== p.id)
                            : [...prev.selectedPaperIds, p.id],
                        }))
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span className="truncate">
                      {p.title} ({p.publicationYear ?? 'n.d.'})
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <Button
              type="submit"
              disabled={genForm.selectedPaperIds.length === 0 || generateMutation.isPending}
            >
              <Sparkles className="h-4 w-4" />
              {generateMutation.isPending ? 'Synthesizing Review...' : 'Generate Draft'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
