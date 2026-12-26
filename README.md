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
