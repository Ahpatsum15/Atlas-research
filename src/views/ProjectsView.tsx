import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, GitBranch, Plus, Trash2, Unlink } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { MathRenderer } from '../components/MathRenderer';
import {
  Button,
  EmptyState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  Textarea,
} from '../components/ui';

interface ProjectDetail {
  id: string;
  title: string;
  objective: string;
  discipline: string;
  status: string;
  notes: string;
  experiments: Array<{ id: string; title: string; status: string; notes: string }>;
  potentialContributions: string[];
  openProblems: string[];
  papers: Array<{ id: string; title: string; publicationYear: number | null; journal: string }>;
  concepts: Array<{ id: string; canonicalName: string }>;
  questions: Array<{ id: string; question: string; status: string }>;
  theorems: Array<{
    id: string;
    paperId: string;
    paperTitle: string;
    label: string;
    title: string;
    latexExpression: string | null;
    pageNumber: number | null;
  }>;
}

export const ProjectsView: React.FC = () => {
  const queryClient = useQueryClient();
  const { openPaper, openProjectGraph, pushToast } = useAtlasStore();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newProj, setNewProj] = useState({
    title: '',
    objective: '',
    discipline: 'Quantum Information Theory',
    status: 'active',
  });
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [linkPaperId, setLinkPaperId] = useState('');
  const [linkConceptId, setLinkConceptId] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [newExpTitle, setNewExpTitle] = useState('');
  const [newExpNotes, setNewExpNotes] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<{ projects: ProjectDetail[] }>('/api/projects'),
  });

  const { data: libraryPapers } = useQuery({
    queryKey: ['papers'],
    queryFn: () =>
      apiRequest<{ papers: Array<{ id: string; title: string; publicationYear: number | null }> }>(
        '/api/papers'
      ),
  });

  const { data: conceptsData } = useQuery({
    queryKey: ['concepts'],
    queryFn: () =>
      apiRequest<{ concepts: Array<{ id: string; canonicalName: string }> }>('/api/concepts'),
  });

  const projects = data?.projects ?? [];
  const activeProject = projects.find((p) => p.id === selectedId) ?? projects[0] ?? null;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['projects'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ project: { id: string } }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(newProj),
      }),
    onSuccess: (res) => {
      refresh();
      setSelectedId(res.project.id);
      setCreateOpen(false);
      setNewProj({
        title: '',
        objective: '',
        discipline: 'Quantum Information Theory',
        status: 'active',
      });
      pushToast('success', 'Research project created.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      apiRequest(`/api/projects/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      refresh();
      setNotesDraft(null);
      pushToast('success', 'Project updated.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      setSelectedId(null);
      pushToast('info', 'Project deleted.');
    },
  });

  const linkPaperMutation = useMutation({
    mutationFn: ({ projectId, paperId }: { projectId: string; paperId: string }) =>
      apiRequest(`/api/projects/${projectId}/papers`, {
        method: 'POST',
        body: JSON.stringify({ paperId }),
      }),
    onSuccess: () => {
      refresh();
      setLinkPaperId('');
      pushToast('success', 'Linked library paper to project.');
    },
  });

  const unlinkPaperMutation = useMutation({
    mutationFn: ({ projectId, paperId }: { projectId: string; paperId: string }) =>
      apiRequest(`/api/projects/${projectId}/papers/${paperId}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });

  const linkConceptMutation = useMutation({
    mutationFn: ({ projectId, conceptId }: { projectId: string; conceptId: string }) =>
      apiRequest(`/api/projects/${projectId}/concepts`, {
        method: 'POST',
        body: JSON.stringify({ conceptId }),
      }),
    onSuccess: () => {
      refresh();
      setLinkConceptId('');
      pushToast('success', 'Linked concept to project.');
    },
  });

  const addQuestionMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/questions', {
        method: 'POST',
        body: JSON.stringify({
          projectId: activeProject?.id,
          question: newQuestion,
        }),
      }),
    onSuccess: () => {
      refresh();
      setNewQuestion('');
      pushToast('success', 'Research question added.');
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Research Projects
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Organize research objectives, questions, experiments, and reusable library papers &amp;
            concepts with dedicated project knowledge graphs.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Project
        </Button>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : projects.length === 0 ? (
        <EmptyState
          title="No research projects yet"
          description="Create a project to link papers, concepts, theorems, research questions, and experiments."
          action={<Button onClick={() => setCreateOpen(true)}>Create Project</Button>}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Project List */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
            {projects.map((p) => {
              const selected = activeProject?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(p.id);
                    setNotesDraft(null);
                  }}
                  className={`w-full rounded-md border p-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {p.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 capitalize">
                    {p.status} · {p.papers.length} papers · {p.concepts.length} concepts
                  </p>
                </button>
              );
            })}
          </div>

          {/* Active Project Workspace */}
          {activeProject && (
            <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div>
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                    {activeProject.discipline}
                  </p>
                  <h2 className="mt-1 font-display text-xl font-bold text-slate-950 dark:text-white">
                    {activeProject.title}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                    {activeProject.objective}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={activeProject.status}
                    onChange={(e) =>
                      updateMutation.mutate({
                        id: activeProject.id,
                        patch: { status: e.target.value },
                      })
                    }
                    className="h-8 text-xs"
                  >
                    <option value="planning">Planning</option>
                    <option value="active">Active</option>
                    <option value="writing">Writing</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                  </Select>
                  <Button size="sm" onClick={() => openProjectGraph(activeProject.id)}>
                    <GitBranch className="h-3.5 w-3.5" />
                    Project Knowledge Graph
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => deleteMutation.mutate(activeProject.id)}
                    aria-label="Delete project"
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              </div>

              {/* Linked Papers (reused from Library without duplicating) */}
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Associated Publications ({activeProject.papers.length})
                </h3>
                <div className="mt-2 flex gap-2">
                  <Select
                    value={linkPaperId}
                    onChange={(e) => setLinkPaperId(e.target.value)}
                    className="h-8 flex-1 text-xs"
                  >
                    <option value="">Link an existing library publication...</option>
                    {(libraryPapers?.papers ?? [])
                      .filter((lp) => !activeProject.papers.some((ap) => ap.id === lp.id))
                      .map((lp) => (
                        <option key={lp.id} value={lp.id}>
                          {lp.title} ({lp.publicationYear ?? 'n.d.'})
                        </option>
                      ))}
                  </Select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!linkPaperId}
                    onClick={() =>
                      linkPaperMutation.mutate({
                        projectId: activeProject.id,
                        paperId: linkPaperId,
                      })
                    }
                  >
                    Link Paper
                  </Button>
                </div>
                <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {activeProject.papers.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                      <button
                        type="button"
                        onClick={() => openPaper(p.id)}
                        className="inline-flex items-center gap-1.5 text-left font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        <BookOpen className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {p.title} ({p.publicationYear ?? 'n.d.'})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          unlinkPaperMutation.mutate({
                            projectId: activeProject.id,
                            paperId: p.id,
                          })
                        }
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Unlink paper"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Linked Concepts */}
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Associated Scientific Concepts ({activeProject.concepts.length})
                </h3>
                <div className="mt-2 flex gap-2">
                  <Select
                    value={linkConceptId}
                    onChange={(e) => setLinkConceptId(e.target.value)}
                    className="h-8 flex-1 text-xs"
                  >
                    <option value="">Link a scientific concept...</option>
                    {(conceptsData?.concepts ?? [])
                      .filter((c) => !activeProject.concepts.some((ac) => ac.id === c.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.canonicalName}
                        </option>
                      ))}
                  </Select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!linkConceptId}
                    onClick={() =>
                      linkConceptMutation.mutate({
                        projectId: activeProject.id,
                        conceptId: linkConceptId,
                      })
                    }
                  >
                    Link Concept
                  </Button>
                </div>
                <p className="mt-2.5 text-xs text-slate-700 dark:text-slate-300">
                  {activeProject.concepts.map((c) => c.canonicalName).join(' · ') ||
                    'No concepts linked yet.'}
                </p>
              </div>

              {/* Research Questions */}
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Research Questions ({activeProject.questions.length})
                </h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newQuestion.trim().length >= 4) addQuestionMutation.mutate();
                  }}
                  className="mt-2 flex gap-2"
                >
                  <Input
                    value={newQuestion}
                    onChange={(e) => setNewQuestion(e.target.value)}
                    placeholder="Add a research question for this project..."
                    className="h-8 text-xs"
                  />
                  <Button type="submit" size="sm" variant="secondary">
                    Add
                  </Button>
                </form>
                <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs text-slate-700 dark:text-slate-300">
                  {activeProject.questions.map((q) => (
                    <li key={q.id}>
                      {q.question} <span className="text-slate-400 capitalize">({q.status})</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Relevant Theorems from Linked Papers */}
              {activeProject.theorems.length > 0 && (
                <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Relevant Mathematical Results
                  </h3>
                  <div className="mt-2 space-y-2.5 text-xs">
                    {activeProject.theorems.slice(0, 5).map((t) => (
                      <div key={t.id} className="border-b border-slate-100 pb-2 last:border-none dark:border-slate-800">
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
                          <div className="mt-1 overflow-x-auto">
                            <MathRenderer expression={t.latexExpression} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Experiments & Research Notes */}
              <div className="grid gap-6 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-800">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Experiments ({activeProject.experiments.length})
                  </h3>
                  <div className="mt-2 space-y-2 text-xs">
                    {activeProject.experiments.map((exp) => (
                      <div
                        key={exp.id}
                        className="rounded border border-slate-200 p-2.5 dark:border-slate-800"
                      >
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {exp.title}{' '}
                          <span className="font-normal text-slate-500 capitalize">
                            ({exp.status.replace('_', ' ')})
                          </span>
                        </p>
                        {exp.notes && <p className="mt-1 text-slate-600 dark:text-slate-400">{exp.notes}</p>}
                      </div>
                    ))}
                    <div className="space-y-1.5 pt-2">
                      <Input
                        value={newExpTitle}
                        onChange={(e) => setNewExpTitle(e.target.value)}
                        placeholder="New experiment title..."
                        className="h-8 text-xs"
                      />
                      <Input
                        value={newExpNotes}
                        onChange={(e) => setNewExpNotes(e.target.value)}
                        placeholder="Experiment protocol / notes..."
                        className="h-8 text-xs"
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!newExpTitle.trim()}
                        onClick={() => {
                          const updated = [
                            ...activeProject.experiments,
                            {
                              id: `exp-${Date.now()}`,
                              title: newExpTitle.trim(),
                              status: 'planned',
                              notes: newExpNotes.trim(),
                            },
                          ];
                          updateMutation.mutate({
                            id: activeProject.id,
                            patch: { experiments: updated },
                          });
                          setNewExpTitle('');
                          setNewExpNotes('');
                        }}
                      >
                        Add Experiment
                      </Button>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Project Notes
                  </h3>
                  <Textarea
                    rows={7}
                    className="mt-2 text-xs"
                    value={notesDraft ?? activeProject.notes}
                    onChange={(e) => setNotesDraft(e.target.value)}
                  />
                  {notesDraft !== null && notesDraft !== activeProject.notes && (
                    <div className="mt-2 flex justify-end">
                      <Button
                        size="sm"
                        onClick={() =>
                          updateMutation.mutate({
                            id: activeProject.id,
                            patch: { notes: notesDraft },
                          })
                        }
                      >
                        Save Notes
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Project Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Research Project"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <Input
            placeholder="Project Title *"
            value={newProj.title}
            onChange={(e) => setNewProj({ ...newProj, title: e.target.value })}
            required
          />
          <Textarea
            rows={3}
            placeholder="Research Objective"
            value={newProj.objective}
            onChange={(e) => setNewProj({ ...newProj, objective: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              placeholder="Discipline"
              value={newProj.discipline}
              onChange={(e) => setNewProj({ ...newProj, discipline: e.target.value })}
            />
            <Select
              value={newProj.status}
              onChange={(e) => setNewProj({ ...newProj, status: e.target.value })}
            >
              <option value="planning">Planning</option>
              <option value="active">Active</option>
              <option value="writing">Writing</option>
            </Select>
          </div>
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={createMutation.isPending}>
              Create Project
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
