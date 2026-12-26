#!/usr/bin/env node
/**
 * End-to-end smoke test — no external services required.
 *
 * Prereqs (fully local):
 *   npm run db:local:setup        # SQLite schema + seed (prisma/dev.db)
 *   DATABASE_URL=file:./dev.db NEXTAUTH_SECRET=local-dev-secret \
 *     NEXTAUTH_URL=http://localhost:3100 npm run build
 *   DATABASE_URL=file:./dev.db NEXTAUTH_SECRET=local-dev-secret \
 *     NEXTAUTH_URL=http://localhost:3100 npx next start -p 3100
 * Then:
 *   npm run smoke                 # BASE_URL env overrides http://localhost:3100
 *
 * Covers: home + course catalog render, signup, NextAuth credentials
 * sign-in, session, enroll, lesson progress, lesson-scoped AI chat and
 * general AI chat (local tutor when OPENAI_API_KEY is unset).
 * Exits non-zero on the first failed check.
 */

const BASE = (process.env.BASE_URL || 'http://localhost:3100').replace(/\/$/, '')
const COURSE_ID = process.env.SMOKE_COURSE_ID || 'sample-course-1'
const LESSON_ID = process.env.SMOKE_LESSON_ID || `lesson-${COURSE_ID}-1`

let cookies = new Map()
let step = 0

function storeCookies(res) {
  const setCookie = res.headers.getSetCookie?.() || []
  for (const header of setCookie) {
    const [pair] = header.split(';')
    const eq = pair.indexOf('=')
    if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
  }
}

async function req(path, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (cookies.size > 0) {
    headers.cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }
  const res = await fetch(`${BASE}${path}`, { redirect: 'manual', ...options, headers })
  storeCookies(res)
  return res
}

function check(name, condition, detail = '') {
  step += 1
  if (!condition) {
    console.error(`✗ ${step}. ${name}${detail ? ` — ${detail}` : ''}`)
    process.exit(1)
  }
  console.log(`✓ ${step}. ${name}`)
}

async function json(res) {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { _raw: text.slice(0, 300) }
  }
}

const email = `smoke-${Date.now()}@example.com`
const password = 'smoke-test-password'

// 1. Public pages render
let res = await req('/')
check('GET / renders', res.status === 200, `status ${res.status}`)

res = await req('/courses')
const coursesHtml = await res.text()
check('GET /courses renders seeded catalog', res.status === 200 && coursesHtml.includes('Introduction to Web Development'), `status ${res.status}`)

// 2. Signup
res = await req('/api/auth/signup', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password, name: 'Smoke Tester' }),
})
const signup = await json(res)
check('POST /api/auth/signup creates user', res.status === 200 && signup.user?.email === email, JSON.stringify(signup))

// 3. NextAuth credentials sign-in (csrf + callback)
res = await req('/api/auth/csrf')
const { csrfToken } = await json(res)
check('GET /api/auth/csrf returns token', Boolean(csrfToken))

res = await req('/api/auth/callback/credentials', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ csrfToken, email, password, json: 'true' }),
})
await res.text()
check('POST credentials callback sets session cookie',
  [...cookies.keys()].some((k) => k.includes('next-auth.session-token')),
  `cookies: ${[...cookies.keys()].join(', ')}`)

res = await req('/api/auth/session')
const session = await json(res)
check('GET /api/auth/session returns signed-in user', session.user?.email === email, JSON.stringify(session))

// 4. Enroll + progress
res = await req('/api/courses/enroll', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ courseId: COURSE_ID }),
})
const enroll = await json(res)
check('POST /api/courses/enroll enrolls', res.status === 200 && enroll.enrollment?.courseId === COURSE_ID, JSON.stringify(enroll))

res = await req('/api/progress/complete', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ courseId: COURSE_ID, lessonId: LESSON_ID }),
})
const progress = await json(res)
check('POST /api/progress/complete marks lesson complete',
  res.status === 200 && progress.progress?.completed === true, JSON.stringify(progress))

// 5. AI tutor — lesson-scoped (local tutor offline, OpenAI when key set)
res = await req('/api/ai/chat', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    courseId: COURSE_ID,
    lessonId: LESSON_ID,
    message: 'What is HTML and what is it used for?',
    history: [],
  }),
})
const chat = await json(res)
check('POST /api/ai/chat answers from lesson',
  res.status === 200 && typeof chat.response === 'string' && chat.response.length > 20,
  JSON.stringify(chat).slice(0, 300))
console.log(`   tutor mode: ${chat.mode || 'unknown'}`)

// 6. AI tutor — general
res = await req('/api/ai/chat-general', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ message: 'Summarize how I should study web development', history: [] }),
})
const general = await json(res)
check('POST /api/ai/chat-general answers',
  res.status === 200 && typeof general.response === 'string' && general.response.length > 20,
  JSON.stringify(general).slice(0, 300))

// 7. Auth guard still enforced
cookies = new Map()
res = await req('/api/ai/chat-general', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ message: 'hello', history: [] }),
})
check('Unauthenticated AI chat is rejected (401)', res.status === 401, `status ${res.status}`)

console.log(`\nAll ${step} smoke checks passed against ${BASE}`)
