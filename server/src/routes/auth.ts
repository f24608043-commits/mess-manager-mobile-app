import type { FastifyInstance } from 'fastify';
import { authenticate, hashPassword, requireRoles, signToken, verifyPassword, one, query, audit } from '../auth.js';
import { pool, tx } from '../db.js';

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const { username, password } = req.body as any;
    if (!username || !password) return reply.code(400).send({ error: 'username_and_password_required' });
    const user = await one<any>(
      `select id, org_id, username, display_name, role, password_hash, is_active
       from users where lower(username)=lower($1)`, [username]);
    if (!user || !user.is_active || !(await verifyPassword(password, user.password_hash))) {
      return reply.code(401).send({ error: 'invalid_credentials' });
    }
    const { password_hash, ...safe } = user;
    const org = await one<any>(`select id,name,currency,locale,settings from organizations where id=$1`, [user.org_id]);
    return { token: signToken(safe), user: safe, org };
  });

  app.get('/api/auth/me', { preHandler: authenticate }, async (req) => {
    const org = await one<any>(`select id,name,currency,locale,settings from organizations where id=$1`, [req.user.org_id]);
    return { user: req.user, org };
  });

  // ---- user management (admin) ----
  app.get('/api/users', { preHandler: [authenticate, requireRoles('admin')] }, async (req) => {
    return query(
      `select id, username, email, display_name, role, is_active, created_at
       from users where org_id=$1 order by created_at`, [req.user.org_id]);
  });

  app.post('/api/users', { preHandler: [authenticate, requireRoles('admin')] }, async (req, reply) => {
    const b = req.body as any;
    if (!b.username || !b.password || !b.display_name) {
      return reply.code(400).send({ error: 'username_password_display_name_required' });
    }
    try {
      const hash = await hashPassword(b.password);
      const rows = await query(
        `insert into users(org_id,username,email,password_hash,display_name,role)
         values($1,$2,$3,$4,$5,$6)
         returning id, username, email, display_name, role, is_active, created_at`,
        [req.user.org_id, b.username, b.email ?? null, hash, b.display_name, b.role ?? 'storekeeper']);
      await audit(pool, req.user.org_id, req.user.id, 'user.create', 'user', rows[0].id, { username: b.username });
      return reply.code(201).send(rows[0]);
    } catch (e: any) {
      if (e.code === '23505') return reply.code(409).send({ error: 'username_exists' });
      throw e;
    }
  });

  app.patch('/api/users/:id', { preHandler: [authenticate, requireRoles('admin')] }, async (req, reply) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const sets: string[] = [];
    const params: any[] = [id, req.user.org_id];
    for (const col of ['display_name', 'email', 'role', 'is_active'] as const) {
      if (b[col] !== undefined) { params.push(b[col]); sets.push(`${col}=$${params.length}`); }
    }
    if (b.password) { params.push(await hashPassword(b.password)); sets.push(`password_hash=$${params.length}`); }
    if (!sets.length) return reply.code(400).send({ error: 'nothing_to_update' });
    const rows = await query(
      `update users set ${sets.join(',')} where id=$1 and org_id=$2
       returning id, username, email, display_name, role, is_active`, params);
    if (!rows.length) return reply.code(404).send({ error: 'not_found' });
    return rows[0];
  });
}
