import { GoogleGenAI } from '@google/genai';

export interface StructuredJsonOptions {
  prompt: string;
  systemInstruction: string;
  schema?: Record<string, unknown>;
  thinkingLevel?: 'low' | 'medium' | 'high';
  pdfBase64?: string;
}

export interface TextGenerationOptions {
  prompt: string;
  systemInstruction: string;
  thinkingLevel?: 'low' | 'medium' | 'high';
}

export interface LLMProvider {
  readonly name: string;
  readonly model: string;
  isAvailable(): boolean;
  generateJson<T>(options: StructuredJsonOptions): Promise<T>;
  generateText(options: TextGenerationOptions): Promise<string>;
  embedTexts(texts: string[]): Promise<number[][]>;
}

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const EMBEDDING_MODEL = 'gemini-embedding-2';

async function withBackoff<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ECONNRESET');
      if (!isRetryable || attempt === maxAttempts - 1) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

class GeminiLLMProvider implements LLMProvider {
  public readonly name = 'gemini';
  public readonly model = DEFAULT_MODEL;
  private client: GoogleGenAI | null = null;

  private getClient(): GoogleGenAI {
    const apiKey = process.env['GEMINI_API_KEY'];
    if (!apiKey) {
      throw new Error(
        'AI analysis is currently unavailable because the server GEMINI_API_KEY is not configured.'
      );
    }
    if (!this.client) {
      this.client = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    return this.client;
  }

  public isAvailable(): boolean {
    return Boolean(process.env['GEMINI_API_KEY']);
  }

  public async generateJson<T>(options: StructuredJsonOptions): Promise<T> {
    const ai = this.getClient();
    const input = options.pdfBase64
      ? [
          {
            type: 'document' as const,
            mime_type: 'application/pdf',
            data: options.pdfBase64,
          },
          {
            type: 'text' as const,
            text: options.prompt,
          },
        ]
      : options.prompt;

    const interaction = await withBackoff(() =>
      ai.interactions.create({
        model: this.model,
        input,
        system_instruction: options.systemInstruction,
        generation_config: options.thinkingLevel
          ? { thinking_level: options.thinkingLevel }
          : undefined,
        response_format: options.schema
          ? {
              type: 'text',
              mime_type: 'application/json',
              schema: options.schema,
            }
          : {
              type: 'text',
              mime_type: 'application/json',
            },
        store: false,
      })
    );

    const raw = (interaction.output_text ?? '').trim();
    if (!raw) {
      throw new Error('Model returned an empty structured response.');
    }

    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    return JSON.parse(cleaned) as T;
  }

  public async generateText(options: TextGenerationOptions): Promise<string> {
    const ai = this.getClient();
    const interaction = await withBackoff(() =>
      ai.interactions.create({
        model: this.model,
        input: options.prompt,
        system_instruction: options.systemInstruction,
        generation_config: options.thinkingLevel
          ? { thinking_level: options.thinkingLevel }
          : undefined,
        store: false,
      })
    );
    const output = (interaction.output_text ?? '').trim();
    if (!output) {
      throw new Error('Model returned an empty text response.');
    }
    return output;
  }

  public async embedTexts(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const ai = this.getClient();
    const vectors: number[][] = [];
    // Batch up to 16 texts per call
    for (let i = 0; i < texts.length; i += 16) {
      const batch = texts.slice(i, i + 16);
      const res = await withBackoff(() =>
        ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: batch,
        })
      );
      const embs = res.embeddings ?? [];
      for (const e of embs) {
        vectors.push(e.values ?? []);
      }
    }
    return vectors;
  }
}

export const llmProvider: LLMProvider = new GeminiLLMProvider();

/**
 * Compute cosine similarity between two numeric vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Deterministic token & LaTeX-aware lexical similarity used alongside vector embeddings
 * so search remains accurate and functional even when external AI embedding services are offline.
 */
export function lexicalMathScore(query: string, text: string): number {
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\\_{}^+\-*/=<>()|\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);

  const qTokens = tokenize(query);
  if (qTokens.length === 0) return 0;
  const targetLower = text.toLowerCase();
  const tSet = new Set(tokenize(text));

  let matched = 0;
  for (const qt of qTokens) {
    if (tSet.has(qt)) {
      matched += 1;
    } else if (targetLower.includes(qt)) {
      matched += 0.65;
    }
  }
  const baseScore = matched / qTokens.length;
  const exactBonus = targetLower.includes(query.trim().toLowerCase()) ? 0.25 : 0;
  return Math.min(1, baseScore + exactBonus);
}
