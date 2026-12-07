'use strict';

/**
 * Database layer — uses Node's built-in SQLite (node:sqlite).
 * Creates the schema and seeds demo data on first run.
 *
 * Student journey (3 stages, 21 classes):
 *   1. New Members' School      — Class 1, 2, 3   (three weeks, then inducted)
 *   2. Foundation School        — Class 1 … 9     (then graduate to stage 3)
 *   3. School of Discipleship   — Class 1 … 9     (then grand final graduation 🎓)
 */

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const DATA_DIR = process.env.DB_DIR || (process.env.VERCEL ? '/tmp' : path.join(__dirname, '..', 'data'));
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'school.db');
const STRUCTURE_VERSION = 'stages-v2';

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');

/* ----------------------------- stage model ----------------------------- */

const STAGES = [
  {
    key: 'new_members',
    name: "New Members' School",
    size: 3,
    next: 'foundation',
    blurb: 'Entry-level stage · three weeks of classes before induction',
  },
  {
    key: 'foundation',
    name: 'Foundation School',
    size: 9,
    next: 'discipleship',
    blurb: 'Nine classes · graduates into the School of Discipleship',
  },
  {
    key: 'discipleship',
    name: 'School of Discipleship',
    size: 9,
    next: null,
    blurb: 'Nine classes · ends with the grand final graduation',
  },
];

const STAGE_BY_KEY = Object.fromEntries(STAGES.map((s) => [s.key, s]));
const STAGE_KEYS = STAGES.map((s) => s.key);

function stageIndex(key) {
  return STAGE_KEYS.indexOf(key);
}

/**
 * What happens when a student finishes `classRow`.
 * Returns { kind, stage, level } where kind is one of:
 *   promoted | inducted | graduated_to_discipleship | grand_graduation
 */
function nextStepFor(classRow) {
  const st = STAGE_BY_KEY[classRow.stage];
  if (!st) return null;
  if (classRow.level < st.size) {
    return { kind: 'promoted', stage: st.key, level: classRow.level + 1 };
  }
  const nextKey = st.next;
  if (!nextKey) return { kind: 'grand_graduation', stage: null, level: null };
  return {
    kind: st.key === 'new_members' ? 'inducted' : 'graduated_to_discipleship',
    stage: nextKey,
    level: 1,
  };
}

/** Human wording for a milestone event. */
function milestoneLabel(kind, fromClass, toClass) {
  const from = fromClass ? `${STAGE_BY_KEY[fromClass.stage]?.name || fromClass.stage} · ${fromClass.name}` : '';
  const to = toClass ? `${STAGE_BY_KEY[toClass.stage]?.name || toClass.stage} · ${toClass.name}` : '';
  switch (kind) {
    case 'inducted':
      return { title: 'Inducted into Foundation School', detail: `Completed New Members' School (${from}) and inducted into ${to}` };
    case 'graduated_to_discipleship':
      return { title: 'Graduated to School of Discipleship', detail: `Completed Foundation School (${from}) and graduated into ${to}` };
    case 'grand_graduation':
      return { title: 'Grand Final Graduation 🎓', detail: `Completed the School of Discipleship (${from}) — grand final graduate` };
    default:
      return { title: `Promoted to ${toClass?.name || 'next class'}`, detail: `Promoted from ${from} to ${to}` };
  }
}

/* ------------------------------- schema ------------------------------- */

// Bootstrap settings table so we can version the structure.
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);');

const verRow = db.prepare("SELECT value FROM settings WHERE key = 'structure_version'").get();
if (!verRow || verRow.value !== STRUCTURE_VERSION) {
  // Structure changed — rebuild demo data from scratch.
  console.log(`[db] Structure ${STRUCTURE_VERSION}: rebuilding database...`);
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    DROP TABLE IF EXISTS scores;
    DROP TABLE IF EXISTS student_events;
    DROP TABLE IF EXISTS students;
    DROP TABLE IF EXISTS teacher_assignments;
    DROP TABLE IF EXISTS classes;
    DROP TABLE IF EXISTS subjects;
    DROP TABLE IF EXISTS users;
    DROP TABLE IF EXISTS settings;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
}

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('principal','admin','teacher')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS classes (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('new_members','foundation','discipleship')),
  level INTEGER NOT NULL CHECK (level >= 1),
  UNIQUE (stage, level)
);

