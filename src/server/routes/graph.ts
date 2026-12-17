import express from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  authors,
  citations,
  conceptRelationships,
  concepts,
  graphEdges,
  mathematicalResults,
  paperAuthors,
  paperConcepts,
  papers,
  paperTopics,
  projectConcepts,
  projectPapers,
  savedGraphLayouts,
  topics,
} from '../../db/schema.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  computeAllGraphMetrics,
  computeDeterministicLayout,
  findShortestPath,
  type AnalyticsEdge,
  type AnalyticsNode,
} from '../services/graphAlgorithms.ts';
import { logActivity } from '../services/seedCorpus.ts';

export const graphRouter = express.Router();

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

async function buildUserGraph(
  userId: string,
  options: {
    mode: string;
    projectId?: string;
    yearFrom?: number;
    yearTo?: number;
    authorId?: string;
    topicId?: string;
    edgeTypes?: string[];
  }
) {
  const [
    allPapers,
    allAuthors,
    allPaperAuthors,
    allTopics,
    allPaperTopics,
    allConcepts,
    allConceptRels,
    allPaperConcepts,
    allCitations,
    allMathResults,
    allSemanticEdges,
    projPaperRows,
    projConceptRows,
  ] = await Promise.all([
    db.select().from(papers).where(eq(papers.userId, userId)),
    db.select().from(authors).where(eq(authors.userId, userId)),
    db.select().from(paperAuthors),
    db.select().from(topics).where(eq(topics.userId, userId)),
    db.select().from(paperTopics),
    db.select().from(concepts).where(eq(concepts.userId, userId)),
    db.select().from(conceptRelationships).where(eq(conceptRelationships.userId, userId)),
    db.select().from(paperConcepts),
    db.select().from(citations).where(eq(citations.userId, userId)),
    db.select().from(mathematicalResults).where(eq(mathematicalResults.userId, userId)),
    db.select().from(graphEdges).where(eq(graphEdges.userId, userId)),
    options.projectId
      ? db.select().from(projectPapers).where(eq(projectPapers.projectId, options.projectId))
      : Promise.resolve([]),
    options.projectId
      ? db.select().from(projectConcepts).where(eq(projectConcepts.projectId, options.projectId))
      : Promise.resolve([]),
  ]);

  const userPaperIds = new Set(allPapers.map((p) => p.id));
  const filteredPapers = allPapers.filter((p) => {
    if (options.projectId && !projPaperRows.some((pp) => pp.paperId === p.id)) return false;
    if (options.yearFrom && p.publicationYear && p.publicationYear < options.yearFrom) return false;
    if (options.yearTo && p.publicationYear && p.publicationYear > options.yearTo) return false;
    if (
      options.authorId &&
      !allPaperAuthors.some((pa) => pa.paperId === p.id && pa.authorId === options.authorId)
    )
      return false;
    if (
      options.topicId &&
      !allPaperTopics.some((pt) => pt.paperId === p.id && pt.topicId === options.topicId)
    )
      return false;
    return true;
  });

  const activePaperIds = new Set(filteredPapers.map((p) => p.id));
  const authorById = new Map(allAuthors.map((a) => [a.id, a]));
  const topicById = new Map(allTopics.map((t) => [t.id, t]));
  const conceptById = new Map(allConcepts.map((c) => [c.id, c]));

  const nodesMap = new Map<string, Omit<GraphNodeDTO, 'position'>>();
  const edgesList: GraphEdgeDTO[] = [];
  const edgeKeys = new Set<string>();

  const addNode = (node: Omit<GraphNodeDTO, 'position'>) => {
    if (!nodesMap.has(node.id)) nodesMap.set(node.id, node);
  };

  const addEdge = (edge: GraphEdgeDTO) => {
    if (options.edgeTypes && options.edgeTypes.length > 0 && !options.edgeTypes.includes(edge.edgeType)) {
      return;
    }
    const key = `${edge.source}|${edge.target}|${edge.edgeType}`;
    if (!edgeKeys.has(key) && nodesMap.has(edge.source) && nodesMap.has(edge.target)) {
      edgeKeys.add(key);
      edgesList.push(edge);
    }
  };

  const paperAuthorNames = (paperId: string) =>
    allPaperAuthors
      .filter((pa) => pa.paperId === paperId)
      .sort((a, b) => a.position - b.position)
      .map((pa) => authorById.get(pa.authorId)?.name)
      .filter(Boolean)
      .join(', ');

  const mode = options.mode || 'citation';

  if (mode === 'citation') {
    for (const p of filteredPapers) {
      addNode({
        id: `pub:${p.id}`,
        entityId: p.id,
        nodeType: 'publication',
        label: p.title,
        subtitle: `${paperAuthorNames(p.id) || 'Unknown'} (${p.publicationYear ?? 'n.d.'})`,
        year: p.publicationYear,
        paperId: p.id,
        metadata: {
          doi: p.doi,
          arxivId: p.arxivId,
          journal: p.journal,
          citationCount: p.citationCount,
          readingStatus: p.readingStatus,
        },
      });
    }

    for (const c of allCitations) {
      if (c.citedPaperId && activePaperIds.has(c.citingPaperId) && activePaperIds.has(c.citedPaperId)) {
        addEdge({
          id: `cite:${c.id}`,
          source: `pub:${c.citingPaperId}`,
          target: `pub:${c.citedPaperId}`,
          edgeType: 'CITES',
          category: 'citation',
          description: c.contextPassage || 'Direct bibliographic citation',
          supportingPassages: c.contextPassage
            ? [{ paperId: c.citingPaperId, pageNumber: c.pageNumber ?? undefined, quotation: c.contextPassage }]
            : [],
          confidence: 1.0,
          originType: 'citation',
          userVerified: c.verificationStatus === 'verified',
        });
      }
    }

    for (const se of allSemanticEdges) {
      if (
        se.sourceNodeType === 'publication' &&
        se.targetNodeType === 'publication' &&
        activePaperIds.has(se.sourceEntityId) &&
        activePaperIds.has(se.targetEntityId)
      ) {
        addEdge({
          id: `sem:${se.id}`,
          dbEdgeId: se.id,
          source: `pub:${se.sourceEntityId}`,
          target: `pub:${se.targetEntityId}`,
          edgeType: se.edgeType,
          category: 'semantic',
          description: se.description,
          supportingPassages: se.supportingPassages ?? [],
          confidence: se.confidence,
          originType: se.originType,
          userVerified: se.userVerified,
        });
      }
    }
  } else if (mode === 'conceptual') {
    const allowedConceptIds = new Set(
      options.projectId
        ? projConceptRows.map((pc) => pc.conceptId)
        : allConcepts.map((c) => c.id)
    );
    // Also include concepts linked to filtered papers
    for (const pc of allPaperConcepts) {
      if (activePaperIds.has(pc.paperId)) allowedConceptIds.add(pc.conceptId);
    }

    for (const c of allConcepts) {
      if (!allowedConceptIds.has(c.id)) continue;
      addNode({
        id: `concept:${c.id}`,
        entityId: c.id,
        nodeType: 'concept',
        label: c.canonicalName,
        subtitle: c.mathematicalExpression ? 'Formal mathematical concept' : 'Scientific concept',
        metadata: {
          definition: c.definition,
          mathematicalExpression: c.mathematicalExpression,
          equivalentTerminology: c.equivalentTerminology,
          verificationStatus: c.verificationStatus,
        },
      });
    }

    for (const p of filteredPapers) {
      addNode({
        id: `pub:${p.id}`,
        entityId: p.id,
        nodeType: 'publication',
        label: p.title,
        subtitle: `${paperAuthorNames(p.id)} (${p.publicationYear ?? 'n.d.'})`,
        year: p.publicationYear,
        paperId: p.id,
        metadata: { journal: p.journal, doi: p.doi, citationCount: p.citationCount },
      });
    }

    for (const rel of allConceptRels) {
      if (allowedConceptIds.has(rel.sourceConceptId) && allowedConceptIds.has(rel.targetConceptId)) {
        addEdge({
          id: `crel:${rel.id}`,
          source: `concept:${rel.sourceConceptId}`,
          target: `concept:${rel.targetConceptId}`,
          edgeType: rel.relationshipType,
          category: 'semantic',
          description: rel.description,
          supportingPassages: rel.supportingPassage
            ? [{ paperId: rel.sourcePaperId ?? undefined, quotation: rel.supportingPassage }]
            : [],
          confidence: rel.confidence,
          originType: rel.originType,
          userVerified: rel.userVerified,
        });
      }
    }

    for (const pc of allPaperConcepts) {
      if (activePaperIds.has(pc.paperId) && allowedConceptIds.has(pc.conceptId)) {
        addEdge({
          id: `pcon:${pc.id}`,
          source: `pub:${pc.paperId}`,
          target: `concept:${pc.conceptId}`,
          edgeType: pc.role === 'introduces' ? 'INTRODUCES_CONCEPT' : 'APPLIES',
          category: 'semantic',
          description: `Paper ${pc.role} ${conceptById.get(pc.conceptId)?.canonicalName ?? 'concept'}`,
          supportingPassages: pc.passage
            ? [{ paperId: pc.paperId, pageNumber: pc.pageNumber ?? undefined, quotation: pc.passage }]
            : [],
          confidence: 0.92,
          originType: 'directly_extracted',
          userVerified: true,
        });
      }
    }
  } else if (mode === 'author') {
    for (const p of filteredPapers) {
      addNode({
        id: `pub:${p.id}`,
        entityId: p.id,
        nodeType: 'publication',
        label: p.title,
        subtitle: String(p.publicationYear ?? ''),
        year: p.publicationYear,
        paperId: p.id,
        metadata: { journal: p.journal, doi: p.doi },
      });
      const pAuthors = allPaperAuthors.filter((pa) => pa.paperId === p.id);
      for (const pa of pAuthors) {
        const a = authorById.get(pa.authorId);
        if (!a) continue;
        addNode({
          id: `author:${a.id}`,
          entityId: a.id,
          nodeType: 'author',
          label: a.name,
          subtitle: a.affiliation || 'Researcher',
          metadata: { orcid: a.orcid },
        });
        addEdge({
          id: `auth:${pa.id}`,
          source: `pub:${p.id}`,
          target: `author:${a.id}`,
          edgeType: 'AUTHORED_BY',
          category: 'citation',
          description: `Authored by ${a.name}`,
          supportingPassages: [],
          confidence: 1.0,
          originType: 'citation',
          userVerified: true,
        });
      }
      // Co-author collaboration edges
      for (let i = 0; i < pAuthors.length; i++) {
        for (let j = i + 1; j < pAuthors.length; j++) {
          addEdge({
            id: `coauth:${p.id}:${pAuthors[i].authorId}:${pAuthors[j].authorId}`,
            source: `author:${pAuthors[i].authorId}`,
            target: `author:${pAuthors[j].authorId}`,
            edgeType: 'RELATED_TO',
            category: 'citation',
            description: `Co-authored "${p.title}"`,
            supportingPassages: [],
            confidence: 1.0,
            originType: 'citation',
            userVerified: true,
          });
        }
      }
    }
  } else if (mode === 'theorem') {
    const activeMath = allMathResults.filter((m) => activePaperIds.has(m.paperId));
    for (const p of filteredPapers) {
      addNode({
        id: `pub:${p.id}`,
        entityId: p.id,
        nodeType: 'publication',
        label: p.title,
        subtitle: `${paperAuthorNames(p.id)} (${p.publicationYear ?? ''})`,
        year: p.publicationYear,
        paperId: p.id,
        metadata: { journal: p.journal, doi: p.doi },
      });
    }
    for (const m of activeMath) {
      addNode({
        id: `math:${m.id}`,
        entityId: m.id,
        nodeType: m.kind === 'definition' ? 'definition' : 'theorem',
        label: m.label ? `${m.label}: ${m.title}` : m.title,
        subtitle: `${m.kind} · p. ${m.pageNumber ?? '?'}`,
        paperId: m.paperId,
        metadata: {
          kind: m.kind,
          latexExpression: m.latexExpression,
          assumptions: m.assumptions,
          content: m.content,
          pageNumber: m.pageNumber,
          originType: m.originType,
          verificationStatus: m.verificationStatus,
        },
      });
      addEdge({
        id: `proves:${m.id}`,
        source: `pub:${m.paperId}`,
        target: `math:${m.id}`,
        edgeType: 'PROVES',
        category: 'semantic',
        description: `${m.kind} extracted from ${m.section || 'paper'} (p. ${m.pageNumber ?? '?'})`,
        supportingPassages: m.sourcePassage
          ? [{ paperId: m.paperId, pageNumber: m.pageNumber ?? undefined, quotation: m.sourcePassage }]
          : [],
        confidence: m.confidence,
        originType: m.originType,
        userVerified: m.verificationStatus === 'approved',
      });
    }
    // Also connect citing publications in theorem mode to show lineage
    for (const c of allCitations) {
      if (c.citedPaperId && activePaperIds.has(c.citingPaperId) && activePaperIds.has(c.citedPaperId)) {
        addEdge({
          id: `tcite:${c.id}`,
          source: `pub:${c.citingPaperId}`,
          target: `pub:${c.citedPaperId}`,
          edgeType: 'CITES',
          category: 'citation',
          description: c.contextPassage || 'Builds on cited publication results',
          supportingPassages: c.contextPassage
            ? [{ paperId: c.citingPaperId, pageNumber: c.pageNumber ?? undefined, quotation: c.contextPassage }]
            : [],
          confidence: 1.0,
          originType: 'citation',
          userVerified: true,
        });
      }
    }
  } else if (mode === 'topic') {
    for (const t of allTopics) {
      addNode({
        id: `topic:${t.id}`,
        entityId: t.id,
        nodeType: 'topic',
        label: t.name,
        subtitle: t.discipline,
        metadata: { description: t.description, discipline: t.discipline },
      });
    }
    for (const p of filteredPapers) {
      addNode({
        id: `pub:${p.id}`,
        entityId: p.id,
        nodeType: 'publication',
        label: p.title,
        subtitle: `${paperAuthorNames(p.id)} (${p.publicationYear ?? ''})`,
        year: p.publicationYear,
        paperId: p.id,
        metadata: { journal: p.journal, doi: p.doi },
      });
    }
    for (const pt of allPaperTopics) {
      if (activePaperIds.has(pt.paperId) && topicById.has(pt.topicId)) {
        addEdge({
          id: `ptop:${pt.id}`,
          source: `pub:${pt.paperId}`,
          target: `topic:${pt.topicId}`,
          edgeType: 'RELATED_TO',
          category: 'semantic',
          description: `Categorized under ${topicById.get(pt.topicId)?.name}`,
          supportingPassages: [],
          confidence: 1.0,
          originType: 'directly_extracted',
          userVerified: true,
        });
      }
    }
  }

  // Include any custom user-created semantic edges matching visible nodes
  for (const se of allSemanticEdges) {
    const srcPrefix = se.sourceNodeType === 'publication' ? 'pub' : se.sourceNodeType;
    const dstPrefix = se.targetNodeType === 'publication' ? 'pub' : se.targetNodeType;
    addEdge({
      id: `custom:${se.id}`,
      dbEdgeId: se.id,
      source: `${srcPrefix}:${se.sourceEntityId}`,
      target: `${dstPrefix}:${se.targetEntityId}`,
      edgeType: se.edgeType,
      category: 'semantic',
      description: se.description,
      supportingPassages: se.supportingPassages ?? [],
      confidence: se.confidence,
      originType: se.originType,
      userVerified: se.userVerified,
    });
  }

  const rawNodes = Array.from(nodesMap.values());
  const analyticsNodes: AnalyticsNode[] = rawNodes.map((n) => ({
    id: n.id,
    nodeType: n.nodeType,
    label: n.label,
    year: n.year,
  }));
  const analyticsEdges: AnalyticsEdge[] = edgesList.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    edgeType: e.edgeType,
  }));

  const metrics = computeAllGraphMetrics(analyticsNodes, analyticsEdges);
  const layoutPositions = computeDeterministicLayout(analyticsNodes, mode);

  const nodes: GraphNodeDTO[] = rawNodes.map((n) => ({
    ...n,
    position: layoutPositions[n.id] ?? { x: 100, y: 100 },
    metadata: {
      ...n.metadata,
      degreeCentrality: metrics.degreeCentrality[n.id] ?? 0,
      betweennessCentrality: metrics.betweennessCentrality[n.id] ?? 0,
      pageRank: metrics.pageRank[n.id] ?? 0,
      community: metrics.communities[n.id] ?? 0,
    },
  }));

  return {
    nodes,
    edges: edgesList,
    metrics: {
      nodeCount: nodes.length,
      edgeCount: edgesList.length,
      communityCount: new Set(Object.values(metrics.communities)).size,
      connectedComponentCount: metrics.connectedComponents.length,
      topPageRank: [...nodes]
        .sort((a, b) => Number(b.metadata['pageRank'] ?? 0) - Number(a.metadata['pageRank'] ?? 0))
        .slice(0, 5)
        .map((n) => ({ id: n.id, label: n.label, score: n.metadata['pageRank'] })),
      topBetweenness: [...nodes]
        .sort(
          (a, b) =>
            Number(b.metadata['betweennessCentrality'] ?? 0) -
            Number(a.metadata['betweennessCentrality'] ?? 0)
        )
        .slice(0, 5)
        .map((n) => ({ id: n.id, label: n.label, score: n.metadata['betweennessCentrality'] })),
    },
    filterOptions: {
      authors: allAuthors.filter((a) => allPaperAuthors.some((pa) => pa.authorId === a.id && userPaperIds.has(pa.paperId))),
      topics: allTopics,
    },
  };
}

