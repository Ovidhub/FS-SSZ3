'use strict';

/* ============================================================
   FS SSZ3 Administrative — Administration SPA
   ============================================================ */

/* ------------------------------ helpers ------------------------------ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmtDate(s) {
  if (!s) return '—';
  const d = new Date(String(s).replace(' ', 'T') + (String(s).includes('T') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtDateTime(s) {
  if (!s) return '—';
  const d = new Date(String(s).replace(' ', 'T') + (String(s).includes('T') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' +
    d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function gradeFor(score) {
  if (score === null || score === undefined || score === '' || Number.isNaN(Number(score))) return '';
  const s = Number(score);
  if (s >= 75) return 'A';
  if (s >= 65) return 'B';
  if (s >= 55) return 'C';
  if (s >= 45) return 'D';
  if (s >= 40) return 'E';
  return 'F';
}

function gradeBadge(score) {
  const g = gradeFor(score);
  return g ? `<span class="grade grade-${g}">${g}</span>` : '<span class="mono">—</span>';
}

function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join('').toUpperCase();
}

/* --- the 3-stage student journey ------------------------------------- */

const STAGE_TONE = { new_members: 'amber', foundation: 'blue', discipleship: 'violet' };

function stageByKey(k) {
  return (state.meta?.stages || []).find((s) => s.key === k) || { key: k, name: k, size: 9 };
}

function stageBadge(stageKey) {
  const st = stageByKey(stageKey);
  const tone = STAGE_TONE[stageKey] || 'gray';
  return `<span class="badge badge-${tone}">${esc(st.name)}</span>`;
}

/** Label for a class row from any endpoint (name + stage come in different shapes). */
function classLabel(row) {
  const name = row.class_name || row.name || '';
  const stage = row.class_stage || row.stage;
  if (!stage) return name;
  return `${stageByKey(stage).name} · ${name}`;
}

/** <option> list grouped by stage, for class <select>s. */
function classSelectOptions(classes, selectedId = null) {
  const groups = {};
  for (const c of classes) {
    const key = c.stage || c.class_stage || 'other';
    (groups[key] = groups[key] || []).push(c);
  }
  return Object.entries(groups).map(([key, list]) => `
    <optgroup label="${esc(stageByKey(key).name)}">
      ${list.map((c) => `<option value="${c.id}" ${Number(selectedId) === c.id ? 'selected' : ''}>${esc(c.name || c.class_name)}</option>`).join('')}
    </optgroup>`).join('');
}

const STAGE_EVENT_LABEL = {
  enrolled: 'Enrolled', promoted: 'Promoted', inducted: 'Inducted',
  graduated_to_discipleship: 'Stage graduation', grand_graduation: 'Grand graduation',
};

/** Milestone-specific wording for the promote confirm dialog. */
function promotePlan(student) {
  const stage = student.class_stage;
  const level = student.class_level;
  const st = stageByKey(stage);
  if (stage === 'new_members' && level === st.size) {
    return {
      title: 'Induct into Foundation School?',
      label: 'Induct student',
      message: `The three-week New Members' School is complete. <b>${esc(student.first_name)} ${esc(student.last_name)}</b> will be inducted into <b>Foundation School · Class 1</b>.`,
    };
  }
  if (stage === 'foundation' && level === st.size) {
    return {
      title: 'Graduate to School of Discipleship?',
      label: 'Graduate student',
      message: `<b>${esc(student.first_name)} ${esc(student.last_name)}</b> has completed all 9 classes of Foundation School and will graduate into <b>School of Discipleship · Class 1</b>.`,
    };
  }
  if (stage === 'discipleship' && level === st.size) {
    return {
      title: 'Grand Final Graduation',
      label: 'Graduate',
      message: `This is the final class. <b>${esc(student.first_name)} ${esc(student.last_name)}</b> will complete the School of Discipleship and receive the <b>grand final graduation</b>.`,
    };
  }
  return {
    title: `Promote to ${esc(st.name)} · Class ${level + 1}?`,
    label: 'Promote student',
    message: `<b>${esc(student.first_name)} ${esc(student.last_name)}</b> will move from <b>${esc(st.name)} · Class ${level}</b> to <b>Class ${level + 1}</b>.`,
  };
}

async function api(path, opts = {}) {
  const init = {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
  };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  const res = await fetch(path, init);
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function toast(message, type = 'ok') {
  const wrap = $('#toast-wrap');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const icon = type === 'err'
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4 12 14.01l-3-3"/></svg>';
  el.innerHTML = `${icon}<span>${esc(message)}</span>`;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .35s';
    setTimeout(() => el.remove(), 380);
  }, 3400);
}

/* ------------------------------ icons ------------------------------ */

const I = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18"/><path d="M6 6l12 12"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
  cap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20V10"/><path d="M18 20V4"/><path d="M6 20v-4"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>',
  promote: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  sprout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21v-8"/><path d="M12 13C12 8.5 8.5 6 4 6c0 5 3.5 7 8 7z"/><path d="M12 13c0-4 3-6.5 7.5-6.5 0 4.5-3 6.5-7.5 6.5z"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  bookOpen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v6a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v2a3 3 0 0 0 3 3"/><path d="M17 6h3v2a3 3 0 0 1-3 3"/></svg>',
  userPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/></svg>',
  login: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2z"/><path d="M19 15l.9 2.6 2.6.9-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15z"/></svg>',
  briefcase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
};

/* --------------------------- journey event icons --------------------------- */

const STAGE_EVENT_ICON = {
  enrolled: I.userPlus,
  promoted: I.promote,
  inducted: I.login,
  graduated_to_discipleship: I.cap,
  grand_graduation: I.trophy,
};

/* ------------------------------ state ------------------------------ */

const state = {
  user: null,
  meta: null,
  classes: [],
  subjects: [],
  assignments: [],
  term: 'First Term',
  session: '2026/2027',
  route: 'dashboard',
};

const ROLE_LABEL = { principal: 'Principal', admin: 'Administrator', teacher: 'Teacher' };

/* ------------------------------ auth view ------------------------------ */

function showAuth(which = 'login') {
  $('#app-view').hidden = true;
  $('#auth-view').hidden = false;
  $('#login-card').hidden = which !== 'login';
  $('#register-card').hidden = which !== 'register';
  if (location.hash !== `#/${which}`) history.replaceState(null, '', `#/${which}`);
}

function showApp() {
  $('#auth-view').hidden = true;
  $('#app-view').hidden = false;
}

async function boot() {
  const hash = (location.hash || '').replace('#/', '');
  try {
    await loadMeta();
    paintBranding();
  } catch { /* server not ready — keep defaults */ }
  try {
    const me = await api('/api/auth/me');
    state.user = me.user;
    await loadLookups();
    showApp();
    renderShellUser();
    const route = ['dashboard', 'students', 'scores', 'reports', 'users', 'academics'].includes(hash) ? hash : 'dashboard';
    location.hash = `#/${route}`;
    await navigate();
  } catch {
    showAuth(hash === 'register' ? 'register' : 'login');
  }
}

/** School name/motto come from settings — paint them everywhere visible. */
function paintBranding() {
  if (!state.meta) return;
  document.title = `${state.meta.schoolName} — Administration System`;
  $$('[data-brand="name"]').forEach((el) => { el.textContent = state.meta.schoolName; });
  $$('[data-brand="motto"]').forEach((el) => { el.textContent = state.meta.schoolMotto; });
}

async function loadMeta() {
  state.meta = await api('/api/meta');
  state.term = state.meta.currentTerm;
  state.session = state.meta.currentSession;

  const termSel = $('#global-term');
  const sessSel = $('#global-session');
  if (termSel) {
    termSel.innerHTML = state.meta.terms.map((t) =>
      `<option value="${esc(t)}" ${t === state.term ? 'selected' : ''}>${esc(t)}</option>`).join('');
  }
  if (sessSel) {
    sessSel.innerHTML = state.meta.sessions.map((s) =>
      `<option value="${esc(s)}" ${s === state.session ? 'selected' : ''}>${esc(s)}</option>`).join('');
  }
  document.title = `${state.meta.schoolName} — Administration System`;
}

async function loadLookups() {
  const [c, s] = await Promise.all([api('/api/classes'), api('/api/subjects')]);
  state.classes = c.classes;
  state.subjects = s.subjects;
  if (state.user && state.user.role !== 'student') {
    try {
      const a = await api('/api/assignments');
      state.assignments = a.assignments;
    } catch { state.assignments = []; }
  }
}

function renderShellUser() {
  const u = state.user;
  $('#side-user-name').textContent = u.name;
  $('#side-user-role').textContent = ROLE_LABEL[u.role] || u.role;
  const av = $('#side-avatar');
  av.textContent = initials(u.name);
  av.className = 'avatar ' + (u.role === 'principal' ? 'amber' : u.role === 'admin' ? 'green' : '');
}

