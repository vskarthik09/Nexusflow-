import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { signup, login, requireAuth } from './auth.js';
import { Alert, Telemetry } from './models.js';
import { telemetryBus, evaluateTelemetry, deployRule } from './ruleEngine.js';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' } });
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'nexusflow-api' }));
app.post('/api/auth/signup', signup);
app.post('/api/auth/login', login);
app.use('/api', requireAuth);
app.get('/api/me', async (req, res) => {
  const { User } = await import('./models.js');
  const user = await User.findById(req.userId).select('name email');
  res.json({ user });
});
app.post('/api/rules/deploy', async (req, res) => {
  const { ruleId, name, graph } = req.body || {};
  if (!ruleId || !graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges))
    return res.status(400).json({ message: 'ruleId and graph.nodes/edges are required.' });
  const rule = await deployRule(req.userId, { ruleId, name, graph });
  res.json({ success: true, rule });
});
app.post('/api/telemetry', async (req, res) => {
  const { deviceId, metric, value } = req.body || {};
  if (!deviceId || !metric || !Number.isFinite(Number(value)))
    return res.status(400).json({ message: 'deviceId, metric and numeric value are required.' });
  const record = { deviceId: String(deviceId), metric: String(metric), value: Number(value), ts: new Date() };
  const saved = await Telemetry.create(record);
  io.to(String(req.userId)).emit('telemetry', saved);
  telemetryBus.next({ userId: req.userId, telemetry: record });
  res.status(201).json(saved);
});
app.get('/api/telemetry', async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 500);
  res.json(await Telemetry.find().sort({ ts: -1 }).limit(limit).lean());
});
app.get('/api/alerts', async (req, res) => {
  res.json(await Alert.find({ owner: req.userId }).sort({ createdAt: -1 }).limit(100).lean());
});
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId = decoded.sub; next();
  } catch { next(new Error('Authentication required')); }
});
io.on('connection', socket => socket.join(String(socket.userId)));
telemetryBus.subscribe(({ userId, telemetry }) => evaluateTelemetry(userId, telemetry, io).catch(console.error));

async function start() {
  if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) throw new Error('MONGODB_URI and JWT_SECRET are required');
  await mongoose.connect(process.env.MONGODB_URI);
  // Create native time-series collection when it does not already exist.
  const db = mongoose.connection.db;
  const collections = await db.listCollections({ name: 'telemetries' }).toArray();
  if (!collections.length) {
    try { await db.createCollection('telemetries', { timeseries: { timeField: 'ts', metaField: 'deviceId', granularity: 'seconds' } }); }
    catch (e) { if (e.codeName !== 'NamespaceExists') console.warn('Time-series collection setup:', e.message); }
  }
  const port = Number(process.env.PORT) || 4000;
  server.listen(port, () => console.log(`NexusFlow API listening on ${port}`));
}
start().catch(err => { console.error(err); process.exit(1); });
