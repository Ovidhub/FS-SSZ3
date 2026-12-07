# Crownfield Secondary School — Administration System

A complete school administration website with three role-based portals:

| Role | Capabilities |
|---|---|
| **Principal** | Access to *everything*: manage staff accounts, classes, subjects, teacher assignments, student records, scores, and full reports/analytics |
| **Administrator** | Input and maintain student records — names, phone numbers, house addresses, class — plus enter class scores and view reports |
| **Teacher** | Self-register and log in, then enter/update scores for the students in the classes and subjects assigned to them |

## Quick start

```bash
npm install
npm start          # http://localhost:3000
```

The SQLite database (`data/school.db`) is created and seeded with demo data on first run.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Principal | `principal@school.edu` | `Principal@123` |
| Administrator | `admin@school.edu` | `Admin@123` |
| Teacher | `teacher@school.edu` | `Teacher@123` |

Teachers can also create their own account via **"Create your account"** on the sign-in page.
The principal assigns each teacher to their classes/subjects under **Classes & Subjects → Teacher assignments**.

## Features

- **Authentication** — secure bcrypt password hashing, HMAC-signed session cookies (12h), disabled-account lockout
- **Student records** — admission number, name, gender, phone, house address, class, status; search & filter; per-student report card
- **Score entry** — scores 0–100 per subject per term (First/Second/Third Term × session), auto letter grades (A–F), remarks, bulk save, live change tracking
- **Teacher scoping** — teachers only see and grade their own assigned class + subject combinations (enforced server-side)
- **Reports** — overall average, pass rate, grade distribution, class performance with top students, subject averages, top-10 leaderboard, recent activity
- **Administration** — staff account management (create admins/teachers, change roles, reset passwords, disable/delete), class & subject management, teacher assignments
- **Term/session switcher** — work in any term of the 2025/2026 – 2027/2028 sessions

## Tech stack

- **Backend** — Node.js + Express, `node:sqlite` (zero native dependencies)
- **Frontend** — single-page vanilla JS app with a custom design system (no build step)
- **Data** — seeded demo data: 22 students, 6 teachers, 7 classes, 12 subjects, 16 teacher assignments

## API overview

```
POST /api/auth/register | login | logout      GET /api/auth/me
GET/PATCH/POST/DELETE   /api/users  (principal)
GET/POST/PATCH/DELETE   /api/classes · /api/subjects (principal writes)
GET/POST/DELETE         /api/assignments
GET/POST/PATCH/DELETE   /api/students (admin+principal write; teachers read their classes)
GET /api/students/:id/report
GET/POST/DELETE         /api/scores · POST /api/scores/bulk (teachers restricted to own subjects)
GET /api/dashboard · GET /api/reports (principal+admin)
GET /api/meta · PATCH /api/settings (principal)
```

## Grading scale

| Score | 75–100 | 65–74 | 55–64 | 45–54 | 40–44 | < 40 |
|---|---|---|---|---|---|---|
| Grade | A | B | C | D | E | F |

Pass mark: **40**
