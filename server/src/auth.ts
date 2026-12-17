import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { one, query } from './db.js';

export interface AuthUser {
  id: string;
  org_id: string;
  username: string;
  display_name: string;
  role: 'admin' | 'storekeeper' | 'cook' | 'accountant' | 'auditor';
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser;
  }
}

const JWT_SECRET = process.env.JWT_SECRET || 'dev-insecure-secret-change-me';

export function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}
export function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}
export function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, 10);
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ uid: user.id, org: user.org_id, role: user.role }, JWT_SECRET, {
    expiresIn: '30d',
  });
}

export function verifyToken(token: string): { uid: string; org: string; role: string } {
  return jwt.verify(token, JWT_SECRET) as any;
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'unauthorized' });
  }
  try {
    const payload = verifyToken(header.slice(7));
    const user = await one<AuthUser>(
      `select id, org_id, username, display_name, role from users
       where id=$1 and org_id=$2 and is_active`,
      [payload.uid, payload.org]
    );
    if (!user) return reply.code(401).send({ error: 'user_not_found' });
    request.user = user;
  } catch {
    return reply.code(401).send({ error: 'invalid_token' });
  }
}

/** Role gate: require any of the listed roles. */
export function requireRoles(...roles: AuthUser['role'][]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!roles.includes(request.user.role)) {
      return reply.code(403).send({ error: 'forbidden', required: roles });
    }
  };
}

export async function audit(
  q: { query: Function },
  orgId: string,
  userId: string | null,
  action: string,
  entity: string,
  entityId: string | null,
  payload?: unknown
) {
  await q.query(
    `insert into audit_logs(org_id,user_id,action,entity,entity_id,payload)
     values($1,$2,$3,$4,$5,$6)`,
    [orgId, userId, action, entity, entityId, payload ? JSON.stringify(payload) : null]
  );
}

export async function orgDefaultWarehouse(orgId: string): Promise<string | null> {
  const w = await one<{ id: string }>(
    `select id from warehouses where org_id=$1 and is_active order by created_at limit 1`,
    [orgId]
  ).catch(() => null);
  return w?.id ?? null;
}

export { query, one };
