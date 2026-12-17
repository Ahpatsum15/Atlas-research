export interface ExternalPaperMetadata {
  title: string;
  authors: string[];
  abstract: string;
  doi?: string;
  arxivId?: string;
  publicationYear?: number;
  publishedDate?: string;
  preprintDate?: string;
  journal: string;
  keywords: string[];
  citationCount?: number;
  referenceList: Array<{ title: string; authors?: string; year?: number; doi?: string }>;
  pdfUrl?: string;
  fullTextAvailable: boolean;
  importSource: 'doi' | 'arxiv' | 'crossref' | 'openalex' | 'semantic_scholar';
  sourceUrl?: string;
}

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'api.crossref.org',
  'api.openalex.org',
  'api.semanticscholar.org',
  'export.arxiv.org',
  'arxiv.org',
]);

async function safeExternalFetch(rawUrl: string, timeoutMs = 12000): Promise<Response> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Unsupported URL protocol.');
  }
  if (!ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`External host not permitted: ${parsed.hostname}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ResearchAtlas/1.0 (Scientific Literature Platform; mailto:research-atlas@example.org)',
        Accept: 'application/json, application/xml, text/xml, */*',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function stripXmlTags(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function reconstructOpenAlexAbstract(invertedIndex: Record<string, number[]> | null | undefined): string {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words: Array<{ pos: number; word: string }> = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      words.push({ pos, word });
    }
  }
  words.sort((a, b) => a.pos - b.pos);
  return words.map((w) => w.word).join(' ').trim();
}

export function cleanDoi(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();
}

export function cleanArxivId(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, '')
    .replace(/\.pdf$/i, '')
    .replace(/^arxiv:\s*/i, '')
    .trim();
}

export async function fetchByDoi(rawDoi: string): Promise<ExternalPaperMetadata> {
  const doi = cleanDoi(rawDoi);
  if (!doi || !/^10\.\d{4,9}\/.+/.test(doi)) {
    throw new Error('Invalid DOI format. Expected format like 10.1109/TIT.2004.839515.');
  }

  let title = '';
  let authors: string[] = [];
  let abstract = '';
  let publicationYear: number | undefined;
  let publishedDate: string | undefined;
  let journal = '';
  let citationCount: number | undefined;
  let referenceList: Array<{ title: string; authors?: string; year?: number; doi?: string }> = [];
  let pdfUrl: string | undefined;
  let keywords: string[] = [];

  // 1. Query Crossref
  try {
    const crRes = await safeExternalFetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    if (crRes.ok) {
      const crJson = (await crRes.json()) as {
        message?: {
          title?: string[];
          author?: Array<{ given?: string; family?: string; name?: string }>;
          abstract?: string;
          published?: { 'date-parts'?: number[][] };
          'published-print'?: { 'date-parts'?: number[][] };
          'published-online'?: { 'date-parts'?: number[][] };
          'container-title'?: string[];
          'is-referenced-by-count'?: number;
          subject?: string[];
          reference?: Array<{
            'article-title'?: string;
            unstructured?: string;
            author?: string;
            year?: string;
            DOI?: string;
          }>;
          link?: Array<{ URL?: string; 'content-type'?: string }>;
        };
      };
      const m = crJson.message;
      if (m) {
        title = m.title?.[0]?.trim() || '';
        authors = (m.author ?? [])
          .map((a) => (a.name ? a.name : [a.given, a.family].filter(Boolean).join(' ')).trim())
          .filter(Boolean);
        abstract = m.abstract ? stripXmlTags(m.abstract) : '';
        const dateParts =
          m['published-print']?.['date-parts']?.[0] ||
          m['published-online']?.['date-parts']?.[0] ||
          m.published?.['date-parts']?.[0];
        if (dateParts && dateParts[0]) {
          publicationYear = dateParts[0];
          publishedDate = dateParts.map((n) => String(n).padStart(2, '0')).join('-');
        }
        journal = m['container-title']?.[0] || '';
        citationCount = typeof m['is-referenced-by-count'] === 'number' ? m['is-referenced-by-count'] : undefined;
        keywords = m.subject ?? [];
        referenceList = (m.reference ?? [])
          .slice(0, 40)
          .map((r) => ({
            title: (r['article-title'] || r.unstructured || r.DOI || '').trim(),
            authors: r.author,
            year: r.year ? parseInt(r.year, 10) || undefined : undefined,
            doi: r.DOI,
          }))
          .filter((r) => Boolean(r.title));
        const pdfLink = (m.link ?? []).find(
          (l) => l['content-type'] === 'application/pdf' && l.URL
        );
        if (pdfLink?.URL) {
          pdfUrl = pdfLink.URL;
        }
      }
    }
  } catch (err) {
    console.warn('Crossref lookup warning:', err);
  }

  // 2. Enrich with OpenAlex (abstract, OA PDF, concepts, citation count)
  try {
    const oaRes = await safeExternalFetch(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`
    );
    if (oaRes.ok) {
      const oa = (await oaRes.json()) as {
        title?: string;
        display_name?: string;
        publication_year?: number;
        publication_date?: string;
        cited_by_count?: number;
        abstract_inverted_index?: Record<string, number[]>;
        primary_location?: { source?: { display_name?: string }; pdf_url?: string };
        open_access?: { oa_url?: string };
        authorships?: Array<{ author?: { display_name?: string } }>;
        concepts?: Array<{ display_name?: string }>;
      };
      if (!title && (oa.title || oa.display_name)) {
        title = (oa.title || oa.display_name || '').trim();
      }
      if (authors.length === 0 && oa.authorships) {
        authors = oa.authorships
          .map((a) => a.author?.display_name?.trim() || '')
          .filter(Boolean);
      }
      if (!abstract && oa.abstract_inverted_index) {
        abstract = reconstructOpenAlexAbstract(oa.abstract_inverted_index);
      }
      if (!publicationYear && oa.publication_year) {
        publicationYear = oa.publication_year;
      }
      if (!publishedDate && oa.publication_date) {
        publishedDate = oa.publication_date;
      }
      if (!journal && oa.primary_location?.source?.display_name) {
        journal = oa.primary_location.source.display_name;
      }
      if (citationCount === undefined && typeof oa.cited_by_count === 'number') {
        citationCount = oa.cited_by_count;
      }
      if (keywords.length === 0 && oa.concepts) {
        keywords = oa.concepts
          .slice(0, 8)
          .map((c) => c.display_name || '')
          .filter(Boolean);
      }
      if (!pdfUrl && (oa.primary_location?.pdf_url || oa.open_access?.oa_url)) {
        pdfUrl = oa.primary_location?.pdf_url || oa.open_access?.oa_url;
      }
    }
  } catch (err) {
    console.warn('OpenAlex enrichment warning:', err);
  }

  if (!title) {
    throw new Error(`No publication metadata found for DOI "${doi}" in Crossref or OpenAlex.`);
  }

  return {
    title,
    authors,
    abstract,
    doi,
    publicationYear,
    publishedDate,
    journal,
    keywords,
    citationCount,
    referenceList,
    pdfUrl,
    fullTextAvailable: false,
    importSource: 'doi',
    sourceUrl: `https://doi.org/${doi}`,
  };
}

