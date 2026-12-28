<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:451a03,55:b45309,100:f59e0b&height=200&section=header&text=%F0%9F%93%9A%20ScholarBot&fontSize=48&fontColor=ffffff&animation=fadeIn&fontAlignY=38&desc=AI-Powered%20Learning%20Platform&descAlignY=58&descSize=17" width="100%" alt="ScholarBot — AI-Powered Learning Platform" />

**A Coursera-style learning experience with a personal AI tutor.**<br/>
Modern, production-ready, and built with Next.js, TypeScript, and AI integration.

<br/>

<a href="https://amlakbekaluachule.github.io/scholarbot/"><img src="https://img.shields.io/badge/%F0%9F%9A%80_Live_Demo-Try_it_now-f59e0b?style=for-the-badge" alt="Live demo" /></a>
<a href="https://github.com/amlakbekaluachule/scholarbot/stargazers"><img src="https://img.shields.io/github/stars/amlakbekaluachule/scholarbot?style=for-the-badge&color=f59e0b&logo=github&logoColor=white&label=Stars" alt="GitHub stars" /></a>
<a href="https://github.com/amlakbekaluachule/scholarbot/network/members"><img src="https://img.shields.io/github/forks/amlakbekaluachule/scholarbot?style=for-the-badge&color=b45309&logo=github&logoColor=white&label=Forks" alt="GitHub forks" /></a>
<a href="https://github.com/amlakbekaluachule/scholarbot/issues"><img src="https://img.shields.io/github/issues/amlakbekaluachule/scholarbot?style=for-the-badge&color=451a03&logo=github&logoColor=white&label=Issues" alt="GitHub issues" /></a>

<br/><br/>

<img src="https://img.shields.io/badge/Next.js_14-000000?style=flat-square&logo=next.js&logoColor=white" alt="Next.js 14" />
<img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
<img src="https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
<img src="https://img.shields.io/badge/OpenAI-412991?style=flat-square&logo=openai&logoColor=white" alt="OpenAI" />
<img src="https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white" alt="Prisma" />
<img src="https://img.shields.io/badge/NextAuth-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="NextAuth" />
<img src="https://img.shields.io/badge/Radix_UI-161618?style=flat-square&logo=radixui&logoColor=white" alt="Radix UI" />

</div>

---

## ✨ Features

| | Feature | What it does |
|---|---|---|
| 🎓 | **Course management** | Browse, enroll, and learn from expert courses |
| 🤖 | **AI tutor** | 24/7 AI-powered tutoring with context-aware responses |
| 📈 | **Progress tracking** | Monitor your learning progress with detailed analytics |
| 🔐 | **Authentication** | Secure signup and login with NextAuth |
| 📱 | **Responsive design** | A modern UI that works on all devices |
| 🎬 | **Interactive lessons** | Video and text-based lesson content |
| 🧭 | **Dashboard** | A comprehensive overview of your learning journey |
| 🧠 | **Study Lab** | Adaptive learning engine: spaced repetition, mastery tracking, grounded Q&A, study plans |

---

## 🧠 Learning Engine (`lib/learning/`)

The Study Lab (in the app at `/study-lab`, and via the stateless
`POST /api/learning` endpoint) runs on a framework-free TypeScript
learning engine — no external services, fully unit-tested (`npm test`,
116 tests):

