import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. Users (linked to Firebase Auth UID)
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    displayName: text('display_name').default('').notNull(),
    preferences: jsonb('preferences')
      .$type<{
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
      }>()
      .default({
        theme: 'light',
        defaultDiscipline: 'Quantum Information Theory',
        citationStyle: 'bibtex',
        minConfidenceThreshold: 0.65,
        providers: {
          crossref: true,
          openalex: true,
          semanticScholar: true,
          arxiv: true,
        },
      })
      .notNull(),
    seeded: boolean('seeded').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_uid_idx').on(table.uid)]
);

// 2. Papers
export const papers = pgTable(
  'papers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    normalizedTitle: text('normalized_title').notNull(),
    abstract: text('abstract').default('').notNull(),
    doi: text('doi'),
    arxivId: text('arxiv_id'),
    publicationYear: integer('publication_year'),
    publishedDate: text('published_date'),
    preprintDate: text('preprint_date'),
    journal: text('journal').default('').notNull(),
    keywords: jsonb('keywords').$type<string[]>().default([]).notNull(),
    citationCount: integer('citation_count'),
    referenceList: jsonb('reference_list')
      .$type<Array<{ title: string; authors?: string; year?: number; doi?: string; arxivId?: string }>>()
      .default([])
      .notNull(),
    pdfStoragePath: text('pdf_storage_path'),
    pdfFileName: text('pdf_file_name'),
    pdfSizeBytes: integer('pdf_size_bytes'),
    documentFingerprint: text('document_fingerprint'),
    fullTextAvailable: boolean('full_text_available').default(false).notNull(),
    extractedPages: jsonb('extracted_pages')
      .$type<Array<{ page: number; text: string }>>()
      .default([])
      .notNull(),
    readingStatus: text('reading_status').default('unread').notNull(), // unread | reading | read | awaiting_review
    importSource: text('import_source').default('manual').notNull(), // pdf | doi | arxiv | crossref | openalex | semantic_scholar | manual | seed
    extractionStatus: text('extraction_status').default('pending').notNull(), // pending | processing | completed | failed
    verificationStatus: text('verification_status').default('unverified').notNull(), // unverified | verified | needs_review
    sourceProvenance: text('source_provenance').default('user_import').notNull(),
    lastMetadataSync: timestamp('last_metadata_sync'),
    isPinned: boolean('is_pinned').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('papers_user_doi_idx').on(table.userId, table.doi),
    index('papers_user_title_idx').on(table.userId, table.normalizedTitle),
    index('papers_user_year_idx').on(table.userId, table.publicationYear),
    index('papers_user_fingerprint_idx').on(table.userId, table.documentFingerprint),
  ]
);

// 3. Authors
export const authors = pgTable(
  'authors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    orcid: text('orcid'),
    affiliation: text('affiliation'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('authors_user_name_idx').on(table.userId, table.normalizedName)]
);

// 4. PaperAuthor join table
export const paperAuthors = pgTable(
  'paper_authors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    authorId: uuid('author_id')
      .references(() => authors.id, { onDelete: 'cascade' })
      .notNull(),
    position: integer('position').default(0).notNull(),
  },
  (table) => [index('paper_authors_paper_idx').on(table.paperId), index('paper_authors_author_idx').on(table.authorId)]
);

// 5. Citations
export const citations = pgTable(
  'citations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    citingPaperId: uuid('citing_paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    citedPaperId: uuid('cited_paper_id').references(() => papers.id, { onDelete: 'set null' }),
    citedTitle: text('cited_title').notNull(),
    citedDoi: text('cited_doi'),
    citedYear: integer('cited_year'),
    contextPassage: text('context_passage'),
    pageNumber: integer('page_number'),
    sourceProvenance: text('source_provenance').default('extracted').notNull(),
    verificationStatus: text('verification_status').default('verified').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('citations_citing_idx').on(table.citingPaperId),
    index('citations_cited_idx').on(table.citedPaperId),
  ]
);

// 6. Topics
export const topics = pgTable(
  'topics',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    discipline: text('discipline').default('Information Theory').notNull(),
    description: text('description').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('topics_user_slug_idx').on(table.userId, table.slug)]
);

