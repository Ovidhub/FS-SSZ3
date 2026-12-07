'use strict';

/**
 * Crownfield Secondary School — Administration System
 * Express API + static SPA frontend.
 *
 * Roles
 *  - principal    : full access to everything
 *  - admin        : student records + scores + reports
 *  - teacher      : self-register, then update scores for assigned class/subject
 */

const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');

const {
  db, q, STAGES, STAGE_BY_KEY, nextStepFor, milestoneLabel,
  TERMS, CURRENT_SESSION, CURRENT_TERM, gradeFor, isPassing,
} = require('./db');
const {
  attachUser, requireAuth, requireRole, setSession, clearSession, hashPassword, checkPassword,
} = require('./auth');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(attachUser);

/* ----------------------------- helpers ------------------------------ */

const SESSIONS = ['2025/2026', '2026/2027', '2027/2028'];

function bad(res, message, status = 400) {
  return res.status(status).json({ error: message });
}

function cleanStr(v, max = 200) {
  return String(v ?? '').trim().slice(0, max);
}

function validEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
}

function validPhone(v) {
  const p = String(v || '').trim();
  return p === '' || /^[\d+\-() .]{7,20}$/.test(p);
}

function strongPassword(pw) {
  return typeof pw === 'string' && pw.length >= 8;
}

function nextAdmissionNo() {
  const row = q.nextAdmissionSeq.get();
  const seq = row ? Number(row.value) + 1 : 2026001 + db.prepare('SELECT COUNT(*) AS n FROM students').get().n + 1;
  q.bumpAdmissionSeq.run(String(seq));
  return `SCH-${seq}`;
}

function intParam(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Can this teacher touch this (class, subject) pair? */
function teacherCovers(teacherId, classId, subjectId) {
  return !!q.findAssignment.get(teacherId, classId, subjectId);
}

/* ================================ AUTH ================================ */

app.post('/api/auth/register', (req, res) => {
  const name = cleanStr(req.body.name, 120);
  const email = cleanStr(req.body.email, 160).toLowerCase();
  const phone = cleanStr(req.body.phone, 30);
  const password = req.body.password;

  if (name.length < 3) return bad(res, 'Please provide your full name (at least 3 characters)');
  if (!validEmail(email)) return bad(res, 'Please provide a valid email address');
  if (!validPhone(phone)) return bad(res, 'Phone number looks invalid');
  if (!strongPassword(password)) return bad(res, 'Password must be at least 8 characters');
  if (q.userByEmail.get(email)) return bad(res, 'An account with this email already exists', 409);

  // Teachers self-register; staff accounts are created by the principal.
  const info = q.insertUser.run(name, email, phone, hashPassword(password), 'teacher');
  const user = q.userById.get(Number(info.lastInsertRowid));
  setSession(res, user);
  res.status(201).json({
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
  });
});

app.post('/api/auth/login', (req, res) => {
  const email = cleanStr(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || '');

  const user = q.userByEmail.get(email);
  if (!user || !checkPassword(password, user.password_hash)) {
    return bad(res, 'Invalid email or password', 401);
  }
  if (user.status !== 'active') return bad(res, 'This account has been disabled. Contact the principal.', 403);

  setSession(res, user);
  res.json({
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
  });
});

app.post('/api/auth/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not signed in' });
  res.json({ user: req.user });
});

/* ================================ META ================================ */

app.get('/api/meta', (req, res) => {
  const settings = Object.fromEntries(q.settings.all().map((r) => [r.key, r.value]));
  res.json({
    terms: TERMS,
    sessions: SESSIONS,
    currentTerm: settings.current_term || CURRENT_TERM,
    currentSession: settings.current_session || CURRENT_SESSION,
    schoolName: settings.school_name || 'Crownfield Discipleship Academy',
    schoolMotto: settings.school_motto || 'Learn · Grow · Serve',
    stages: STAGES.map((s) => ({ key: s.key, name: s.name, size: s.size, blurb: s.blurb })),
  });
});

