import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
} from '@xyflow/react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  GitBranch,
  Plus,
  Route,
  Save,
  Search,
  X,
} from 'lucide-react';
import { apiRequest, downloadTextFile } from '../lib/api';
import { useAtlasStore } from '../store/useAtlasStore';
import { MathRenderer } from '../components/MathRenderer';
import { Button, Input, LoadingSkeleton, Modal, ProvenanceLabel, Select } from '../components/ui';

interface GraphNodeDTO {
  id: string;
  entityId: string;
  nodeType: string;
  label: string;
  subtitle?: string;
  year?: number | null;
  paperId?: string;
  metadata: Record<string, unknown>;
  position: { x: number; y: number };
}

interface GraphEdgeDTO {
  id: string;
  source: string;
  target: string;
  edgeType: string;
  category: 'citation' | 'semantic';
  description: string;
  supportingPassages: Array<{ paperId?: string; pageNumber?: number; quotation: string }>;
  confidence: number;
  originType: string;
  userVerified: boolean;
  dbEdgeId?: string;
}

interface GraphResponse {
  nodes: GraphNodeDTO[];
  edges: GraphEdgeDTO[];
  metrics: {
    nodeCount: number;
    edgeCount: number;
    communityCount: number;
    connectedComponentCount: number;
    topPageRank: Array<{ id: string; label: string; score: number }>;
    topBetweenness: Array<{ id: string; label: string; score: number }>;
  };
  filterOptions: {
    authors: Array<{ id: string; name: string }>;
    topics: Array<{ id: string; name: string }>;
  };
}

interface SavedLayout {
  id: string;
  name: string;
  mode: string;
  positions: Record<string, { x: number; y: number }>;
}

const NODE_COLORS: Record<string, { border: string; bg: string; tag: string }> = {
  publication: { border: '#1d4ed8', bg: '#eff6ff', tag: 'Publication' },
  concept: { border: '#0f766e', bg: '#f0fdfa', tag: 'Concept' },
  theorem: { border: '#7c3aed', bg: '#f5f3ff', tag: 'Theorem' },
  definition: { border: '#0369a1', bg: '#f0f9ff', tag: 'Definition' },
  author: { border: '#b45309', bg: '#fffbeb', tag: 'Author' },
  topic: { border: '#475569', bg: '#f8fafc', tag: 'Topic' },
};