// 7. PaperTopic join table
export const paperTopics = pgTable(
  'paper_topics',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    topicId: uuid('topic_id')
      .references(() => topics.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [index('paper_topics_paper_idx').on(table.paperId), index('paper_topics_topic_idx').on(table.topicId)]
);

// 8. Concepts
export const concepts = pgTable(
  'concepts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    canonicalName: text('canonical_name').notNull(),
    definition: text('definition').default('').notNull(),
    mathematicalExpression: text('mathematical_expression'),
    equivalentTerminology: jsonb('equivalent_terminology').$type<string[]>().default([]).notNull(),
    parentConceptId: uuid('parent_concept_id'),
    userNotes: text('user_notes').default('').notNull(),
    sourceProvenance: text('source_provenance').default('directly_extracted').notNull(), // directly_extracted | ai_interpreted | user_created
    verificationStatus: text('verification_status').default('unverified').notNull(),
    isPinned: boolean('is_pinned').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('concepts_user_name_idx').on(table.userId, table.canonicalName)]
);

// 9. ConceptRelationships
export const conceptRelationships = pgTable(
  'concept_relationships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sourceConceptId: uuid('source_concept_id')
      .references(() => concepts.id, { onDelete: 'cascade' })
      .notNull(),
    targetConceptId: uuid('target_concept_id')
      .references(() => concepts.id, { onDelete: 'cascade' })
      .notNull(),
    relationshipType: text('relationship_type').notNull(), // RELATED_TO | GENERALIZES | SPECIALIZES | EXTENDS | USES_METHOD | CONTRADICTS | APPLIES
    description: text('description').default('').notNull(),
    supportingPassage: text('supporting_passage'),
    sourcePaperId: uuid('source_paper_id').references(() => papers.id, { onDelete: 'set null' }),
    confidence: doublePrecision('confidence').default(0.8).notNull(),
    originType: text('origin_type').default('directly_extracted').notNull(),
    userVerified: boolean('user_verified').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('concept_rel_source_idx').on(table.sourceConceptId),
    index('concept_rel_target_idx').on(table.targetConceptId),
  ]
);

// 10. PaperConcepts (links concepts to introducing / applying papers)
export const paperConcepts = pgTable(
  'paper_concepts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    conceptId: uuid('concept_id')
      .references(() => concepts.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').default('applies').notNull(), // introduces | applies | extends
    pageNumber: integer('page_number'),
    passage: text('passage'),
  },
  (table) => [index('paper_concepts_paper_idx').on(table.paperId), index('paper_concepts_concept_idx').on(table.conceptId)]
);

// 11. MathematicalResults
export const mathematicalResults = pgTable(
  'mathematical_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').notNull(), // definition | notation | lemma | proposition | theorem | corollary | equation | inequality | optimization | proof_technique
    label: text('label').default('').notNull(), // e.g., "Theorem 1", "Definition 3.2"
    title: text('title').notNull(),
    content: text('content').notNull(),
    latexExpression: text('latex_expression'),
    assumptions: text('assumptions'),
    section: text('section').default('').notNull(),
    pageNumber: integer('page_number'),
    sourcePassage: text('source_passage').default('').notNull(),
    confidence: doublePrecision('confidence').default(0.85).notNull(),
    originType: text('origin_type').default('directly_extracted').notNull(), // directly_extracted | ai_interpreted | ai_hypothesis | user_created
    verificationStatus: text('verification_status').default('pending').notNull(), // pending | approved | rejected | edited
    isPinned: boolean('is_pinned').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('math_results_paper_idx').on(table.paperId), index('math_results_user_kind_idx').on(table.userId, table.kind)]
);

// 12. MathematicalResultSources (additional provenance passages)
export const mathematicalResultSources = pgTable(
  'mathematical_result_sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resultId: uuid('result_id')
      .references(() => mathematicalResults.id, { onDelete: 'cascade' })
      .notNull(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    pageNumber: integer('page_number'),
    section: text('section'),
    quotation: text('quotation').notNull(),
    confidence: doublePrecision('confidence').default(0.85).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('math_result_sources_result_idx').on(table.resultId)]
);

