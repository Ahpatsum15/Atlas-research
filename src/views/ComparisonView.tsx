import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, GitCompare, Printer } from 'lucide-react';
import { apiRequest, downloadTextFile } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { MathRenderer } from '../components/MathRenderer';
import { Button, EmptyState, Input, LoadingSkeleton } from '../components/ui';

interface LibraryPaper {
  id: string;
  title: string;
  publicationYear: number | null;
  journal: string;
  authors: Array<{ name: string }>;
}

interface ComparisonPayload {
  papers: Array<{
    id: string;
    title: string;
    year: number | null;
    authors: string[];
    journal: string;
    doi: string | null;
  }>;
  comparison: {
    executiveSynthesis: string;
    matrix: Array<{
      dimension: string;
      entries: Array<{ paperId: string; summary: string; pageReference?: string }>;
    }>;
    informationTheoreticDimensions: Array<{
      criterion: string;
      entries: Array<{ paperId: string; value: string }>;
    }>;
    mathematicalComparisons: Array<{
      topic: string;
      paperAId: string;
      paperAExpression: string;
      paperAAssumptions: string;
      paperAPage?: string;
      paperBId: string;
      paperBExpression: string;
      paperBAssumptions: string;
      paperBPage?: string;
      normalizedExpression?: string;
      equivalenceCaution: string;
      differences: string;
      explanation: string;
    }>;
  };
  aiAssisted: boolean;
}

