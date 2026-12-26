import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { enforceRateLimit, publicRateLimit } from '@/lib/rate-limit'

/**
 * Public course catalog API.
 *
 * This is the read endpoint the static live demo (docs/, GitHub Pages)
 * can optionally connect to via its "API base URL" setting, and the
 * natural cache point for the whole platform: the catalog changes
 * rarely, so responses are CDN-cacheable (`s-maxage` +
 * `stale-while-revalidate`) and only published courses with public
 * fields are exposed — no user data, no lesson bodies.
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const limited = await enforceRateLimit(publicRateLimit, request)
  if (limited) return limited

  try {
    const courses = await prisma.course.findMany({
      where: { isPublished: true },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        level: true,
        duration: true,
        price: true,
        instructor: { select: { name: true } },
        lessons: {
          orderBy: { order: 'asc' },
          select: {
            id: true,
            title: true,
            description: true,
            order: true,
            duration: true,
            isFree: true,
          },
        },
      },
    })

    return NextResponse.json(
      { courses },
      {
        headers: {
          // Shared caches may serve this for a minute and revalidate in
          // the background for five more — catalog reads then cost ~0
          // database queries at scale. See docs/SCALING.md.
          'Cache-Control':
            'public, s-maxage=60, stale-while-revalidate=300',
        },
      }
    )
  } catch (error) {
    console.error('Course catalog error:', error)
    return NextResponse.json(
      { error: 'Failed to load courses' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