app.patch('/api/settings', requireAuth, requireRole('principal'), (req, res) => {
  const allowed = ['current_term', 'current_session', 'school_name', 'school_motto'];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      const val = cleanStr(req.body[key], 120);
      if (!val) return bad(res, `${key} cannot be empty`);
      if (key === 'current_term' && !TERMS.includes(val)) return bad(res, 'Invalid term');
      if (key === 'current_session' && !SESSIONS.includes(val)) return bad(res, 'Invalid session');
      q.upsertSetting.run(key, val);
    }
  }
  res.json({ ok: true });
});

/* ================================ USERS =============================== */

app.get('/api/users', requireAuth, requireRole('principal'), (req, res) => {
  res.json({ users: q.listUsers.all() });
});

app.post('/api/users', requireAuth, requireRole('principal'), (req, res) => {
  const name = cleanStr(req.body.name, 120);
  const email = cleanStr(req.body.email, 160).toLowerCase();
  const phone = cleanStr(req.body.phone, 30);
  const role = cleanStr(req.body.role, 20);
  const password = req.body.password;

  if (name.length < 3) return bad(res, 'Please provide a full name');
  if (!validEmail(email)) return bad(res, 'Please provide a valid email address');
  if (!validPhone(phone)) return bad(res, 'Phone number looks invalid');
  if (!['admin', 'teacher'].includes(role)) return bad(res, 'Role must be admin or teacher');
  if (!strongPassword(password)) return bad(res, 'Password must be at least 8 characters');
  if (q.userByEmail.get(email)) return bad(res, 'An account with this email already exists', 409);

  const info = q.insertUser.run(name, email, phone, hashPassword(password), role);
  const user = q.userById.get(Number(info.lastInsertRowid));
  res.status(201).json({
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, status: user.status },
  });
});

app.patch('/api/users/:id', requireAuth, requireRole('principal'), (req, res) => {
  const id = intParam(req.params.id);
  if (!id) return bad(res, 'Invalid user id');
  const user = q.userById.get(id);
  if (!user) return bad(res, 'User not found', 404);
  if (id === req.user.id && (req.body.role || req.body.status === 'disabled')) {
    return bad(res, 'You cannot demote or disable your own principal account');
  }

  if (req.body.role !== undefined) {
    const role = cleanStr(req.body.role, 20);
    if (!['principal', 'admin', 'teacher'].includes(role)) return bad(res, 'Invalid role');
    q.updateUserRole.run(role, id);
  }
  if (req.body.status !== undefined) {
    const status = cleanStr(req.body.status, 20);
    if (!['active', 'disabled'].includes(status)) return bad(res, 'Invalid status');
    q.updateUserStatus.run(status, id);
  }
  if (req.body.password !== undefined) {
    if (!strongPassword(req.body.password)) return bad(res, 'Password must be at least 8 characters');
    q.updateUserPassword.run(hashPassword(req.body.password), id);
  }
  if (req.body.name !== undefined || req.body.phone !== undefined) {
    const name = req.body.name !== undefined ? cleanStr(req.body.name, 120) : user.name;
    const phone = req.body.phone !== undefined ? cleanStr(req.body.phone, 30) : user.phone;
    if (name.length < 3) return bad(res, 'Name is too short');
    if (!validPhone(phone)) return bad(res, 'Phone number looks invalid');
    q.updateUserProfile.run(name, phone, id);
  }

  res.json({ ok: true });
});

app.delete('/api/users/:id', requireAuth, requireRole('principal'), (req, res) => {
  const id = intParam(req.params.id);
  if (!id) return bad(res, 'Invalid user id');
  if (id === req.user.id) return bad(res, 'You cannot delete your own account');
  const user = q.userById.get(id);
  if (!user) return bad(res, 'User not found', 404);
  q.deleteUser.run(id);
  res.json({ ok: true });
});

