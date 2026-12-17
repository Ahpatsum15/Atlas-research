import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Moon, Save, Sun } from 'lucide-react';
import { apiRequest, downloadTextFile } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { Button, Input, LoadingSkeleton, Select } from '../components/ui';

interface SettingsProfile {
  email: string;
  displayName: string;
  preferences: {
    theme?: 'light' | 'dark' | 'system';
    defaultDiscipline?: string;
    citationStyle?: 'bibtex' | 'ieee' | 'apa';
    minConfidenceThreshold?: number;
    providers?: {
      crossref: boolean;
      openalex: boolean;
      semanticScholar: boolean;
      arxiv: boolean;
    };
  };
}

export const SettingsView: React.FC = () => {
  const queryClient = useQueryClient();
  const { theme, setTheme, pushToast } = useAtlasStore();

  const { data, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiRequest<{ profile: SettingsProfile }>('/api/settings'),
  });

  const [displayName, setDisplayName] = useState('');
  const [discipline, setDiscipline] = useState('Quantum Information Theory');
  const [citationStyle, setCitationStyle] = useState<'bibtex' | 'ieee' | 'apa'>('bibtex');
  const [minConfidence, setMinConfidence] = useState(0.65);
  const [providers, setProviders] = useState({
    crossref: true,
    openalex: true,
    semanticScholar: true,
    arxiv: true,
  });

  useEffect(() => {
    if (!data?.profile) return;
    setDisplayName(data.profile.displayName || '');
    setDiscipline(data.profile.preferences?.defaultDiscipline || 'Quantum Information Theory');
    setCitationStyle(data.profile.preferences?.citationStyle || 'bibtex');
    setMinConfidence(data.profile.preferences?.minConfidenceThreshold ?? 0.65);
    if (data.profile.preferences?.providers) {
      setProviders(data.profile.preferences.providers);
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          preferences: {
            theme,
            defaultDiscipline: discipline,
            citationStyle,
            minConfidenceThreshold: minConfidence,
            providers,
          },
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      pushToast('success', 'Researcher preferences saved.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const handleExportAll = async () => {
    try {
      const payload = await apiRequest<Record<string, unknown>>('/api/settings/export');
      downloadTextFile(
        `research-atlas-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(payload, null, 2),
        'application/json'
      );
      pushToast('success', 'Exported full workspace backup (JSON).');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  if (isLoading) return <LoadingSkeleton rows={5} />;

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Workspace Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure appearance, primary research discipline, academic metadata providers, and data
          backups.
        </p>
      </div>

      {/* Appearance */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Interface Theme
        </h2>
        <div className="mt-4 flex items-center gap-3">
          <Button
            type="button"
            variant={theme === 'light' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setTheme('light')}
          >
            <Sun className="h-4 w-4" />
            Light Mode
          </Button>
          <Button
            type="button"
            variant={theme === 'dark' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setTheme('dark')}
          >
            <Moon className="h-4 w-4" />
            Dark Mode
          </Button>
        </div>
      </section>

      {/* Researcher Profile & Defaults */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Research Profile &amp; Extraction Defaults
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Workspace Profile
            </label>
            <Input value={data?.profile.email ?? 'researcher@localhost'} disabled />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Researcher Display Name
            </label>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Dr. Ada Lovelace"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Primary Discipline
            </label>
            <Select
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              className="w-full"
            >
              <option value="Quantum Information Theory">Quantum Information Theory</option>
              <option value="Information Theory">Information Theory</option>
              <option value="Mathematics">Mathematics</option>
              <option value="Computer Science">Computer Science</option>
              <option value="Physics">Physics</option>
              <option value="Interdisciplinary">Interdisciplinary</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Default Citation Format
            </label>
            <Select
              value={citationStyle}
              onChange={(e) => setCitationStyle(e.target.value as 'bibtex' | 'ieee' | 'apa')}
              className="w-full"
            >
              <option value="bibtex">BibTeX</option>
              <option value="ieee">IEEE</option>
              <option value="apa">APA</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Min Confidence Display ({Math.round(minConfidence * 100)}%)
            </label>
            <input
              type="range"
              min={0.3}
              max={0.95}
              step={0.05}
              value={minConfidence}
              onChange={(e) => setMinConfidence(parseFloat(e.target.value))}
              className="mt-2 w-full accent-blue-700"
            />
          </div>
        </div>

        <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Academic Metadata Providers
          </h3>
          <div className="mt-2.5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {(
              [
                ['crossref', 'Crossref'],
                ['openalex', 'OpenAlex'],
                ['semanticScholar', 'Semantic Scholar'],
                ['arxiv', 'arXiv'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={providers[key]}
                  onChange={(e) => setProviders({ ...providers, [key]: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={saveMutation.isPending}>
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving...' : 'Save Preferences'}
          </Button>
        </div>
      </form>

      {/* Data Export */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Data Portability &amp; Local Backup
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Export all publications, concepts, theorems, projects, and literature reviews as a
            portable JSON archive.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="sm" onClick={handleExportAll}>
            <Download className="h-4 w-4" />
            Export Workspace JSON
          </Button>
        </div>
      </section>
    </div>
  );
};
