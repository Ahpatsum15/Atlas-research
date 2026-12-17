import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  validatePdfBuffer,
  computeDocumentFingerprint,
  extractHeuristicsFromPages,
  processPdfBuffer,
  resolveStoredPdfPath,
  findDuplicatePaper,
  normalizeTitle,
  MAX_PDF_BYTES,
} from '../server/services/pdfProcessor.ts';
import {
  computeDegreeCentrality,
  computeBetweennessCentrality,
  computePageRank,
  detectCommunities,
  findConnectedComponents,
  findShortestPath,
  computeAllGraphMetrics,
  computeDeterministicLayout,
  type AnalyticsNode,
  type AnalyticsEdge,
} from '../server/services/graphAlgorithms.ts';
import { cosineSimilarity, lexicalMathScore } from '../server/ai/provider.ts';
import {
  cleanDoi,
  cleanArxivId,
  fetchByDoi,
  fetchByArxiv,
  searchSemanticScholar,
} from '../server/services/academicApis.ts';
import { attachLocalWorkspace, type AuthRequest } from '../middleware/auth.ts';

describe('Research Atlas — PDF Ingestion, Security & Duplicate Detection', () => {
  it('rejects empty buffers, non-PDF files, disallowed extensions, and oversized files', () => {
    expect(() => validatePdfBuffer(Buffer.alloc(0), 'empty.pdf')).toThrow(/empty/i);
    expect(() => validatePdfBuffer(Buffer.from('<html>not a pdf</html>'), 'fake.pdf')).toThrow(
      /%PDF-/i
    );
    expect(() => validatePdfBuffer(Buffer.from('%PDF-1.7\ncontent'), 'script.exe')).toThrow(
      /Only \.pdf/i
    );
    const oversized = Buffer.alloc(MAX_PDF_BYTES + 10);
    oversized.write('%PDF-1.7');
    expect(() => validatePdfBuffer(oversized, 'huge.pdf')).toThrow(/25 MB/i);
  });

  it('extracts metadata heuristics (DOI, arXiv, year, title, abstract, authors, references)', () => {
    const samplePages = [
      {
        page: 1,
        text: [
          'arXiv:2106.03845v2',
          'Strong Converse for Quantum Channel Coding with Entanglement Assistance',
          'Mark M. Wilde, Andreas Winter',
          'Abstract: We prove a strong converse theorem for the entanglement-assisted classical capacity of quantum channels using sandwiched Renyi divergence.',
          '1. Introduction',
          'Published in IEEE Transactions on Information Theory, 2021. DOI: 10.1109/TIT.2021.3091234.',
        ].join('\n'),
      },
      {
        page: 2,
        text: [
          'References',
          '[1] C. E. Shannon, A Mathematical Theory of Communication, 1948. 10.1002/j.1538-7305.1948.tb01338.x',
          '[2] M. Muller-Lennert et al., On quantum Renyi entropies: a new generalization and some properties, 2013.',
        ].join('\n'),
      },
    ];

    const heuristics = extractHeuristicsFromPages(samplePages, 'fallback.pdf');
    expect(heuristics.inferredTitle).toBe(
      'Strong Converse for Quantum Channel Coding with Entanglement Assistance'
    );
    expect(heuristics.inferredAuthors).toEqual(['Mark M. Wilde', 'Andreas Winter']);
    expect(heuristics.inferredDoi).toBe('10.1109/TIT.2021.3091234');
    expect(heuristics.inferredArxivId).toBe('2106.03845');
    expect(heuristics.inferredYear).toBe(2021);
    expect(heuristics.inferredAbstract).toContain('strong converse theorem');
    expect(heuristics.inferredReferences.length).toBeGreaterThanOrEqual(2);
    expect(heuristics.inferredReferences[0].doi).toBe('10.1002/j.1538-7305.1948.tb01338.x');
  });

  it('processes a minimal valid %PDF- buffer with deterministic SHA-256 fingerprint', async () => {
    const buf = Buffer.from(
      '%PDF-1.4\n1 0 obj\n(Quantum Relative Entropy Bounds 2023 DOI: 10.1109/TIT.2023.1000001)\nendobj\n%%EOF',
      'latin1'
    );
    const result = await processPdfBuffer(buf, 'entropy_bounds.pdf');
    expect(result.fingerprint).toBe(computeDocumentFingerprint(buf));
    expect(result.totalPages).toBeGreaterThanOrEqual(1);
    expect(result.pages.length).toBeGreaterThanOrEqual(1);
  });

  it('blocks path traversal outside PDF_STORAGE_ROOT', () => {
    expect(() => resolveStoredPdfPath('../../etc/passwd')).toThrow(/Access denied/i);
    expect(() => resolveStoredPdfPath('/etc/shadow')).toThrow(/Access denied/i);
    const valid = resolveStoredPdfPath('user-123/file-456.pdf');
    expect(valid.endsWith('user-123/file-456.pdf')).toBe(true);
  });

  it('detects duplicate papers by fingerprint, DOI, arXiv ID, and normalized title', () => {
    const existing = [
      {
        id: 'p1',
        title: 'A Mathematical Theory of Communication',
        normalizedTitle: normalizeTitle('A Mathematical Theory of Communication'),
        doi: '10.1002/j.1538-7305.1948.tb01338.x',
        arxivId: null,
        documentFingerprint: 'abc123sha',
      },
      {
        id: 'p2',
        title: 'On Quantum Renyi Entropies: A New Generalization',
        normalizedTitle: normalizeTitle('On Quantum Renyi Entropies: A New Generalization'),
        doi: null,
        arxivId: '1306.3142',
        documentFingerprint: null,
      },
    ];

    expect(
      findDuplicatePaper({ title: 'Different Name', documentFingerprint: 'abc123sha' }, existing)
        ?.duplicate.id
    ).toBe('p1');
    expect(
      findDuplicatePaper(
        { title: 'Other', doi: '10.1002/J.1538-7305.1948.TB01338.X' },
        existing
      )?.duplicate.id
    ).toBe('p1');
    expect(
      findDuplicatePaper({ title: 'Other', arxivId: '1306.3142' }, existing)?.duplicate.id
    ).toBe('p2');
    expect(
      findDuplicatePaper({ title: 'a mathematical theory of communication!' }, existing)?.duplicate
        .id
    ).toBe('p1');
    expect(
      findDuplicatePaper(
        { title: 'Brand New Quantum Error Correction Protocol', doi: '10.9999/new' },
        existing
      )
    ).toBeNull();
  });
});

