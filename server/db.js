'use strict';

/**
 * Database layer — uses Node's built-in SQLite (node:sqlite).
 * Creates the schema and seeds demo data on first run.
 */

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'school.db');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

/* ------------------------------- schema ------------------------------- */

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
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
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

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
CREATE INDEX IF NOT EXISTS idx_scores_student ON scores(student_id);
CREATE INDEX IF NOT EXISTS idx_assign_teacher ON teacher_assignments(teacher_id);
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

/* -------------------------------- seed -------------------------------- */

function seed() {
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (userCount > 0) return; // already seeded

  console.log('[db] Seeding demo data...');

  const hash = (pw) => bcrypt.hashSync(pw, 10);

  const insertUser = db.prepare(
    `INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`
  );

  // ---- staff ----
  const principalId = insertUser.run(
    'Mrs. Grace Adeyemi', 'principal@school.edu', '+234 803 555 0101', hash('Principal@123'), 'principal'
  ).lastInsertRowid;

  const adminId = insertUser.run(
    'Mr. Daniel Okafor', 'admin@school.edu', '+234 806 555 0102', hash('Admin@123'), 'admin'
  ).lastInsertRowid;

  insertUser.run(
    'Mrs. Funmi Balogun', 'registrar@school.edu', '+234 802 555 0103', hash('Admin@123'), 'admin'
  );

  const teachers = [
    ['Mr. Samuel Eze', 'teacher@school.edu', '+234 805 555 0201', 'Teacher@123'],
    ['Mrs. Ngozi Obi', 'ngozi.obi@school.edu', '+234 805 555 0202', 'Teacher@123'],
    ['Mr. Tunde Adeleke', 'tunde.adeleke@school.edu', '+234 805 555 0203', 'Teacher@123'],
    ['Miss Amaka Nwosu', 'amaka.nwosu@school.edu', '+234 805 555 0204', 'Teacher@123'],
    ['Mr. Ibrahim Musa', 'ibrahim.musa@school.edu', '+234 805 555 0205', 'Teacher@123'],
    ['Mrs. Blessing Uvie', 'blessing.uvie@school.edu', '+234 805 555 0206', 'Teacher@123'],
  ];
  const teacherIds = teachers.map(([name, email, phone, pw]) =>
    insertUser.run(name, email, phone, hash(pw), 'teacher').lastInsertRowid
  );

  // ---- classes ----
  const insertClass = db.prepare('INSERT INTO classes (name) VALUES (?)');
  const classNames = ['JSS 1A', 'JSS 1B', 'JSS 2A', 'JSS 3A', 'SS 1A', 'SS 2A', 'SS 3A'];
  const classIds = classNames.map((n) => insertClass.run(n).lastInsertRowid);

  // ---- subjects ----
  const insertSubject = db.prepare('INSERT INTO subjects (name) VALUES (?)');
  const subjectNames = [
    'Mathematics', 'English Language', 'Physics', 'Chemistry', 'Biology',
    'Economics', 'Government', 'Literature in English', 'Civic Education',
    'Computer Studies', 'Further Mathematics', 'Geography',
  ];
  const subjectIds = subjectNames.map((n) => insertSubject.run(n).lastInsertRowid);

  // ---- teacher assignments (teacher -> class + subject) ----
  const insertAssign = db.prepare(
    'INSERT INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?)'
  );
  const assignments = [
    [0, 0, 0], [0, 1, 0], [0, 2, 0],          // Mr. Eze: Maths in JSS1A, JSS1B, JSS2A
    [1, 0, 1], [1, 1, 1], [1, 3, 1],          // Mrs. Obi: English in JSS1A, JSS1B, JSS3A
    [2, 4, 2], [2, 5, 2], [2, 6, 2],          // Mr. Adeleke: Physics SS1A, SS2A, SS3A
    [3, 2, 3], [3, 4, 3],                     // Miss Nwosu: Chemistry JSS2A, SS1A
    [4, 5, 4], [4, 6, 4],                     // Mr. Musa: Biology SS2A, SS3A
    [5, 3, 5], [5, 4, 5],                     // Mrs. Uvie: Economics JSS3A, SS1A
  ];
  for (const [t, c, s] of assignments) insertAssign.run(teacherIds[t], classIds[c], subjectIds[s]);

  // ---- students ----
  const insertStudent = db.prepare(
    `INSERT INTO students (admission_no, first_name, last_name, gender, phone, house_address, class_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const students = [
    ['Ayo Oghenekaro', 'M', 'JSS 1A', '12 Airport Road, Warri', '+234 810 111 0001'],
    ['Blessing Etetafe', 'F', 'JSS 1A', '45 Ekpan Road, Effurun', '+234 810 111 0002'],
    ['Chukwuemeka Obiora', 'M', 'JSS 1A', '8 Okumagba Avenue, Warri', '+234 810 111 0003'],
    ['Doris Ighoyivwi', 'F', 'JSS 1A', '23 Refinery Road, Ekpan', '+234 810 111 0004'],
    ['Emeka Nwachukwu', 'M', 'JSS 1B', '77 PTI Road, Effurun', '+234 810 111 0005'],
    ['Funanya Adebayo', 'F', 'JSS 1B', '19 Jakpa Road, Uvwie', '+234 810 111 0006'],
    ['Godwin Okiemute', 'M', 'JSS 1B', '3 Estate Road, Ogunu', '+234 810 111 0007'],
    ['Hauwa Sanni', 'F', 'JSS 2A', '56 NPA Expressway, Warri', '+234 810 111 0008'],
    ['Ifeanyi Uzoma', 'M', 'JSS 2A', '14 Odiete Road, Iyara', '+234 810 111 0009'],
    ['Janet Eguvwe', 'F', 'JSS 2A', '31 Giwa-Amu Road, Warri', '+234 810 111 0010'],
    ['Kelvin Atakpa', 'M', 'JSS 3A', '2 Enerhen Junction, Uvwie', '+234 810 111 0011'],
    ['Linda Ofuoma', 'F', 'JSS 3A', '40 Sapele Road, Warri', '+234 810 111 0012'],
    ['Michael Ezeani', 'M', 'JSS 3A', '9 Ugborikoko Road, Effurun', '+234 810 111 0013'],
    ['Ngozi Umukoro', 'F', 'SS 1A', '61 Okere Road, Warri', '+234 810 111 0014'],
    ['Osas Igbinedion', 'M', 'SS 1A', '27 Otovwodo Road, Ughelli', '+234 810 111 0015'],
    ['Patience Akpomiemie', 'F', 'SS 1A', '15 Ekurede-Urhobo Road, Warri', '+234 810 111 0016'],
    ['Quadri Bello', 'M', 'SS 2A', '33 Mofor Junction, Uvwie', '+234 810 111 0017'],
    ['Rita Ovwodo', 'F', 'SS 2A', '10 Deco Road, Warri', '+234 810 111 0018'],
    ['Samuel Oghenegare', 'M', 'SS 2A', '48 Eburu Street, Iyara', '+234 810 111 0019'],
    ['Tonia Emeka', 'F', 'SS 3A', '22 Shell Road, Ogunu', '+234 810 111 0020'],
    ['Uche Okonkwo', 'M', 'SS 3A', '5 Ajamimogha Road, Warri', '+234 810 111 0021'],
    ['Victory Tiebi', 'F', 'SS 3A', '18 Pessu Market Road, Warri', '+234 810 111 0022'],
  ];

  const classByName = Object.fromEntries(classNames.map((n, i) => [n, classIds[i]]));
  const studentIds = [];
  let admSeq = 2026001;
  for (const [name, gender, cls, address, phone] of students) {
    const [first, last] = name.split(' ');
    const id = insertStudent.run(
      `SCH-${admSeq++}`, first, last, gender, phone, address, classByName[cls], adminId
    ).lastInsertRowid;
    studentIds.push({ id, classId: classByName[cls], first, last });
  }

  // ---- scores: realistic First Term scores for core subjects per class ----
  const insertScore = db.prepare(
    `INSERT INTO scores (student_id, subject_id, term, session, score, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const subjectByName = Object.fromEntries(subjectNames.map((n, i) => [n, subjectIds[i]]));

  // subjects taught per class (from the assignment table plus extras for richer reports)
  const classSubjects = {
    [classIds[0]]: ['Mathematics', 'English Language'],
    [classIds[1]]: ['Mathematics', 'English Language'],
    [classIds[2]]: ['Mathematics', 'Chemistry'],
    [classIds[3]]: ['English Language', 'Economics'],
    [classIds[4]]: ['Physics', 'Chemistry', 'Economics'],
    [classIds[5]]: ['Physics', 'Biology'],
    [classIds[6]]: ['Physics', 'Biology'],
  };

  // deterministic pseudo-random scores so demo data is stable across runs
  let seedNum = 7;
  const randScore = (base) => {
    seedNum = (seedNum * 1103515245 + 12345) % 2147483648;
    const drift = (seedNum % 47) - 26;
    return Math.max(15, Math.min(99, base + drift));
  };

  const classBase = {
    [classIds[0]]: 62, [classIds[1]]: 58, [classIds[2]]: 60, [classIds[3]]: 55,
    [classIds[4]]: 64, [classIds[5]]: 66, [classIds[6]]: 68,
  };

  for (const s of studentIds) {
    for (const subjName of classSubjects[s.classId] || []) {
      insertScore.run(
        s.id, subjectByName[subjName], CURRENT_TERM, CURRENT_SESSION,
        randScore(classBase[s.classId]), adminId
      );
    }
  }

  // ---- settings ----
  const insertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('current_session', CURRENT_SESSION);
  insertSetting.run('current_term', CURRENT_TERM);
  insertSetting.run('school_name', 'Crownfield Secondary School');
  insertSetting.run('school_motto', 'Knowledge · Discipline · Excellence');

  console.log(`[db] Seeded ${studentIds.length} students, ${teachers.length} teachers, ${classNames.length} classes.`);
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

  listClasses: db.prepare('SELECT * FROM classes ORDER BY name'),
  classById: db.prepare('SELECT * FROM classes WHERE id = ?'),
  insertClass: db.prepare('INSERT INTO classes (name) VALUES (?)'),
  updateClass: db.prepare('UPDATE classes SET name = ? WHERE id = ?'),
  deleteClass: db.prepare('DELETE FROM classes WHERE id = ?'),

  listSubjects: db.prepare('SELECT * FROM subjects ORDER BY name'),
  subjectById: db.prepare('SELECT * FROM subjects WHERE id = ?'),
  insertSubject: db.prepare('INSERT INTO subjects (name) VALUES (?)'),
  updateSubject: db.prepare('UPDATE subjects SET name = ? WHERE id = ?'),
  deleteSubject: db.prepare('DELETE FROM subjects WHERE id = ?'),

  listAssignments: db.prepare(`
    SELECT ta.id, ta.teacher_id, ta.class_id, ta.subject_id,
           u.name AS teacher_name, c.name AS class_name, s.name AS subject_name
    FROM teacher_assignments ta
    JOIN users u ON u.id = ta.teacher_id
    JOIN classes c ON c.id = ta.class_id
    JOIN subjects s ON s.id = ta.subject_id
    ORDER BY u.name, c.name, s.name
  `),
  assignmentsForTeacher: db.prepare(`
    SELECT ta.id, ta.class_id, ta.subject_id, c.name AS class_name, s.name AS subject_name
    FROM teacher_assignments ta
    JOIN classes c ON c.id = ta.class_id
    JOIN subjects s ON s.id = ta.subject_id
    WHERE ta.teacher_id = ?
    ORDER BY c.name, s.name
  `),
  insertAssignment: db.prepare(
    'INSERT OR IGNORE INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?)'
  ),
  findAssignment: db.prepare(
    'SELECT * FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ?'
  ),
  deleteAssignment: db.prepare('DELETE FROM teacher_assignments WHERE id = ?'),

  listStudents: db.prepare(`
    SELECT st.*, c.name AS class_name
    FROM students st LEFT JOIN classes c ON c.id = st.class_id
    ORDER BY c.name, st.last_name, st.first_name
  `),
  studentById: db.prepare(`
    SELECT st.*, c.name AS class_name
    FROM students st LEFT JOIN classes c ON c.id = st.class_id
    WHERE st.id = ?
  `),
  insertStudent: db.prepare(`
    INSERT INTO students (admission_no, first_name, last_name, gender, phone, house_address, class_id, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
  updateStudent: db.prepare(`
    UPDATE students
    SET first_name = ?, last_name = ?, gender = ?, phone = ?, house_address = ?, class_id = ?, status = ?
    WHERE id = ?
  `),
  deleteStudent: db.prepare('DELETE FROM students WHERE id = ?'),
  nextAdmissionSeq: db.prepare(
    `SELECT value FROM settings WHERE key = 'admission_seq'`
  ),
  bumpAdmissionSeq: db.prepare(
    `INSERT INTO settings (key, value) VALUES ('admission_seq', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ),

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
           sub.name AS subject_name, c.id AS class_id, c.name AS class_name, u.name AS updated_by_name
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
  avgByClass: db.prepare(`
    SELECT c.id, c.name,
           ROUND(AVG(sc.score), 1) AS avg_score,
           COUNT(sc.id) AS entries,
           SUM(CASE WHEN sc.score >= 40 THEN 1 ELSE 0 END) AS passes
    FROM classes c
    LEFT JOIN students st ON st.class_id = c.id
    LEFT JOIN scores sc ON sc.student_id = st.id AND sc.term = ? AND sc.session = ?
    GROUP BY c.id, c.name
    ORDER BY c.name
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
    SELECT st.id, st.admission_no, st.first_name || ' ' || st.last_name AS name, c.name AS class_name,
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

module.exports = { db, q, TERMS, CURRENT_SESSION, CURRENT_TERM, gradeFor, isPassing };