// GET /api/graph
graphRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUserId!;
    const mode = String(req.query['mode'] || 'citation');
    const projectId = req.query['projectId'] ? String(req.query['projectId']) : undefined;
    const yearFrom = req.query['yearFrom'] ? parseInt(String(req.query['yearFrom']), 10) : undefined;
    const yearTo = req.query['yearTo'] ? parseInt(String(req.query['yearTo']), 10) : undefined;
    const authorId = req.query['authorId'] ? String(req.query['authorId']) : undefined;
    const topicId = req.query['topicId'] ? String(req.query['topicId']) : undefined;
    const edgeTypes = req.query['edgeTypes']
      ? String(req.query['edgeTypes'])
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    const data = await buildUserGraph(userId, {
      mode,
      projectId,
      yearFrom: Number.isNaN(yearFrom) ? undefined : yearFrom,
      yearTo: Number.isNaN(yearTo) ? undefined : yearTo,
      authorId,
      topicId,
      edgeTypes,
    });

    res.json(data);
  } catch (error) {
    console.error('Graph build error:', error);
    res.status(500).json({ error: 'Failed to build knowledge graph.' });
  }
});

// POST /api/graph/shortest-path
const pathSchema = z.object({
  mode: z.string().default('conceptual'),
  startNodeId: z.string().min(3),
  endNodeId: z.string().min(3),
  projectId: z.string().optional(),
});

