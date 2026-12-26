/** @type {import('next').NextConfig} */
const nextConfig = {
  // The app is stateless (JWT sessions, no in-process user state), so it
  // scales horizontally behind any load balancer / serverless platform.
  // See docs/SCALING.md for the full picture (DB pooling, Redis-backed
  // rate limits, OpenAI cost controls).
  async headers() {
    return [
      {
        // Fingerprinted build assets never change under the same URL.
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        // Baseline hardening for every page/API response. API routes set
        // their own Cache-Control where caching is safe (course catalog)
        // or forbidden (health, authenticated writes).
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ]
  },
}

module.exports = nextConfig
