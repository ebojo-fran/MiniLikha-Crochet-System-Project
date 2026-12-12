import { supabase } from '../lib/supabaseClient.js';
import {
  STAFF_AUTH_COLUMNS,
  STAFF_TABLE,
  findStaffByEmail,
  findStaffById,
  getLoginHistory,
  getSession,
  hashPassword,
  setSession,
  splitFullName,
  verifyPassword,
} from '../lib/authSession.js';

const $ = (id) => document.getElementById(id);

let currentStaff = null;
let currentSession = null;

function escapeHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function initialsOf(name) {
  return String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

function showError(msg) {
  const el = $('profile-error');
  el.textContent = msg || '';
  el.hidden = !msg;
}

/* ---------- Profile ---------- */
function syncTopbarAvatar(staff) {
  const name = (staff?.full_name || '').trim() || staff?.email || 'Staff Account';
  const imageUrl = staff?.staff_image || '';
  try {
    if (imageUrl) localStorage.setItem('userAvatarUrl', imageUrl);
    else localStorage.removeItem('userAvatarUrl');
  } catch {
    // ignore storage error
  }
  const topProfile = document.getElementById('profileIcon');
  if (!topProfile) return;
  if (imageUrl) {
    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = name;
    topProfile.replaceChildren(img);
  } else {
    topProfile.textContent = initialsOf(name) || 'U';
  }
}

function renderProfile(staff) {
  const name = (staff.full_name || '').trim() || staff.email || 'Staff Account';
  const avatarEl = $('profile-avatar');
  const removeBtn = $('profile-photo-remove');
  const uploadLbl = $('profile-photo-upload-label');

  if (staff.staff_image) {
    const img = document.createElement('img');
    img.src = staff.staff_image;
    img.alt = name;
    avatarEl.replaceChildren(img);
    if (removeBtn) removeBtn.hidden = false;
    if (uploadLbl) uploadLbl.textContent = 'Change Photo';
  } else {
    avatarEl.textContent = initialsOf(name) || 'U';
    if (removeBtn) removeBtn.hidden = true;
    if (uploadLbl) uploadLbl.textContent = 'Upload Photo';
  }

  $('profile-name').textContent = name;
  $('profile-email').textContent = staff.email || '';
  const roleBadge = $('profile-role');
  if (roleBadge) {
    roleBadge.textContent = staff.position || 'Staff Account';
  }
  $('history-name').textContent = 'Recent sign-ins for ' + name;
  $('history-email').textContent = staff.email || '';
  syncTopbarAvatar(staff);
}

function resizeProfilePhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
        const sx = ((img.naturalWidth || img.width) - minSide) / 2;
        const sy = ((img.naturalHeight || img.height) - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image file.'));
    };
    img.src = url;
  });
}

async function handleProfilePhotoChange(event) {
  const input = event.target;
  const file = input?.files?.[0];
  if (!file) return;
  input.value = '';

  if (!currentStaff) {
    showError('No active account session found. Please sign in first.');
    return;
  }
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
    showError('Please choose a PNG, JPG, WEBP, or GIF image.');
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showError('Profile photo must be 5 MB or smaller.');
    return;
  }

  showError('');
  const uploadLbl = $('profile-photo-upload-label');
  if (uploadLbl) uploadLbl.textContent = 'Uploading…';

  try {
    const dataUrl = await resizeProfilePhoto(file);
    const { data, error } = await supabase
      .from(STAFF_TABLE)
      .update({ staff_image: dataUrl, updated_at: new Date().toISOString() })
      .eq('staff_id', currentStaff.staff_id)
      .select(STAFF_AUTH_COLUMNS)
      .single();

    if (error) throw error;

    currentStaff = data || { ...currentStaff, staff_image: dataUrl };
    if (currentSession) {
      currentSession = { ...currentSession, staff_image: currentStaff.staff_image };
      setSession(currentSession);
    }
    renderProfile(currentStaff);
  } catch (err) {
    console.error('Failed to upload profile photo:', err);
    showError("Couldn't save profile photo: " + (err.message || 'Database error'));
    renderProfile(currentStaff);
  }
}

async function handleProfilePhotoRemove() {
  if (!currentStaff) return;
  showError('');
  const removeBtn = $('profile-photo-remove');
  if (removeBtn) removeBtn.disabled = true;

  try {
    const { data, error } = await supabase
      .from(STAFF_TABLE)
      .update({ staff_image: null, updated_at: new Date().toISOString() })
      .eq('staff_id', currentStaff.staff_id)
      .select(STAFF_AUTH_COLUMNS)
      .single();

    if (error) throw error;

    currentStaff = data || { ...currentStaff, staff_image: null };
    if (currentSession) {
      currentSession = { ...currentSession, staff_image: null };
      setSession(currentSession);
    }
    renderProfile(currentStaff);
  } catch (err) {
    console.error('Failed to remove profile photo:', err);
    showError("Couldn't remove profile photo: " + (err.message || 'Database error'));
  } finally {
    if (removeBtn) removeBtn.disabled = false;
  }
}

