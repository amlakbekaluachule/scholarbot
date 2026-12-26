import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/**
 * Liveness/readiness probe for load balancers and platform health
 * checks (Render `healthCheckPath`, uptime monitors, the demo's
 * "test connection" button). Never cached; reports database
 * reachability and which tutor mode is configured, without leaking
 * connection strings or keys.
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  let database: 'ok' | 'unreachable' = 'ok'
  try {
    await prisma.$queryRaw`SELECT 1`
  } catch {
    database = 'unreachable'
  }

  const healthy = database === 'ok'
  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      database,
      tutorMode: process.env.OPENAI_API_KEY ? 'openai' : 'local',
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    }
  )
}
