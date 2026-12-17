import express from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  conceptRelationships,
  concepts,
  embeddings,
  mathematicalResults,
  paperConcepts,
  papers,
  topics,
} from '../../db/schema.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import { cosineSimilarity, lexicalMathScore, llmProvider } from '../ai/provider.ts';
import { logActivity } from '../services/seedCorpus.ts';

export const conceptsRouter = express.Router();

// GET /api/concepts
conceptsRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUserId!;
    const [allConcepts, allRels, allPaperConcepts, allPapers, allMath, allTopics] =
      await Promise.all([
        db.select().from(concepts).where(eq(concepts.userId, userId)).orderBy(concepts.canonicalName),
        db.select().from(conceptRelationships).where(eq(conceptRelationships.userId, userId)),
        db.select().from(paperConcepts),
        db.select({ id: papers.id, title: papers.title, publicationYear: papers.publicationYear, doi: papers.doi }).from(papers).where(eq(papers.userId, userId)),
        db.select().from(mathematicalResults).where(eq(mathematicalResults.userId, userId)),
        db.select().from(topics).where(eq(topics.userId, userId)),
      ]);

    const paperMap = new Map(allPapers.map((p) => [p.id, p]));
    const conceptMap = new Map(allConcepts.map((c) => [c.id, c]));

    const enriched = allConcepts.map((c) => {
      const links = allPaperConcepts.filter((pc) => pc.conceptId === c.id);
      const introducingPapers = links
        .filter((l) => l.role === 'introduces')
        .map((l) => paperMap.get(l.paperId))
        .filter(Boolean);
      const applyingPapers = links
        .filter((l) => l.role !== 'introduces')
        .map((l) => paperMap.get(l.paperId))
        .filter(Boolean);

      const related = allRels
        .filter((r) => r.sourceConceptId === c.id || r.targetConceptId === c.id)
        .map((r) => {
          const isOutgoing = r.sourceConceptId === c.id;
          const otherId = isOutgoing ? r.targetConceptId : r.sourceConceptId;
          const other = conceptMap.get(otherId);
          return {
            id: r.id,
            direction: isOutgoing ? 'outgoing' : 'incoming',
            relationshipType: r.relationshipType,
            description: r.description,
            confidence: r.confidence,
            userVerified: r.userVerified,
            conceptId: otherId,
            conceptName: other?.canonicalName ?? 'Unknown',
          };
        });

      const parentConcept = c.parentConceptId ? conceptMap.get(c.parentConceptId) ?? null : null;
      const childConcepts = allConcepts
        .filter((child) => child.parentConceptId === c.id)
        .map((child) => ({ id: child.id, canonicalName: child.canonicalName }));

      const nameLower = c.canonicalName.toLowerCase();
      const relatedTheorems = allMath
        .filter(
          (m) =>
            m.title.toLowerCase().includes(nameLower) ||
            m.content.toLowerCase().includes(nameLower) ||
            links.some((l) => l.paperId === m.paperId)
        )
        .slice(0, 6)
        .map((m) => ({
          id: m.id,
          paperId: m.paperId,
          paperTitle: paperMap.get(m.paperId)?.title ?? '',
          kind: m.kind,
          label: m.label,
          title: m.title,
          latexExpression: m.latexExpression,
          pageNumber: m.pageNumber,
        }));

      return {
        ...c,
        parentConcept: parentConcept
          ? { id: parentConcept.id, canonicalName: parentConcept.canonicalName }
          : null,
        childConcepts,
        introducingPapers,
        applyingPapers,
        relatedConcepts: related,
        relatedTheorems,
      };
    });

    res.json({ concepts: enriched, topics: allTopics });
  } catch (error) {
    console.error('Error loading concepts:', error);
    res.status(500).json({ error: 'Failed to load scientific concepts.' });
  }
});

// POST /api/concepts
const createConceptSchema = z.object({
  canonicalName: z.string().min(2).max(160),
  definition: z.string().min(3),
  mathematicalExpression: z.string().optional().nullable(),
  equivalentTerminology: z.array(z.string()).default([]),
  parentConceptId: z.string().uuid().optional().nullable(),
  userNotes: z.string().default(''),
  introducingPaperId: z.string().uuid().optional().nullable(),
});