/* ============================ CLASSES / SUBJECTS ====================== */

app.get('/api/classes', requireAuth, (req, res) => {
  const rows = q.listClasses.all().map((c) => {
    const n = db.prepare("SELECT COUNT(*) AS n FROM students WHERE class_id = ? AND status = 'active'").get(c.id).n;
    return { ...c, student_count: n };
  });
  res.json({ classes: rows });
});

app.post('/api/classes', requireAuth, requireRole('principal'), (req, res) => {
  const name = cleanStr(req.body.name, 60);
  const stage = cleanStr(req.body.stage, 30);
  const level = intParam(req.body.level);

  if (!STAGE_BY_KEY[stage]) return bad(res, 'Stage must be New Members\' School, Foundation School or School of Discipleship');
  if (!level || level > STAGE_BY_KEY[stage].size) {
    return bad(res, `Level must be between 1 and ${STAGE_BY_KEY[stage].size} for ${STAGE_BY_KEY[stage].name}`);
  }
  const label = name || `Class ${level}`;
  try {
    const info = q.insertClass.run(label, stage, level);
    res.status(201).json({ class: { id: Number(info.lastInsertRowid), name: label, stage, level } });
  } catch {
    return bad(res, `${STAGE_BY_KEY[stage].name} already has a Class ${level}`, 409);
  }
});

app.patch('/api/classes/:id', requireAuth, requireRole('principal'), (req, res) => {
  const id = intParam(req.params.id);
  const name = cleanStr(req.body.name, 60);
  if (!id || !q.classById.get(id)) return bad(res, 'Class not found', 404);
  if (!name) return bad(res, 'Class name is required');
  try {
    q.updateClass.run(name, id);
    res.json({ ok: true });
  } catch {
    return bad(res, 'A class with this name already exists', 409);
  }
});

app.delete('/api/classes/:id', requireAuth, requireRole('principal'), (req, res) => {
  const id = intParam(req.params.id);
  if (!id || !q.classById.get(id)) return bad(res, 'Class not found', 404);
  const inUse = db.prepare('SELECT COUNT(*) AS n FROM students WHERE class_id = ?').get(id).n;
  if (inUse > 0) return bad(res, 'Cannot delete a class that still has students. Move them first.', 409);
  q.deleteClass.run(id);
  res.json({ ok: true });
});

app.get('/api/subjects', requireAuth, (req, res) => {
  res.json({ subjects: q.listSubjects.all() });
});

app.post('/api/subjects', requireAuth, requireRole('principal'), (req, res) => {
  const name = cleanStr(req.body.name, 80);
  if (!name) return bad(res, 'Subject name is required');
  try {
    const info = q.insertSubject.run(name);
    res.status(201).json({ subject: { id: Number(info.lastInsertRowid), name } });
  } catch {
    return bad(res, 'A subject with this name already exists', 409);
  }
});

app.patch('/api/subjects/:id', requireAuth, requireRole('principal'), (req, res) => {
  const id = intParam(req.params.id);
  const name = cleanStr(req.body.name, 80);
  if (!id || !q.subjectById.get(id)) return bad(res, 'Subject not found', 404);
  if (!name) return bad(res, 'Subject name is required');
  try {
    q.updateSubject.run(name, id);
    res.json({ ok: true });
  } catch {
    return bad(res, 'A subject with this name already exists', 409);
  }
});

app.delete('/api/subjects/:id', requireAuth, requireRole('principal'), (req, res) => {
  const id = intParam(req.params.id);
  if (!id || !q.subjectById.get(id)) return bad(res, 'Subject not found', 404);
  q.deleteSubject.run(id);
  res.json({ ok: true });
});

/* ============================== ASSIGNMENTS =========================== */

app.get('/api/assignments', requireAuth, (req, res) => {
  if (req.user.role === 'teacher') {
    return res.json({ assignments: q.assignmentsForTeacher.all(req.user.id) });
  }
  res.json({ assignments: q.listAssignments.all() });
});