CREATE TABLE IF NOT EXISTS subjects (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id   INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  UNIQUE (teacher_id, class_id, subject_id)
);

CREATE TABLE IF NOT EXISTS students (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  admission_no  TEXT NOT NULL UNIQUE,
  first_name    TEXT NOT NULL,
  last_name     TEXT NOT NULL,
  gender        TEXT NOT NULL DEFAULT '',
  phone         TEXT NOT NULL DEFAULT '',
  house_address TEXT NOT NULL DEFAULT '',
  class_id      INTEGER REFERENCES classes(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','graduated','withdrawn')),
  created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scores (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  term       TEXT NOT NULL,
  session    TEXT NOT NULL,
  score      REAL NOT NULL CHECK (score >= 0 AND score <= 100),
  remarks    TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (student_id, subject_id, term, session)
);

CREATE TABLE IF NOT EXISTS student_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  event      TEXT NOT NULL CHECK (event IN ('enrolled','promoted','inducted','graduated_to_discipleship','grand_graduation')),
  detail     TEXT NOT NULL DEFAULT '',
  from_class TEXT NOT NULL DEFAULT '',
  to_class   TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
CREATE INDEX IF NOT EXISTS idx_scores_student ON scores(student_id);
CREATE INDEX IF NOT EXISTS idx_assign_teacher ON teacher_assignments(teacher_id);
CREATE INDEX IF NOT EXISTS idx_events_student ON student_events(student_id);
`);

/* ------------------------------- helpers ------------------------------ */

const TERMS = ['First Term', 'Second Term', 'Third Term'];
const CURRENT_SESSION = '2026/2027';
const CURRENT_TERM = 'First Term';

/** Nigerian-style letter grade from a 0-100 score. */
function gradeFor(score) {
  if (score == null || Number.isNaN(Number(score))) return '';
  const s = Number(score);
  if (s >= 75) return 'A';
  if (s >= 65) return 'B';
  if (s >= 55) return 'C';
  if (s >= 45) return 'D';
  if (s >= 40) return 'E';
  return 'F';
}

function isPassing(score) {
  return Number(score) >= 40;
}

const STAGE_ORDER_SQL =
  "CASE c.stage WHEN 'new_members' THEN 0 WHEN 'foundation' THEN 1 ELSE 2 END";

/* -------------------------------- seed -------------------------------- */

function seed() {
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (userCount > 0) return; // already seeded

  console.log('[db] Seeding demo data...');

  // one bcrypt hash per unique password keeps cold starts fast on serverless
  const hash = (pw) => bcrypt.hashSync(pw, 10);
  const HASH = {
    principal: hash('Principal@123'),
    admin: hash('Admin@123'),
    teacher: hash('Teacher@123'),
  };

  const insertUser = db.prepare(
    `INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`
  );

  // ---- staff ----
  const principalId = insertUser.run(
    'Pastor Grace Adeyemi', 'principal@school.edu', '+234 803 555 0101', HASH.principal, 'principal'
  ).lastInsertRowid;

  const adminId = insertUser.run(
    'Mr. Daniel Okafor', 'admin@school.edu', '+234 806 555 0102', HASH.admin, 'admin'
  ).lastInsertRowid;

  insertUser.run(
    'Mrs. Funmi Balogun', 'registrar@school.edu', '+234 802 555 0103', HASH.admin, 'admin'
  );

  const teachers = [
    ['Mr. Samuel Eze', 'teacher@school.edu', '+234 805 555 0201'],
    ['Mrs. Ngozi Obi', 'ngozi.obi@school.edu', '+234 805 555 0202'],
    ['Mr. Tunde Adeleke', 'tunde.adeleke@school.edu', '+234 805 555 0203'],
    ['Miss Amaka Nwosu', 'amaka.nwosu@school.edu', '+234 805 555 0204'],
    ['Mr. Ibrahim Musa', 'ibrahim.musa@school.edu', '+234 805 555 0205'],
    ['Mrs. Blessing Uvie', 'blessing.uvie@school.edu', '+234 805 555 0206'],
  ];
  const teacherIds = teachers.map(([name, email, phone]) =>
    insertUser.run(name, email, phone, HASH.teacher, 'teacher').lastInsertRowid
  );

  // ---- classes: the 3-stage journey ----
  const insertClass = db.prepare('INSERT INTO classes (name, stage, level) VALUES (?, ?, ?)');
  const classAt = {}; // `${stage}:${level}` -> class id
  for (const st of STAGES) {
    for (let lvl = 1; lvl <= st.size; lvl++) {
      const id = insertClass.run(`Class ${lvl}`, st.key, lvl).lastInsertRowid;
      classAt[`${st.key}:${lvl}`] = id;
    }
  }
  const cid = (stage, level) => classAt[`${stage}:${level}`];

  // ---- subjects (discipleship curriculum) ----
  const insertSubject = db.prepare('INSERT INTO subjects (name) VALUES (?)');
  const subjectNames = [
    'Bible Foundations', 'Prayer & Devotion', "The Believer's Identity",
    'Evangelism & Missions', 'Church Doctrine', 'Christian Character',
    'Worship & Ministry', 'Leadership & Service', 'Stewardship & Giving',
    'The Holy Spirit', 'Faith Foundations', 'Marriage & Family',
  ];
  const subjectIds = subjectNames.map((n) => insertSubject.run(n).lastInsertRowid);
  const subjectByName = Object.fromEntries(subjectNames.map((n, i) => [n, subjectIds[i]]));

  // ---- teacher assignments (teacher -> class + subject) ----
  const insertAssign = db.prepare(
    'INSERT INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?)'
  );
  const assignments = [
    // t0 Mr. Eze — Bible Foundations across New Members' School + Foundation 1
    [0, 'new_members', 1, 'Bible Foundations'],
    [0, 'new_members', 2, 'Bible Foundations'],
    [0, 'new_members', 3, 'Bible Foundations'],
    [0, 'foundation', 1, 'Bible Foundations'],
    // t1 Mrs. Obi — Prayer & Devotion
    [1, 'new_members', 1, 'Prayer & Devotion'],
    [1, 'new_members', 2, 'Prayer & Devotion'],
    [1, 'new_members', 3, 'Prayer & Devotion'],
    [1, 'foundation', 2, 'Prayer & Devotion'],
    // t2 Mr. Adeleke — Identity / Faith
    [2, 'foundation', 1, "The Believer's Identity"],
    [2, 'foundation', 2, "The Believer's Identity"],
    [2, 'foundation', 3, "The Believer's Identity"],
    [2, 'foundation', 4, 'Faith Foundations'],
    [2, 'foundation', 5, 'Faith Foundations'],
    // t3 Miss Nwosu — Evangelism / Holy Spirit
    [3, 'foundation', 6, 'Evangelism & Missions'],
    [3, 'foundation', 7, 'Evangelism & Missions'],
    [3, 'foundation', 8, 'Evangelism & Missions'],
    [3, 'foundation', 9, 'The Holy Spirit'],
    [3, 'discipleship', 1, 'The Holy Spirit'],
    // t4 Mr. Musa — Church Doctrine in early Discipleship
    [4, 'discipleship', 1, 'Church Doctrine'],
    [4, 'discipleship', 2, 'Church Doctrine'],
    [4, 'discipleship', 3, 'Church Doctrine'],
    [4, 'discipleship', 4, 'Church Doctrine'],
    // t5 Mrs. Uvie — Character / Leadership
    [5, 'foundation', 3, 'Christian Character'],
    [5, 'foundation', 6, 'Christian Character'],
    [5, 'discipleship', 8, 'Leadership & Service'],
    [5, 'discipleship', 9, 'Leadership & Service'],
  ];
  for (const [t, stage, level, subj] of assignments) {
    insertAssign.run(teacherIds[t], cid(stage, level), subjectByName[subj]);
  }

  // ---- students (27) spread across the journey ----
  const insertStudent = db.prepare(
    `INSERT INTO students (admission_no, first_name, last_name, gender, phone, house_address, class_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const students = [
    // name, gender, stage, level, address, phone
    ['Ayo Oghenekaro', 'M', 'new_members', 1, '12 Airport Road, Warri', '+234 810 111 0001'],
    ['Blessing Etetafe', 'F', 'new_members', 1, '45 Ekpan Road, Effurun', '+234 810 111 0002'],
    ['Chukwuemeka Obiora', 'M', 'new_members', 1, '8 Okumagba Avenue, Warri', '+234 810 111 0003'],
    ['Hauwa Sani', 'F', 'new_members', 1, '56 NPA Expressway, Warri', '+234 810 111 0026'],
    ['Doris Ighoyivwi', 'F', 'new_members', 2, '23 Refinery Road, Ekpan', '+234 810 111 0004'],
    ['Emeka Nwachukwu', 'M', 'new_members', 2, '77 PTI Road, Effurun', '+234 810 111 0005'],
    ['Funanya Adebayo', 'F', 'new_members', 2, '19 Jakpa Road, Uvwie', '+234 810 111 0006'],
    ['Godwin Okiemute', 'M', 'new_members', 3, '3 Estate Road, Ogunu', '+234 810 111 0007'],
    ['Janet Eguvwe', 'F', 'new_members', 3, '31 Giwa-Amu Road, Warri', '+234 810 111 0010'],
    ['Ifeanyi Uzoma', 'M', 'foundation', 1, '14 Odiete Road, Iyara', '+234 810 111 0009'],
    ['Grace Asanuvwie', 'F', 'foundation', 1, '25 Ajamogha Layout, Warri', '+234 810 111 0027'],
    ['Peter Okoro', 'M', 'foundation', 1, '14 Okere-Urhobo Road, Warri', '+234 810 111 0028'],
    ['Kelvin Atakpa', 'M', 'foundation', 2, '2 Enerhen Junction, Uvwie', '+234 810 111 0011'],
    ['Linda Ofuoma', 'F', 'foundation', 2, '40 Sapele Road, Warri', '+234 810 111 0012'],
    ['Michael Ezeani', 'M', 'foundation', 3, '9 Ugborikoko Road, Effurun', '+234 810 111 0013'],
    ['Ngozi Umukoro', 'F', 'foundation', 3, '61 Okere Road, Warri', '+234 810 111 0014'],
    ['Osas Igbinedion', 'M', 'foundation', 4, '27 Otovwodo Road, Ughelli', '+234 810 111 0015'],
    ['Patience Akpomiemie', 'F', 'foundation', 5, '15 Ekurede-Urhobo Road, Warri', '+234 810 111 0016'],
    ['Quadri Bello', 'M', 'foundation', 5, '33 Mofor Junction, Uvwie', '+234 810 111 0017'],
    ['Rita Ovwodo', 'F', 'foundation', 6, '10 Deco Road, Warri', '+234 810 111 0018'],
    ['Samuel Oghenegare', 'M', 'foundation', 7, '48 Eburu Street, Iyara', '+234 810 111 0019'],
    ['Tonia Emeka', 'F', 'foundation', 8, '22 Shell Road, Ogunu', '+234 810 111 0020'],
    ['Uche Okonkwo', 'M', 'foundation', 9, '5 Ajamimogha Road, Warri', '+234 810 111 0021'],
    ['Victory Tiebi', 'F', 'discipleship', 6, '18 Pessu Market Road, Warri', '+234 810 111 0022'],
    ['William Ereyitomi', 'M', 'discipleship', 7, '7 Esisi Road, Warri', '+234 810 111 0023'],
    ['Rachel Onoriode', 'F', 'discipleship', 8, '31 Aladja Road, Udu', '+234 810 111 0024'],
    ['Yusuf Abdullahi', 'M', 'discipleship', 9, '12 Hausa Quarters, Warri', '+234 810 111 0025'],
  ];

  const insertEvent = db.prepare(
    `INSERT INTO student_events (student_id, event, detail, from_class, to_class, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const studentIds = [];
  let admSeq = 2026001;
  for (const [name, gender, stage, level, address, phone] of students) {
    const [first, last] = name.split(' ');
    const classId = cid(stage, level);
    const id = insertStudent.run(
      `SCH-${admSeq++}`, first, last, gender, phone, address, classId, adminId
    ).lastInsertRowid;
    const st = STAGE_BY_KEY[stage];
    const label = `${st.name} · Class ${level}`;
    insertEvent.run(id, 'enrolled', `Enrolled at ${label}`, '', label, adminId);
    studentIds.push({ id, stage, level, first, last });
  }

  // ---- scores: 2–3 subjects per student from their stage curriculum ----
  const insertScore = db.prepare(
    `INSERT INTO scores (student_id, subject_id, term, session, score, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const stagePool = {
    new_members: ['Bible Foundations', 'Prayer & Devotion', "The Believer's Identity"],
    foundation: ['Evangelism & Missions', 'Church Doctrine', 'Christian Character', 'Faith Foundations', 'The Holy Spirit'],
    discipleship: ['Worship & Ministry', 'Leadership & Service', 'Stewardship & Giving', 'Marriage & Family'],
  };
  const stageBase = { new_members: 66, foundation: 61, discipleship: 68 };

  let seedNum = 7;
  const randScore = (base) => {
    seedNum = (seedNum * 1103515245 + 12345) % 2147483648;
    const drift = (seedNum % 47) - 26;
    return Math.max(15, Math.min(99, base + drift));
  };

  for (const s of studentIds) {
    const pool = stagePool[s.stage];
    const count = 2 + (s.id % 2); // 2 or 3 subjects
    for (let i = 0; i < count; i++) {
      insertScore.run(
        s.id, subjectByName[pool[(s.id + i) % pool.length]],
        CURRENT_TERM, CURRENT_SESSION, randScore(stageBase[s.stage]), adminId
      );
    }
  }

  // ---- settings ----
  const insertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('current_session', CURRENT_SESSION);
  insertSetting.run('current_term', CURRENT_TERM);
  insertSetting.run('school_name', 'Crownfield Discipleship Academy');
  insertSetting.run('school_motto', 'Learn · Grow · Serve');
  insertSetting.run('structure_version', STRUCTURE_VERSION);

  console.log(`[db] Seeded ${studentIds.length} students, ${teachers.length} teachers, ${Object.keys(classAt).length} classes across 3 stages.`);
}

seed();

/* ------------------------------- queries ------------------------------ */

const q = {
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  userByEmail: db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)'),
  listUsers: db.prepare('SELECT id, name, email, phone, role, status, created_at FROM users ORDER BY created_at'),
  insertUser: db.prepare(
    'INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)'
  ),
  updateUserRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
  updateUserStatus: db.prepare('UPDATE users SET status = ? WHERE id = ?'),
  updateUserPassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
  updateUserProfile: db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),

  listClasses: db.prepare(`SELECT * FROM classes ORDER BY ${STAGE_ORDER_SQL.replace(/c\./g, '')}, level`),
  classById: db.prepare('SELECT * FROM classes WHERE id = ?'),
  findClassByStageLevel: db.prepare('SELECT * FROM classes WHERE stage = ? AND level = ?'),
  insertClass: db.prepare('INSERT INTO classes (name, stage, level) VALUES (?, ?, ?)'),
  updateClass: db.prepare('UPDATE classes SET name = ? WHERE id = ?'),
  deleteClass: db.prepare('DELETE FROM classes WHERE id = ?'),

  listSubjects: db.prepare('SELECT * FROM subjects ORDER BY name'),
  subjectById: db.prepare('SELECT * FROM subjects WHERE id = ?'),
  insertSubject: db.prepare('INSERT INTO subjects (name) VALUES (?)'),
  updateSubject: db.prepare('UPDATE subjects SET name = ? WHERE id = ?'),
  deleteSubject: db.prepare('DELETE FROM subjects WHERE id = ?'),

  listAssignments: db.prepare(`
    SELECT ta.id, ta.teacher_id, ta.class_id, ta.subject_id,
           u.name AS teacher_name, c.name AS class_name, c.stage AS class_stage, c.level AS class_level,
           s.name AS subject_name
    FROM teacher_assignments ta
    JOIN users u ON u.id = ta.teacher_id
    JOIN classes c ON c.id = ta.class_id
    JOIN subjects s ON s.id = ta.subject_id
    ORDER BY u.name, ${STAGE_ORDER_SQL}, c.level, s.name
  `),
  assignmentsForTeacher: db.prepare(`
    SELECT ta.id, ta.class_id, ta.subject_id, c.name AS class_name, c.stage AS class_stage,
           c.level AS class_level, s.name AS subject_name
    FROM teacher_assignments ta
    JOIN classes c ON c.id = ta.class_id
    JOIN subjects s ON s.id = ta.subject_id
    WHERE ta.teacher_id = ?
    ORDER BY ${STAGE_ORDER_SQL}, c.level, s.name
  `),
  insertAssignment: db.prepare(
    'INSERT OR IGNORE INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?)'
  ),
  findAssignment: db.prepare(
    'SELECT * FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ?'
  ),
  deleteAssignment: db.prepare('DELETE FROM teacher_assignments WHERE id = ?'),

  listStudents: db.prepare(`
    SELECT st.*, c.name AS class_name, c.stage AS class_stage, c.level AS class_level
    FROM students st LEFT JOIN classes c ON c.id = st.class_id
    ORDER BY ${STAGE_ORDER_SQL}, c.level, st.last_name, st.first_name
  `),
  studentById: db.prepare(`
    SELECT st.*, c.name AS class_name, c.stage AS class_stage, c.level AS class_level
    FROM students st LEFT JOIN classes c ON c.id = st.class_id
    WHERE st.id = ?
  `),
  studentsInClass: db.prepare("SELECT * FROM students WHERE class_id = ? AND status = 'active'"),
  insertStudent: db.prepare(`
    INSERT INTO students (admission_no, first_name, last_name, gender, phone, house_address, class_id, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
  updateStudent: db.prepare(`
    UPDATE students
    SET first_name = ?, last_name = ?, gender = ?, phone = ?, house_address = ?, class_id = ?, status = ?
    WHERE id = ?
  `),
  moveStudentToClass: db.prepare('UPDATE students SET class_id = ? WHERE id = ?'),
  graduateStudent: db.prepare("UPDATE students SET status = 'graduated' WHERE id = ?"),
  deleteStudent: db.prepare('DELETE FROM students WHERE id = ?'),
  nextAdmissionSeq: db.prepare(
    `SELECT value FROM settings WHERE key = 'admission_seq'`
  ),
  bumpAdmissionSeq: db.prepare(
    `INSERT INTO settings (key, value) VALUES ('admission_seq', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ),

  insertEvent: db.prepare(
    `INSERT INTO student_events (student_id, event, detail, from_class, to_class, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  ),
  eventsForStudent: db.prepare(`
    SELECT se.*, u.name AS created_by_name
    FROM student_events se LEFT JOIN users u ON u.id = se.created_by
    WHERE se.student_id = ?
    ORDER BY se.created_at DESC, se.id DESC
    LIMIT 25
  `),
  recentMilestones: db.prepare(`
    SELECT se.*, st.first_name || ' ' || st.last_name AS student_name, st.admission_no
    FROM student_events se
    JOIN students st ON st.id = se.student_id
    WHERE se.event IN ('inducted','graduated_to_discipleship','grand_graduation')
    ORDER BY se.created_at DESC, se.id DESC
    LIMIT 6
  `),

  scoresForClass: db.prepare(`
    SELECT sc.*, st.first_name, st.last_name, st.admission_no, sub.name AS subject_name,
           u.name AS updated_by_name
    FROM scores sc
    JOIN students st ON st.id = sc.student_id
    JOIN subjects sub ON sub.id = sc.subject_id
    LEFT JOIN users u ON u.id = sc.updated_by
    WHERE st.class_id = ? AND sc.term = ? AND sc.session = ?
    ORDER BY sub.name, st.last_name, st.first_name
  `),
  scoresForStudent: db.prepare(`
    SELECT sc.*, sub.name AS subject_name, u.name AS updated_by_name
    FROM scores sc
    JOIN subjects sub ON sub.id = sc.subject_id
    LEFT JOIN users u ON u.id = sc.updated_by
    WHERE sc.student_id = ? AND sc.term = ? AND sc.session = ?
    ORDER BY sub.name
  `),
  upsertScore: db.prepare(`
    INSERT INTO scores (student_id, subject_id, term, session, score, remarks, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, subject_id, term, session)
    DO UPDATE SET score = excluded.score, remarks = excluded.remarks,
                  updated_by = excluded.updated_by, updated_at = datetime('now')
  `),
  scoreById: db.prepare('SELECT * FROM scores WHERE id = ?'),
  deleteScore: db.prepare('DELETE FROM scores WHERE id = ?'),
  recentScores: db.prepare(`
    SELECT sc.id, sc.score, sc.subject_id, sc.term, sc.session, sc.updated_at,
           st.first_name || ' ' || st.last_name AS student_name, st.admission_no,
           sub.name AS subject_name, c.id AS class_id, c.name AS class_name,
           c.stage AS class_stage, u.name AS updated_by_name
    FROM scores sc
    JOIN students st ON st.id = sc.student_id
    JOIN subjects sub ON sub.id = sc.subject_id
    LEFT JOIN classes c ON c.id = st.class_id
    LEFT JOIN users u ON u.id = sc.updated_by
    ORDER BY sc.updated_at DESC
    LIMIT 12
  `),

  stats: db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
      (SELECT COUNT(*) FROM users WHERE role = 'teacher' AND status = 'active') AS teachers,
      (SELECT COUNT(*) FROM classes) AS classes,
      (SELECT COUNT(*) FROM subjects) AS subjects,
      (SELECT COUNT(*) FROM scores WHERE term = ? AND session = ?) AS score_entries
  `),
  stageCounts: db.prepare(`
    SELECT c.stage, COUNT(st.id) AS students
    FROM classes c
    LEFT JOIN students st ON st.class_id = c.id AND st.status = 'active'
    GROUP BY c.stage
  `),
  graduatedCount: db.prepare("SELECT COUNT(*) AS n FROM students WHERE status = 'graduated'"),
  avgByClass: db.prepare(`
    SELECT c.id, c.name, c.stage, c.level,
           ROUND(AVG(sc.score), 1) AS avg_score,
           COUNT(sc.id) AS entries,
           SUM(CASE WHEN sc.score >= 40 THEN 1 ELSE 0 END) AS passes,
           (SELECT COUNT(*) FROM students s2 WHERE s2.class_id = c.id AND s2.status = 'active') AS student_count
    FROM classes c
    LEFT JOIN students st ON st.class_id = c.id
    LEFT JOIN scores sc ON sc.student_id = st.id AND sc.term = ? AND sc.session = ?
    GROUP BY c.id
    ORDER BY ${STAGE_ORDER_SQL}, c.level
  `),
  avgBySubject: db.prepare(`
    SELECT s.id, s.name,
           ROUND(AVG(sc.score), 1) AS avg_score,
           COUNT(sc.id) AS entries
    FROM subjects s
    LEFT JOIN scores sc ON sc.subject_id = s.id AND sc.term = ? AND sc.session = ?
    GROUP BY s.id, s.name
    ORDER BY avg_score DESC
  `),
  topStudents: db.prepare(`
    SELECT st.id, st.admission_no, st.first_name || ' ' || st.last_name AS name,
           c.name AS class_name, c.stage AS class_stage, c.level AS class_level, c.id AS class_id,
           ROUND(AVG(sc.score), 1) AS avg_score, COUNT(sc.id) AS subjects_taken
    FROM students st
    JOIN scores sc ON sc.student_id = st.id AND sc.term = ? AND sc.session = ?
    LEFT JOIN classes c ON c.id = st.class_id
    GROUP BY st.id
    ORDER BY avg_score DESC
    LIMIT 10
  `),
  overallAverage: db.prepare(`
    SELECT ROUND(AVG(score), 1) AS avg_score,
           SUM(CASE WHEN score >= 40 THEN 1 ELSE 0 END) AS passes,
           COUNT(*) AS total
    FROM scores WHERE term = ? AND session = ?
  `),
  settings: db.prepare('SELECT key, value FROM settings'),
  upsertSetting: db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ),
};

module.exports = {
  db, q, STAGES, STAGE_BY_KEY, nextStepFor, milestoneLabel,
  TERMS, CURRENT_SESSION, CURRENT_TERM, gradeFor, isPassing,
};
