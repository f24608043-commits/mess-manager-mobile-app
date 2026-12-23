import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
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

// Store connected WebSocket clients by mess_id
const clients = new Map<string, Set<any>>();

export function broadcastToMess(messId: string, event: string, data: any) {
  const messClients = clients.get(messId);
  if (messClients) {
    const message = JSON.stringify({ event, data });
    messClients.forEach(client => {
      try {
        client.socket.send(message);
      } catch (e) {
        // Remove dead client
        messClients.delete(client);
      }
    });
  }
}

await app.register(cors, {
  origin: (process.env.CORS_ORIGINS || 'http://localhost:3000').split(','),
  credentials: true,
});

await app.register(websocket);

// WebSocket endpoint for real-time sync
app.register(async function (fastify) {
  fastify.get('/ws', { websocket: true }, (connection, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const messId = url.searchParams.get('mess_id');

    if (!messId) {
      connection.socket.close();
      return;
    }

    // Add client to mess group
    if (!clients.has(messId)) {
      clients.set(messId, new Set());
    }
    clients.get(messId)!.add(connection);

    connection.socket.on('message', (message: any) => {
      // Handle incoming messages if needed
    });

    connection.socket.on('close', () => {
      const messClients = clients.get(messId);
      if (messClients) {
        messClients.delete(connection);
        if (messClients.size === 0) {
          clients.delete(messId);
        }
      }
    });
  });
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
