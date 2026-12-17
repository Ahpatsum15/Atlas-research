import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { extractText } from 'unpdf';

export const PDF_STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'pdfs');
export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB

export interface ExtractedPdfResult {
  pages: Array<{ page: number; text: string }>;
  totalPages: number;
  fingerprint: string;
  inferredTitle: string;
  inferredAuthors: string[];
  inferredAbstract: string;
  inferredDoi?: string;
  inferredArxivId?: string;
  inferredYear?: number;
  inferredReferences: Array<{ title: string; year?: number; doi?: string }>;
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAuthorName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeDocumentFingerprint(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function validatePdfBuffer(buffer: Buffer, originalName: string): void {
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > MAX_PDF_BYTES) {
    throw new Error('PDF exceeds the 25 MB upload size limit.');
  }
  const header = buffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new Error('Invalid file format: file does not have a valid PDF signature (%PDF-).');
  }
  const ext = path.extname(originalName).toLowerCase();
  if (ext && ext !== '.pdf') {
    throw new Error('Only .pdf files are supported.');
  }
}

export async function savePdfSafely(
  userId: string,
  fileId: string,
  buffer: Buffer
): Promise<string> {
  const safeUser = userId.replace(/[^a-zA-Z0-9-]/g, '');
  const safeFile = fileId.replace(/[^a-zA-Z0-9-]/g, '');
  if (!safeUser || !safeFile) {
    throw new Error('Invalid storage identifier.');
  }
  const userDir = path.resolve(PDF_STORAGE_ROOT, safeUser);
  if (!userDir.startsWith(PDF_STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage directory.');
  }
  await fs.mkdir(userDir, { recursive: true });
  const targetPath = path.resolve(userDir, `${safeFile}.pdf`);
  if (!targetPath.startsWith(userDir + path.sep)) {
    throw new Error('Invalid target PDF path.');
  }
  await fs.writeFile(targetPath, buffer);
  return path.relative(PDF_STORAGE_ROOT, targetPath);
}

export function resolveStoredPdfPath(relativePath: string): string {
  const resolved = path.resolve(PDF_STORAGE_ROOT, relativePath);
  if (!resolved.startsWith(PDF_STORAGE_ROOT + path.sep)) {
    throw new Error('Access denied: invalid file path.');
  }
  return resolved;
}

export function extractHeuristicsFromPages(
  pages: Array<{ page: number; text: string }>,
  fallbackFileName: string
): Omit<ExtractedPdfResult, 'pages' | 'totalPages' | 'fingerprint'> {
  const fullText = pages.map((p) => p.text).join('\n\n');
  const firstPage = pages[0]?.text || '';
  const lines = firstPage
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Extract DOI
  const doiMatch = fullText.match(/\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/i);
  const inferredDoi = doiMatch ? doiMatch[1].replace(/[.,;)\]]+$/, '') : undefined;

  // Extract arXiv ID
  const arxivMatch = fullText.match(
    /\barXiv:\s*([a-z\-]+\/\d{7}|\d{4}\.\d{4,5}(?:v\d+)?)\b/i
  );
  const inferredArxivId = arxivMatch ? arxivMatch[1].replace(/v\d+$/i, '') : undefined;

  // Extract publication year (prefer years near page 1)
  const yearMatch =
    firstPage.match(/\b(19[4-9]\d|20[0-2]\d)\b/) || fullText.match(/\b(19[4-9]\d|20[0-2]\d)\b/);
  const inferredYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

  // Infer title: first meaningful line on page 1 not starting with arXiv/http/proceedings boilerplate
  let inferredTitle = fallbackFileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  for (const line of lines.slice(0, 8)) {
    if (
      line.length >= 12 &&
      line.length <= 220 &&
      !/^(arxiv:|http|doi:|ieee|proceedings|vol\.|page|©)/i.test(line)
    ) {
      inferredTitle = line;
      break;
    }
  }

  // Infer abstract
  let inferredAbstract = '';
  const absMatch = fullText.match(
    /\bAbstract\b[\s:—\-]*([\s\S]{40,2200}?)(?:\n\s*(?:1\.?\s+Introduction|I\.?\s+INTRODUCTION|Keywords|Index Terms|Key words)\b)/i
  );
  if (absMatch) {
    inferredAbstract = absMatch[1].replace(/\s+/g, ' ').trim();
  } else if (firstPage.length > 120) {
    inferredAbstract = firstPage.slice(0, 600).replace(/\s+/g, ' ').trim();
  }

  // Infer authors from lines right below title before Abstract
  const inferredAuthors: string[] = [];
  const titleIdx = lines.findIndex((l) => l === inferredTitle);
  if (titleIdx >= 0) {
    for (const candidate of lines.slice(titleIdx + 1, titleIdx + 5)) {
      if (/^abstract\b/i.test(candidate)) break;
      if (candidate.length > 3 && candidate.length < 140 && !/@|university|institute|department/i.test(candidate)) {
        const parts = candidate
          .split(/,| and |&/i)
          .map((s) => s.replace(/[\d*†‡§]+$/g, '').trim())
          .filter((s) => s.length >= 3 && s.split(/\s+/).length <= 5);
        inferredAuthors.push(...parts);
        if (inferredAuthors.length >= 1) break;
      }
    }
  }

  // Infer basic references from References section
  const inferredReferences: Array<{ title: string; year?: number; doi?: string }> = [];
  const refSectionMatch = fullText.match(/\b(?:References|Bibliography)\b([\s\S]{50,12000})$/i);
  if (refSectionMatch) {
    const refLines = refSectionMatch[1]
      .split(/\n(?=\[\d+\]|\d+\.\s)/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length > 25)
      .slice(0, 25);

    for (const rl of refLines) {
      const rDoi = rl.match(/\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/i)?.[1];
      const rYear = rl.match(/\b(19[4-9]\d|20[0-2]\d)\b/)?.[1];
      inferredReferences.push({
        title: rl.slice(0, 220),
        year: rYear ? parseInt(rYear, 10) : undefined,
        doi: rDoi?.replace(/[.,;)\]]+$/, ''),
      });
    }
  }

  return {
    inferredTitle,
    inferredAuthors: Array.from(new Set(inferredAuthors)),
    inferredAbstract,
    inferredDoi,
    inferredArxivId,
    inferredYear,
    inferredReferences,
  };
}

