import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { migrate, pool } from './db.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { supplierRoutes } from './routes/suppliers.js';
import { opsRoutes } from './routes/ops.js';
import { mealRoutes } from './routes/meals.js';
import { financeRoutes } from './routes/finance.js';
import { reportRoutes } from './routes/reports.js';
import { adminRoutes } from './routes/admin.js';
import { syncRoutes } from './routes/sync.js';

const app = Fastify({ logger: true });

await app.register(cors, {
  origin: (process.env.CORS_ORIGINS || 'http://localhost:3000').split(','),
  credentials: true,
});

app.setErrorHandler((err: any, req, reply) => {
  req.log.error(err);
  const status = err.statusCode ?? 500;
  reply.code(status).send({ error: err.message || 'internal_error' });
});

app.get('/api/health', async () => {
  await pool.query('select 1');
  return { ok: true, ts: new Date().toISOString() };
});

await app.register(authRoutes);
await app.register(catalogRoutes);
await app.register(supplierRoutes);
await app.register(opsRoutes);
await app.register(mealRoutes);
await app.register(financeRoutes);
await app.register(reportRoutes);
await app.register(adminRoutes);
await app.register(syncRoutes);

const port = Number(process.env.PORT || 4000);
const start = async () => {
  try {
    await migrate();
    await app.listen({ port, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};
start();