// 13. PaperAnalyses
export const paperAnalyses = pgTable(
  'paper_analyses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    researchProblem: text('research_problem').default('').notNull(),
    researchMotivation: text('research_motivation').default('').notNull(),
    mainContributions: jsonb('main_contributions')
      .$type<Array<{ content: string; pageNumber?: number; section?: string; quotation?: string; confidence: number; originType: string; verified?: boolean }>>()
      .default([])
      .notNull(),
    researchObjectives: jsonb('research_objectives').$type<string[]>().default([]).notNull(),
    mainAssumptions: jsonb('main_assumptions')
      .$type<Array<{ content: string; pageNumber?: number; section?: string; quotation?: string; confidence: number; originType: string }>>()
      .default([])
      .notNull(),
    limitations: jsonb('limitations')
      .$type<Array<{ content: string; pageNumber?: number; section?: string; quotation?: string; confidence: number; originType: string }>>()
      .default([])
      .notNull(),
    previousWork: jsonb('previous_work').$type<string[]>().default([]).notNull(),
    theoreticalFoundations: jsonb('theoretical_foundations').$type<string[]>().default([]).notNull(),
    openProblems: jsonb('open_problems')
      .$type<Array<{ content: string; pageNumber?: number; quotation?: string; originType: string }>>()
      .default([])
      .notNull(),
    futureDirections: jsonb('future_directions').$type<string[]>().default([]).notNull(),
    mathematicalFramework: text('mathematical_framework').default('').notNull(),
    computationalMethods: jsonb('computational_methods').$type<string[]>().default([]).notNull(),
    algorithms: jsonb('algorithms').$type<string[]>().default([]).notNull(),
    experimentalMethodology: text('experimental_methodology').default('').notNull(),
    dataSources: jsonb('data_sources').$type<string[]>().default([]).notNull(),
    originType: text('origin_type').default('ai_interpreted').notNull(),
    extractionStatus: text('extraction_status').default('completed').notNull(),
    verificationStatus: text('verification_status').default('unverified').notNull(),
    modelUsed: text('model_used').default('gemini-4-hydrogen').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('paper_analyses_paper_idx').on(table.paperId)]
);

// 14. ResearchProjects
export const researchProjects = pgTable('research_projects', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  objective: text('objective').default('').notNull(),
  discipline: text('discipline').default('Quantum Information Theory').notNull(),
  status: text('status').default('active').notNull(), // planning | active | writing | completed | archived
  notes: text('notes').default('').notNull(),
  experiments: jsonb('experiments')
    .$type<Array<{ id: string; title: string; status: string; notes: string }>>()
    .default([])
    .notNull(),
  potentialContributions: jsonb('potential_contributions').$type<string[]>().default([]).notNull(),
  openProblems: jsonb('open_problems').$type<string[]>().default([]).notNull(),
  isPinned: boolean('is_pinned').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 15. ProjectPaper join table
export const projectPapers = pgTable(
  'project_papers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .references(() => researchProjects.id, { onDelete: 'cascade' })
      .notNull(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    addedAt: timestamp('added_at').defaultNow().notNull(),
  },
  (table) => [index('project_papers_project_idx').on(table.projectId)]
);

// 16. ProjectConcept join table
export const projectConcepts = pgTable(
  'project_concepts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .references(() => researchProjects.id, { onDelete: 'cascade' })
      .notNull(),
    conceptId: uuid('concept_id')
      .references(() => concepts.id, { onDelete: 'cascade' })
      .notNull(),
    addedAt: timestamp('added_at').defaultNow().notNull(),
  },
  (table) => [index('project_concepts_project_idx').on(table.projectId)]
);

// 17. ResearchQuestions
export const researchQuestions = pgTable('research_questions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: uuid('project_id').references(() => researchProjects.id, { onDelete: 'set null' }),
  question: text('question').notNull(),
  rationale: text('rationale').default('').notNull(),
  status: text('status').default('open').notNull(), // open | investigating | answered
  isPinned: boolean('is_pinned').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 18. ResearchGaps
export const researchGaps = pgTable('research_gaps', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: uuid('project_id').references(() => researchProjects.id, { onDelete: 'set null' }),
  researchQuestion: text('research_question').notNull(),
  motivation: text('motivation').notNull(),
  relevantPaperIds: jsonb('relevant_paper_ids').$type<string[]>().default([]).notNull(),
  existingResults: text('existing_results').default('').notNull(),
  whatAppearsMissing: text('what_appears_missing').default('').notNull(),
  possibleMathematicalApproach: text('possible_mathematical_approach').default('').notNull(),
  potentialObstacles: text('potential_obstacles').default('').notNull(),
  preliminaryExperiments: text('preliminary_experiments').default('').notNull(),
  confidenceLevel: text('confidence_level').default('medium').notNull(), // low | medium | high
  evidenceLevel: text('evidence_level').default('moderate').notNull(), // limited | moderate | strong
  hypothesisLabel: text('hypothesis_label')
    .default('AI-generated hypothesis requiring manual literature verification')
    .notNull(),
  status: text('status').default('hypothesis').notNull(), // hypothesis | verified | converted_to_project | dismissed
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 19. UserAnnotations
export const userAnnotations = pgTable(
  'user_annotations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    paperId: uuid('paper_id')
      .references(() => papers.id, { onDelete: 'cascade' })
      .notNull(),
    pageNumber: integer('page_number'),
    section: text('section'),
    quotedText: text('quoted_text'),
    note: text('note').notNull(),
    annotationType: text('annotation_type').default('note').notNull(), // note | highlight | critique | question
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('user_annotations_paper_idx').on(table.paperId)]
);

// 20. GraphNodes
export const graphNodes = pgTable(
  'graph_nodes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    nodeType: text('node_type').notNull(), // publication | author | topic | concept | definition | theorem | method | question | project
    entityId: uuid('entity_id').notNull(),
    label: text('label').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    positionX: doublePrecision('position_x'),
    positionY: doublePrecision('position_y'),
    layoutName: text('layout_name').default('default').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('graph_nodes_user_entity_idx').on(table.userId, table.entityId)]
);