export async function processPdfBuffer(
  buffer: Buffer,
  originalName: string
): Promise<ExtractedPdfResult> {
  validatePdfBuffer(buffer, originalName);
  const fingerprint = computeDocumentFingerprint(buffer);

  let pages: Array<{ page: number; text: string }> = [];
  let totalPages = 0;

  try {
    const extracted = await extractText(new Uint8Array(buffer), { mergePages: false });
    const rawPages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text ?? '')];
    totalPages = extracted.totalPages || rawPages.length;
    pages = rawPages.map((text, idx) => ({
      page: idx + 1,
      text: String(text || '').trim(),
    }));
  } catch (err) {
    console.warn('Primary PDF text extraction failed, using fallback printable extractor:', err);
    // Safe fallback for minimal/malformed synthetic PDFs in tests or scanned PDFs
    const asciiText = buffer
      .toString('latin1')
      .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
      .replace(/\s{3,}/g, '\n')
      .trim();
    pages = [{ page: 1, text: asciiText.slice(0, 12000) }];
    totalPages = 1;
  }

  const heuristics = extractHeuristicsFromPages(pages, originalName);
  return {
    pages,
    totalPages,
    fingerprint,
    ...heuristics,
  };
}

export interface DuplicateCandidate {
  id: string;
  title: string;
  normalizedTitle: string;
  doi: string | null;
  arxivId: string | null;
  documentFingerprint: string | null;
}

export function findDuplicatePaper(
  incoming: {
    title: string;
    doi?: string | null;
    arxivId?: string | null;
    documentFingerprint?: string | null;
  },
  existing: DuplicateCandidate[]
): { duplicate: DuplicateCandidate; reason: string } | null {
  const normIncomingTitle = normalizeTitle(incoming.title);
  const normDoi = incoming.doi?.trim().toLowerCase() || null;
  const normArxiv = incoming.arxivId?.trim().toLowerCase() || null;

  for (const item of existing) {
    if (incoming.documentFingerprint && item.documentFingerprint === incoming.documentFingerprint) {
      return { duplicate: item, reason: 'Identical PDF SHA-256 document fingerprint' };
    }
    if (normDoi && item.doi && item.doi.trim().toLowerCase() === normDoi) {
      return { duplicate: item, reason: `Duplicate DOI (${incoming.doi})` };
    }
    if (normArxiv && item.arxivId && item.arxivId.trim().toLowerCase() === normArxiv) {
      return { duplicate: item, reason: `Duplicate arXiv identifier (${incoming.arxivId})` };
    }
    if (normIncomingTitle.length >= 12 && item.normalizedTitle === normIncomingTitle) {
      return { duplicate: item, reason: 'Matching normalized publication title' };
    }
  }
  return null;
}
