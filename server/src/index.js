import './env.js';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { migrate } from './db.js';
import authRouter from './routes/auth.js';
import matchesRouter from './routes/matches.js';
import { start as startSimulator } from './simulator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');

export const app = express();
app.use(cors());
app.use(express.json({ limit: '10kb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/ws')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), (err) => err && next());
});

export const server = http.createServer(app);

const PORT = process.env.PORT || 4000;
if (process.env.NODE_ENV !== 'test') {
  await migrate();
  server.listen(PORT, () => {
    console.log(`Krikbuzz server on :${PORT}`);
    if (process.env.SIM_AUTOSTART !== 'false') {
      startSimulator();
    }
  });
}