conceptsRouter.post('/', async (req: AuthRequest, res) => {
  try {
    const parsed = createConceptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid concept name and definition.' });
      return;
    }
    const userId = req.dbUserId!;
    const d = parsed.data;
    const [created] = await db
      .insert(concepts)
      .values({
        userId,
        canonicalName: d.canonicalName.trim(),
        definition: d.definition.trim(),
        mathematicalExpression: d.mathematicalExpression || null,
        equivalentTerminology: d.equivalentTerminology,
        parentConceptId: d.parentConceptId ?? null,
        userNotes: d.userNotes,
        sourceProvenance: 'user_created',
        verificationStatus: 'verified',
      })
      .returning();

    if (d.introducingPaperId) {
      await db.insert(paperConcepts).values({
        paperId: d.introducingPaperId,
        conceptId: created.id,
        role: 'introduces',
      });
    }

    await db.insert(embeddings).values({
      userId,
      entityType: 'concept',
      entityId: created.id,
      paperId: d.introducingPaperId ?? null,
      chunkText: `${created.canonicalName}: ${created.definition} ${created.mathematicalExpression ?? ''}`,
      vector: [],
      model: 'lexical-indexed',
    });

    await logActivity(userId, 'concept_added', 'concept', `Added scientific concept: ${created.canonicalName}`, created.id);
    res.status(201).json({ concept: created });
  } catch (error) {
    console.error('Create concept error:', error);
    res.status(500).json({ error: 'Failed to create concept.' });
  }
});

// PATCH /api/concepts/:id
const updateConceptSchema = z.object({
  canonicalName: z.string().min(2).max(160).optional(),
  definition: z.string().optional(),
  mathematicalExpression: z.string().nullable().optional(),
  equivalentTerminology: z.array(z.string()).optional(),
  parentConceptId: z.string().uuid().nullable().optional(),
  userNotes: z.string().optional(),
  verificationStatus: z.enum(['unverified', 'verified', 'needs_review']).optional(),
  isPinned: z.boolean().optional(),
});

conceptsRouter.patch('/:id', async (req: AuthRequest, res) => {
  try {
    const parsed = updateConceptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid concept update.' });
      return;
    }
    const userId = req.dbUserId!;
    const conceptId = String(req.params.id);
    const [updated] = await db
      .update(concepts)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(concepts.id, conceptId), eq(concepts.userId, userId)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Concept not found.' });
      return;
    }
    res.json({ concept: updated });
  } catch (error) {
    console.error('Update concept error:', error);
    res.status(500).json({ error: 'Failed to update concept.' });
  }
});

// POST /api/concepts/relationships
const conceptRelSchema = z.object({
  sourceConceptId: z.string().uuid(),
  targetConceptId: z.string().uuid(),
  relationshipType: z.string().min(2),
  description: z.string().default(''),
  supportingPassage: z.string().optional(),
  sourcePaperId: z.string().uuid().optional().nullable(),
});

conceptsRouter.post('/relationships', async (req: AuthRequest, res) => {
  try {
    const parsed = conceptRelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid source and target concepts are required.' });
      return;
    }
    const userId = req.dbUserId!;
    const [created] = await db
      .insert(conceptRelationships)
      .values({
        userId,
        sourceConceptId: parsed.data.sourceConceptId,
        targetConceptId: parsed.data.targetConceptId,
        relationshipType: parsed.data.relationshipType,
        description: parsed.data.description,
        supportingPassage: parsed.data.supportingPassage ?? null,
        sourcePaperId: parsed.data.sourcePaperId ?? null,
        confidence: 1.0,
        originType: 'user_created',
        userVerified: true,
      })
      .returning();
    res.status(201).json({ relationship: created });
  } catch (error) {
    console.error('Create concept relationship error:', error);
    res.status(500).json({ error: 'Failed to link concepts.' });
  }
});

// POST /api/search (Semantic + Mathematical LaTeX Search)
export const searchRouter = express.Router();

const searchSchema = z.object({
  query: z.string().min(2).max(600),
  mode: z.enum(['natural', 'mathematical']).default('natural'),
  limit: z.number().int().min(1).max(30).default(12),
});