describe('Research Atlas — Graph Construction & Network Analytics', () => {
  const starNodes: AnalyticsNode[] = [
    { id: 'hub', nodeType: 'paper', label: 'Shannon 1948', year: 1948 },
    { id: 'n1', nodeType: 'paper', label: 'Paper 1', year: 1973 },
    { id: 'n2', nodeType: 'paper', label: 'Paper 2', year: 1998 },
    { id: 'n3', nodeType: 'paper', label: 'Paper 3', year: 2013 },
  ];
  const starEdges: AnalyticsEdge[] = [
    { id: 'e1', source: 'n1', target: 'hub', edgeType: 'cites' },
    { id: 'e2', source: 'n2', target: 'hub', edgeType: 'cites' },
    { id: 'e3', source: 'n3', target: 'hub', edgeType: 'cites' },
  ];

  it('computes accurate degree centrality and PageRank on citation star graph', () => {
    const degree = computeDegreeCentrality(starNodes, starEdges);
    expect(degree['hub']).toBe(1);
    expect(degree['n1']).toBeCloseTo(1 / 3, 3);

    const pr = computePageRank(starNodes, starEdges);
    expect(pr['hub']).toBeGreaterThan(pr['n1']);
    const totalPr = Object.values(pr).reduce((a, b) => a + b, 0);
    expect(totalPr).toBeCloseTo(1, 2);
  });

  it('identifies the bridge node with highest Brandes betweenness centrality', () => {
    const lineNodes: AnalyticsNode[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
      id,
      nodeType: 'paper',
      label: id,
    }));
    const lineEdges: AnalyticsEdge[] = [
      { id: 'e1', source: 'a', target: 'b', edgeType: 'cites' },
      { id: 'e2', source: 'b', target: 'c', edgeType: 'cites' },
      { id: 'e3', source: 'c', target: 'd', edgeType: 'cites' },
      { id: 'e4', source: 'd', target: 'e', edgeType: 'cites' },
    ];

    const bc = computeBetweennessCentrality(lineNodes, lineEdges);
    expect(bc['c']).toBeGreaterThan(bc['b']);
    expect(bc['b']).toBeGreaterThan(bc['a']);
    expect(bc['a']).toBe(0);
    expect(bc['e']).toBe(0);
  });

  it('detects communities, connected components, shortest paths, and layouts', () => {
    const nodes: AnalyticsNode[] = [
      { id: 'a1', nodeType: 'paper', label: 'A1', year: 2000 },
      { id: 'a2', nodeType: 'paper', label: 'A2', year: 2005 },
      { id: 'a3', nodeType: 'concept', label: 'A3', year: 2010 },
      { id: 'b1', nodeType: 'paper', label: 'B1', year: 2015 },
      { id: 'b2', nodeType: 'concept', label: 'B2', year: 2020 },
    ];
    const edges: AnalyticsEdge[] = [
      { id: 'e1', source: 'a1', target: 'a2', edgeType: 'cites' },
      { id: 'e2', source: 'a2', target: 'a3', edgeType: 'semantic_similarity' },
      { id: 'e3', source: 'a1', target: 'a3', edgeType: 'semantic_similarity' },
      { id: 'e4', source: 'b1', target: 'b2', edgeType: 'cites' },
    ];

    const metrics = computeAllGraphMetrics(nodes, edges);
    expect(metrics.connectedComponents.length).toBe(2);
    expect(metrics.communities['a1']).toBe(metrics.communities['a2']);
    expect(metrics.communities['a1']).not.toBe(metrics.communities['b1']);

    const path = findShortestPath(nodes, edges, 'a1', 'a3');
    expect(path?.nodeIds).toEqual(['a1', 'a3']);
    expect(findShortestPath(nodes, edges, 'a1', 'b1')).toBeNull();

    const citationLayout = computeDeterministicLayout(nodes, 'citation');
    const conceptualLayout = computeDeterministicLayout(nodes, 'conceptual');
    expect(Object.keys(citationLayout)).toHaveLength(5);
    expect(Object.keys(conceptualLayout)).toHaveLength(5);
    expect(Number.isFinite(citationLayout['a1'].x)).toBe(true);
    expect(Number.isFinite(conceptualLayout['b2'].y)).toBe(true);
  });
});

