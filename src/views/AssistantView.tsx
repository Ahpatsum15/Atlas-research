import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileText,
  Send,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { MathRenderer } from '../components/MathRenderer';
import { Button, Input, ProvenanceLabel } from '../components/ui';

interface LibraryPaper {
  id: string;
  title: string;
  publicationYear: number | null;
}

interface AssistantTurn {
  id: string;
  question: string;
  answer: {
    sufficientEvidence: boolean;
    insufficientEvidenceNotice?: string;
    sourceGroundedFindings: string;
    aiInterpretation: string;
    citations: Array<{
      paperId: string;
      paperTitle: string;
      pageNumber?: number;
      supportingExcerpt: string;
    }>;
  };
  evidence: {
    passages: Array<{
      id: string;
      paperId: string | null;
      paperTitle: string;
      pageNumber: number | null;
      section: string | null;
      passage: string;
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
    }>;
  };
}

const SAMPLE_QUESTIONS = [
  'What conditions are required for the coherent information of a channel to be additive?',
  'Compare the secrecy capacity assumptions in Wyner (1975) and Devetak (2005).',
  'Which papers demonstrate non-additivity or superactivation of quantum channel capacities?',
  'Explain the relationship between Quantum Wiretap Channel, Complementary Channel, and Private Capacity.',
];

