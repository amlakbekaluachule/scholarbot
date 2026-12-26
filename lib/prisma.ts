import { PrismaClient } from '@prisma/client'

/**
 * Single Prisma client per process (cached on globalThis in dev so hot
 * reloads do not leak connections).
 *
 * Scaling notes (see docs/SCALING.md):
 * - Serverless / many instances: point DATABASE_URL at a pooler
 *   (PgBouncer, Neon/Supabase pooler, or Prisma Accelerate) and append
 *   `?pgbouncer=true&connection_limit=1` for transaction pooling.
 *   Without a pooler, N instances x Prisma's default pool will exhaust
 *   PostgreSQL's max_connections long before the app tier saturates.
 * - Long-lived containers (Render/Fly/Docker): a small explicit pool is
 *   fine, e.g. `?connection_limit=5&pool_timeout=10` per instance, sized
 *   so instances x limit stays under the database limit.
 * - Local demo/dev uses SQLite (prisma/schema.sqlite.prisma), which
 *   needs no pooling at all.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? ['warn', 'error']
        : ['error'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