describe('Research Atlas — Semantic Vector & LaTeX Mathematical Search Scoring', () => {
  it('computes cosine similarity correctly including edge cases', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 5);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
  });

  it('scores LaTeX expressions and mathematical concepts higher than unrelated passages', () => {
    const mathPassage =
      'The sandwiched Renyi relative entropy \\widetilde{D}_\\alpha(\\rho \\| \\sigma) satisfies the data-processing inequality for \\alpha \\ge 1/2.';
    const unrelatedPassage =
      'Distributed consensus protocols rely on asynchronous message passing and leader election.';

    const highScore = lexicalMathScore('\\widetilde{D}_\\alpha data-processing inequality', mathPassage);
    const lowScore = lexicalMathScore(
      '\\widetilde{D}_\\alpha data-processing inequality',
      unrelatedPassage
    );
    expect(highScore).toBeGreaterThan(0.7);
    expect(lowScore).toBeLessThan(0.15);
  });
});

describe('Research Atlas — Academic Metadata API Normalization & Parsing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes DOI and arXiv identifiers reliably', () => {
    expect(cleanDoi('https://doi.org/10.1109/TIT.2004.839515')).toBe('10.1109/TIT.2004.839515');
    expect(cleanDoi('DOI: 10.1002/j.1538-7305.1948.tb01338.x ')).toBe(
      '10.1002/j.1538-7305.1948.tb01338.x'
    );
    expect(cleanArxivId('https://arxiv.org/pdf/2106.03845.pdf')).toBe('2106.03845');
    expect(cleanArxivId('arXiv:quant-ph/0304127')).toBe('quant-ph/0304127');
  });

  it('rejects malformed DOIs and parses mocked Crossref + OpenAlex responses', async () => {
    await expect(fetchByDoi('not-a-doi')).rejects.toThrow(/Invalid DOI/i);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('api.crossref.org')) {
        return new Response(
          JSON.stringify({
            message: {
              title: ['Quantum Capacity of Degradable Channels'],
              author: [{ given: 'Igor', family: 'Devetak' }],
              'container-title': ['IEEE Transactions on Information Theory'],
              published: { 'date-parts': [[2005, 1, 15]] },
              'is-referenced-by-count': 912,
              reference: [{ 'article-title': 'Coding Theorem', year: '1998', DOI: '10.1109/ref1' }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          abstract_inverted_index: { Single: [0], letter: [1], quantum: [2], capacity: [3] },
          concepts: [{ display_name: 'Quantum Information' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const paper = await fetchByDoi('10.1109/TIT.2005.844080');
    expect(paper.title).toBe('Quantum Capacity of Degradable Channels');
    expect(paper.authors).toEqual(['Igor Devetak']);
    expect(paper.abstract).toBe('Single letter quantum capacity');
    expect(paper.publicationYear).toBe(2005);
    expect(paper.citationCount).toBe(912);
    expect(paper.referenceList).toHaveLength(1);
  });

  it('parses mocked arXiv Atom XML feeds and distinguishes preprint vs published dates', async () => {
    const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
        <entry>
          <id>http://arxiv.org/abs/1306.3142v2</id>
          <published>2013-06-13T18:00:00Z</published>
          <updated>2013-12-01T12:00:00Z</updated>
          <title>On quantum Renyi entropies: a new generalization and some properties</title>
          <summary>We define a new quantum generalization of the family of Renyi entropies.</summary>
          <author><name>Martin Muller-Lennert</name></author>
          <author><name>Frederic Dupuis</name></author>
          <arxiv:journal_ref>J. Math. Phys. 54, 122203 (2013)</arxiv:journal_ref>
          <category term="quant-ph" />
        </entry>
      </feed>`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(atomXml, { status: 200, headers: { 'Content-Type': 'application/atom+xml' } })
    );

    const record = await fetchByArxiv('1306.3142');
    expect(record.arxivId).toBe('1306.3142');
    expect(record.preprintDate).toBe('2013-06-13');
    expect(record.publishedDate).toBe('2013-12-01');
    expect(record.authors).toEqual(['Martin Muller-Lennert', 'Frederic Dupuis']);
    expect(record.keywords).toContain('quant-ph');
  });

  it('handles Semantic Scholar rate limits or outages gracefully without throwing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }));
    const results = await searchSemanticScholar('quantum channel capacity');
    expect(results).toEqual([]);
  });
});

describe('Research Atlas — Local Desktop Workspace Middleware', () => {
  it('attaches the local researcher workspace identity immediately without requiring external sign-in', () => {
    const req = { headers: {} } as AuthRequest;
    const res = {} as Parameters<typeof attachLocalWorkspace>[1];
    const next = vi.fn();

    attachLocalWorkspace(req, res, next);
    expect(req.user).toBeDefined();
    expect(req.user?.uid).toBe('local-desktop-researcher');
    expect(req.user?.email).toBe('researcher@localhost');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