const photoInput = $('profile-photo-input');
if (photoInput) photoInput.addEventListener('change', handleProfilePhotoChange);
const photoRemoveBtn = $('profile-photo-remove');
if (photoRemoveBtn) photoRemoveBtn.addEventListener('click', handleProfilePhotoRemove);

function fillForm(staff) {
  const { firstName, lastName } = splitFullName(staff.full_name);
  $('firstName').value = firstName;
  $('lastName').value = lastName;
  $('email').value = staff.email || '';
}

async function resolveLoggedInStaff() {
  currentSession = getSession();

  if (currentSession?.staff_id != null) {
    const staff = await findStaffById(currentSession.staff_id);
    if (staff) return staff;
  }

  let fallbackEmail = currentSession?.email || '';
  if (!fallbackEmail) {
    try {
      fallbackEmail = sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail') || '';
    } catch {
      fallbackEmail = '';
    }
  }

  if (fallbackEmail) {
    return findStaffByEmail(fallbackEmail);
  }

  return null;
}

async function loadAccountData() {
  showError('');
  try {
    const staff = await resolveLoggedInStaff();
    if (!staff) {
      showError('No active account session found. Please sign in from the Login Page.');
      renderSecurityQuestions([]);
      renderLoginHistory([]);
      return;
    }

    currentStaff = staff;
    fillForm(staff);
    renderProfile(staff);
    renderSecurityQuestions(Array.isArray(staff.security_questions) ? staff.security_questions : []);

    const historyRows = await getLoginHistory(staff.staff_id);
    renderLoginHistory(historyRows);
  } catch (err) {
    console.error('Failed to load account settings:', err);
    showError("Couldn't load account settings: " + (err.message || 'Database error'));
  }
}