app.post('/api/assignments', requireAuth, requireRole('principal'), (req, res) => {
  const teacherId = intParam(req.body.teacher_id);
  const classId = intParam(req.body.class_id);
  const subjectId = intParam(req.body.subject_id);
  if (!teacherId || !classId || !subjectId) return bad(res, 'teacher_id, class_id and subject_id are required');

  const teacher = q.userById.get(teacherId);
  if (!teacher || teacher.role !== 'teacher') return bad(res, 'Select a valid teacher', 404);
  if (!q.classById.get(classId)) return bad(res, 'Class not found', 404);
  if (!q.subjectById.get(subjectId)) return bad(res, 'Subject not found', 404);
  if (teacherCovers(teacherId, classId, subjectId)) return bad(res, 'This teacher already teaches that subject in that class', 409);

  const info = q.insertAssignment.run(teacherId, classId, subjectId);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.delete('/api/assignments/:id', requireAuth, requireRole('principal'), (req, res) => {
  const id = intParam(req.params.id);
  if (!id) return bad(res, 'Invalid assignment id');
  q.deleteAssignment.run(id);
  res.json({ ok: true });
});

/* ================================ STUDENTS ============================ */

app.get('/api/students', requireAuth, (req, res) => {
  let rows = q.listStudents.all();
  const search = cleanStr(req.body?.q ?? req.query.q, 80).toLowerCase();
  const classFilter = req.query.class_id ? intParam(req.query.class_id) : null;

  if (req.user.role === 'teacher') {
    const mine = new Set(q.assignmentsForTeacher.all(req.user.id).map((a) => a.class_id));
    rows = rows.filter((s) => s.class_id != null && mine.has(s.class_id));
  }
  if (classFilter) rows = rows.filter((s) => s.class_id === classFilter);
  if (search) {
    rows = rows.filter((s) =>
      `${s.first_name} ${s.last_name} ${s.admission_no} ${s.phone} ${s.house_address}`.toLowerCase().includes(search)
    );
  }
  res.json({ students: rows });
});

app.post('/api/students', requireAuth, requireRole('principal', 'admin'), (req, res) => {
  const firstName = cleanStr(req.body.first_name, 60);
  const lastName = cleanStr(req.body.last_name, 60);
  const gender = cleanStr(req.body.gender, 10);
  const phone = cleanStr(req.body.phone, 30);
  const address = cleanStr(req.body.house_address, 240);
  const classId = intParam(req.body.class_id);

  if (firstName.length < 2) return bad(res, 'First name is required');
  if (lastName.length < 2) return bad(res, 'Last name is required');
  if (gender && !['M', 'F'].includes(gender)) return bad(res, 'Gender must be M or F');
  if (!validPhone(phone)) return bad(res, 'Phone number looks invalid');
  if (!address) return bad(res, 'House address is required');
  if (!classId || !q.classById.get(classId)) return bad(res, 'Please select a valid class');

  const admissionNo = cleanStr(req.body.admission_no, 30) || nextAdmissionNo();
  const exists = db.prepare('SELECT id FROM students WHERE admission_no = ?').get(admissionNo);
  if (exists) return bad(res, 'That admission number is already in use', 409);

  const info = q.insertStudent.run(
    admissionNo, firstName, lastName, gender, phone, address, classId, req.user.id
  );
  const student = q.studentById.get(Number(info.lastInsertRowid));
  res.status(201).json({ student });
});

app.patch('/api/students/:id', requireAuth, requireRole('principal', 'admin'), (req, res) => {
  const id = intParam(req.params.id);
  const student = id && q.studentById.get(id);
  if (!student) return bad(res, 'Student not found', 404);

  const firstName = req.body.first_name !== undefined ? cleanStr(req.body.first_name, 60) : student.first_name;
  const lastName = req.body.last_name !== undefined ? cleanStr(req.body.last_name, 60) : student.last_name;
  const gender = req.body.gender !== undefined ? cleanStr(req.body.gender, 10) : student.gender;
  const phone = req.body.phone !== undefined ? cleanStr(req.body.phone, 30) : student.phone;
  const address = req.body.house_address !== undefined ? cleanStr(req.body.house_address, 240) : student.house_address;
  const status = req.body.status !== undefined ? cleanStr(req.body.status, 20) : student.status;
  const classId = req.body.class_id !== undefined ? intParam(req.body.class_id) : student.class_id;

  if (firstName.length < 2) return bad(res, 'First name is required');
  if (lastName.length < 2) return bad(res, 'Last name is required');
  if (gender && !['M', 'F'].includes(gender)) return bad(res, 'Gender must be M or F');
  if (!validPhone(phone)) return bad(res, 'Phone number looks invalid');
  if (!address) return bad(res, 'House address is required');
  if (!['active', 'graduated', 'withdrawn'].includes(status)) return bad(res, 'Invalid status');
  if (classId && !q.classById.get(classId)) return bad(res, 'Class not found');

  q.updateStudent.run(firstName, lastName, gender, phone, address, classId ?? null, status, id);
  res.json({ student: q.studentById.get(id) });
});

app.delete('/api/students/:id', requireAuth, requireRole('principal', 'admin'), (req, res) => {
  const id = intParam(req.params.id);
  if (!id || !q.studentById.get(id)) return bad(res, 'Student not found', 404);
  q.deleteStudent.run(id);
  res.json({ ok: true });
});

/* --------------------- student journey / progression --------------------- */

/**
 * Apply the next journey step to one student:
 *   promote → induct (into Foundation School) → graduate (to School of
 *   Discipleship) → grand final graduation 🎓
 */
function promoteStudent(student, userId) {
  if (student.status !== 'active') {
    return { status: 409, error: 'Only active students can move to the next stage' };
  }
  if (!student.class_id || !student.class_stage) {
    return { status: 409, error: 'This student is not in a class yet' };
  }
  const fromClass = { stage: student.class_stage, level: student.class_level, name: student.class_name };
  const step = nextStepFor(fromClass);
  if (!step) return { status: 409, error: 'No next step for this class' };

  const fromLabel = `${STAGE_BY_KEY[fromClass.stage].name} · ${fromClass.name}`;

  if (step.kind === 'grand_graduation') {
    const label = milestoneLabel(step.kind, fromClass, null);
    q.graduateStudent.run(student.id);
    q.insertEvent.run(student.id, step.kind, label.detail, fromLabel, 'Grand Graduation', userId);
    return { kind: step.kind, title: label.title, message: label.detail };
  }

  const toClass = q.findClassByStageLevel.get(step.stage, step.level);
  if (!toClass) {
    return {
      status: 409,
      error: `Please create ${STAGE_BY_KEY[step.stage].name} · Class ${step.level} first (Classes & Subjects)`,
    };
  }
  const label = milestoneLabel(step.kind, fromClass, toClass);
  const toLabel = `${STAGE_BY_KEY[toClass.stage].name} · ${toClass.name}`;
  q.moveStudentToClass.run(toClass.id, student.id);
  q.insertEvent.run(
    student.id,
    step.kind === 'promoted' ? 'promoted' : step.kind,
    label.detail, fromLabel, toLabel, userId
  );
  return { kind: step.kind, title: label.title, message: label.detail };
}

app.post('/api/students/:id/promote', requireAuth, requireRole('principal', 'admin'), (req, res) => {
  const id = intParam(req.params.id);
  const student = id && q.studentById.get(id);
  if (!student) return bad(res, 'Student not found', 404);

  const result = promoteStudent(student, req.user.id);
  if (result.error) return bad(res, result.error, result.status || 400);
  res.json({ ok: true, event: result.kind, title: result.title, message: result.message, student: q.studentById.get(id) });
});

app.post('/api/classes/:id/promote-all', requireAuth, requireRole('principal', 'admin'), (req, res) => {
  const id = intParam(req.params.id);
  const cls = id && q.classById.get(id);
  if (!cls) return bad(res, 'Class not found', 404);

  const roster = q.studentsInClass.all(id);
  if (!roster.length) return bad(res, 'There are no active students in this class');

  const summary = { promoted: 0, inducted: 0, graduated_to_discipleship: 0, grand_graduation: 0, errors: 0 };
  let title = '';
  for (const row of roster) {
    const student = q.studentById.get(row.id);
    const result = promoteStudent(student, req.user.id);
    if (result.error) { summary.errors++; continue; }
    summary[result.kind]++;
    title = result.title;
  }
  res.json({ ok: true, summary, title, message: `Processed ${roster.length} student${roster.length === 1 ? '' : 's'}` });
});

/** One student's full report card (scores across subjects + journey history). */
app.get('/api/students/:id/report', requireAuth, (req, res) => {
  const id = intParam(req.params.id);
  const student = id && q.studentById.get(id);
  if (!student) return bad(res, 'Student not found', 404);

  if (req.user.role === 'teacher') {
    const mine = new Set(q.assignmentsForTeacher.all(req.user.id).map((a) => a.class_id));
    if (!mine.has(student.class_id)) return bad(res, 'This student is not in your class', 403);
  }

  const term = cleanStr(req.query.term, 30) || CURRENT_TERM;
  const session = cleanStr(req.query.session, 20) || CURRENT_SESSION;
  const scores = q.scoresForStudent.all(id, term, session).map((s) => ({
    ...s, grade: gradeFor(s.score), pass: isPassing(s.score),
  }));
  const avg = scores.length ? Math.round((scores.reduce((a, s) => a + s.score, 0) / scores.length) * 10) / 10 : null;

  // journey progress
  let progress = null;
  if (student.class_stage) {
    const st = STAGE_BY_KEY[student.class_stage];
    const step = nextStepFor({ stage: student.class_stage, level: student.class_level });
    const stepTitles = {
      promoted: `Next: promotion to Class ${student.class_level + 1}`,
      inducted: 'Next: induction into Foundation School',
      graduated_to_discipleship: 'Next: graduation into the School of Discipleship',
      grand_graduation: 'Next: Grand Final Graduation 🎓',
    };
    progress = {
      stage: st.key,
      stageName: st.name,
      level: student.class_level,
      stageSize: st.size,
      status: student.status,
      nextAction: student.status === 'active' && step ? (stepTitles[step.kind] || 'Next: progress') : (student.status === 'graduated' ? 'Grand graduate 🎓' : '—'),
    };
  }
  const events = q.eventsForStudent.all(id);

  res.json({ student, scores, average: avg, term, session, progress, events });
});

/* ================================ SCORES ============================== */

function scoresQuery(req) {
  return {
    classId: intParam(req.query.class_id),
    term: cleanStr(req.query.term, 30) || CURRENT_TERM,
    session: cleanStr(req.query.session, 20) || CURRENT_SESSION,
  };
}

app.get('/api/scores', requireAuth, (req, res) => {
  const { classId, term, session } = scoresQuery(req);
  if (!classId) return bad(res, 'class_id is required');

  let rows = q.scoresForClass.all(classId, term, session);
  const subjectId = intParam(req.query.subject_id);

  if (req.user.role === 'teacher') {
    // teachers only ever see rows for subjects they teach in that class
    const mine = new Set(
      q.assignmentsForTeacher.all(req.user.id)
        .filter((a) => a.class_id === classId)
        .map((a) => a.subject_id)
    );
    rows = rows.filter((r) => mine.has(r.subject_id));
    if (subjectId && !mine.has(subjectId)) {
      return bad(res, 'You are not assigned to teach that subject in that class', 403);
    }
  }
  if (subjectId) rows = rows.filter((r) => r.subject_id === subjectId);
  rows = rows.map((r) => ({ ...r, grade: gradeFor(r.score) }));
  res.json({ scores: rows, term, session });
});

/** Bulk upsert — the score entry grid saves all rows at once. */
function upsertScoreEntries(entries, term, session, user) {
  for (const e of entries) {
    const studentId = intParam(e.student_id);
    const subjectId = intParam(e.subject_id);
    const score = Number(e.score);

    if (!studentId || !subjectId) return { status: 400, error: 'Each entry needs student_id and subject_id' };
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      return { status: 400, error: 'Scores must be numbers between 0 and 100' };
    }
    const student = q.studentById.get(studentId);
    if (!student) return { status: 404, error: `Student #${studentId} not found` };

    if (user.role === 'teacher') {
      if (!teacherCovers(user.id, student.class_id, subjectId)) {
        return { status: 403, error: 'You can only update scores for subjects you teach in that class' };
      }
    }
    q.upsertScore.run(studentId, subjectId, term, session, score, cleanStr(e.remarks, 120), user.id);
  }
  return { saved: entries.length };
}

app.post('/api/scores/bulk', requireAuth, requireRole('principal', 'admin', 'teacher'), (req, res) => {
  const entries = Array.isArray(req.body.entries) ? req.body.entries : [];
  if (entries.length === 0) return bad(res, 'No score entries provided');
  if (entries.length > 500) return bad(res, 'Too many entries in one request');

  const term = cleanStr(req.body.term, 30) || CURRENT_TERM;
  const session = cleanStr(req.body.session, 20) || CURRENT_SESSION;

  const result = upsertScoreEntries(entries, term, session, req.user);
  if (result.error) return bad(res, result.error, result.status);
  res.json({ ok: true, saved: result.saved, term, session });
});

app.post('/api/scores', requireAuth, requireRole('principal', 'admin', 'teacher'), (req, res) => {
  const term = cleanStr(req.body.term, 30) || CURRENT_TERM;
  const session = cleanStr(req.body.session, 20) || CURRENT_SESSION;
  const result = upsertScoreEntries([req.body], term, session, req.user);
  if (result.error) return bad(res, result.error, result.status);
  res.status(201).json({ ok: true, saved: result.saved, term, session });
});

app.delete('/api/scores/:id', requireAuth, requireRole('principal', 'admin'), (req, res) => {
  const id = intParam(req.params.id);
  if (!id || !q.scoreById.get(id)) return bad(res, 'Score entry not found', 404);
  q.deleteScore.run(id);
  res.json({ ok: true });
});

/* ============================ DASHBOARD / REPORTS ===================== */

function teacherScope(teacherId) {
  return q.assignmentsForTeacher.all(teacherId);
}

app.get('/api/dashboard', requireAuth, (req, res) => {
  const term = cleanStr(req.query.term, 30) || CURRENT_TERM;
  const session = cleanStr(req.query.session, 20) || CURRENT_SESSION;
  const base = q.stats.get(term, session);
  const overall = q.overallAverage.get(term, session);
  const overallAvg = overall && overall.avg_score != null ? overall.avg_score : null;
  const passRate = overall && overall.total ? Math.round((overall.passes / overall.total) * 100) : null;

  const stats = {
    students: base.students,
    teachers: base.teachers,
    classes: base.classes,
    subjects: base.subjects,
    scoreEntries: base.score_entries,
    overallAvg,
    passRate,
    term,
    session,
  };

  // the 3-stage student journey
  const stageCounts = Object.fromEntries(q.stageCounts.all().map((r) => [r.stage, r.students]));
  const journey = {
    stages: STAGES.map((s) => ({
      key: s.key,
      name: s.name,
      size: s.size,
      blurb: s.blurb,
      students: stageCounts[s.key] || 0,
    })),
    graduated: q.graduatedCount.get().n,
    milestones: q.recentMilestones.all(),
  };

  if (req.user.role === 'teacher') {
    const mine = teacherScope(req.user.id);
    const classIds = [...new Set(mine.map((a) => a.class_id))];
    const subjectIds = [...new Set(mine.map((a) => a.subject_id))];

    let myStudents = 0;
    for (const cid of classIds) {
      myStudents += db.prepare("SELECT COUNT(*) AS n FROM students WHERE class_id = ? AND status = 'active'").get(cid).n;
    }

    // average across the subject rows this teacher owns
    let total = 0, count = 0;
    for (const a of mine) {
      const rows = q.scoresForClass.all(a.class_id, term, session).filter((r) => r.subject_id === a.subject_id);
      for (const r of rows) { total += r.score; count++; }
    }

    const recent = q.recentScores.all()
      .filter((r) => classIds.includes(r.class_id) && subjectIds.includes(r.subject_id))
      .slice(0, 8);

    return res.json({
      stats: { ...stats, myStudents, myClasses: classIds.length, mySubjects: subjectIds.length, myAvg: count ? Math.round((total / count) * 10) / 10 : null },
      journey,
      assignments: mine,
      topStudents: q.topStudents.all(term, session).slice(0, 5),
      recent,
    });
  }

  res.json({
    stats,
    journey,
    avgByClass: q.avgByClass.all(term, session),
    avgBySubject: q.avgBySubject.all(term, session).filter((s) => s.avg_score != null),
    topStudents: q.topStudents.all(term, session).slice(0, 5),
    recent: q.recentScores.all().slice(0, 8),
  });
});

app.get('/api/reports', requireAuth, requireRole('principal', 'admin'), (req, res) => {
  const term = cleanStr(req.query.term, 30) || CURRENT_TERM;
  const session = cleanStr(req.query.session, 20) || CURRENT_SESSION;

  const overall = q.overallAverage.get(term, session);
  const gradeBands = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
  for (const row of db.prepare('SELECT score FROM scores WHERE term = ? AND session = ?').all(term, session)) {
    gradeBands[gradeFor(row.score)]++;
  }

  const avgByClass = q.avgByClass.all(term, session).map((c) => ({
    ...c,
    pass_rate: c.entries ? Math.round((c.passes / c.entries) * 100) : null,
    avg_score: c.avg_score ?? null,
  }));

  // top student per class (names like "Class 1" repeat across stages — key by id)
  const topPerClass = {};
  for (const row of q.topStudents.all(term, session)) {
    if (row.class_id && !topPerClass[row.class_id]) topPerClass[row.class_id] = row;
  }

  res.json({
    term,
    session,
    overall: {
      avg_score: overall.avg_score ?? null,
      pass_rate: overall.total ? Math.round((overall.passes / overall.total) * 100) : null,
      entries: overall.total,
    },
    gradeBands,
    avgByClass: avgByClass.map((c) => ({ ...c, top_student: topPerClass[c.id] || null })),
    avgBySubject: q.avgBySubject.all(term, session).filter((s) => s.avg_score != null),
    topStudents: q.topStudents.all(term, session),
    recent: q.recentScores.all().slice(0, 15),
  });
});

/* ================================ STATIC ============================== */

// resolve the static dir for both local runs and the Vercel lambda bundle
const PUBLIC_CANDIDATES = [
  path.join(__dirname, '..', 'public'),
  path.join(process.cwd(), 'public'),
];
const PUBLIC_DIR = PUBLIC_CANDIDATES.find((p) => fs.existsSync(path.join(p, 'index.html'))) || PUBLIC_CANDIDATES[0];
app.use(express.static(PUBLIC_DIR));
app.get(/^\/(?!api\/).*/, (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

/* ------------------------------ error ------------------------------- */

app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

// start a plain HTTP server only when run directly (not under Vercel)
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Crownfield School Administration System running on http://0.0.0.0:${PORT}`);
  });
}

module.exports = app;