function parseArxivEntries(xml: string): ExternalPaperMetadata[] {
  const entries: ExternalPaperMetadata[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];
    const getTag = (tag: string) => {
      const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block);
      return m ? stripXmlTags(m[1]) : '';
    };

    const idUrl = getTag('id');
    const arxivMatch = idUrl.match(/arxiv\.org\/abs\/([^\s<]+)/i);
    const arxivId = arxivMatch ? arxivMatch[1].replace(/v\d+$/i, '') : cleanArxivId(idUrl);
    const title = getTag('title');
    if (!title || title.toLowerCase() === 'error') continue;

    const abstract = getTag('summary');
    const published = getTag('published');
    const updated = getTag('updated');
    const doi = getTag('arxiv:doi') || undefined;
    const journalRef = getTag('arxiv:journal_ref');

    const authors: string[] = [];
    const authorRegex = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
    let am: RegExpExecArray | null;
    while ((am = authorRegex.exec(block)) !== null) {
      const name = stripXmlTags(am[1]);
      if (name) authors.push(name);
    }

    const keywords: string[] = [];
    const catRegex = /<category[^>]*term="([^"]+)"/gi;
    let cm: RegExpExecArray | null;
    while ((cm = catRegex.exec(block)) !== null) {
      keywords.push(cm[1]);
    }

    const preprintDate = published ? published.slice(0, 10) : undefined;
    const publicationYear = preprintDate ? parseInt(preprintDate.slice(0, 4), 10) || undefined : undefined;
    const pdfUrl = arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : undefined;

    entries.push({
      title,
      authors,
      abstract,
      doi,
      arxivId,
      publicationYear,
      publishedDate: journalRef ? (updated ? updated.slice(0, 10) : preprintDate) : undefined,
      preprintDate,
      journal: journalRef || 'arXiv Preprint',
      keywords,
      referenceList: [],
      pdfUrl,
      fullTextAvailable: false,
      importSource: 'arxiv',
      sourceUrl: arxivId ? `https://arxiv.org/abs/${arxivId}` : idUrl,
    });
  }
  return entries;
}

