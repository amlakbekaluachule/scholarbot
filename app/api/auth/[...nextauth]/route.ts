import NextAuth from 'next-auth'
import { authOptions } from '@/lib/auth'
import { authRateLimit, enforceRateLimit } from '@/lib/rate-limit'

const handler = NextAuth(authOptions)

/**
 * Credentials sign-in is rate-limited per IP (credential-stuffing
 * defence); every other NextAuth endpoint (session, csrf, signout)
 * passes straight through. See lib/rate-limit.ts and docs/SCALING.md.
 */
async function POST(
  request: Request,
  context: { params: { nextauth: string[] } }
) {
  if (new URL(request.url).pathname.endsWith('/callback/credentials')) {
    const limited = await enforceRateLimit(authRateLimit, request)
    if (limited) return limited
  }
  return handler(request, context)
}

export { handler as GET, POST }