export const ComparisonView: React.FC = () => {
  const { comparePaperIds, toggleComparePaper, setComparePaperIds, openPaper, pushToast } =
    useAtlasStore();
  const [focusArea, setFocusArea] = useState('');
  const [result, setResult] = useState<ComparisonPayload | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['papers'],
    queryFn: () => apiRequest<{ papers: LibraryPaper[] }>('/api/papers'),
  });

  const papers = data?.papers ?? [];

  const compareMutation = useMutation({
    mutationFn: () =>
      apiRequest<ComparisonPayload>('/api/compare', {
        method: 'POST',
        body: JSON.stringify({
          paperIds: comparePaperIds,
          focusArea: focusArea.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      setResult(res);
      pushToast('success', `Generated mathematical comparison across ${res.papers.length} papers.`);
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const paperTitleById = (id: string) => {
    const p = result?.papers.find((x) => x.id === id) ?? papers.find((x) => x.id === id);
    return p ? `${p.title} (${'year' in p ? p.year ?? 'n.d.' : p.publicationYear ?? 'n.d.'})` : id;
  };

  const exportMarkdown = () => {
    if (!result) return;
    const headers = ['Dimension', ...result.papers.map((p) => `${p.title} (${p.year ?? 'n.d.'})`)];
    const mdLines = [
      `# Paper Comparison Report`,
      ``,
      `## Synthesis`,
      result.comparison.executiveSynthesis,
      ``,
      `## Structured Comparison Matrix`,
      `| ${headers.join(' | ')} |`,
      `| ${headers.map(() => '---').join(' | ')} |`,
      ...result.comparison.matrix.map((row) => {
        const cols = result.papers.map((p) => {
          const cell = row.entries.find((e) => e.paperId === p.id);
          const txt = (cell?.summary ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ');
          return cell?.pageReference ? `${txt} (${cell.pageReference})` : txt;
        });
        return `| **${row.dimension}** | ${cols.join(' | ')} |`;
      }),
      ``,
      `## Mathematical Formula Comparisons`,
      ...result.comparison.mathematicalComparisons.flatMap((mc) => [
        `### ${mc.topic}`,
        `- **${paperTitleById(mc.paperAId)}** (${mc.paperAPage ?? 'ref'}): \`${mc.paperAExpression}\` — Assumptions: ${mc.paperAAssumptions}`,
        `- **${paperTitleById(mc.paperBId)}** (${mc.paperBPage ?? 'ref'}): \`${mc.paperBExpression}\` — Assumptions: ${mc.paperBAssumptions}`,
        `- **Non-Equivalence Caution**: ${mc.equivalenceCaution}`,
        `- **Differences**: ${mc.differences}`,
        `- **Explanation**: ${mc.explanation}`,
        ``,
      ]),
    ];
    downloadTextFile('research-atlas-comparison.md', mdLines.join('\n'), 'text/markdown');
    pushToast('success', 'Exported comparison as Markdown.');
  };

  const exportCsv = () => {
    if (!result) return;
    const escapeCsv = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const header = ['Dimension', ...result.papers.map((p) => `${p.title} (${p.year ?? ''})`)];
    const rows = [
      header.map(escapeCsv).join(','),
      ...result.comparison.matrix.map((row) =>
        [
          row.dimension,
          ...result.papers.map((p) => {
            const cell = row.entries.find((e) => e.paperId === p.id);
            return cell ? `${cell.summary}${cell.pageReference ? ` [${cell.pageReference}]` : ''}` : '';
          }),
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];
    downloadTextFile('research-atlas-comparison.csv', rows.join('\n'), 'text/csv');
    pushToast('success', 'Exported comparison as CSV.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Paper Comparison Engine
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Compare mathematical models, assumptions, capacity expressions, bounds, and proof
            techniques side by side without conflating notation or channel regimes.
          </p>
        </div>
        {result && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={exportMarkdown}>
              <Download className="h-3.5 w-3.5" />
              Markdown
            </Button>
            <Button size="sm" variant="secondary" onClick={exportCsv}>
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
            <Button size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </Button>
          </div>
        )}
      </div>

      {/* Paper Selector */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Select 2 to 6 Publications ({comparePaperIds.length} selected)
          </h2>
          {papers.length >= 2 && comparePaperIds.length < 2 && (
            <button
              type="button"
              onClick={() => setComparePaperIds(papers.slice(0, 2).map((p) => p.id))}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
            >
              Quick-select top 2 papers
            </button>
          )}
        </div>

        {isLoading ? (
          <div className="mt-3">
            <LoadingSkeleton rows={3} />
          </div>
        ) : (
          <div className="mt-3 grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
            {papers.map((p) => {
              const checked = comparePaperIds.includes(p.id);
              return (
                <label
                  key={p.id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-xs transition-colors ${
                    checked
                      ? 'border-blue-600 bg-blue-50/60 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleComparePaper(p.id)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  <div className="min-w-0">
                    <div className="line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
                      {p.title}
                    </div>
                    <div className="mt-0.5 text-slate-500">
                      {p.publicationYear ?? 'n.d.'} · {p.journal || 'Publication'}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Input
            value={focusArea}
            onChange={(e) => setFocusArea(e.target.value)}
            placeholder="Optional comparison focus (e.g. single-letter vs regularized secrecy capacity, converse proof techniques)..."
            className="min-w-[260px] flex-1"
          />
          <Button
            disabled={comparePaperIds.length < 2 || compareMutation.isPending}
            onClick={() => compareMutation.mutate()}
          >
            <GitCompare className="h-4 w-4" />
            {compareMutation.isPending ? 'Comparing Papers...' : 'Run Mathematical Comparison'}
          </Button>
        </div>
      </div>

      {/* Comparison Results */}
      {!result ? (
        <EmptyState
          title="Select two or more papers to compare"
          description="Research Atlas compares objectives, channel models, assumptions, mathematical theorems, achievability vs. converse proofs, and regularized vs. single-letter formulas."
        />
      ) : (
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Comparative Synthesis
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {result.comparison.executiveSynthesis}
            </p>
          </section>

          {/* Information-Theoretic Regime Matrix */}
          {result.comparison.informationTheoreticDimensions.length > 0 && (
            <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Information-Theoretic &amp; Model Regime Comparison
                </h2>
              </div>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60">
                    <th className="w-48 px-4 py-3 font-semibold">Criterion</th>
                    {result.papers.map((p) => (
                      <th key={p.id} className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        <button
                          type="button"
                          onClick={() => openPaper(p.id)}
                          className="text-left hover:text-blue-700 hover:underline dark:hover:text-blue-400 cursor-pointer"
                        >
                          {p.title} ({p.year ?? 'n.d.'})
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {result.comparison.informationTheoreticDimensions.map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">
                        {row.criterion}
                      </td>
                      {result.papers.map((p) => {
                        const cell = row.entries.find((e) => e.paperId === p.id);
                        return (
                          <td
                            key={p.id}
                            className="px-4 py-3 text-slate-700 dark:text-slate-300"
                          >
                            {cell?.value ?? '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Full Structured Comparison Matrix */}
          <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Structured Paper Comparison Matrix
              </h2>
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60">
                  <th className="w-48 px-4 py-3 font-semibold">Dimension</th>
                  {result.papers.map((p) => (
                    <th key={p.id} className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                      {p.title} ({p.year ?? 'n.d.'})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {result.comparison.matrix.map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-3.5 align-top font-semibold text-slate-800 dark:text-slate-200">
                      {row.dimension}
                    </td>
                    {result.papers.map((p) => {
                      const cell = row.entries.find((e) => e.paperId === p.id);
                      return (
                        <td
                          key={p.id}
                          className="px-4 py-3.5 align-top leading-relaxed text-slate-700 dark:text-slate-300"
                        >
                          <p>{cell?.summary ?? 'Not specified in indexed excerpts.'}</p>
                          {cell?.pageReference && (
                            <p className="mt-1 font-mono text-[11px] text-slate-500">
                              Ref: {cell.pageReference}
                            </p>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Mathematical Expression Comparisons */}
          {result.comparison.mathematicalComparisons.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Mathematical Result &amp; Assumption Analysis
              </h2>
              {result.comparison.mathematicalComparisons.map((mc, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
                >
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {mc.topic}
                  </h3>

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {paperTitleById(mc.paperAId)}{' '}
                        {mc.paperAPage ? `· ${mc.paperAPage}` : ''}
                      </p>
                      <div className="mt-2 overflow-x-auto">
                        <MathRenderer expression={mc.paperAExpression} displayMode />
                      </div>
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                        <strong>Assumptions:</strong> {mc.paperAAssumptions}
                      </p>
                    </div>

                    <div className="rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {paperTitleById(mc.paperBId)}{' '}
                        {mc.paperBPage ? `· ${mc.paperBPage}` : ''}
                      </p>
                      <div className="mt-2 overflow-x-auto">
                        <MathRenderer expression={mc.paperBExpression} displayMode />
                      </div>
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                        <strong>Assumptions:</strong> {mc.paperBAssumptions}
                      </p>
                    </div>
                  </div>

                  {mc.normalizedExpression && (
                    <div className="mt-3 rounded-md border border-slate-200 px-4 py-2.5 text-xs dark:border-slate-800">
                      <span className="font-semibold text-slate-600 dark:text-slate-400">
                        Normalized notation (for structural comparison only):
                      </span>
                      <div className="mt-1 overflow-x-auto">
                        <MathRenderer expression={mc.normalizedExpression} displayMode />
                      </div>
                    </div>
                  )}

                  <div className="mt-4 flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div>
                      <strong>Non-Equivalence Caution:</strong> {mc.equivalenceCaution}
                    </div>
                  </div>

                  <div className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300">
                    <p>
                      <strong className="text-slate-900 dark:text-white">Key Differences: </strong>
                      {mc.differences}
                    </p>
                    <p>
                      <strong className="text-slate-900 dark:text-white">Explanation: </strong>
                      {mc.explanation}
                    </p>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