function roleCan(...roles) {
  return state.user && roles.includes(state.user.role);
}

function applyRoleVisibility() {
  $$('[data-roles]').forEach((el) => {
    const roles = el.dataset.roles.split(',');
    el.style.display = roles.includes(state.user.role) ? '' : 'none';
  });
}

/* ------------------------------ router ------------------------------ */

const PAGES = {
  dashboard: { title: 'Dashboard', crumb: 'School overview', render: pageDashboard },
  students: { title: 'Students', crumb: 'Student records', render: pageStudents },
  scores: { title: 'Score Entry', crumb: 'Class scores by subject', render: pageScores },
  reports: { title: 'Reports', crumb: 'Performance & analytics', render: pageReports },
  users: { title: 'Staff & Users', crumb: 'Manage accounts', render: pageUsers },
  academics: { title: 'Classes & Subjects', crumb: 'Academic structure', render: pageAcademics },
};

async function navigate() {
  if (!state.user) return;
  const hash = (location.hash || '').replace('#/', '').split('?')[0];
  const route = PAGES[hash] ? hash : 'dashboard';
  const page = PAGES[route];

  if (route === 'users' || route === 'academics') {
    if (state.user.role !== 'principal') return go('dashboard');
  }
  if (route === 'reports' && state.user.role === 'teacher') return go('dashboard');

  state.route = route;
  $('#page-title').textContent = page.title;
  $('#page-crumb').textContent = page.crumb;
  applyRoleVisibility();
  $$('.nav-item').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
  closeSidebar();

  // fresh content element on every navigation so page listeners never leak
  const old = $('#page-content');
  const content = old.cloneNode(false);
  old.replaceWith(content);
  content.innerHTML = '<div class="loading"><div class="spinner"></div>Loading…</div>';
  try {
    await page.render(content);
  } catch (err) {
    if (err.status === 401) return showAuth('login');
    content.innerHTML = `<div class="empty"><b>Could not load this page</b>${esc(err.message)}</div>`;
  }
}

function go(route) {
  location.hash = `#/${route}`;
}

window.addEventListener('hashchange', () => {
  const hash = (location.hash || '').replace('#/', '');
  if (!state.user && (hash === 'login' || hash === 'register')) return showAuth(hash);
  if (state.user) navigate();
});

/* ------------------------------ modal ------------------------------ */