async function saveProfile() {
  if (!currentStaff) {
    showError('No active account session found. Please sign in first.');
    return;
  }

  const btn = $('profile-save');
  const firstName = $('firstName').value.trim();
  const lastName = $('lastName').value.trim();
  const email = $('email').value.trim();
  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();
  const cur = $('currentPassword').value;
  const next = $('newPassword').value;

  showError('');

  if (!fullName) {
    showError('Please enter your first or last name.');
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showError('Please enter a valid email address.');
    return;
  }
  if ((cur && !next) || (!cur && next)) {
    showError('Enter both your current password and a new password to change your password.');
    return;
  }

  btn.disabled = true;

  try {
    const updatePayload = {
      full_name: fullName,
      email,
      updated_at: new Date().toISOString(),
    };

    if (cur && next) {
      if (currentStaff.password_hash) {
        const matches = await verifyPassword(cur, currentStaff.password_hash);
        if (!matches) {
          showError('Current password is incorrect.');
          return;
        }
      }
      updatePayload.password_hash = await hashPassword(next);
    }

    const { data, error } = await supabase
      .from(STAFF_TABLE)
      .update(updatePayload)
      .eq('staff_id', currentStaff.staff_id)
      .select(STAFF_AUTH_COLUMNS)
      .single();

    if (error) throw error;

    currentStaff = data;
    renderProfile(currentStaff);
    fillForm(currentStaff);

    setSession({
      ...(currentSession || {}),
      staff_id: currentStaff.staff_id,
      staff_code: currentStaff.staff_code ?? null,
      full_name: currentStaff.full_name ?? '',
      email: currentStaff.email,
      position: currentStaff.position ?? '',
    });

    $('currentPassword').value = '';
    $('newPassword').value = '';
    btn.classList.add('is-saved');
    btn.textContent = 'Saved!';
    setTimeout(() => {
      btn.classList.remove('is-saved');
      btn.textContent = 'Save Account Changes';
    }, 2000);
  } catch (err) {
    console.error('Failed to save profile:', err);
    showError("Couldn't save changes: " + (err.message || 'Database error'));
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Toggles (local UI state) ---------- */
function initToggles() {
  document.querySelectorAll('.toggle').forEach((t) => {
    t.addEventListener('click', () => {
      const on = !t.classList.contains('is-on');
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-pressed', String(on));
    });
  });
}

/* ---------- Security questions ---------- */
const DEFAULT_SECURITY_QUESTION_SLOTS = 5;
const EYE_ON =
  '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>';
const EYE_OFF =
  '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>';

let visibleAnswers = new Set();
let securityQuestions = [];

function showSecurityError(msg) {
  const el = $('sq-error');
  if (!el) return;
  el.textContent = msg || '';
  el.hidden = !msg;
}

function syncSecurityQuestionInputs() {
  securityQuestions = securityQuestions.map((item, i) => {
    const qInput = $('sq-question-' + i);
    const aInput = $('sq-answer-' + i);
    return {
      question: qInput ? qInput.value : item.question || '',
      answer: aInput ? aInput.value : item.answer || '',
    };
  });
}

function applyAnswerVisibility(index) {
  const visible = visibleAnswers.has(index);
  const input = $('sq-answer-' + index);
  const badge = $('sq-badge-' + index);
  const eye = $('sq-eye-' + index);
  if (!input || !badge || !eye) return;
  input.type = visible ? 'text' : 'password';
  badge.textContent = visible ? 'Visible' : 'Hidden';
  badge.classList.toggle('is-visible', visible);
  eye.innerHTML = visible ? EYE_OFF : EYE_ON;
  eye.setAttribute('aria-label', (visible ? 'Hide answer ' : 'Show answer ') + (index + 1));
}

function updateToggleAll() {
  const toggleBtn = $('sq-toggle-all');
  if (securityQuestions.length === 0) {
    toggleBtn.hidden = true;
    return;
  }
  toggleBtn.hidden = false;
  const all = visibleAnswers.size === securityQuestions.length;
  toggleBtn.textContent = all ? 'Hide all' : 'Show all';
}

function toggleAnswer(index) {
  if (visibleAnswers.has(index)) visibleAnswers.delete(index);
  else visibleAnswers.add(index);
  applyAnswerVisibility(index);
  updateToggleAll();
}

function toggleAllAnswers() {
  const all = visibleAnswers.size === securityQuestions.length;
  visibleAnswers = all ? new Set() : new Set(securityQuestions.map((_, i) => i));
  securityQuestions.forEach((_, i) => applyAnswerVisibility(i));
  updateToggleAll();
}

function drawSecurityQuestions() {
  const wrap = $('security-questions');

  wrap.innerHTML = securityQuestions
    .map(
      (_, i) =>
        '<div>' +
        '<div class="sq-item__head">' +
        '<label class="sq-item__q" for="sq-question-' +
        i +
        '">Security Question ' +
        (i + 1) +
        '</label>' +
        '<div class="sq-item__head-right">' +
        '<span class="sq-item__badge" id="sq-badge-' +
        i +
        '">Hidden</span>' +
        (securityQuestions.length > 1
          ? '<button type="button" class="sq-item__remove" id="sq-remove-' +
            i +
            '" aria-label="Remove question ' +
            (i + 1) +
            '">Remove</button>'
          : '') +
        '</div>' +
        '</div>' +
        '<input class="input sq-item__question" id="sq-question-' +
        i +
        '" type="text" placeholder="Enter security question ' +
        (i + 1) +
        '" autocomplete="off" />' +
        '<div class="sq-item__field">' +
        '<input class="sq-item__input" id="sq-answer-' +
        i +
        '" type="password" placeholder="Enter answer" autocomplete="off" aria-label="Answer to security question ' +
        (i + 1) +
        '" />' +
        '<button type="button" class="sq-item__eye" id="sq-eye-' +
        i +
        '" data-index="' +
        i +
        '"></button>' +
        '</div>' +
        '</div>'
    )
    .join('');

  securityQuestions.forEach((item, i) => {
    const qInput = $('sq-question-' + i);
    const aInput = $('sq-answer-' + i);
    qInput.value = item.question || '';
    aInput.value = item.answer || '';
    qInput.addEventListener('input', () => showSecurityError(''));
    aInput.addEventListener('input', () => showSecurityError(''));
    $('sq-eye-' + i).addEventListener('click', () => toggleAnswer(i));
    const removeBtn = $('sq-remove-' + i);
    if (removeBtn) {
      removeBtn.addEventListener('click', () => removeSecurityQuestion(i));
    }
    applyAnswerVisibility(i);
  });
  updateToggleAll();
}

function renderSecurityQuestions(items) {
  visibleAnswers = new Set();
  const existing = (items || [])
    .filter((item) => item && (item.question || item.answer))
    .map((item) => ({
      question: String(item.question || ''),
      answer: String(item.answer || ''),
    }));

  if (existing.length > 0) {
    securityQuestions = existing;
  } else {
    securityQuestions = Array.from({ length: DEFAULT_SECURITY_QUESTION_SLOTS }, () => ({
      question: '',
      answer: '',
    }));
  }

  showSecurityError('');
  drawSecurityQuestions();
}

function addSecurityQuestion() {
  syncSecurityQuestionInputs();
  securityQuestions.push({ question: '', answer: '' });
  showSecurityError('');
  drawSecurityQuestions();
  const lastInput = $('sq-question-' + (securityQuestions.length - 1));
  if (lastInput) lastInput.focus();
}

function removeSecurityQuestion(index) {
  syncSecurityQuestionInputs();
  securityQuestions.splice(index, 1);
  const nextVisible = new Set();
  visibleAnswers.forEach((idx) => {
    if (idx < index) nextVisible.add(idx);
    else if (idx > index) nextVisible.add(idx - 1);
  });
  visibleAnswers = nextVisible;
  showSecurityError('');
  drawSecurityQuestions();
}

async function saveSecurityQuestions() {
  if (!currentStaff) {
    showSecurityError('No active account session found. Please sign in first.');
    return;
  }

  syncSecurityQuestionInputs();
  showSecurityError('');

  const cleaned = [];
  for (let i = 0; i < securityQuestions.length; i += 1) {
    const q = securityQuestions[i].question.trim();
    const a = securityQuestions[i].answer.trim();
    if (!q && !a) continue;
    if (!q || !a) {
      showSecurityError('Please fill in both the question and answer for Security Question ' + (i + 1) + '.');
      return;
    }
    cleaned.push({ question: q, answer: a });
  }

  if (cleaned.length === 0) {
    showSecurityError('Please enter at least one security question and answer.');
    return;
  }

  const btn = $('sq-save');
  btn.disabled = true;

  try {
    const { data, error } = await supabase
      .from(STAFF_TABLE)
      .update({
        security_questions: cleaned,
        updated_at: new Date().toISOString(),
      })
      .eq('staff_id', currentStaff.staff_id)
      .select(STAFF_AUTH_COLUMNS)
      .single();

    if (error) throw error;

    currentStaff = data;
    renderSecurityQuestions(Array.isArray(currentStaff.security_questions) ? currentStaff.security_questions : cleaned);

    btn.classList.add('is-saved');
    btn.textContent = 'Saved!';
    setTimeout(() => {
      btn.classList.remove('is-saved');
      btn.textContent = 'Save Security Questions';
    }, 2000);
  } catch (err) {
    console.error('Failed to save security questions:', err);
    showSecurityError("Couldn't save security questions: " + (err.message || 'Database error'));
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Login history ---------- */
const ICON =
  '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" /></svg>';

function formatSessionMeta(row, isFailed) {
  if (isFailed) return 'Failed sign-in attempt';
  if (row.logged_out_at) {
    const out = new Date(row.logged_out_at);
    if (!Number.isNaN(out.getTime())) {
      const outTime = out.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
      return 'Signed out · ' + outTime;
    }
    return 'Signed out';
  }
  if (currentSession?.login_id != null && currentSession.login_id === row.login_id) {
    return 'Active session (Current)';
  }
  return 'Active session';
}

function renderLoginHistory(rows) {
  const list = $('login-history');
  if (!rows || rows.length === 0) {
    list.innerHTML =
      '<li><div class="history__body"><div class="history__meta">No login history recorded yet.</div></div></li>';
    return;
  }

  list.innerHTML = rows
    .map((l) => {
      const ts = new Date(l.logged_in_at);
      const validDate = !Number.isNaN(ts.getTime());
      const date = validDate
        ? ts.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : 'Unknown date';
      const time = validDate
        ? ts.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
        : '';
      const status = l.status || 'Successful';
      const failed = status.toLowerCase() !== 'successful';
      const meta = formatSessionMeta(l, failed);

      return (
        '<li>' +
        '<span class="history__icon' +
        (failed ? ' is-failed' : '') +
        '">' +
        ICON +
        '</span>' +
        '<div class="history__body">' +
        '<div class="history__date">' +
        escapeHtml(date) +
        (time ? ' <span class="history__time">· ' + escapeHtml(time) + '</span>' : '') +
        '</div>' +
        '<div class="history__meta">' +
        escapeHtml(meta) +
        '</div>' +
        '</div>' +
        '<span class="status' +
        (failed ? ' is-failed' : '') +
        '">' +
        escapeHtml(status) +
        '</span>' +
        '</li>'
      );
    })
    .join('');
}

document.addEventListener('DOMContentLoaded', () => {
  $('profile-save').addEventListener('click', saveProfile);
  $('sq-toggle-all').addEventListener('click', toggleAllAnswers);
  $('sq-add').addEventListener('click', addSecurityQuestion);
  $('sq-save').addEventListener('click', saveSecurityQuestions);
  initToggles();
  loadAccountData();
});
