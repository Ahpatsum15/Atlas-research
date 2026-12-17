import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { attachLocalWorkspace, type AuthRequest } from './src/middleware/auth.ts';
import { conceptsRouter, searchRouter } from './src/server/routes/conceptsAndSearch.ts';
import { graphRouter } from './src/server/routes/graph.ts';
import { intelligenceRouter } from './src/server/routes/intelligence.ts';
import { papersRouter } from './src/server/routes/papers.ts';
import { workspaceRouter } from './src/server/routes/workspace.ts';
import { ensureStarterCorpus, getOrCreateUser } from './src/server/services/seedCorpus.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env['PORT'] || 3000);
const isProd = process.env['NODE_ENV'] === 'production';

// Lightweight per-user in-memory sliding window rate limiter for heavy AI/external mutations
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxPerMinute: number, methods: string[] = ['POST']) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!methods.includes(req.method)) {
      next();
      return;
    }
    const key = `${req.user?.uid ?? req.ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const recent = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < 60_000);
    if (recent.length >= maxPerMinute) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment and try again.' });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    next();
  };
}

// Synchronize Firebase authenticated user to PostgreSQL UUID & seed foundational corpus on first visit
async function attachDbUser(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : '';
    const dbUser = await getOrCreateUser(uid, email, name);
    req.dbUserId = dbUser.id;
    if (!dbUser.seeded) {
      await ensureStarterCorpus(dbUser.id);
    }
    next();
  } catch (error) {
    console.error('User sync middleware error:', error);
    res.status(500).json({ error: 'Unable to initialize user workspace. Please try again.' });
  }
}

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Local desktop workspace API routes (no external login required)
  const apiRouter = express.Router();
  apiRouter.use(attachLocalWorkspace, attachDbUser);

  apiRouter.use('/papers', rateLimit(60, ['POST']), papersRouter);
  apiRouter.use('/graph', graphRouter);
  apiRouter.use('/concepts', conceptsRouter);
  apiRouter.use('/search', rateLimit(40, ['POST']), searchRouter);
  apiRouter.use('/', workspaceRouter);
  apiRouter.use('/', rateLimit(30, ['POST']), intelligenceRouter);

  app.use('/api', apiRouter);

  // Clean error handler (including multer file size errors)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    if (err instanceof Error && err.message.includes('File too large')) {
      res.status(413).json({ error: 'Uploaded PDF exceeds the 25 MB size limit.' });
      return;
    }
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*splat', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  return app;
}

if (process.env['VITEST'] !== 'true') {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`Research Atlas server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start Research Atlas server:', err);
      process.exit(1);
    });
}