function openModal({ title, body, foot, wide = false }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${title}</h3>
        <button class="x" data-close aria-label="Close">${I.x}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div>`;
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-close]')) close();
  });
  const escHandler = (e) => {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escHandler); }
  };
  document.addEventListener('keydown', escHandler);
  return { el: backdrop, close };
}

function confirmDialog({ title = 'Are you sure?', message, confirmLabel = 'Delete', onConfirm }) {
  const { el, close } = openModal({
    title,
    body: `<p style="color:var(--slate-600)">${message}</p>`,
    foot: `<button class="btn btn-ghost" data-close>Cancel</button>
           <button class="btn btn-danger" data-confirm>${esc(confirmLabel)}</button>`,
  });
  $('[data-confirm]', el).addEventListener('click', async () => {
    try {
      await onConfirm();
      close();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

/* ------------------------------ shared blocks ------------------------------ */

function statCard({ label, value, foot, tone = '' }) {
  return `<div class="stat-card ${tone}">
    <div class="label">${esc(label)}</div>
    <div class="value">${value}</div>
    ${foot ? `<div class="foot">${foot}</div>` : ''}
  </div>`;
}

function loadingBlock() {
  return '<div class="loading"><div class="spinner"></div>Loading…</div>';
}

function emptyBlock(title, sub = '') {
  return `<div class="empty">${I.doc}<b>${esc(title)}</b>${esc(sub)}</div>`;
}

/* ================================ DASHBOARD ================================ */

async function pageDashboard(root) {
  const data = await api(`/api/dashboard?term=${encodeURIComponent(state.term)}&session=${encodeURIComponent(state.session)}`);
  const s = data.stats;
  const isTeacher = state.user.role === 'teacher';

  const statsHtml = isTeacher
    ? [
        statCard({ label: 'My classes', value: s.myClasses, foot: 'Assigned to you', tone: '' }),
        statCard({ label: 'My subjects', value: s.mySubjects, foot: 'Subjects you teach', tone: 'violet' }),
        statCard({ label: 'My students', value: s.myStudents, foot: 'Across your classes', tone: 'green' }),
        statCard({ label: 'My average', value: s.myAvg != null ? s.myAvg + '<small>%</small>' : '—', foot: `${esc(state.term)} · ${esc(state.session)}`, tone: 'amber' }),
        statCard({ label: 'School average', value: s.overallAvg != null ? s.overallAvg + '<small>%</small>' : '—', foot: 'All subjects', tone: '' }),
        statCard({ label: 'Pass rate', value: s.passRate != null ? s.passRate + '<small>%</small>' : '—', foot: 'Score ≥ 40', tone: 'green' }),
      ].join('')
    : [
        statCard({ label: 'Students', value: s.students, foot: 'Active enrolment', tone: '' }),
        statCard({ label: 'Teachers', value: s.teachers, foot: 'Active staff', tone: 'violet' }),
        statCard({ label: 'Classes', value: s.classes, foot: `${s.subjects} subjects offered`, tone: '' }),
        statCard({ label: 'Score entries', value: s.scoreEntries, foot: `${esc(state.term)} · ${esc(state.session)}`, tone: 'amber' }),
        statCard({ label: 'School average', value: s.overallAvg != null ? s.overallAvg + '<small>%</small>' : '—', foot: 'All subjects', tone: 'green' }),
        statCard({ label: 'Pass rate', value: s.passRate != null ? s.passRate + '<small>%</small>' : '—', foot: 'Score ≥ 40', tone: 'green' }),
      ].join('');

  const classBars = (data.avgByClass || []).length
    ? data.avgByClass.map((c) => `
        <div class="bar-row">
          <div class="bar-label" title="${esc(classLabel(c))}">${esc(classLabel(c))}</div>
          <div class="bar-track"><div class="bar-fill ${c.avg_score >= 70 ? 'green' : c.avg_score >= 55 ? '' : 'amber'}" style="width:${Math.min(100, c.avg_score || 0)}%"></div></div>
          <div class="bar-val">${c.avg_score != null ? c.avg_score + '%' : '—'}</div>
        </div>`).join('')
    : emptyBlock('No scores recorded yet');

  const topList = (data.topStudents || []).length
    ? data.topStudents.map((t, i) => `
        <div class="rank-row">
          <div class="rank-no ${i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : ''}">${i + 1}</div>
          <div class="who"><b>${esc(t.name)}</b><span>${esc(t.class_stage ? `${stageByKey(t.class_stage).name} · ${t.class_name}` : t.class_name || '—')} · ${t.subjects_taken} subject${t.subjects_taken === 1 ? '' : 's'}</span></div>
          <div class="score">${t.avg_score}%</div>
        </div>`).join('')
    : emptyBlock('No rankings yet');

  const recentRows = (data.recent || []).length
    ? data.recent.map((r) => `
        <tr>
          <td><div class="name-cell"><div><b>${esc(r.student_name)}</b><span>${esc(r.admission_no)}</span></div></div></td>
          <td>${esc(r.subject_name)}</td>
          <td><span class="badge badge-gray">${esc(r.class_name || '—')}</span></td>
          <td class="num"><b>${r.score}</b> ${gradeBadge(r.score)}</td>
          <td>${esc(r.updated_by_name || '—')}</td>
          <td class="mono">${fmtDateTime(r.updated_at)}</td>
        </tr>`).join('')
    : `<tr><td colspan="6">${emptyBlock('Nothing here yet', 'Score updates will appear here.')}</td></tr>`;

  // the 3-stage student journey panel
  const j = data.journey || { stages: [], graduated: 0, milestones: [] };
  const journeyHtml = `
    <div class="card section-gap" style="margin-top:0;margin-bottom:18px">
      <div class="card-head">
        <div><h3>Student journey</h3><div class="sub">Three stages before the grand final graduation</div></div>
        <span class="badge badge-amber">${I.trophy} ${j.graduated} grand graduate${j.graduated === 1 ? '' : 's'}</span>
      </div>
      <div class="card-pad">
        <div class="journey">
          ${j.stages.map((st, i) => `
            <div class="journey-stage tone-${STAGE_TONE[st.key] || 'blue'}">
              <div class="journey-icon">${i === 0 ? I.sprout : i === 1 ? I.book : I.cap}</div>
              <div class="journey-name">${esc(st.name)}</div>
              <div class="journey-count">${st.students}</div>
              <div class="journey-sub">student${st.students === 1 ? '' : 's'} · Class 1–${st.size}</div>
              <div class="journey-blurb">${esc(st.blurb)}</div>
            </div>
            ${i < j.stages.length - 1 ? `<div class="journey-arrow">${i === 0 ? 'Induction' : 'Graduation'} →</div>` : ''}
          `).join('')}
        </div>
        ${(j.milestones || []).length ? `
          <div class="milestone-strip">
            ${j.milestones.map((m) => `
              <span class="info-chip" title="${esc(m.detail)}">
                ${STAGE_EVENT_ICON[m.event] || '•'} <b>${esc(m.student_name)}</b> — ${esc(STAGE_EVENT_LABEL[m.event] || m.event)}
              </span>`).join('')}
          </div>` : ''}
      </div>
    </div>`;

  const assignmentsHtml = isTeacher && (data.assignments || []).length
    ? `<div class="card section-gap">
        <div class="card-head"><div><h3>My teaching assignments</h3><div class="sub">The classes and subjects the principal assigned to you</div></div></div>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Class</th><th>Subject</th></tr></thead>
          <tbody>${data.assignments.map((a) => `
            <tr><td><b>${esc(a.class_name)}</b></td><td>${esc(a.subject_name)}</td></tr>`).join('')}
          </tbody>
        </table></div>
      </div>`
    : '';

  root.innerHTML = `
    <div class="welcome-banner">
      <div>
        <h2>Welcome back, ${esc(state.user.name.split(' ').slice(-1)[0])} ${I.sparkle}</h2>
        <p>${isTeacher
          ? 'Enter and manage scores for the classes and subjects assigned to you.'
          : state.user.role === 'principal'
            ? 'Here is everything happening across the school this term.'
            : 'Keep student records and class scores up to date.'}</p>
      </div>
      <span class="badge">${esc(state.term)} · ${esc(state.session)}</span>
    </div>

    <div class="stat-grid">${statsHtml}</div>

    ${journeyHtml}

    <div class="grid-2">
      <div class="card">
        <div class="card-head"><div><h3>${isTeacher ? 'Class averages' : 'Performance by class'}</h3><div class="sub">Average score across all recorded subjects</div></div></div>
        <div class="card-pad">${classBars}</div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Top students</h3><div class="sub">${esc(state.term)} leaderboard</div></div></div>
        <div class="card-pad" style="padding-top:6px;padding-bottom:6px">${topList}</div>
      </div>
    </div>

    ${assignmentsHtml}

    <div class="card">
      <div class="card-head"><div><h3>Recent score updates</h3><div class="sub">Latest entries across the school</div></div>
        <a class="btn btn-ghost btn-sm" href="#/scores">Go to score entry</a></div>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Student</th><th>Subject</th><th>Class</th><th>Score</th><th>Entered by</th><th>When</th></tr></thead>
        <tbody>${recentRows}</tbody>
      </table></div>
    </div>`;
}

/* ================================ STUDENTS ================================ */

async function pageStudents(root) {
  const canEdit = roleCan('principal', 'admin');

  root.innerHTML = `
    <div class="toolbar">
      <div class="search-box">${I.search}
        <input class="input" id="stu-search" placeholder="Search name, admission no, phone…" />
      </div>
      <select class="filter-select" id="stu-class">
        <option value="">All classes</option>
        ${classSelectOptions(state.classes)}
      </select>
      <span class="count-pill" id="stu-count">0 students</span>
      <div class="spacer"></div>
      ${canEdit ? `
        <button class="btn btn-ghost" id="stu-promote-class" hidden>${I.promote} Promote class</button>
        <button class="btn btn-primary" id="stu-add">${I.plus} Add student</button>` : ''}
    </div>
    ${!canEdit ? `<div class="page-note">${I.info}<div><b>Read-only view.</b> Teachers can see students in their assigned classes.
      Only administrators and the principal can add or edit student records.</div></div>` : `
    <div class="page-note">${I.info}<div><b>Student journey:</b> New Members' School (3 weeks) → Foundation School (9 classes) → School of Discipleship (9 classes) →
      <b>grand final graduation</b>. Use the promote button to promote, induct or graduate each student.</div></div>`}
    <div class="card" id="stu-card">${loadingBlock()}</div>`;

  let all = [];
  const card = $('#stu-card', root);

  async function refresh() {
    const q2 = $('#stu-search', root).value.trim();
    const cls = $('#stu-class', root).value;
    const params = new URLSearchParams();
    if (q2) params.set('q', q2);
    if (cls) params.set('class_id', cls);
    const data = await api('/api/students?' + params.toString());
    all = data.students;
    $('#stu-count', root).textContent = `${all.length} student${all.length === 1 ? '' : 's'}`;
    const promoteBtn = $('#stu-promote-class', root);
    if (promoteBtn) promoteBtn.hidden = !cls;

    if (!all.length) {
      card.innerHTML = emptyBlock('No students found', canEdit ? 'Add your first student record to get started.' : 'No students in your classes match this filter.');
      return;
    }

    card.innerHTML = `
      <div class="table-wrap"><table class="tbl">
        <thead><tr>
          <th>Admission no</th><th>Name</th><th>Gender</th><th>Stage &amp; class</th>
          <th>Phone</th><th>House address</th><th style="text-align:right">Actions</th>
        </tr></thead>
        <tbody>
          ${all.map((s) => `
            <tr>
              <td class="mono">${esc(s.admission_no)}</td>
              <td><div class="name-cell"><div><b>${esc(s.first_name)} ${esc(s.last_name)}</b>
                <span>${s.status === 'graduated' ? `${I.trophy} Grand graduate` : s.status !== 'active' ? esc(s.status) : 'Student'}</span></div></div></td>
              <td>${s.gender ? `<span class="badge ${s.gender === 'M' ? 'badge-blue' : 'badge-violet'}">${s.gender === 'M' ? 'Male' : 'Female'}</span>` : '—'}</td>
              <td>
                ${s.class_stage ? stageBadge(s.class_stage) + ` <b style="margin-left:5px">${esc(s.class_name)}</b>` : '<span class="badge badge-gray">Unassigned</span>'}
              </td>
              <td class="num">${esc(s.phone) || '—'}</td>
              <td style="max-width:220px">${esc(s.house_address) || '—'}</td>
              <td><div class="actions">
                <button class="btn-icon" data-report="${s.id}" title="Report card & journey">${I.doc}</button>
                ${canEdit && s.status === 'active' && s.class_stage ? `
                  <button class="btn-icon promote" data-promote="${s.id}" title="Promote / induct / graduate">${I.promote}</button>` : ''}
                ${canEdit ? `
                  <button class="btn-icon" data-edit="${s.id}" title="Edit">${I.edit}</button>
                  <button class="btn-icon danger" data-del="${s.id}" title="Delete">${I.trash}</button>` : ''}
              </div></td>
            </tr>`).join('')}
        </tbody>
      </table></div>`;
  }

  root.addEventListener('input', (e) => {
    if (e.target.id === 'stu-search') refresh().catch((err) => toast(err.message, 'err'));
  });
  root.addEventListener('change', (e) => {
    if (e.target.id === 'stu-class') refresh().catch((err) => toast(err.message, 'err'));
  });

  root.addEventListener('click', async (e) => {
    const addBtn = e.target.closest('#stu-add');
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-del]');
    const repBtn = e.target.closest('[data-report]');
    const promoteBtn = e.target.closest('[data-promote]');
    const promoteClassBtn = e.target.closest('#stu-promote-class');

    if (addBtn) return openStudentForm(null, refresh);
    if (editBtn) {
      const s = all.find((x) => x.id === Number(editBtn.dataset.edit));
      return openStudentForm(s, refresh);
    }
    if (promoteBtn) {
      const s = all.find((x) => x.id === Number(promoteBtn.dataset.promote));
      const plan = promotePlan(s);
      return confirmDialog({
        title: plan.title,
        message: plan.message,
        confirmLabel: plan.label,
        onConfirm: async () => {
          const res = await api(`/api/students/${s.id}/promote`, { method: 'POST' });
          toast(`${res.title} — ${s.first_name} ${s.last_name}`);
          refresh();
        },
      });
    }
    if (promoteClassBtn) {
      const clsId = Number($('#stu-class', root).value);
      const cls = state.classes.find((c) => c.id === clsId);
      if (!cls) return toast('Choose a class first', 'err');
      return confirmDialog({
        title: `Promote all of ${classLabel(cls)}?`,
        message: `Every active student in <b>${esc(classLabel(cls))}</b> will move to the next step of the journey${cls.stage === 'discipleship' && cls.level === stageByKey('discipleship').size ? ' and receive their <b>grand final graduation</b>' : cls.stage === 'new_members' && cls.level === stageByKey('new_members').size ? ' — inducted into <b>Foundation School</b>' : ''}.`,
        confirmLabel: 'Promote class',
        onConfirm: async () => {
          const res = await api(`/api/classes/${clsId}/promote-all`, { method: 'POST' });
          toast(`${res.title || 'Class promoted'} — ${res.message}`);
          refresh();
        },
      });
    }
    if (delBtn) {
      const id = Number(delBtn.dataset.del);
      const s = all.find((x) => x.id === id);
      return confirmDialog({
        title: 'Delete student?',
        message: `This permanently removes <b>${esc(s.first_name)} ${esc(s.last_name)}</b> (${esc(s.admission_no)}) and all their scores.`,
        onConfirm: async () => {
          await api(`/api/students/${id}`, { method: 'DELETE' });
          toast('Student deleted');
          refresh();
        },
      });
    }
    if (repBtn) return openReportCard(Number(repBtn.dataset.report));
  });

  await refresh();
}

function openStudentForm(student, onSaved) {
  const isEdit = !!student;
  // new members enter at New Members' School · Class 1 by default
  const entryClass = state.classes.find((c) => c.stage === 'new_members' && c.level === 1) || state.classes[0];
  const defaultClassId = student ? student.class_id : (entryClass ? entryClass.id : null);
  const body = `
    <div id="sf-error" class="form-error" hidden></div>
    <form id="student-form">
      <div class="form-row">
        <div class="field"><label>First name</label>
          <input class="input" name="first_name" required value="${esc(student?.first_name || '')}" /></div>
        <div class="field"><label>Last name</label>
          <input class="input" name="last_name" required value="${esc(student?.last_name || '')}" /></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Gender</label>
          <select class="input" name="gender">
            <option value="" ${!student?.gender ? 'selected' : ''}>Not specified</option>
            <option value="M" ${student?.gender === 'M' ? 'selected' : ''}>Male</option>
            <option value="F" ${student?.gender === 'F' ? 'selected' : ''}>Female</option>
          </select></div>
        <div class="field"><label>Phone number</label>
          <input class="input" name="phone" placeholder="+234 800 000 0000" value="${esc(student?.phone || '')}" /></div>
      </div>
      <div class="field"><label>House address</label>
        <input class="input" name="house_address" required placeholder="e.g. 12 Palm Street, Effurun" value="${esc(student?.house_address || '')}" /></div>
      <div class="form-row">
        <div class="field"><label>Stage &amp; class</label>
          <select class="input" name="class_id" required>
            <option value="">Select class…</option>
            ${classSelectOptions(state.classes, defaultClassId)}
          </select>
          <div class="hint" style="font-size:11.5px;color:var(--slate-400);margin-top:5px">
            New members start at New Members' School · Class 1
          </div>
        </div>
        ${isEdit ? `<div class="field"><label>Status</label>
          <select class="input" name="status">
            ${['active', 'graduated', 'withdrawn'].map((st) => `<option value="${st}" ${student.status === st ? 'selected' : ''}>${st[0].toUpperCase() + st.slice(1)}</option>`).join('')}
          </select></div>` : '<div></div>'}
      </div>
    </form>`;
  const { el, close } = openModal({
    title: isEdit ? 'Edit student record' : 'Add new student',
    body,
    foot: `<button class="btn btn-ghost" data-close>Cancel</button>
           <button class="btn btn-primary" data-save>${isEdit ? 'Save changes' : 'Add student'}</button>`,
  });

  $('[data-save]', el).addEventListener('click', async () => {
    const form = $('#student-form', el);
    const fd = Object.fromEntries(new FormData(form).entries());
    const errBox = $('#sf-error', el);
    errBox.hidden = true;
    try {
      if (isEdit) {
        await api(`/api/students/${student.id}`, { method: 'PATCH', body: fd });
        toast('Student record updated');
      } else {
        await api('/api/students', { method: 'POST', body: fd });
        toast('Student added');
      }
      close();
      onSaved();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });
}

async function openReportCard(studentId) {
  const { el, close } = openModal({
    title: 'Student report card',
    body: loadingBlock(),
    wide: true,
  });
  try {
    const data = await api(`/api/students/${studentId}/report?term=${encodeURIComponent(state.term)}&session=${encodeURIComponent(state.session)}`);
    const s = data.student;
    const rows = data.scores.length
      ? data.scores.map((sc) => `
          <tr>
            <td><b>${esc(sc.subject_name)}</b></td>
            <td class="num">${sc.score}</td>
            <td>${gradeBadge(sc.score)}</td>
            <td>${sc.pass ? '<span class="badge badge-green">Pass</span>' : '<span class="badge badge-red">Fail</span>'}</td>
            <td class="mono">${fmtDateTime(sc.updated_at)}</td>
          </tr>`).join('')
      : `<tr><td colspan="5">${emptyBlock('No scores for this term')}</td></tr>`;

    const p = data.progress;
    const progressHtml = p ? `
      <div class="journey-progress">
        <div class="jp-head">
          <div>
            <div class="jp-stage">${stageBadge(p.stage)} <b style="margin-left:6px">${esc(p.stageName)} · Class ${p.level}</b></div>
            <div class="jp-next">${esc(p.nextAction)}</div>
          </div>
          <div class="jp-count">Class <b>${p.level}</b> of ${p.stageSize}</div>
        </div>
        <div class="bar-track" style="height:11px">
          <div class="bar-fill ${STAGE_TONE[p.stage] === 'amber' ? 'amber' : STAGE_TONE[p.stage] === 'violet' ? 'violet' : 'green'}"
               style="width:${Math.round((p.level / p.stageSize) * 100)}%"></div>
        </div>
      </div>` : '';

    const eventsHtml = (data.events || []).length ? `
      <h4 style="font-size:13px;margin:18px 0 8px;color:var(--slate-500);text-transform:uppercase;letter-spacing:.08em">Journey history</h4>
      <div class="events-list">
        ${data.events.map((ev) => `
          <div class="event-row">
            <span class="event-icon">${STAGE_EVENT_ICON[ev.event] || '•'}</span>
            <div>
              <b>${esc(STAGE_EVENT_LABEL[ev.event] || ev.event)}</b>
              <div class="event-detail">${esc(ev.detail)}</div>
            </div>
            <div class="mono" style="margin-left:auto;white-space:nowrap">${fmtDate(ev.created_at)}</div>
          </div>`).join('')}
      </div>` : '';

    $('.modal-body', el).innerHTML = `
      <div class="report-head" style="padding:0 0 16px;border-bottom:1px solid var(--slate-100);margin-bottom:16px">
        <div class="item"><label>Student</label><b>${esc(s.first_name)} ${esc(s.last_name)}</b></div>
        <div class="item"><label>Admission no</label><b class="mono">${esc(s.admission_no)}</b></div>
        <div class="item"><label>Stage &amp; class</label><b>${s.class_stage ? `${esc(stageByKey(s.class_stage).name)} · ${esc(s.class_name)}` : '—'}</b></div>
        <div class="item"><label>Phone</label><b>${esc(s.phone) || '—'}</b></div>
        <div class="item"><label>House address</label><b>${esc(s.house_address) || '—'}</b></div>
        <div class="item"><label>Term</label><b>${esc(data.term)} · ${esc(data.session)}</b></div>
        <div class="item"><label>Average</label><b>${data.average != null ? data.average + '%' : '—'}</b></div>
      </div>
      ${progressHtml}
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Subject</th><th>Score</th><th>Grade</th><th>Remark</th><th>Last updated</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${eventsHtml}`;
  } catch (err) {
    $('.modal-body', el).innerHTML = emptyBlock('Could not load report', err.message);
  }
  // keep close behaviour from openModal; add a close button in body end
  const foot = document.createElement('div');
  foot.className = 'modal-foot';
  foot.innerHTML = '<button class="btn btn-ghost" data-close>Close</button>';
  $('.modal', el).appendChild(foot);
}

/* ================================ SCORE ENTRY ================================ */

async function pageScores(root) {
  const isTeacher = state.user.role === 'teacher';
  // pick up assignment changes made since login (e.g. new class assigned by principal)
  try { await loadLookups(); } catch { /* keep cached lookups */ }
  // for teachers, /api/assignments already returns only their own rows:
  // {id, class_id, subject_id, class_name, subject_name}
  const teacherAssignments = isTeacher ? state.assignments : [];

  root.innerHTML = `
    ${isTeacher ? `<div class="page-note">${I.info}<div><b>Teachers:</b> you can enter scores only for the subjects you teach.
      Your assignments are chosen automatically. If a class or subject is missing, ask the principal to assign you.</div></div>` : ''}
    <div class="card">
      <div class="card-head">
        <div><h3>Select what to grade</h3><div class="sub">Scores are saved per class, subject, term and session</div></div>
      </div>
      <div class="card-pad" style="padding-bottom:8px">
        <div class="toolbar" style="margin-bottom:12px">
          <select class="filter-select" id="sc-class">
            <option value="">Choose class…</option>
          </select>
          <select class="filter-select" id="sc-subject">
            <option value="">Choose subject…</option>
          </select>
          <div class="spacer"></div>
          <span class="count-pill" id="sc-meta">${esc(state.term)} · ${esc(state.session)}</span>
        </div>
      </div>
      <div id="sc-grid">${emptyBlock('Pick a class and subject', 'The list of students will appear here.')}</div>
      <div class="save-bar" id="sc-savebar" hidden>
        <button class="btn btn-success" id="sc-save">${I.save} Save all changes</button>
        <span class="status" id="sc-status">No unsaved changes</span>
      </div>
    </div>`;

  const classSel = $('#sc-class', root);
  const subjSel = $('#sc-subject', root);
  const grid = $('#sc-grid', root);
  const saveBar = $('#sc-savebar', root);

  // fill class options (grouped by the 3 stages)
  let classOptions = state.classes;
  if (isTeacher) {
    const ids = new Set(teacherAssignments.map((a) => a.class_id));
    classOptions = state.classes.filter((c) => ids.has(c.id));
  }
  classSel.innerHTML = '<option value="">Choose class…</option>' + classSelectOptions(classOptions);

  function fillSubjects() {
    const classId = Number(classSel.value);
    let subs = state.subjects;
    if (isTeacher) {
      const ids = new Set(teacherAssignments.filter((a) => a.class_id === classId).map((a) => a.subject_id));
      subs = state.subjects.filter((s) => ids.has(s.id));
    }
    subjSel.innerHTML = '<option value="">Choose subject…</option>' +
      subs.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  }

  let dirtyRows = new Map(); // key: student_id -> {score, remarks}

  function updateStatus() {
    const n = dirtyRows.size;
    const st = $('#sc-status', root);
    st.textContent = n ? `${n} unsaved change${n === 1 ? '' : 's'}` : 'No unsaved changes';
    st.classList.toggle('dirty', n > 0);
    $('#sc-save', root).disabled = n === 0;
  }

  async function loadGrid() {
    const classId = Number(classSel.value);
    const subjectId = Number(subjSel.value);
    dirtyRows = new Map();
    updateStatus();

    if (!classId || !subjectId) {
      grid.innerHTML = emptyBlock('Pick a class and subject', 'The list of students will appear here.');
      saveBar.hidden = true;
      return;
    }

    grid.innerHTML = loadingBlock();
    saveBar.hidden = true;

    const [stuRes, scoreRes] = await Promise.all([
      api(`/api/students?class_id=${classId}`),
      api(`/api/scores?class_id=${classId}&subject_id=${subjectId}&term=${encodeURIComponent(state.term)}&session=${encodeURIComponent(state.session)}`),
    ]);
    const students = stuRes.students;
    const scoreMap = new Map(scoreRes.scores.map((r) => [r.student_id, r]));

    if (!students.length) {
      grid.innerHTML = emptyBlock('No students in this class');
      return;
    }

    grid.innerHTML = `
      <div class="table-wrap"><table class="tbl">
        <thead><tr>
          <th style="width:36px">#</th><th>Student</th><th>Admission no</th>
          <th style="width:110px">Score (0–100)</th><th>Grade</th><th>Remarks</th><th>Last updated</th>
        </tr></thead>
        <tbody>
          ${students.map((s, i) => {
            const ex = scoreMap.get(s.id);
            return `
            <tr data-student="${s.id}">
              <td class="mono">${i + 1}</td>
              <td><b>${esc(s.first_name)} ${esc(s.last_name)}</b></td>
              <td class="mono">${esc(s.admission_no)}</td>
              <td><input class="score-input" type="number" min="0" max="100" step="0.5"
                    value="${ex ? ex.score : ''}" placeholder="—" data-score /></td>
              <td class="grade-cell">${ex ? gradeBadge(ex.score) : '<span class="mono">—</span>'}</td>
              <td><input class="remarks-input" maxlength="120" placeholder="Optional remark"
                    value="${esc(ex?.remarks || '')}" data-remarks /></td>
              <td class="mono">${ex ? `${esc(ex.updated_by_name || '—')} · ${fmtDate(ex.updated_at)}` : '—'}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>`;
    saveBar.hidden = false;
    updateStatus();
  }

  grid.addEventListener('input', (e) => {
    const row = e.target.closest('tr[data-student]');
    if (!row) return;
    const studentId = Number(row.dataset.student);
    const scoreInput = $('[data-score]', row);
    const remarksInput = $('[data-remarks]', row);
    const gradeCell = $('.grade-cell', row);

    scoreInput.classList.remove('invalid');
    const raw = scoreInput.value;
    if (raw !== '') {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 100) scoreInput.classList.add('invalid');
      else gradeCell.innerHTML = gradeBadge(n);
    } else {
      gradeCell.innerHTML = '<span class="mono">—</span>';
    }

    dirtyRows.set(studentId, {
      score: raw,
      remarks: remarksInput.value,
    });
    scoreInput.classList.add('dirty');
    updateStatus();
  });

  $('#sc-save', root).addEventListener('click', async () => {
    const classId = Number(classSel.value);
    const subjectId = Number(subjSel.value);
    const entries = [];
    for (const [studentId, v] of dirtyRows) {
      if (v.score === '') continue; // blank = leave as is / not set
      const n = Number(v.score);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return toast('Scores must be between 0 and 100', 'err');
      }
      entries.push({ student_id: studentId, subject_id: subjectId, score: n, remarks: v.remarks });
    }
    if (!entries.length) return toast('Nothing to save yet', 'err');

    const btn = $('#sc-save', root);
    btn.disabled = true;
    try {
      const res = await api('/api/scores/bulk', {
        method: 'POST',
        body: { entries, term: state.term, session: state.session },
      });
      toast(`Saved ${res.saved} score${res.saved === 1 ? '' : 's'} for ${state.term}`);
      await loadGrid();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  });

  classSel.addEventListener('change', () => { fillSubjects(); loadGrid().catch((err) => toast(err.message, 'err')); });
  subjSel.addEventListener('change', () => loadGrid().catch((err) => toast(err.message, 'err')));

  fillSubjects();
  if (classOptions.length === 1) {
    classSel.value = String(classOptions[0].id);
    fillSubjects();
    if (subjSel.options.length === 2) subjSel.selectedIndex = 1;
    loadGrid().catch(() => {});
  }
}

/* ================================ REPORTS ================================ */

async function pageReports(root) {
  root.innerHTML = loadingBlock();
  const data = await api(`/api/reports?term=${encodeURIComponent(state.term)}&session=${encodeURIComponent(state.session)}`);
  const topClass = (data.avgByClass || []).filter((c) => c.avg_score != null).sort((a, b) => b.avg_score - a.avg_score)[0];

  const maxBand = Math.max(1, ...Object.values(data.gradeBands || {}));
  const bands = ['A', 'B', 'C', 'D', 'E', 'F'];

  const classRows = (data.avgByClass || []).length
    ? data.avgByClass.map((c) => `
        <tr>
          <td>${stageBadge(c.stage)} <b style="margin-left:6px">${esc(c.name)}</b></td>
          <td class="num">${c.avg_score != null ? c.avg_score + '%' : '—'}</td>
          <td>
            <div class="bar-track" style="width:130px;display:inline-block;vertical-align:middle">
              <div class="bar-fill ${c.pass_rate >= 80 ? 'green' : c.pass_rate >= 50 ? '' : 'amber'}" style="width:${c.pass_rate || 0}%"></div>
            </div>
            <span class="num" style="margin-left:8px;font-weight:700">${c.pass_rate != null ? c.pass_rate + '%' : '—'}</span>
          </td>
          <td class="num">${c.entries || 0}</td>
          <td>${c.top_student ? `${esc(c.top_student.name)} <span class="mono">(${c.top_student.avg_score}%)</span>` : '—'}</td>
        </tr>`).join('')
    : `<tr><td colspan="5">${emptyBlock('No data for this term')}</td></tr>`;

  const subjectBars = (data.avgBySubject || []).length
    ? data.avgBySubject.map((s) => `
        <div class="bar-row">
          <div class="bar-label">${esc(s.name)}</div>
          <div class="bar-track"><div class="bar-fill ${s.avg_score >= 70 ? 'green' : s.avg_score >= 55 ? '' : 'amber'}" style="width:${Math.min(100, s.avg_score)}%"></div></div>
          <div class="bar-val">${s.avg_score}%</div>
        </div>`).join('')
    : emptyBlock('No subject data');

  const topList = (data.topStudents || []).length
    ? data.topStudents.map((t, i) => `
        <div class="rank-row">
          <div class="rank-no ${i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : ''}">${i + 1}</div>
          <div class="who"><b>${esc(t.name)}</b><span>${esc(t.class_stage ? `${stageByKey(t.class_stage).name} · ${t.class_name}` : t.class_name || '—')} · ${esc(t.admission_no)}</span></div>
          <div class="score">${t.avg_score}%</div>
        </div>`).join('')
    : emptyBlock('No rankings yet');

  root.innerHTML = `
    <div class="stat-grid">
      ${statCard({ label: 'Overall average', value: data.overall.avg_score != null ? data.overall.avg_score + '<small>%</small>' : '—', foot: `${esc(data.term)} · ${esc(data.session)}`, tone: '' })}
      ${statCard({ label: 'Pass rate', value: data.overall.pass_rate != null ? data.overall.pass_rate + '<small>%</small>' : '—', foot: 'Scores of 40 and above', tone: 'green' })}
      ${statCard({ label: 'Score entries', value: data.overall.entries, foot: 'Recorded this term', tone: 'amber' })}
      ${statCard({ label: 'Top class', value: esc(topClass ? classLabel(topClass) : '—'), foot: 'Highest class average', tone: 'violet' })}
    </div>

    <div class="grid-2 equal">
      <div class="card">
        <div class="card-head"><div><h3>Grade distribution</h3><div class="sub">How scores are spread across letter grades</div></div></div>
        <div class="card-pad">
          <div class="grade-dist">
            ${bands.map((b) => `
              <div class="grade-col">
                <div class="g-count">${data.gradeBands[b] || 0}</div>
                <div class="bar g-${b}" style="height:${Math.round(((data.gradeBands[b] || 0) / maxBand) * 100)}%"></div>
                <div class="g-name">${b}</div>
              </div>`).join('')}
          </div>
          <div class="split-info" style="margin-top:14px">
            <span class="info-chip">${I.info} A ≥ 75</span>
            <span class="info-chip">B 65–74</span>
            <span class="info-chip">C 55–64</span>
            <span class="info-chip">D 45–54</span>
            <span class="info-chip">E 40–44</span>
            <span class="info-chip">F &lt; 40</span>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Subject averages</h3><div class="sub">Average score per subject</div></div></div>
        <div class="card-pad">${subjectBars}</div>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-head"><div><h3>Class performance</h3><div class="sub">Averages, pass rates and leading students</div></div></div>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Class</th><th>Average</th><th>Pass rate</th><th>Entries</th><th>Top student</th></tr></thead>
        <tbody>${classRows}</tbody>
      </table></div>
    </div>

    <div class="grid-2 section-gap">
      <div class="card">
        <div class="card-head"><div><h3>Top 10 students</h3><div class="sub">Ranked by overall average</div></div></div>
        <div class="card-pad" style="padding-top:6px;padding-bottom:6px">${topList}</div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Recent activity</h3><div class="sub">Latest score updates</div></div></div>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Student</th><th>Subject</th><th>Score</th></tr></thead>
          <tbody>
            ${(data.recent || []).length
              ? data.recent.map((r) => `
                <tr>
                  <td><b>${esc(r.student_name)}</b><div class="mono">${esc(r.class_name || '')}</div></td>
                  <td>${esc(r.subject_name)}</td>
                  <td class="num"><b>${r.score}</b> ${gradeBadge(r.score)}</td>
                </tr>`).join('')
              : `<tr><td colspan="3">${emptyBlock('Nothing yet')}</td></tr>`}
          </tbody>
        </table></div>
      </div>
    </div>`;
}

/* ================================ USERS ================================ */

async function pageUsers(root) {
  root.innerHTML = `
    <div class="toolbar">
      <div class="search-box">${I.search}
        <input class="input" id="usr-search" placeholder="Search staff…" />
      </div>
      <select class="filter-select" id="usr-role">
        <option value="">All roles</option>
        <option value="principal">Principal</option>
        <option value="admin">Administrators</option>
        <option value="teacher">Teachers</option>
      </select>
      <span class="count-pill" id="usr-count">0 accounts</span>
      <div class="spacer"></div>
      <button class="btn btn-primary" id="usr-add">${I.plus} Add staff account</button>
    </div>
    <div class="page-note">${I.info}<div><b>Teachers can also self-register</b> from the sign-in page.
      Use this page to create administrator accounts, change roles, reset passwords or disable accounts.</div></div>
    <div class="card" id="usr-card">${loadingBlock()}</div>`;

  let all = [];
  const card = $('#usr-card', root);

  async function refresh() {
    const data = await api('/api/users');
    all = data.users;
    const q2 = $('#usr-search', root).value.trim().toLowerCase();
    const role = $('#usr-role', root).value;
    let rows = all;
    if (q2) rows = rows.filter((u) => `${u.name} ${u.email} ${u.phone}`.toLowerCase().includes(q2));
    if (role) rows = rows.filter((u) => u.role === role);
    $('#usr-count', root).textContent = `${rows.length} account${rows.length === 1 ? '' : 's'}`;

    const roleBadge = (r) =>
      r === 'principal' ? '<span class="badge badge-amber">Principal</span>'
      : r === 'admin' ? '<span class="badge badge-green">Administrator</span>'
      : '<span class="badge badge-blue">Teacher</span>';

    card.innerHTML = rows.length ? `
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Status</th><th>Joined</th><th style="text-align:right">Actions</th></tr></thead>
        <tbody>
          ${rows.map((u) => `
            <tr>
              <td><div class="name-cell">
                <div class="avatar ${u.role === 'principal' ? 'amber' : u.role === 'admin' ? 'green' : ''}" style="width:32px;height:32px;font-size:11px">${initials(u.name)}</div>
                <div><b>${esc(u.name)}</b><span>${u.id === state.user.id ? 'You' : '&nbsp;'}</span></div>
              </div></td>
              <td>${esc(u.email)}</td>
              <td class="num">${esc(u.phone) || '—'}</td>
              <td>${roleBadge(u.role)}</td>
              <td>${u.status === 'active' ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-red">Disabled</span>'}</td>
              <td class="mono">${fmtDate(u.created_at)}</td>
              <td><div class="actions">
                <button class="btn-icon" data-edit="${u.id}" title="Edit account">${I.edit}</button>
                ${u.id !== state.user.id ? `<button class="btn-icon danger" data-del="${u.id}" title="Delete">${I.trash}</button>` : ''}
              </div></td>
            </tr>`).join('')}
        </tbody>
      </table></div>`
      : emptyBlock('No accounts match');
  }

  root.addEventListener('input', (e) => { if (e.target.id === 'usr-search') refresh().catch((err) => toast(err.message, 'err')); });
  root.addEventListener('change', (e) => { if (e.target.id === 'usr-role') refresh().catch((err) => toast(err.message, 'err')); });

  root.addEventListener('click', (e) => {
    if (e.target.closest('#usr-add')) return openUserForm(null, refresh);
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) return openUserForm(all.find((u) => u.id === Number(editBtn.dataset.edit)), refresh);
    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      const u = all.find((x) => x.id === Number(delBtn.dataset.del));
      return confirmDialog({
        title: 'Delete account?',
        message: `This permanently removes the account of <b>${esc(u.name)}</b> (${esc(u.email)}).`,
        onConfirm: async () => {
          await api(`/api/users/${u.id}`, { method: 'DELETE' });
          toast('Account deleted');
          refresh();
        },
      });
    }
  });

  await refresh();
}