export const AssistantView: React.FC = () => {
  const { openPaper, pushToast } = useAtlasStore();
  const [question, setQuestion] = useState('');
  const [scopedPaperIds, setScopedPaperIds] = useState<string[]>([]);
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(null);

  const { data: papersData } = useQuery({
    queryKey: ['papers'],
    queryFn: () => apiRequest<{ papers: LibraryPaper[] }>('/api/papers'),
  });
  const papers = papersData?.papers ?? [];

  const askMutation = useMutation({
    mutationFn: (q: string) =>
      apiRequest<{
        answer: AssistantTurn['answer'];
        evidence: AssistantTurn['evidence'];
      }>('/api/assistant/query', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          paperIds: scopedPaperIds.length > 0 ? scopedPaperIds : undefined,
          history: turns.flatMap((t) => [
            { role: 'user' as const, content: t.question },
            { role: 'assistant' as const, content: t.answer.sourceGroundedFindings },
          ]),
        }),
      }),
    onSuccess: (res, q) => {
      const turnId = `${Date.now()}`;
      setTurns((prev) => [...prev, { id: turnId, question: q, answer: res.answer, evidence: res.evidence }]);
      setQuestion('');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const toggleScope = (id: string) => {
    setScopedPaperIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Scope Sidebar */}
      <aside className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          Retrieval Evidence Scope
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {scopedPaperIds.length === 0
            ? 'Querying your entire imported library. Select specific papers below to restrict multi-paper reasoning.'
            : `Restricted to ${scopedPaperIds.length} selected paper(s).`}
        </p>

        {scopedPaperIds.length > 0 && (
          <button
            type="button"
            onClick={() => setScopedPaperIds([])}
            className="mt-2 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
          >
            Reset to full collection
          </button>
        )}

        <div className="mt-3 max-h-[380px] space-y-2 overflow-y-auto">
          {papers.map((p) => {
            const checked = scopedPaperIds.includes(p.id);
            return (
              <label
                key={p.id}
                className={`flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-xs ${
                  checked
                    ? 'border-blue-600 bg-blue-50/50 dark:border-blue-500 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleScope(p.id)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                <span className="line-clamp-2 text-slate-800 dark:text-slate-200">
                  {p.title} ({p.publicationYear ?? 'n.d.'})
                </span>
              </label>
            );
          })}
        </div>

        <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Example Research Questions
          </p>
          <div className="mt-2 space-y-2">
            {SAMPLE_QUESTIONS.map((sq, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setQuestion(sq);
                  askMutation.mutate(sq);
                }}
                className="block w-full rounded-md border border-slate-200 px-3 py-2 text-left text-xs text-slate-700 hover:border-blue-500 hover:text-blue-700 dark:border-slate-800 dark:text-slate-300 dark:hover:border-blue-400 dark:hover:text-blue-400 cursor-pointer"
              >
                {sq}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main RAG Conversation Workspace */}
      <div className="flex flex-col space-y-5 lg:col-span-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI Research Assistant
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Retrieval-augmented reasoning grounded strictly in your library with page citations,
            inspectable passages, and explicit separation of source evidence vs. AI interpretation.
          </p>
        </div>

        {/* Query Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (question.trim().length >= 3) askMutation.mutate(question.trim());
          }}
          className="flex gap-2"
        >
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about contributions, theorem evolution, proof techniques, or common assumptions..."
            className="flex-1"
            required
          />
          <Button type="submit" disabled={askMutation.isPending}>
            <Send className="h-4 w-4" />
            {askMutation.isPending ? 'Retrieving...' : 'Ask Assistant'}
          </Button>
        </form>

        {/* Turns */}
        <div className="space-y-6">
          {turns.length === 0 && !askMutation.isPending && (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900/50">
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Grounded Multi-Paper Reasoning
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Ask any question across your collection. If your imported papers lack sufficient
                evidence, the assistant will explicitly state so rather than fabricating answers.
              </p>
            </div>
          )}

          {turns.map((turn) => {
            const isEvidenceOpen = expandedEvidenceId === turn.id;
            return (
              <div
                key={turn.id}
                className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-500">Research Question</p>
                  <h3 className="mt-0.5 font-display text-base font-semibold text-slate-950 dark:text-white">
                    {turn.question}
                  </h3>
                </div>

                {!turn.answer.sufficientEvidence && (
                  <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <strong>Insufficient Collection Evidence: </strong>
                      {turn.answer.insufficientEvidenceNotice ||
                        'Your current imported library does not contain complete evidence to answer this question conclusively.'}
                    </div>
                  </div>
                )}

                {/* Directly Grounded Findings */}
                <div>
                  <ProvenanceLabel originType="directly_extracted" />
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {turn.answer.sourceGroundedFindings}
                  </p>
                </div>

                {/* AI Interpretation */}
                {turn.answer.aiInterpretation && (
                  <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                    <ProvenanceLabel originType="ai_interpreted" />
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {turn.answer.aiInterpretation}
                    </p>
                  </div>
                )}

                {/* Clickable Citations */}
                {turn.answer.citations.length > 0 && (
                  <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Verifiable Source Citations ({turn.answer.citations.length})
                    </p>
                    <div className="mt-2 space-y-2">
                      {turn.answer.citations.map((c, idx) => (
                        <div
                          key={idx}
                          className="rounded-md border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                        >
                          <button
                            type="button"
                            onClick={() => openPaper(c.paperId)}
                            className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            {c.paperTitle}
                            {c.pageNumber ? ` (p. ${c.pageNumber})` : ''}
                          </button>
                          <p className="mt-1 italic text-slate-600 dark:text-slate-400">
                            &ldquo;{c.supportingExcerpt}&rdquo;
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Inspect Retrieved Evidence Toggle */}
                <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setExpandedEvidenceId(isEvidenceOpen ? null : turn.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Inspect Retrieved Evidence ({turn.evidence.passages.length} passages ·{' '}
                    {turn.evidence.mathematicalResults.length} theorems)
                    {isEvidenceOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {isEvidenceOpen && (
                    <div className="mt-3 space-y-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950">
                      {turn.evidence.mathematicalResults.map((m) => (
                        <div key={m.id} className="border-b border-slate-200 pb-2.5 dark:border-slate-800">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {m.label} {m.title} — {m.paperTitle}
                            </span>
                            {m.pageNumber && <span className="font-mono text-slate-500">p. {m.pageNumber}</span>}
                          </div>
                          {m.latexExpression && (
                            <div className="mt-1 overflow-x-auto">
                              <MathRenderer expression={m.latexExpression} />
                            </div>
                          )}
                        </div>
                      ))}
                      {turn.evidence.passages.map((p) => (
                        <div key={p.id} className="border-b border-slate-200 pb-2.5 last:border-none dark:border-slate-800">
                          <div className="flex items-center justify-between text-slate-500">
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {p.paperTitle} {p.pageNumber ? `· p. ${p.pageNumber}` : ''}
                            </span>
                            <span className="font-mono tabular-nums">
                              Relevance {(p.score * 100).toFixed(0)}%
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600 dark:text-slate-400">{p.passage}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