export async function fetchByArxiv(rawId: string): Promise<ExternalPaperMetadata> {
  const arxivId = cleanArxivId(rawId);
  if (!arxivId) {
    throw new Error('Invalid arXiv identifier. Example: quant-ph/0304127 or 2106.03845.');
  }

  const res = await safeExternalFetch(
    `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`
  );
  if (!res.ok) {
    throw new Error(`arXiv API returned HTTP ${res.status}.`);
  }
  const xml = await res.text();
  const entries = parseArxivEntries(xml);
  if (entries.length === 0) {
    throw new Error(`No arXiv record found for identifier "${arxivId}".`);
  }
  return entries[0];
}

export async function searchOpenAlex(
  query: string,
  options?: { fromYear?: number; limit?: number }
): Promise<ExternalPaperMetadata[]> {
  const limit = Math.min(options?.limit ?? 8, 15);
  const params = new URLSearchParams({
    search: query,
    'per-page': String(limit),
  });
  if (options?.fromYear) {
    params.set('filter', `from_publication_date:${options.fromYear}-01-01`);
  }

  const res = await safeExternalFetch(`https://api.openalex.org/works?${params.toString()}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{
      title?: string;
      display_name?: string;
      doi?: string;
      publication_year?: number;
      publication_date?: string;
      cited_by_count?: number;
      abstract_inverted_index?: Record<string, number[]>;
      primary_location?: { source?: { display_name?: string }; pdf_url?: string };
      open_access?: { oa_url?: string };
      authorships?: Array<{ author?: { display_name?: string } }>;
      concepts?: Array<{ display_name?: string }>;
      ids?: { openalex?: string };
    }>;
  };

  return (data.results ?? [])
    .filter((r) => Boolean(r.title || r.display_name))
    .map((r) => {
      const doi = r.doi ? cleanDoi(r.doi) : undefined;
      return {
        title: (r.title || r.display_name || '').trim(),
        authors: (r.authorships ?? [])
          .map((a) => a.author?.display_name?.trim() || '')
          .filter(Boolean),
        abstract: reconstructOpenAlexAbstract(r.abstract_inverted_index),
        doi,
        publicationYear: r.publication_year,
        publishedDate: r.publication_date,
        journal: r.primary_location?.source?.display_name || 'Indexed Publication',
        keywords: (r.concepts ?? [])
          .slice(0, 6)
          .map((c) => c.display_name || '')
          .filter(Boolean),
        citationCount: r.cited_by_count,
        referenceList: [],
        pdfUrl: r.primary_location?.pdf_url || r.open_access?.oa_url,
        fullTextAvailable: false,
        importSource: 'openalex' as const,
        sourceUrl: doi ? `https://doi.org/${doi}` : r.ids?.openalex,
      };
    });
}

export async function searchArxiv(query: string, limit = 6): Promise<ExternalPaperMetadata[]> {
  const params = new URLSearchParams({
    search_query: `all:${query}`,
    start: '0',
    max_results: String(Math.min(limit, 12)),
  });
  const res = await safeExternalFetch(`https://export.arxiv.org/api/query?${params.toString()}`);
  if (!res.ok) return [];
  const xml = await res.text();
  return parseArxivEntries(xml);
}

export async function searchCrossref(query: string, limit = 6): Promise<ExternalPaperMetadata[]> {
  const params = new URLSearchParams({
    query,
    rows: String(Math.min(limit, 12)),
  });
  const res = await safeExternalFetch(`https://api.crossref.org/works?${params.toString()}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    message?: {
      items?: Array<{
        DOI?: string;
        title?: string[];
        author?: Array<{ given?: string; family?: string; name?: string }>;
        abstract?: string;
        published?: { 'date-parts'?: number[][] };
        'container-title'?: string[];
        'is-referenced-by-count'?: number;
        subject?: string[];
      }>;
    };
  };

  return (data.message?.items ?? [])
    .filter((item) => Boolean(item.title?.[0]))
    .map((item) => {
      const dateParts = item.published?.['date-parts']?.[0];
      return {
        title: item.title![0].trim(),
        authors: (item.author ?? [])
          .map((a) => (a.name ? a.name : [a.given, a.family].filter(Boolean).join(' ')).trim())
          .filter(Boolean),
        abstract: item.abstract ? stripXmlTags(item.abstract) : '',
        doi: item.DOI,
        publicationYear: dateParts?.[0],
        publishedDate: dateParts
          ? dateParts.map((n) => String(n).padStart(2, '0')).join('-')
          : undefined,
        journal: item['container-title']?.[0] || 'Crossref Indexed',
        keywords: item.subject ?? [],
        citationCount: item['is-referenced-by-count'],
        referenceList: [],
        fullTextAvailable: false,
        importSource: 'crossref' as const,
        sourceUrl: item.DOI ? `https://doi.org/${item.DOI}` : undefined,
      };
    });
}