function openUserForm(user, onSaved) {
  const isEdit = !!user;
  const body = `
    <div id="uf-error" class="form-error" hidden></div>
    <form id="user-form">
      <div class="field"><label>Full name</label>
        <input class="input" name="name" required value="${esc(user?.name || '')}" /></div>
      <div class="form-row">
        <div class="field"><label>Email</label>
          <input class="input" name="email" type="email" required ${isEdit ? 'disabled' : ''} value="${esc(user?.email || '')}" /></div>
        <div class="field"><label>Phone</label>
          <input class="input" name="phone" value="${esc(user?.phone || '')}" /></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Role</label>
          <select class="input" name="role">
            <option value="teacher" ${user?.role === 'teacher' ? 'selected' : ''}>Teacher</option>
            <option value="admin" ${user?.role === 'admin' ? 'selected' : ''}>Administrator</option>
            <option value="principal" ${user?.role === 'principal' ? 'selected' : ''}>Principal</option>
          </select></div>
        ${isEdit ? `<div class="field"><label>Status</label>
          <select class="input" name="status">
            <option value="active" ${user.status === 'active' ? 'selected' : ''}>Active</option>
            <option value="disabled" ${user.status === 'disabled' ? 'selected' : ''}>Disabled</option>
          </select></div>` : '<div></div>'}
      </div>
      <div class="field">
        <label>${isEdit ? 'New password <span class="hint">leave blank to keep current</span>' : 'Password <span class="hint">min. 8 chars</span>'}</label>
        <input class="input" name="password" type="password" placeholder="••••••••" ${isEdit ? '' : 'required'} />
      </div>
    </form>`;
  const { el, close } = openModal({
    title: isEdit ? 'Edit account' : 'Add staff account',
    body,
    foot: `<button class="btn btn-ghost" data-close>Cancel</button>
           <button class="btn btn-primary" data-save>${isEdit ? 'Save changes' : 'Create account'}</button>`,
  });

  $('[data-save]', el).addEventListener('click', async () => {
    const fd = Object.fromEntries(new FormData($('#user-form', el)).entries());
    const errBox = $('#uf-error', el);
    errBox.hidden = true;
    try {
      if (isEdit) {
        const payload = { name: fd.name, phone: fd.phone, role: fd.role, status: fd.status };
        if (fd.password) payload.password = fd.password;
        await api(`/api/users/${user.id}`, { method: 'PATCH', body: payload });
        toast('Account updated');
      } else {
        await api('/api/users', { method: 'POST', body: fd });
        toast('Account created');
      }
      close();
      onSaved();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });
}

/* ================================ ACADEMICS ================================ */

async function pageAcademics(root) {
  root.innerHTML = `
    <div class="tabs">
      <button class="tab active" data-tab="classes">Journey classes</button>
      <button class="tab" data-tab="subjects">Subjects</button>
      <button class="tab" data-tab="assignments">Teacher assignments</button>
      <button class="tab" data-tab="settings">School settings</button>
    </div>
    <div id="tab-pane">${loadingBlock()}</div>`;

  const pane = $('#tab-pane', root);
  let tab = 'classes';

  async function renderTab() {
    if (tab === 'classes') return renderClasses(pane);
    if (tab === 'subjects') return renderSubjects(pane);
    if (tab === 'settings') return renderSettings(pane);
    return renderAssignments(pane);
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) {
      tab = t.dataset.tab;
      $$('.tab', root).forEach((x) => x.classList.toggle('active', x === t));
      await renderTab().catch((err) => toast(err.message, 'err'));
    }
  });

  await renderTab();
}

