# Crownfield Discipleship Academy — Administration System

> **Live site: [https://fs-ssz3-administrative.vercel.app](https://fs-ssz3-administrative.vercel.app)** ← sign in and view it here

A complete school administration website with three role-based portals, built around the
**three-stage student journey** from new member to grand graduate.

| Role | Capabilities |
|---|---|
| **Principal** | Access to *everything*: manage staff accounts, classes, subjects, teacher assignments, student records, scores, promotions and full reports/analytics |
| **Administrator** | Input and maintain student records — names, phone numbers, house addresses, class — enter class scores, and promote/induct/graduate students |
| **Teacher** | Self-register and log in, then enter/update scores for the students in the classes and subjects assigned to them |

## The student journey — 3 stages, 21 classes

| Stage | Classes | What happens at the end |
|---|---|---|
| 🌱 **New Members' School** | Class 1, 2, 3 (three weeks of classes) | **Induction** into Foundation School |
| 📖 **Foundation School** | Class 1 – 9 | **Graduation** into the School of Discipleship |
| 🎓 **School of Discipleship** | Class 1 – 9 | **Grand final graduation** 🎓 |

Students enter at New Members' School · Class 1. The **promote** action moves each student
to the next class, and at each stage boundary the correct milestone is applied
(*promote → induct → graduate → grand graduation*). Every milestone is recorded in the
student's journey history, visible on their report card along with a progress bar for their
current stage. Administrators and the principal can also **promote an entire class** at once.

## Quick start

```bash
npm install
npm start          # http://localhost:3000
```

The SQLite database (`data/school.db`) is created and seeded with demo data on first run.

## Deploying to Vercel

The app runs as a single serverless function (`api/index.js` → the Express app) with
`vercel.json` routing all traffic through it. Push to a branch and deploy (Vercel CLI,
dashboard, or the Git integration). Set a `SESSION_SECRET` env variable so sign-in
sessions stay valid across serverless cold starts.

Note: on Vercel the SQLite file lives in the function's temporary storage (`/tmp`) and is
re-seeded with demo data on cold starts — perfect for trying the portal, but connect a
hosted database (Turso, Neon, Vercel Postgres) before using it for real records.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Principal | `principal@school.edu` | `Principal@123` |
| Administrator | `admin@school.edu` | `Admin@123` |
| Teacher | `teacher@school.edu` | `Teacher@123` |

Teachers can also create their own account via **"Create your account"** on the sign-in page.
The principal assigns each teacher to their classes/subjects under **Classes & Subjects → Teacher assignments**.

## Features

- **3-stage journey engine** — 21 stage-aware classes, per-student progression with milestones
  (promotion, induction, stage graduation, grand final graduation), bulk class promotion,
  journey history and per-stage progress tracking
- **Authentication** — bcrypt password hashing, HMAC-signed session cookies (12h), disabled-account lockout
- **Student records** — admission number, name, gender, phone, house address, stage & class, status;
  search & filter; report card with scores + journey history
- **Score entry** — scores 0–100 per subject per term (First/Second/Third Term × session),
  auto letter grades (A–F), remarks, bulk save, live change tracking
- **Teacher scoping** — teachers only see and grade their own assigned class + subject combinations (enforced server-side)
- **Reports** — overall average, pass rate, grade distribution, per-class performance with top
  students (all 21 classes grouped by stage), subject averages, top-10 leaderboard
- **Administration** — staff account management, class & subject management, teacher assignments,
  school settings (name, motto, current term/session)
- **Term/session switcher** — work in any term of the 2025/2026 – 2027/2028 sessions

## Tech stack

- **Backend** — Node.js + Express, `node:sqlite` (zero native dependencies)
- **Frontend** — single-page vanilla JS app with a custom design system (no build step)
- **Data** — seeded demo data: 27 students across the journey, 6 teachers, 21 classes,
  12 subjects, 26 teacher assignments

## API overview

```
POST /api/auth/register | login | logout      GET /api/auth/me
GET/PATCH/POST/DELETE   /api/users  (principal)
GET/POST/PATCH/DELETE   /api/classes · /api/subjects (principal writes)
GET/POST/DELETE         /api/assignments
GET/POST/PATCH/DELETE   /api/students (admin+principal write; teachers read their classes)
GET  /api/students/:id/report                  (scores + journey progress + history)
POST /api/students/:id/promote                 (promote → induct → graduate → grand graduation)
POST /api/classes/:id/promote-all              (bulk promotion for a whole class)
GET/POST/DELETE         /api/scores · POST /api/scores/bulk (teachers restricted to own subjects)
GET /api/dashboard · GET /api/reports (principal+admin)
GET /api/meta · PATCH /api/settings (principal)
```

## Grading scale

| Score | 75–100 | 65–74 | 55–64 | 45–54 | 40–44 | < 40 |
|---|---|---|---|---|---|---|
| Grade | A | B | C | D | E | F |

Pass mark: **40**