export async function fetchOpenAlexFollowUpsByDoi(
  doi: string,
  afterYear?: number,
  limit = 8
): Promise<ExternalPaperMetadata[]> {
  try {
    const workRes = await safeExternalFetch(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(cleanDoi(doi))}`
    );
    if (!workRes.ok) return [];
    const work = (await workRes.json()) as { id?: string };
    if (!work.id) return [];
    const oaId = work.id.replace('https://openalex.org/', '');
    const filters = [`cites:${oaId}`];
    if (afterYear) {
      filters.push(`from_publication_date:${afterYear}-01-01`);
    }
    const params = new URLSearchParams({
      filter: filters.join(','),
      sort: 'cited_by_count:desc',
      'per-page': String(Math.min(limit, 12)),
    });
    const citeRes = await safeExternalFetch(`https://api.openalex.org/works?${params.toString()}`);
    if (!citeRes.ok) return [];
    const citeData = (await citeRes.json()) as {
      results?: Array<{
        title?: string;
        display_name?: string;
        doi?: string;
        publication_year?: number;
        publication_date?: string;
        cited_by_count?: number;
        abstract_inverted_index?: Record<string, number[]>;
        primary_location?: { source?: { display_name?: string }; pdf_url?: string };
        open_access?: { oa_url?: string };
        authorships?: Array<{ author?: { display_name?: string } }>;
        concepts?: Array<{ display_name?: string }>;
        ids?: { openalex?: string };
      }>;
    };

    return (citeData.results ?? [])
      .filter((r) => Boolean(r.title || r.display_name))
      .map((r) => {
        const cDoi = r.doi ? cleanDoi(r.doi) : undefined;
        return {
          title: (r.title || r.display_name || '').trim(),
          authors: (r.authorships ?? [])
            .map((a) => a.author?.display_name?.trim() || '')
            .filter(Boolean),
          abstract: reconstructOpenAlexAbstract(r.abstract_inverted_index),
          doi: cDoi,
          publicationYear: r.publication_year,
          publishedDate: r.publication_date,
          journal: r.primary_location?.source?.display_name || 'Indexed Publication',
          keywords: (r.concepts ?? [])
            .slice(0, 6)
            .map((c) => c.display_name || '')
            .filter(Boolean),
          citationCount: r.cited_by_count,
          referenceList: [],
          pdfUrl: r.primary_location?.pdf_url || r.open_access?.oa_url,
          fullTextAvailable: false,
          importSource: 'openalex' as const,
          sourceUrl: cDoi ? `https://doi.org/${cDoi}` : r.ids?.openalex,
        };
      });
  } catch (err) {
    console.warn('OpenAlex follow-up query warning:', err);
    return [];
  }
}

export async function searchSemanticScholar(
  query: string,
  limit = 6
): Promise<ExternalPaperMetadata[]> {
  try {
    const params = new URLSearchParams({
      query,
      limit: String(Math.min(limit, 10)),
      fields: 'title,authors,year,abstract,venue,citationCount,externalIds,openAccessPdf,publicationDate',
    });
    const res = await safeExternalFetch(
      `https://api.semanticscholar.org/graph/v1/paper/search?${params.toString()}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: Array<{
        title?: string;
        authors?: Array<{ name?: string }>;
        year?: number;
        abstract?: string;
        venue?: string;
        citationCount?: number;
        publicationDate?: string;
        externalIds?: { DOI?: string; ArXiv?: string };
        openAccessPdf?: { url?: string };
      }>;
    };
    return (data.data ?? [])
      .filter((p) => Boolean(p.title))
      .map((p) => ({
        title: p.title!.trim(),
        authors: (p.authors ?? []).map((a) => a.name?.trim() || '').filter(Boolean),
        abstract: p.abstract || '',
        doi: p.externalIds?.DOI,
        arxivId: p.externalIds?.ArXiv,
        publicationYear: p.year,
        publishedDate: p.publicationDate,
        journal: p.venue || 'Semantic Scholar Indexed',
        keywords: [],
        citationCount: p.citationCount,
        referenceList: [],
        pdfUrl: p.openAccessPdf?.url,
        fullTextAvailable: false,
        importSource: 'semantic_scholar' as const,
        sourceUrl: p.externalIds?.DOI
          ? `https://doi.org/${p.externalIds.DOI}`
          : p.externalIds?.ArXiv
          ? `https://arxiv.org/abs/${p.externalIds.ArXiv}`
          : undefined,
      }));
  } catch (err) {
    console.warn('Semantic Scholar search warning:', err);
    return [];
  }
}