async function renderClasses(pane) {
  const data = await api('/api/classes');
  state.classes = data.classes;
  const stages = state.meta?.stages || [];

  pane.innerHTML = `
    <div class="card card-pad" style="margin-bottom:16px">
      <h3 style="font-size:15px;margin-bottom:6px">Add a class to the journey</h3>
      <p style="font-size:12.5px;color:var(--slate-500);margin-bottom:13px">
        The programme has 21 classes: New Members' School 1–3 (three weeks), Foundation School 1–9, School of Discipleship 1–9.
      </p>
      <div class="toolbar" style="margin-bottom:0">
        <select class="filter-select" id="cls-stage">
          ${stages.map((s) => `<option value="${s.key}">${esc(s.name)}</option>`).join('')}
        </select>
        <input class="input" id="cls-level" type="number" min="1" max="3" value="1" style="width:110px" title="Class number" />
        <input class="input" id="cls-name" placeholder="Display name (optional, default “Class N”)" style="min-width:220px" />
        <button class="btn btn-primary" id="cls-add">${I.plus} Add class</button>
      </div>
    </div>
    ${stages.map((st) => {
      const rows = data.classes.filter((c) => c.stage === st.key);
      return `
      <div class="card section-gap" style="margin-bottom:16px">
        <div class="card-head">
          <div>
            <h3>${stageBadge(st.key)} <b style="margin-left:6px">${esc(st.name)}</b></h3>
            <div class="sub">${esc(st.blurb)}</div>
          </div>
          <span class="count-pill">${rows.length} / ${st.size} classes</span>
        </div>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Class</th><th>Level</th><th>Students</th><th style="text-align:right">Actions</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((c) => `
              <tr>
                <td><b>${esc(c.name)}</b></td>
                <td class="num">Class ${c.level} of ${st.size}</td>
                <td><span class="badge badge-gray">${c.student_count} student${c.student_count === 1 ? '' : 's'}</span></td>
                <td><div class="actions">
                  <button class="btn-icon" data-promote-cls="${c.id}" title="Promote whole class to the next step">${I.promote}</button>
                  <button class="btn-icon" data-edit-cls="${c.id}" title="Rename">${I.edit}</button>
                  <button class="btn-icon danger" data-del-cls="${c.id}" title="Delete">${I.trash}</button>
                </div></td>
              </tr>`).join('') : `<tr><td colspan="4">${emptyBlock('No classes in this stage yet')}</td></tr>`}
          </tbody>
        </table></div>
      </div>`;
    }).join('')}`;

  const levelInput = $('#cls-level', pane);
  const stageSel = $('#cls-stage', pane);
  stageSel.addEventListener('change', () => {
    const st = stages.find((s) => s.key === stageSel.value);
    levelInput.max = st ? st.size : 9;
    if (Number(levelInput.value) > Number(levelInput.max)) levelInput.value = levelInput.max;
  });

  $('#cls-add', pane).addEventListener('click', async () => {
    const body = {
      stage: stageSel.value,
      level: Number(levelInput.value),
      name: $('#cls-name', pane).value.trim(),
    };
    try {
      await api('/api/classes', { method: 'POST', body });
      toast('Class added to the journey');
      await renderClasses(pane);
    } catch (err) { toast(err.message, 'err'); }
  });

  pane.onclick = async (e) => {
    const ed = e.target.closest('[data-edit-cls]');
    const del = e.target.closest('[data-del-cls]');
    const promote = e.target.closest('[data-promote-cls]');
    if (promote) {
      const c = data.classes.find((x) => x.id === Number(promote.dataset.promoteCls));
      const next = nextStepName(c);
      return confirmDialog({
        title: `Promote ${classLabel(c)}?`,
        message: `Every active student in <b>${esc(classLabel(c))}</b> (currently ${c.student_count}) will ${next}.`,
        confirmLabel: next.includes('grand') ? 'Graduate class' : 'Promote class',
        onConfirm: async () => {
          const res = await api(`/api/classes/${c.id}/promote-all`, { method: 'POST' });
          toast(`${res.title || 'Class promoted'} — ${res.message}`);
          await renderClasses(pane);
        },
      });
    }
    if (ed) {
      const c = data.classes.find((x) => x.id === Number(ed.dataset.editCls));
      const { el, close } = openModal({
        title: `Rename ${classLabel(c)}`,
        body: `<div class="field"><label>Class name</label><input class="input" id="cls-edit-name" value="${esc(c.name)}" /></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" data-save>Save</button>`,
      });
      $('[data-save]', el).addEventListener('click', async () => {
        try {
          await api(`/api/classes/${c.id}`, { method: 'PATCH', body: { name: $('#cls-edit-name', el).value.trim() } });
          close(); toast('Class renamed'); await renderClasses(pane);
        } catch (err) { toast(err.message, 'err'); }
      });
    }
    if (del) {
      const c = data.classes.find((x) => x.id === Number(del.dataset.delCls));
      confirmDialog({
        title: 'Delete class?',
        message: `Delete <b>${esc(classLabel(c))}</b>? This only works when the class has no students.`,
        onConfirm: async () => {
          await api(`/api/classes/${c.id}`, { method: 'DELETE' });
          toast('Class deleted'); await renderClasses(pane);
        },
      });
    }
  };
}