// 21. GraphEdges
export const graphEdges = pgTable(
  'graph_edges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sourceEntityId: uuid('source_entity_id').notNull(),
    sourceNodeType: text('source_node_type').notNull(),
    targetEntityId: uuid('target_entity_id').notNull(),
    targetNodeType: text('target_node_type').notNull(),
    edgeType: text('edge_type').notNull(), // CITES | CITED_BY | AUTHORED_BY | EXTENDS | GENERALIZES | SPECIALIZES | USES_METHOD | INTRODUCES_CONCEPT | PROVES | CONTRADICTS | APPLIES | RELATED_TO
    description: text('description').default('').notNull(),
    supportingPassages: jsonb('supporting_passages')
      .$type<Array<{ paperId?: string; pageNumber?: number; quotation: string }>>()
      .default([])
      .notNull(),
    confidence: doublePrecision('confidence').default(0.9).notNull(),
    originType: text('origin_type').default('directly_extracted').notNull(), // citation | directly_extracted | ai_inferred | user_created
    userVerified: boolean('user_verified').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('graph_edges_source_idx').on(table.userId, table.sourceEntityId),
    index('graph_edges_target_idx').on(table.userId, table.targetEntityId),
  ]
);

// 22. Embeddings (semantic search chunks & vectors)
export const embeddings = pgTable(
  'embeddings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    entityType: text('entity_type').notNull(), // paper_chunk | concept | math_result
    entityId: uuid('entity_id').notNull(),
    paperId: uuid('paper_id').references(() => papers.id, { onDelete: 'cascade' }),
    pageNumber: integer('page_number'),
    section: text('section'),
    chunkText: text('chunk_text').notNull(),
    vector: jsonb('vector').$type<number[]>().default([]).notNull(),
    model: text('model').default('gemini-embedding-2').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('embeddings_user_type_idx').on(table.userId, table.entityType),
    index('embeddings_paper_idx').on(table.paperId),
  ]
);

// 23. LiteratureReviews
export const literatureReviews = pgTable('literature_reviews', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: uuid('project_id').references(() => researchProjects.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  topic: text('topic').notNull(),
  scope: text('scope').default('').notNull(),
  dateRangeStart: integer('date_range_start'),
  dateRangeEnd: integer('date_range_end'),
  selectedPaperIds: jsonb('selected_paper_ids').$type<string[]>().default([]).notNull(),
  sections: jsonb('sections')
    .$type<Array<{ id: string; heading: string; content: string; citedPaperIds: string[] }>>()
    .default([])
    .notNull(),
  markdownContent: text('markdown_content').default('').notNull(),
  bibtexContent: text('bibtex_content').default('').notNull(),
  status: text('status').default('draft').notNull(), // draft | in_review | approved
  isPinned: boolean('is_pinned').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 24. Saved Graph Layouts
export const savedGraphLayouts = pgTable('saved_graph_layouts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  mode: text('mode').default('citation').notNull(),
  projectId: uuid('project_id').references(() => researchProjects.id, { onDelete: 'set null' }),
  positions: jsonb('positions').$type<Record<string, { x: number; y: number }>>().default({}).notNull(),
  filters: jsonb('filters').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 25. Activity Logs (real DB timeline for Dashboard)
export const activityLogs = pgTable(
  'activity_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    actionType: text('action_type').notNull(), // paper_imported | paper_analyzed | concept_added | graph_edge_verified | project_created | review_generated | gap_identified | comparison_run
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('activity_logs_user_created_idx').on(table.userId, table.createdAt)]
);