graphRouter.post('/shortest-path', async (req: AuthRequest, res) => {
  try {
    const parsed = pathSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select both a start node and a target node.' });
      return;
    }
    const userId = req.dbUserId!;
    const g = await buildUserGraph(userId, {
      mode: parsed.data.mode,
      projectId: parsed.data.projectId,
    });
    const path = findShortestPath(
      g.nodes.map((n) => ({ id: n.id, nodeType: n.nodeType, label: n.label })),
      g.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, edgeType: e.edgeType })),
      parsed.data.startNodeId,
      parsed.data.endNodeId
    );
    res.json({ path });
  } catch (error) {
    console.error('Shortest path error:', error);
    res.status(500).json({ error: 'Failed to compute shortest path.' });
  }
});

// POST /api/graph/edges (Create verified/evidence-backed semantic edge)
const createEdgeSchema = z.object({
  sourceEntityId: z.string().uuid(),
  sourceNodeType: z.string(),
  targetEntityId: z.string().uuid(),
  targetNodeType: z.string(),
  edgeType: z.enum([
    'CITES',
    'CITED_BY',
    'AUTHORED_BY',
    'EXTENDS',
    'GENERALIZES',
    'SPECIALIZES',
    'USES_METHOD',
    'INTRODUCES_CONCEPT',
    'PROVES',
    'CONTRADICTS',
    'APPLIES',
    'RELATED_TO',
  ]),
  description: z.string().min(3),
  quotation: z.string().optional(),
  pageNumber: z.number().int().optional(),
  confidence: z.number().min(0).max(1).default(1.0),
});

