import './env.js';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pool, query, migrate } from './db.js';
import authRouter from './routes/auth.js';
import matchesRouter from './routes/matches.js';
import predictionsRouter from './routes/predictions.js';
import chatRouter from './routes/chat.js';
import askRouter from './routes/ask.js';
import pushRouter from './routes/push.js';
import { startPushListener, stopPushListener } from './push.js';
import { catchUpScoring } from './predictions-scoring.js';
import commentary from './commentary.js';
import { initBallCache } from './ball-cache.js';
import { buildScript } from './simulator-script.js';
import {
  start as startSimulator,
  stop as stopSimulator,
  getState as getSimulatorState,
  isPaused as isSimulatorPaused,
  recordActivity as recordSimulatorActivity,
} from './simulator.js';
import {
  attachWebSocket,
  closeAllWebSockets,
  getWsClientCount,
} from './ws.js';

const BOOT_START_MS = Date.now();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');

if (process.env.NODE_ENV !== 'test') {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }
  if (!process.env.GEMINI_API_KEY) {
    console.warn('Warning: GEMINI_API_KEY is empty; using deterministic fallbacks.');
  }
}

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // 'unsafe-inline' allows React inline style attributes; Google Fonts for typography
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
      },
    },
  })
);

const extraOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || extraOrigins.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
  })
);

app.use(express.json({ limit: '10kb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.get('/api/health/deep', async (_req, res) => {
  let db = 'down';
  try {
    await Promise.race([
      query('SELECT 1'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000)),
    ]);
    db = 'up';
  } catch {
    db = 'down';
  }
  const sim = getSimulatorState();
  res.json({
    status: 'ok',
    db,
    simulator: { running: sim.running, lastSeq: sim.lastSeq },
    wsClients: getWsClientCount(),
  });
});

export function isActivityPath(pathname) {
  if (!pathname) return false;
  if (pathname === '/api/health' || pathname.startsWith('/api/health/')) return false;
  if (pathname.startsWith('/api/matches') || pathname === '/api/auth' || pathname.startsWith('/api/auth/')) {
    return true;
  }
  return /\/(snapshot|balls|commentary|predictions|chat|ask)(\/|$)/.test(pathname);
}

app.use((req, _res, next) => {
  if (isActivityPath(req.path)) {
    recordSimulatorActivity();
  }
  next();
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches', predictionsRouter);
app.use('/api/matches', chatRouter);
app.use('/api/matches', askRouter);
app.use('/api/push', pushRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

app.use(
  express.static(clientDist, {
    setHeaders(res, filePath) {
      const base = path.basename(filePath);
      if (base === 'sw.js') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store');
      } else if (base === 'manifest.webmanifest') {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
      } else if (base === 'index.html') {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  })
);
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/ws')) return next();
  if (
    req.path === '/sw.js' ||
    req.path === '/manifest.webmanifest' ||
    req.path.startsWith('/icons/') ||
    req.path.startsWith('/assets/')
  ) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(clientDist, 'index.html'), (err) => err && next());
});

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload too large' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal error' });
});

export const server = http.createServer(app);
attachWebSocket(server);

const PORT = process.env.PORT || 4000;
if (process.env.NODE_ENV !== 'test' && process.env.CONTRACT_IN_PROCESS !== 'true') {
  commentary.setPausedCheck(isSimulatorPaused);
  await migrate();
  await initBallCache('demo');
  await catchUpScoring('demo');
  await commentary.init({ script: buildScript(42), matchId: 'demo' });
  server.listen(PORT, () => {
    console.log(`Krikbuzz server on :${PORT} (startup ${Date.now() - BOOT_START_MS}ms)`);
    startPushListener('demo');
    if (process.env.SIM_AUTOSTART !== 'false') {
      startSimulator();
    }
  });

  process.on('SIGTERM', async () => {
    stopSimulator();
    stopPushListener();
    commentary.stop();
    closeAllWebSockets();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    process.exit(0);
  });
}