/** Sentence describing what promoting this class does. */
function nextStepName(c) {
  const st = stageByKey(c.stage);
  if (c.stage === 'new_members' && c.level === st.size) return 'be inducted into Foundation School · Class 1';
  if (c.stage === 'foundation' && c.level === st.size) return 'graduate into School of Discipleship · Class 1';
  if (c.stage === 'discipleship' && c.level === st.size) return 'receive their grand final graduation';
  return `be promoted to ${esc(st.name)} · Class ${c.level + 1}`;
}

async function renderSettings(pane) {
  const m = state.meta;
  pane.innerHTML = `
    <div class="card" style="max-width:620px">
      <div class="card-head"><div><h3>School settings</h3><div class="sub">Branding and the active term/session for the whole portal</div></div></div>
      <div class="card-pad">
        <div id="set-error" class="form-error" hidden></div>
        <div class="field"><label>School name</label>
          <input class="input" id="set-name" value="${esc(m.schoolName)}" /></div>
        <div class="field"><label>School motto</label>
          <input class="input" id="set-motto" value="${esc(m.schoolMotto)}" /></div>
        <div class="form-row">
          <div class="field"><label>Current term</label>
            <select class="input" id="set-term">
              ${m.terms.map((t) => `<option value="${esc(t)}" ${t === state.term ? 'selected' : ''}>${esc(t)}</option>`).join('')}
            </select></div>
          <div class="field"><label>Current session</label>
            <select class="input" id="set-session">
              ${m.sessions.map((s) => `<option value="${esc(s)}" ${s === state.session ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select></div>
        </div>
        <button class="btn btn-primary" id="set-save">${I.save} Save settings</button>
      </div>
    </div>`;

  $('#set-save', pane).addEventListener('click', async () => {
    const errBox = $('#set-error', pane);
    errBox.hidden = true;
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: {
          school_name: $('#set-name', pane).value.trim(),
          school_motto: $('#set-motto', pane).value.trim(),
          current_term: $('#set-term', pane).value,
          current_session: $('#set-session', pane).value,
        },
      });
      await loadMeta();
      paintBranding();
      toast('School settings saved');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });
}

async function renderSubjects(pane) {
  const data = await api('/api/subjects');
  state.subjects = data.subjects;
  pane.innerHTML = `
    <div class="add-inline">
      <input class="input" id="sub-name" placeholder="New subject name, e.g. Agricultural Science" />
      <button class="btn btn-primary" id="sub-add">${I.plus} Add subject</button>
    </div>
    <div class="card">
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Subject</th><th style="text-align:right">Actions</th></tr></thead>
        <tbody>
          ${data.subjects.map((s) => `
            <tr>
              <td><b>${esc(s.name)}</b></td>
              <td><div class="actions">
                <button class="btn-icon" data-edit-sub="${s.id}" title="Rename">${I.edit}</button>
                <button class="btn-icon danger" data-del-sub="${s.id}" title="Delete">${I.trash}</button>
              </div></td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>`;

  $('#sub-add', pane).addEventListener('click', async () => {
    const name = $('#sub-name', pane).value.trim();
    if (!name) return toast('Enter a subject name', 'err');
    try {
      await api('/api/subjects', { method: 'POST', body: { name } });
      toast('Subject added');
      await renderSubjects(pane);
    } catch (err) { toast(err.message, 'err'); }
  });

  pane.onclick = async (e) => {
    const ed = e.target.closest('[data-edit-sub]');
    const del = e.target.closest('[data-del-sub]');
    if (ed) {
      const s = data.subjects.find((x) => x.id === Number(ed.dataset.editSub));
      const { el, close } = openModal({
        title: 'Rename subject',
        body: `<div class="field"><label>Subject name</label><input class="input" id="sub-edit-name" value="${esc(s.name)}" /></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" data-save>Save</button>`,
      });
      $('[data-save]', el).addEventListener('click', async () => {
        try {
          await api(`/api/subjects/${s.id}`, { method: 'PATCH', body: { name: $('#sub-edit-name', el).value.trim() } });
          close(); toast('Subject renamed'); await renderSubjects(pane);
        } catch (err) { toast(err.message, 'err'); }
      });
    }
    if (del) {
      const s = data.subjects.find((x) => x.id === Number(del.dataset.delSub));
      confirmDialog({
        title: 'Delete subject?',
        message: `Delete <b>${esc(s.name)}</b>? Score entries for this subject will also be removed.`,
        onConfirm: async () => {
          await api(`/api/subjects/${s.id}`, { method: 'DELETE' });
          toast('Subject deleted'); await renderSubjects(pane);
        },
      });
    }
  };
}

async function renderAssignments(pane) {
  const [aRes, uRes, cRes, sRes] = await Promise.all([
    api('/api/assignments'), api('/api/users'), api('/api/classes'), api('/api/subjects'),
  ]);
  const teachers = uRes.users.filter((u) => u.role === 'teacher' && u.status === 'active');

  pane.innerHTML = `
    <div class="card card-pad" style="margin-bottom:16px">
      <h3 style="font-size:15px;margin-bottom:13px">Assign a teacher to a class &amp; subject</h3>
      <div class="toolbar" style="margin-bottom:0">
        <select class="filter-select" id="as-teacher">
          <option value="">Choose teacher…</option>
          ${teachers.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}
        </select>
        <select class="filter-select" id="as-class">
          <option value="">Choose class…</option>
          ${classSelectOptions(cRes.classes)}
        </select>
        <select class="filter-select" id="as-subject">
          <option value="">Choose subject…</option>
          ${sRes.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}
        </select>
        <button class="btn btn-primary" id="as-add">${I.plus} Assign</button>
      </div>
    </div>
    <div class="card">
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Teacher</th><th>Stage &amp; class</th><th>Subject</th><th style="text-align:right">Actions</th></tr></thead>
        <tbody>
          ${aRes.assignments.length ? aRes.assignments.map((a) => `
            <tr>
              <td><b>${esc(a.teacher_name)}</b></td>
              <td>${stageBadge(a.class_stage)} <b style="margin-left:6px">${esc(a.class_name)}</b></td>
              <td>${esc(a.subject_name)}</td>
              <td><div class="actions">
                <button class="btn-icon danger" data-del-as="${a.id}" title="Remove assignment">${I.trash}</button>
              </div></td>
            </tr>`).join('') : `<tr><td colspan="4">${emptyBlock('No assignments yet', 'Assign teachers so they can enter scores.')}</td></tr>`}
        </tbody>
      </table></div>
    </div>`;

  $('#as-add', pane).addEventListener('click', async () => {
    const teacherId = Number($('#as-teacher', pane).value);
    const classId = Number($('#as-class', pane).value);
    const subjectId = Number($('#as-subject', pane).value);
    if (!teacherId || !classId || !subjectId) return toast('Choose a teacher, class and subject', 'err');
    try {
      await api('/api/assignments', { method: 'POST', body: { teacher_id: teacherId, class_id: classId, subject_id: subjectId } });
      toast('Teacher assigned');
      await loadLookups();
      await renderAssignments(pane);
    } catch (err) { toast(err.message, 'err'); }
  });

  pane.onclick = async (e) => {
    const del = e.target.closest('[data-del-as]');
    if (!del) return;
    confirmDialog({
      title: 'Remove assignment?',
      message: 'This teacher will no longer be able to enter scores for that class and subject.',
      onConfirm: async () => {
        await api(`/api/assignments/${del.dataset.delAs}`, { method: 'DELETE' });
        toast('Assignment removed');
        await loadLookups();
        await renderAssignments(pane);
      },
    });
  };
}

/* ================================ SHELL EVENTS ================================ */

function closeSidebar() {
  $('#sidebar').classList.remove('open');
  $('#side-overlay').classList.remove('show');
}

function bindShell() {
  $('#logout-btn').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    state.user = null;
    history.replaceState(null, '', '#/login');
    showAuth('login');
    toast('Signed out');
  });

  $('#global-term').addEventListener('change', async (e) => {
    state.term = e.target.value;
    await navigate();
  });
  $('#global-session').addEventListener('change', async (e) => {
    state.session = e.target.value;
    await navigate();
  });

  $('#menu-btn').addEventListener('click', () => {
    $('#sidebar').classList.add('open');
    $('#side-overlay').classList.add('show');
  });
  $('#side-overlay').addEventListener('click', closeSidebar);

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('#login-error');
    errBox.hidden = true;
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: {
          email: $('#login-email').value.trim(),
          password: $('#login-password').value,
        },
      });
      state.user = data.user;
      await loadMeta();
      await loadLookups();
      showApp();
      renderShellUser();
      go('dashboard');
      await navigate();
      toast(`Welcome back, ${state.user.name.split(' ')[0]}!`);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });

  $('#register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('#register-error');
    errBox.hidden = true;
    const pw = $('#reg-password').value;
    if (pw !== $('#reg-password2').value) {
      errBox.textContent = 'Passwords do not match';
      errBox.hidden = false;
      return;
    }
    try {
      const data = await api('/api/auth/register', {
        method: 'POST',
        body: {
          name: $('#reg-name').value.trim(),
          email: $('#reg-email').value.trim(),
          phone: $('#reg-phone').value.trim(),
          password: pw,
        },
      });
      state.user = data.user;
      await loadMeta();
      await loadLookups();
      showApp();
      renderShellUser();
      go('dashboard');
      await navigate();
      toast('Account created — welcome aboard!');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });

  $('#to-register').addEventListener('click', (e) => { e.preventDefault(); showAuth('register'); });
  $('#to-login').addEventListener('click', (e) => { e.preventDefault(); showAuth('login'); });

  // demo credential click-to-fill
  $$('.demo-cred code').forEach((el) => {
    el.addEventListener('click', () => {
      $('#login-email').value = el.dataset.email;
      $('#login-password').value = el.dataset.pw;
      toast('Demo credentials filled — press Sign in');
    });
  });
}

/* ------------------------------ start ------------------------------ */

bindShell();
boot();