graphRouter.post('/edges', async (req: AuthRequest, res) => {
  try {
    const parsed = createEdgeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid relationship payload.' });
      return;
    }
    const userId = req.dbUserId!;
    const d = parsed.data;
    const [created] = await db
      .insert(graphEdges)
      .values({
        userId,
        sourceEntityId: d.sourceEntityId,
        sourceNodeType: d.sourceNodeType,
        targetEntityId: d.targetEntityId,
        targetNodeType: d.targetNodeType,
        edgeType: d.edgeType,
        description: d.description,
        supportingPassages: d.quotation
          ? [{ pageNumber: d.pageNumber, quotation: d.quotation }]
          : [],
        confidence: d.confidence,
        originType: 'user_created',
        userVerified: true,
      })
      .returning();

    await logActivity(userId, 'graph_edge_verified', 'graph_edge', `Added ${d.edgeType} relationship`, created.id);
    res.status(201).json({ edge: created });
  } catch (error) {
    console.error('Create graph edge error:', error);
    res.status(500).json({ error: 'Failed to create graph relationship.' });
  }
});

// PATCH /api/graph/edges/:id (Verify or update semantic edge)
graphRouter.patch('/edges/:id', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUserId!;
    const edgeId = String(req.params.id);
    const schema = z.object({
      userVerified: z.boolean().optional(),
      description: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid edge update.' });
      return;
    }
    const [updated] = await db
      .update(graphEdges)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(graphEdges.id, edgeId), eq(graphEdges.userId, userId)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Edge not found.' });
      return;
    }
    res.json({ edge: updated });
  } catch (error) {
    console.error('Update graph edge error:', error);
    res.status(500).json({ error: 'Failed to update relationship.' });
  }
});

// GET & POST /api/graph/layouts
graphRouter.get('/layouts', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUserId!;
    const layouts = await db
      .select()
      .from(savedGraphLayouts)
      .where(eq(savedGraphLayouts.userId, userId));
    res.json({ layouts });
  } catch (error) {
    console.error('Load layouts error:', error);
    res.status(500).json({ error: 'Failed to load saved layouts.' });
  }
});

graphRouter.post('/layouts', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      mode: z.string(),
      projectId: z.string().uuid().optional().nullable(),
      positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
      filters: z.record(z.string(), z.unknown()).default({}),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid layout payload.' });
      return;
    }
    const userId = req.dbUserId!;
    const [saved] = await db
      .insert(savedGraphLayouts)
      .values({
        userId,
        name: parsed.data.name,
        mode: parsed.data.mode,
        projectId: parsed.data.projectId ?? null,
        positions: parsed.data.positions,
        filters: parsed.data.filters,
      })
      .returning();
    res.status(201).json({ layout: saved });
  } catch (error) {
    console.error('Save layout error:', error);
    res.status(500).json({ error: 'Failed to save graph layout.' });
  }
});