searchRouter.post('/', async (req: AuthRequest, res) => {
  try {
    const parsed = searchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a search query (at least 2 characters).' });
      return;
    }
    const userId = req.dbUserId!;
    const { query, mode, limit } = parsed.data;

    const [allPapers, allConcepts, allMath, allChunks] = await Promise.all([
      db.select().from(papers).where(eq(papers.userId, userId)).orderBy(desc(papers.publicationYear)),
      db.select().from(concepts).where(eq(concepts.userId, userId)),
      db.select().from(mathematicalResults).where(eq(mathematicalResults.userId, userId)),
      db.select().from(embeddings).where(eq(embeddings.userId, userId)),
    ]);

    const paperMap = new Map(allPapers.map((p) => [p.id, p]));

    // Attempt semantic vector embedding for the query (and lazily embed unembedded chunks up to 24)
    let queryVector: number[] | null = null;
    if (mode === 'natural' && llmProvider.isAvailable()) {
      try {
        const [qVec] = await llmProvider.embedTexts([query]);
        if (qVec?.length) {
          queryVector = qVec;
          const unembedded = allChunks.filter((c) => !c.vector || c.vector.length === 0).slice(0, 20);
          if (unembedded.length > 0) {
            const vecs = await llmProvider.embedTexts(unembedded.map((u) => u.chunkText));
            for (let i = 0; i < unembedded.length; i++) {
              if (vecs[i]?.length) {
                unembedded[i].vector = vecs[i];
                await db
                  .update(embeddings)
                  .set({ vector: vecs[i], model: 'gemini-embedding-2' })
                  .where(eq(embeddings.id, unembedded[i].id));
              }
            }
          }
        }
      } catch (err) {
        console.warn('Semantic vector lookup falling back to lexical math scoring:', err);
      }
    }

    // Score passages
    const passageHits = allChunks
      .map((ch) => {
        const lex = lexicalMathScore(query, ch.chunkText);
        const vec = queryVector && ch.vector?.length ? cosineSimilarity(queryVector, ch.vector) : 0;
        const score = queryVector && ch.vector?.length ? 0.62 * vec + 0.38 * lex : lex;
        const p = ch.paperId ? paperMap.get(ch.paperId) : null;
        return {
          id: ch.id,
          paperId: ch.paperId,
          paperTitle: p?.title ?? 'Unknown Paper',
          publicationYear: p?.publicationYear ?? null,
          pageNumber: ch.pageNumber,
          section: ch.section,
          passage: ch.chunkText,
          score: Number(score.toFixed(4)),
        };
      })
      .filter((h) => h.score > 0.12)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    // Score concepts
    const conceptHits = allConcepts
      .map((c) => {
        const hay =
          mode === 'mathematical'
            ? `${c.mathematicalExpression ?? ''} ${c.canonicalName} ${c.definition}`
            : `${c.canonicalName} ${c.definition} ${(c.equivalentTerminology ?? []).join(' ')} ${c.mathematicalExpression ?? ''}`;
        let score = lexicalMathScore(query, hay);
        if (mode === 'mathematical' && c.mathematicalExpression) {
          const exprScore = lexicalMathScore(query, c.mathematicalExpression);
          score = Math.max(score, exprScore * 1.15);
        }
        return {
          id: c.id,
          canonicalName: c.canonicalName,
          definition: c.definition,
          mathematicalExpression: c.mathematicalExpression,
          score: Number(Math.min(1, score).toFixed(4)),
        };
      })
      .filter((h) => h.score > 0.14)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    // Score mathematical results
    const mathHits = allMath
      .map((m) => {
        const hay =
          mode === 'mathematical'
            ? `${m.latexExpression ?? ''} ${m.title} ${m.assumptions ?? ''} ${m.content}`
            : `${m.label} ${m.title} ${m.content} ${m.assumptions ?? ''} ${m.latexExpression ?? ''}`;
        let score = lexicalMathScore(query, hay);
        if (mode === 'mathematical' && m.latexExpression) {
          score = Math.max(score, lexicalMathScore(query, m.latexExpression) * 1.2);
        }
        const p = paperMap.get(m.paperId);
        return {
          id: m.id,
          paperId: m.paperId,
          paperTitle: p?.title ?? '',
          publicationYear: p?.publicationYear ?? null,
          kind: m.kind,
          label: m.label,
          title: m.title,
          content: m.content,
          latexExpression: m.latexExpression,
          pageNumber: m.pageNumber,
          originType: m.originType,
          score: Number(Math.min(1, score).toFixed(4)),
        };
      })
      .filter((h) => h.score > 0.14)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);

    // Score papers
    const paperHits = allPapers
      .map((p) => {
        const hay = `${p.title} ${p.abstract} ${(p.keywords ?? []).join(' ')} ${p.journal}`;
        const base = lexicalMathScore(query, hay);
        const topPassage = passageHits.find((ph) => ph.paperId === p.id)?.score ?? 0;
        const score = Math.max(base, topPassage);
        return {
          id: p.id,
          title: p.title,
          publicationYear: p.publicationYear,
          journal: p.journal,
          doi: p.doi,
          abstract: p.abstract,
          score: Number(score.toFixed(4)),
        };
      })
      .filter((h) => h.score > 0.14)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);

    res.json({
      mode,
      usedVectorEmbeddings: Boolean(queryVector),
      papers: paperHits,
      concepts: conceptHits,
      mathematicalResults: mathHits,
      passages: passageHits,
    });
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ error: 'Search query failed.' });
  }
});
