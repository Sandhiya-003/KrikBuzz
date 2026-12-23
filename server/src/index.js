import './env.js';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { pool, migrate } from './db.js';
import authRouter from './routes/auth.js';
import matchesRouter from './routes/matches.js';
import predictionsRouter from './routes/predictions.js';
import chatRouter from './routes/chat.js';
import askRouter from './routes/ask.js';
import { catchUpScoring } from './predictions-scoring.js';
import commentary from './commentary.js';
import { buildScript } from './simulator-script.js';
import { start as startSimulator, stop as stopSimulator } from './simulator.js';
import { attachWebSocket, closeAllWebSockets } from './ws.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');

export const app = express();
app.use(cors());
app.use(express.json({ limit: '10kb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches', predictionsRouter);
app.use('/api/matches', chatRouter);
app.use('/api/matches', askRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/ws')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), (err) => err && next());
});

export const server = http.createServer(app);
attachWebSocket(server);

const PORT = process.env.PORT || 4000;
if (process.env.NODE_ENV !== 'test') {
  await migrate();
  await catchUpScoring('demo');
  await commentary.init({ script: buildScript(42), matchId: 'demo' });
  server.listen(PORT, () => {
    console.log(`Krikbuzz server on :${PORT}`);
    if (process.env.SIM_AUTOSTART !== 'false') {
      startSimulator();
    }
  });

  process.on('SIGTERM', async () => {
    stopSimulator();
    commentary.stop();
    closeAllWebSockets();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    process.exit(0);
  });
}