const COMMUNITY_DOTS = ['#1d4ed8', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#0369a1'];

export const ResearchGraphView: React.FC = () => {
  const queryClient = useQueryClient();
  const { openPaper, graphProjectId, clearGraphProject, pushToast, theme } = useAtlasStore();

  const [mode, setMode] = useState<'citation' | 'conceptual' | 'author' | 'theorem' | 'topic'>('citation');
  const [searchTerm, setSearchTerm] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [authorId, setAuthorId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [edgeTypeFilter, setEdgeTypeFilter] = useState('');

  // Shortest path state
  const [pathStart, setPathStart] = useState('');
  const [pathEnd, setPathEnd] = useState('');
  const [highlightedPath, setHighlightedPath] = useState<{ nodeIds: string[]; edgeIds: string[] } | null>(null);

  // Selected element for inspector
  const [selectedNode, setSelectedNode] = useState<GraphNodeDTO | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdgeDTO | null>(null);
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());

  // Modals
  const [saveLayoutOpen, setSaveLayoutOpen] = useState(false);
  const [layoutName, setLayoutName] = useState('');
  const [addEdgeOpen, setAddEdgeOpen] = useState(false);
  const [newEdgeForm, setNewEdgeForm] = useState({
    sourceNodeId: '',
    targetNodeId: '',
    edgeType: 'EXTENDS',
    description: '',
    quotation: '',
  });

  const queryParams = useMemo(() => {
    const p = new URLSearchParams({ mode });
    if (graphProjectId) p.set('projectId', graphProjectId);
    if (yearFrom) p.set('yearFrom', yearFrom);
    if (yearTo) p.set('yearTo', yearTo);
    if (authorId) p.set('authorId', authorId);
    if (topicId) p.set('topicId', topicId);
    if (edgeTypeFilter) p.set('edgeTypes', edgeTypeFilter);
    return p.toString();
  }, [mode, graphProjectId, yearFrom, yearTo, authorId, topicId, edgeTypeFilter]);

  const { data, isLoading } = useQuery({
    queryKey: ['graph', queryParams],
    queryFn: () => apiRequest<GraphResponse>(`/api/graph?${queryParams}`),
  });

  const { data: layoutsData } = useQuery({
    queryKey: ['graph-layouts'],
    queryFn: () => apiRequest<{ layouts: SavedLayout[] }>('/api/graph/layouts'),
  });

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Sync fetched graph into React Flow nodes & edges
  useEffect(() => {
    if (!data) return;
    const isDark = theme === 'dark';
    const q = searchTerm.trim().toLowerCase();

    // Hide nodes whose parent is collapsed
    const hiddenByCollapse = new Set<string>();
    for (const colId of collapsedNodes) {
      for (const e of data.edges) {
        if (e.source === colId && e.target !== colId) {
          hiddenByCollapse.add(e.target);
        }
      }
    }

    const pathNodeSet = new Set(highlightedPath?.nodeIds ?? []);
    const pathEdgeSet = new Set(highlightedPath?.edgeIds ?? []);

    const mappedNodes: Node[] = data.nodes
      .filter((n) => !hiddenByCollapse.has(n.id))
      .map((n) => {
        const styleCfg = NODE_COLORS[n.nodeType] ?? NODE_COLORS['publication'];
        const isMatch = q.length > 0 && (n.label.toLowerCase().includes(q) || (n.subtitle ?? '').toLowerCase().includes(q));
        const inPath = pathNodeSet.has(n.id);
        const communityIdx = Number(n.metadata['community'] ?? 0) % COMMUNITY_DOTS.length;

        return {
          id: n.id,
          position: n.position,
          data: {
            label: (
              <div className="w-[220px] text-left">
                <div className="flex items-center justify-between gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  <span>{styleCfg.tag}</span>
                  <span className="font-mono tabular-nums">
                    C{communityIdx + 1} · PR {Number(n.metadata['pageRank'] ?? 0).toFixed(2)}
                  </span>
                </div>
                <div className="mt-1 line-clamp-2 text-xs font-semibold leading-snug text-slate-900 dark:text-slate-100">
                  {n.label}
                </div>
                {n.subtitle && (
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {n.subtitle}
                  </div>
                )}
              </div>
            ),
            raw: n,
          },
          style: {
            background: isDark ? '#0f172a' : '#ffffff',
            border: `${inPath || isMatch ? 2.5 : 1.5}px solid ${
              inPath ? '#dc2626' : isMatch ? '#d97706' : styleCfg.border
            }`,
            borderRadius: 8,
            padding: '8px 10px',
            boxShadow: inPath
              ? '0 0 0 3px rgba(220, 38, 38, 0.2)'
              : isMatch
              ? '0 0 0 3px rgba(217, 119, 6, 0.2)'
              : '0 1px 2px rgba(15, 23, 42, 0.06)',
            opacity: q && !isMatch ? 0.45 : 1,
          },
        };
      });

    const visibleIds = new Set(mappedNodes.map((n) => n.id));
    const mappedEdges: Edge[] = data.edges
      .filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
      .map((e) => {
        const inPath = pathEdgeSet.has(e.id);
        const isCitation = e.category === 'citation';
        const stroke = inPath
          ? '#dc2626'
          : isCitation
          ? isDark
            ? '#64748b'
            : '#475569'
          : e.userVerified
          ? '#2563eb'
          : '#d97706';

        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.edgeType,
          animated: inPath,
          data: { raw: e },
          markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 16, height: 16 },
          style: {
            stroke,
            strokeWidth: inPath ? 2.8 : 1.5,
            strokeDasharray: isCitation ? undefined : '5 4',
          },
          labelStyle: {
            fill: isDark ? '#cbd5e1' : '#334155',
            fontSize: 10,
            fontWeight: 500,
          },
          labelBgStyle: {
            fill: isDark ? '#0f172a' : '#ffffff',
            fillOpacity: 0.9,
          },
        };
      });

    setRfNodes(mappedNodes);
    setRfEdges(mappedEdges);
  }, [data, theme, searchTerm, highlightedPath, collapsedNodes, setRfNodes, setRfEdges]);

  const shortestPathMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ path: { nodeIds: string[]; edgeIds: string[] } | null }>(
        '/api/graph/shortest-path',
        {
          method: 'POST',
          body: JSON.stringify({
            mode,
            startNodeId: pathStart,
            endNodeId: pathEnd,
            projectId: graphProjectId ?? undefined,
          }),
        }
      ),
    onSuccess: (res) => {
      if (!res.path) {
        setHighlightedPath(null);
        pushToast('info', 'No path connects the two selected nodes in this graph view.');
      } else {
        setHighlightedPath(res.path);
        pushToast(
          'success',
          `Highlighted shortest path (${res.path.nodeIds.length - 1} hops).`
        );
      }
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const saveLayoutMutation = useMutation({
    mutationFn: () => {
      const positions: Record<string, { x: number; y: number }> = {};
      for (const n of rfNodes) {
        positions[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
      }
      return apiRequest('/api/graph/layouts', {
        method: 'POST',
        body: JSON.stringify({
          name: layoutName,
          mode,
          projectId: graphProjectId,
          positions,
          filters: { yearFrom, yearTo, authorId, topicId, edgeTypeFilter },
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['graph-layouts'] });
      setSaveLayoutOpen(false);
      setLayoutName('');
      pushToast('success', 'Graph layout saved to PostgreSQL.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const addEdgeMutation = useMutation({
    mutationFn: () => {
      const src = data?.nodes.find((n) => n.id === newEdgeForm.sourceNodeId);
      const dst = data?.nodes.find((n) => n.id === newEdgeForm.targetNodeId);
      if (!src || !dst) throw new Error('Select valid source and target nodes.');
      return apiRequest('/api/graph/edges', {
        method: 'POST',
        body: JSON.stringify({
          sourceEntityId: src.entityId,
          sourceNodeType: src.nodeType,
          targetEntityId: dst.entityId,
          targetNodeType: dst.nodeType,
          edgeType: newEdgeForm.edgeType,
          description: newEdgeForm.description,
          quotation: newEdgeForm.quotation || undefined,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['graph'] });
      setAddEdgeOpen(false);
      setNewEdgeForm({
        sourceNodeId: '',
        targetNodeId: '',
        edgeType: 'EXTENDS',
        description: '',
        quotation: '',
      });
      pushToast('success', 'Verified semantic relationship added to graph.');
    },
    onError: (err: Error) => pushToast('error', err.message),
  });

  const verifyEdgeMutation = useMutation({
    mutationFn: ({ dbEdgeId, userVerified }: { dbEdgeId: string; userVerified: boolean }) =>
      apiRequest(`/api/graph/edges/${dbEdgeId}`, {
        method: 'PATCH',
        body: JSON.stringify({ userVerified }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['graph'] });
      pushToast('success', 'Edge verification status updated.');
    },
  });

  const applySavedLayout = (layout: SavedLayout) => {
    setRfNodes((nds) =>
      nds.map((n) => (layout.positions[n.id] ? { ...n, position: layout.positions[n.id] } : n))
    );
    pushToast('info', `Applied saved layout "${layout.name}".`);
  };

  const handleExportGraph = () => {
    if (!data) return;
    downloadTextFile(
      `research-atlas-graph-${mode}.json`,
      JSON.stringify({ mode, exportedAt: new Date().toISOString(), ...data }, null, 2),
      'application/json'
    );
    pushToast('success', 'Exported graph data as JSON.');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Interactive Research Knowledge Graph
            </h1>
            {graphProjectId && (
              <Button size="sm" variant="secondary" onClick={clearGraphProject}>
                Project Scope Active <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Solid edges indicate bibliographic citations; dashed edges indicate semantic
            relationships with source passages and verification status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setAddEdgeOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Relation
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setSaveLayoutOpen(true)}>
            <Save className="h-3.5 w-3.5" />
            Save Layout
          </Button>
          <Button size="sm" variant="secondary" onClick={handleExportGraph}>
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </Button>
        </div>
      </div>

      {/* Mode Switcher + Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-950">
          {(
            [
              { id: 'citation', label: 'Citation' },
              { id: 'conceptual', label: 'Conceptual' },
              { id: 'author', label: 'Author Collaboration' },
              { id: 'theorem', label: 'Theorem Dependency' },
              { id: 'topic', label: 'Research Topic' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setHighlightedPath(null);
                setSelectedNode(null);
                setSelectedEdge(null);
              }}
              className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                mode === m.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search nodes..."
            className="h-8 pl-8 text-xs"
          />
        </div>

        <Input
          type="number"
          placeholder="Year from"
          value={yearFrom}
          onChange={(e) => setYearFrom(e.target.value)}
          className="h-8 w-24 text-xs"
        />
        <Input
          type="number"
          placeholder="Year to"
          value={yearTo}
          onChange={(e) => setYearTo(e.target.value)}
          className="h-8 w-24 text-xs"
        />

        <Select
          value={topicId}
          onChange={(e) => setTopicId(e.target.value)}
          className="h-8 text-xs"
        >
          <option value="">All Topics</option>
          {(data?.filterOptions.topics ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>

        <Select
          value={authorId}
          onChange={(e) => setAuthorId(e.target.value)}
          className="h-8 text-xs"
        >
          <option value="">All Authors</option>
          {(data?.filterOptions.authors ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>

        <Select
          value={edgeTypeFilter}
          onChange={(e) => setEdgeTypeFilter(e.target.value)}
          className="h-8 text-xs"
        >
          <option value="">All Edge Types</option>
          {[
            'CITES',
            'EXTENDS',
            'GENERALIZES',
            'SPECIALIZES',
            'USES_METHOD',
            'INTRODUCES_CONCEPT',
            'PROVES',
            'CONTRADICTS',
            'APPLIES',
            'RELATED_TO',
          ].map((et) => (
            <option key={et} value={et}>
              {et}
            </option>
          ))}
        </Select>
      </div>

      {/* Shortest Path & Saved Layout Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <Route className="h-4 w-4 text-slate-400" />
          <span className="font-medium text-slate-700 dark:text-slate-300">Shortest Path:</span>
          <Select
            value={pathStart}
            onChange={(e) => setPathStart(e.target.value)}
            className="h-7 max-w-[200px] text-xs"
          >
            <option value="">Start node...</option>
            {(data?.nodes ?? []).map((n) => (
              <option key={n.id} value={n.id}>
                {n.label.slice(0, 42)}
              </option>
            ))}
          </Select>
          <span className="text-slate-400">to</span>
          <Select
            value={pathEnd}
            onChange={(e) => setPathEnd(e.target.value)}
            className="h-7 max-w-[200px] text-xs"
          >
            <option value="">Target node...</option>
            {(data?.nodes ?? []).map((n) => (
              <option key={n.id} value={n.id}>
                {n.label.slice(0, 42)}
              </option>
            ))}
          </Select>
          <Button
            size="sm"
            variant="secondary"
            disabled={!pathStart || !pathEnd || shortestPathMutation.isPending}
            onClick={() => shortestPathMutation.mutate()}
          >
            Find Connection
          </Button>
          {highlightedPath && (
            <Button size="sm" variant="ghost" onClick={() => setHighlightedPath(null)}>
              Clear Path
            </Button>
          )}
        </div>

        {(layoutsData?.layouts ?? []).filter((l) => l.mode === mode).length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Saved layouts:</span>
            {(layoutsData?.layouts ?? [])
              .filter((l) => l.mode === mode)
              .map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => applySavedLayout(l)}
                  className="text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  {l.name}
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Main Graph Canvas + Inspector */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="relative h-[620px] overflow-hidden rounded-lg border border-slate-200 bg-white lg:col-span-8 dark:border-slate-800 dark:bg-slate-950">
          {isLoading ? (
            <div className="p-6">
              <LoadingSkeleton rows={6} />
            </div>
          ) : (
            <ReactFlow
              nodes={rfNodes}
              edges={rfEdges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={(_e, node) => {
                setSelectedEdge(null);
                setSelectedNode((node.data as { raw?: GraphNodeDTO }).raw ?? null);
              }}
              onEdgeClick={(_e, edge) => {
                setSelectedNode(null);
                setSelectedEdge((edge.data as { raw?: GraphEdgeDTO }).raw ?? null);
              }}
              fitView
              fitViewOptions={{ padding: 0.22 }}
            >
              <Background
                color={theme === 'dark' ? '#1e293b' : '#e2e8f0'}
                gap={20}
                size={1}
              />
              <Controls />
              <MiniMap
                nodeStrokeWidth={2}
                maskColor={theme === 'dark' ? 'rgba(2,6,23,0.75)' : 'rgba(241,245,249,0.7)'}
              />
            </ReactFlow>
          )}
        </div>

        {/* Right Inspector & Analytics Panel */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {selectedNode
                ? 'Selected Node Inspector'
                : selectedEdge
                ? 'Selected Relationship Inspector'
                : 'Graph Analytics Summary'}
            </h2>

            {selectedNode ? (
              <div className="mt-3 space-y-3 text-sm">
                <div className="text-xs font-medium text-blue-700 capitalize dark:text-blue-400">
                  {selectedNode.nodeType}
                </div>
                <h3 className="font-display text-base font-semibold leading-snug text-slate-900 dark:text-white">
                  {selectedNode.label}
                </h3>
                {selectedNode.subtitle && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedNode.subtitle}
                  </p>
                )}

                {typeof selectedNode.metadata['definition'] === 'string' && (
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {selectedNode.metadata['definition']}
                  </p>
                )}

                {typeof selectedNode.metadata['content'] === 'string' && (
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {selectedNode.metadata['content']}
                  </p>
                )}

                {typeof selectedNode.metadata['latexExpression'] === 'string' &&
                  selectedNode.metadata['latexExpression'] && (
                    <div className="overflow-x-auto rounded border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
                      <MathRenderer
                        expression={selectedNode.metadata['latexExpression']}
                        displayMode
                      />
                    </div>
                  )}

                <dl className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                  <div>
                    <dt className="text-slate-500">PageRank</dt>
                    <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {Number(selectedNode.metadata['pageRank'] ?? 0).toFixed(4)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Degree Centrality</dt>
                    <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {Number(selectedNode.metadata['degreeCentrality'] ?? 0).toFixed(4)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Betweenness</dt>
                    <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {Number(selectedNode.metadata['betweennessCentrality'] ?? 0).toFixed(4)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Community</dt>
                    <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      Cluster {Number(selectedNode.metadata['community'] ?? 0) + 1}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  {selectedNode.paperId && (
                    <Button size="sm" onClick={() => openPaper(selectedNode.paperId!)}>
                      <BookOpen className="h-3.5 w-3.5" />
                      Open Paper
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setCollapsedNodes((prev) => {
                        const next = new Set(prev);
                        if (next.has(selectedNode.id)) next.delete(selectedNode.id);
                        else next.add(selectedNode.id);
                        return next;
                      });
                    }}
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    {collapsedNodes.has(selectedNode.id) ? 'Expand Branch' : 'Collapse Branch'}
                  </Button>
                </div>
              </div>
            ) : selectedEdge ? (
              <div className="mt-3 space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                    {selectedEdge.edgeType}
                  </span>
                  <span className="text-xs text-slate-500 capitalize">
                    {selectedEdge.category} edge
                  </span>
                </div>
                <ProvenanceLabel
                  originType={selectedEdge.originType}
                  confidence={selectedEdge.confidence}
                />
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {selectedEdge.description}
                </p>

                {selectedEdge.supportingPassages.length > 0 && (
                  <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <p className="text-xs font-medium text-slate-500">Supporting Source Passages</p>
                    {selectedEdge.supportingPassages.map((sp, idx) => (
                      <p key={idx} className="text-xs italic text-slate-600 dark:text-slate-400">
                        &ldquo;{sp.quotation}&rdquo;
                        {sp.pageNumber ? ` (p. ${sp.pageNumber})` : ''}
                      </p>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                  <span className="text-slate-500">
                    Verification:{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {selectedEdge.userVerified ? 'User verified' : 'Unverified'}
                    </strong>
                  </span>
                  {selectedEdge.dbEdgeId && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        verifyEdgeMutation.mutate({
                          dbEdgeId: selectedEdge.dbEdgeId!,
                          userVerified: !selectedEdge.userVerified,
                        })
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {selectedEdge.userVerified ? 'Mark Unverified' : 'Verify Edge'}
                    </Button>
                  )}
                </div>
              </div>
            ) : data ? (
              <div className="mt-3 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-slate-500">Nodes / Edges</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                      {data.metrics.nodeCount} / {data.metrics.edgeCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Communities / Components</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                      {data.metrics.communityCount} / {data.metrics.connectedComponentCount}
                    </p>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                  <p className="font-medium text-slate-700 dark:text-slate-300">
                    Top PageRank Influence Hubs
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {data.metrics.topPageRank.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-2">
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          {item.label}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {Number(item.score).toFixed(3)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                  <p className="font-medium text-slate-700 dark:text-slate-300">
                    Bridge Nodes (Betweenness Centrality)
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {data.metrics.topBetweenness.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-2">
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          {item.label}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {Number(item.score).toFixed(3)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <p className="font-medium text-slate-900 dark:text-slate-100">Legend</p>
            <div className="mt-2 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-6 bg-slate-600" />
                <span>Bibliographic citation / authorship</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-6 border-t-2 border-dashed border-blue-600" />
                <span>Verified semantic relationship</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-6 border-t-2 border-dashed border-amber-600" />
                <span>AI-inferred relationship (unverified)</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Save Layout Modal */}
      <Modal
        open={saveLayoutOpen}
        onClose={() => setSaveLayoutOpen(false)}
        title="Save Graph Layout"
        subtitle="Store current node coordinates and active filters to restore later."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (layoutName.trim()) saveLayoutMutation.mutate();
          }}
          className="space-y-4"
        >
          <Input
            value={layoutName}
            onChange={(e) => setLayoutName(e.target.value)}
            placeholder="e.g. Wiretap Lineage 1948–2009"
            required
          />
          <div className="flex justify-end">
            <Button type="submit" disabled={saveLayoutMutation.isPending}>
              Save Layout
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Semantic Relationship Modal */}
      <Modal
        open={addEdgeOpen}
        onClose={() => setAddEdgeOpen(false)}
        title="Add Evidence-Backed Relationship"
        subtitle="Connect two graph nodes with an explicit scientific relationship and source rationale."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addEdgeMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              value={newEdgeForm.sourceNodeId}
              onChange={(e) => setNewEdgeForm({ ...newEdgeForm, sourceNodeId: e.target.value })}
              required
            >
              <option value="">Source node...</option>
              {(data?.nodes ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  [{n.nodeType}] {n.label.slice(0, 48)}
                </option>
              ))}
            </Select>
            <Select
              value={newEdgeForm.targetNodeId}
              onChange={(e) => setNewEdgeForm({ ...newEdgeForm, targetNodeId: e.target.value })}
              required
            >
              <option value="">Target node...</option>
              {(data?.nodes ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  [{n.nodeType}] {n.label.slice(0, 48)}
                </option>
              ))}
            </Select>
          </div>
          <Select
            value={newEdgeForm.edgeType}
            onChange={(e) => setNewEdgeForm({ ...newEdgeForm, edgeType: e.target.value })}
            className="w-full"
          >
            {[
              'EXTENDS',
              'GENERALIZES',
              'SPECIALIZES',
              'USES_METHOD',
              'INTRODUCES_CONCEPT',
              'PROVES',
              'CONTRADICTS',
              'APPLIES',
              'RELATED_TO',
              'CITES',
            ].map((et) => (
              <option key={et} value={et}>
                {et}
              </option>
            ))}
          </Select>
          <Input
            placeholder="Relationship description *"
            value={newEdgeForm.description}
            onChange={(e) => setNewEdgeForm({ ...newEdgeForm, description: e.target.value })}
            required
          />
          <Input
            placeholder="Supporting source quotation (optional)"
            value={newEdgeForm.quotation}
            onChange={(e) => setNewEdgeForm({ ...newEdgeForm, quotation: e.target.value })}
          />
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={addEdgeMutation.isPending}>
              Add Relationship
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