| Module | What it does |
|---|---|
| `srs.ts` | SM-2 spaced repetition: ease/interval scheduling, lapse handling, retention statistics, review queues — plus a per-learner power-law forgetting model (decay fitted from review history) that can pull reviews earlier for fast-forgetting learners, never later than SM-2 |
| `quiz.ts` | Extractive flashcard, cloze and MCQ generation mined from study text — every answer traces to a source sentence |
| `bkt.ts` | Bayesian Knowledge Tracing per concept, plus grid-search parameter fitting from response data (degenerate all-correct/all-wrong data is flagged as unidentifiable rather than silently fitted) |
| `irt.ts` | Item Response Theory (1PL/Rasch): learner ability and item difficulty on one shared scale, joint maximum-likelihood estimation with standard errors; extreme response patterns are clamped and flagged, not hidden |
| `graph.ts` + `recommender.ts` | Concept prerequisite graph; the next concept is recommended only when its prerequisites are mastered |
| `ingest.ts` + `retrieval.ts` | Section-aware document chunking with citation offsets; BM25 and TF-IDF passage ranking with per-term score explanations |
| `grounded.ts` | Offline answers composed by quoting retrieved passages with numbered citations — and an explicit abstention when the material does not cover the question |
| `analytics.ts` | Per-topic accuracy (Wilson intervals), misconception clustering (sign errors, repeated distractors, …), and a budget-aware study-plan generator |
| `remediation.ts` | Turns a misconception cluster into an ordered study route: unmastered prerequisites first (topological order), then the target concept, then a re-check quiz sized to the cluster |

The Study Lab ships with a clearly labelled **sample biology
curriculum** so every feature works out of the box; learner state is
stored in the browser's localStorage only and is not synced to an
account. Offline answers are labelled "extractive" — they quote the
material, they are not generated by an AI model.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    A[🎓 Learner] --> B[Next.js 14 App<br/>React · TypeScript · Radix UI]
    B --> C[🤖 AI Tutor<br/>OpenAI]
    B --> D[🔐 NextAuth<br/>secure sessions]
    B --> E[(Prisma + Database<br/>courses · progress · users)]
```

- **Frontend** — Next.js 14 (App Router), React 18, TypeScript, Radix UI, Tailwind
- **AI** — OpenAI-powered tutoring with context-aware responses
- **Data** — Prisma ORM with seedable course content
- **Auth** — NextAuth with bcrypt-hashed credentials

---

## 🌌 Live Demo

**[amlakbekaluachule.github.io/scholarbot](https://amlakbekaluachule.github.io/scholarbot/)** —
an interactive learning universe that runs entirely in your browser (static site in
[`docs/`](docs/), deployable via GitHub Pages from `main/docs`): searchable course
catalog, enroll + lesson player with progress saved locally, a tutor that answers
from lesson content, fill-in-the-blank Quiz Arena, spaced-repetition flashcards,
mastery analytics, and achievements. It can optionally connect to a deployed
ScholarBot backend (`GET /api/courses`) via the ⚙️ API setting, with graceful
local fallback. Scaling/deploy notes: [`docs/SCALING.md`](docs/SCALING.md).

---

## 🚀 Quick Start

```bash
git clone https://github.com/amlakbekaluachule/scholarbot.git
cd scholarbot

npm install

# Configure your .env (database + auth + OpenAI keys), then:
npm run db:generate
npm run db:push
npm run db:seed

npm run dev
```

### Run fully locally (no external services)

SQLite database + built-in offline tutor — no PostgreSQL, no OpenAI key:

```bash
npm run db:local:setup   # generate + push + seed prisma/dev.db (SQLite)
DATABASE_URL=file:./dev.db NEXTAUTH_SECRET=local-dev-secret npm run dev:local
```

Without `OPENAI_API_KEY`, the AI tutor answers from lesson content in
clearly-labeled local mode; set the key and it uses OpenAI automatically.
Production still defaults to PostgreSQL (`prisma/schema.prisma`); the
SQLite variant lives in `prisma/schema.sqlite.prisma`.

End-to-end smoke test (signup → sign-in → enroll → progress → AI chat)
against a running server:

```bash
npm run smoke            # BASE_URL=http://localhost:3100 by default
```

---

<div align="center">

Built by [**Amlakbekalu Achule**](https://github.com/amlakbekaluachule) · Columbia University

<sub>If ScholarBot helps you or sparks an idea, a ⭐ helps other builders find it.</sub>

</div>
