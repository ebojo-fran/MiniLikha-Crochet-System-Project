import { supabase } from '../lib/supabaseClient.js';

/* =====================================================================
 * Configuration
 * ===================================================================== */
const STAFF_TABLE = 'staff_management';
const STAFF_SELECT_COLUMNS = 'staff_id,staff_code,full_name,position,contact_number,email,staff_address';
const OPTIONAL_STAFF_STATUS_COLUMNS = ['status', 'staff_status'];

const DEFAULT_POSITIONS = [
  'Manager',
  'Production Clerk',
  'Dispatch Staff',
];

// Public Philippine Standard Geographic Code (PSGC) API for address dropdowns
const PSGC_BASE = 'https://psgc.gitlab.io/api';
const PSGC = {
  regions:          ()             => `${PSGC_BASE}/regions/`,
  provinces:        (regionCode)   => `${PSGC_BASE}/regions/${encodeURIComponent(regionCode)}/provinces/`,
  citiesByRegion:   (regionCode)   => `${PSGC_BASE}/regions/${encodeURIComponent(regionCode)}/cities-municipalities/`,
  citiesByProvince: (provinceCode) => `${PSGC_BASE}/provinces/${encodeURIComponent(provinceCode)}/cities-municipalities/`,
  barangays:        (cityCode)     => `${PSGC_BASE}/cities-municipalities/${encodeURIComponent(cityCode)}/barangays/`,
};

// Business rule: only one staff member may hold these positions at a time.
const SINGLE_HOLDER_POSITIONS = ['Manager'];

// Badge colours are assigned to positions in order.
const POSITION_PALETTE = ['pos-blue', 'pos-amber', 'pos-teal', 'pos-violet', 'pos-pink', 'pos-rose', 'pos-lime', 'pos-cyan', 'pos-orange'];

/* =====================================================================
 * State
 * ===================================================================== */
const state = {
  staff: [],
  positions: [...DEFAULT_POSITIONS],
  posFilter: 'All',
  modal: null,        // null | 'add' | 'edit'
  editId: null,       // staff_code
  editDbId: null,     // staff_id (numeric PK)
  status: 'Active',
  loading: false,
  loadError: null,
  saving: false,
  addressToken: 0,    // guards against out-of-order address responses
};

/* =====================================================================
 * DOM references
 * ===================================================================== */
const $ = (id) => document.getElementById(id);

const el = {
  filter:      $('positionFilter'),
  addBtn:      $('addStaffBtn'),
  tbody:       $('staffTableBody'),
  modal:       $('staffModal'),
  modalTitle:  $('modalTitle'),
  form:        $('staffForm'),
  saveBtn:     $('saveBtn'),
  formError:   $('formError'),
  id:          $('fieldId'),
  name:        $('fieldName'),
  contact:     $('fieldContact'),
  email:       $('fieldEmail'),
  position:    $('fieldPosition'),
  street:      $('fieldStreet'),
  region:      $('fieldRegion'),
  province:    $('fieldProvince'),
  city:        $('fieldCity'),
  barangay:    $('fieldBarangay'),
  postal:      $('fieldPostal'),
  statusBoxes: document.querySelectorAll('[data-status]'),
};

const COLUMN_COUNT = 9;

/* =====================================================================
 * Helpers
 * ===================================================================== */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

function toLookupItems(payload) {
  const list = Array.isArray(payload) ? payload : (Array.isArray(payload?.data) ? payload.data : []);
  return list
    .map((item) => {
      if (typeof item === 'string') return { code: item, name: item };
      return {
        code: String(item.code ?? item.id ?? item.name ?? ''),
        name: String(item.name ?? item.title ?? item.code ?? ''),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function parseAddress(raw) {
  if (!raw) {
    return { street: '', region: '', province: '', city: '', barangay: '', postalCode: '', text: '' };
  }
  if (typeof raw === 'object') {
    return {
      street: raw.street ?? '',
      region: raw.region ?? '',
      province: raw.province ?? '',
      city: raw.city ?? '',
      barangay: raw.barangay ?? '',
      postalCode: raw.postalCode ?? raw.postal_code ?? '',
      text: '',
    };
  }
  const str = String(raw).trim();
  if (str.startsWith('{')) {
    try {
      return parseAddress(JSON.parse(str));
    } catch { /* fall back to plain text */ }
  }
  return { street: str, region: '', province: '', city: '', barangay: '', postalCode: '', text: str };
}

function formatAddressString(a) {
  const parts = [
    a.street,
    a.barangay ? `Brgy. ${a.barangay}` : '',
    a.city,
    a.province,
    a.region,
    a.postalCode,
  ].filter(Boolean);
  return parts.join(', ');
}

function normalizeStaff(row) {
  const rawAddress = row.address ?? row.staff_address ?? '';
  const rawStatus = row.status ?? row.staff_status ?? 'Active';
  const rawLastLogin = row.last_login ?? row.lastLogin ?? null;

  return {
    dbId: row.staff_id ?? row.id ?? null,
    id: String(row.staff_code ?? row.id ?? row.staff_id ?? ''),
    name: row.full_name ?? row.staff_name ?? row.name ?? '',
    position: row.position ?? '',
    contactNumber: row.contact_number ?? row.contactNumber ?? '',
    email: row.email ?? '',
    status: String(rawStatus).toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
    lastLogin: rawLastLogin,
    address: parseAddress(rawAddress),
  };
}

function formatLastLogin(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }),
    time: d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }),
  };
}

function positionClass(position) {
  const index = state.positions.indexOf(position);
  return index === -1 ? '' : POSITION_PALETTE[index % POSITION_PALETTE.length];
}

function syncPositionsFromStaff() {
  state.positions = [...DEFAULT_POSITIONS];
  renderFilterOptions();
}

/* =====================================================================
 * Supabase Data Loading & Mutations
 * ===================================================================== */
async function loadStaff() {
  state.loading = true;
  state.loadError = null;
  renderTable();

  try {
    let optionalColumns = [...OPTIONAL_STAFF_STATUS_COLUMNS];
    let data;
    while (true) {
      const columns = [STAFF_SELECT_COLUMNS, ...optionalColumns].join(',');
      const result = await supabase
        .from(STAFF_TABLE)
        .select(columns)
        .order('staff_id', { ascending: true });
      if (!result.error) {
        data = result.data;
        break;
      }

      const missingColumn = missingStaffColumn(result.error);
      if (!missingColumn || !optionalColumns.includes(missingColumn)) throw result.error;
      optionalColumns = optionalColumns.filter((column) => column !== missingColumn);
    }

    const loginRes = await supabase
      .from('login_history')
      .select('staff_id,logged_in_at,status')
      .order('logged_in_at', { ascending: false });

    const lastLoginByStaffId = new Map();
    if (!loginRes.error && Array.isArray(loginRes.data)) {
      loginRes.data.forEach((entry) => {
        if (entry.staff_id == null || !entry.logged_in_at) return;
        const st = String(entry.status || '').toLowerCase();
        if (st && st !== 'successful' && st !== 'success') return;
        const key = String(entry.staff_id);
        if (!lastLoginByStaffId.has(key)) {
          lastLoginByStaffId.set(key, entry.logged_in_at);
        }
      });
    }

    state.staff = (data ?? []).map((row) => {
      const normalized = normalizeStaff(row);
      const fromHistory = normalized.dbId != null ? lastLoginByStaffId.get(String(normalized.dbId)) : null;
      if (fromHistory) normalized.lastLogin = fromHistory;
      return normalized;
    });
    syncPositionsFromStaff();
  } catch (err) {
    console.error('Failed to load staff from Supabase:', err);
    state.loadError = err.message || 'Database connection error';
  } finally {
    state.loading = false;
    renderTable();
  }
}

function missingStaffColumn(error) {
  const message = String(error.message || '');
  const cacheMatch = message.match(/Could not find the '([^']+)' column/i);
  if (cacheMatch) return cacheMatch[1];
  const postgresMatch = message.match(/column (?:(?:public\.)?staff_management\.)?"?([\w]+)"? does not exist/i);
  return postgresMatch ? postgresMatch[1] : null;
}

/**
 * Inserts or updates a row in staff_management, automatically stripping any
 * optional columns (like address/status) if the database table does not have them yet.
 */
async function persistStaffRow(mode, payload, matchKey, matchValue) {
  const attempt = { ...payload };

  for (let i = 0; i < 8; i += 1) {
    let query;
    if (mode === 'add') {
      query = supabase.from(STAFF_TABLE).insert([attempt]).select(STAFF_SELECT_COLUMNS);
    } else {
      query = supabase.from(STAFF_TABLE).update(attempt).eq(matchKey, matchValue).select(STAFF_SELECT_COLUMNS);
    }

    const { data, error } = await query;
    if (!error) return { ...attempt, ...(data?.[0] ?? {}) };

    const missing = String(error.message || '').match(/Could not find the '([^']+)' column/i);
    if (missing && Object.prototype.hasOwnProperty.call(attempt, missing[1])) {
      delete attempt[missing[1]];
      continue;
    }
    throw error;
  }

  throw new Error('Could not save staff record.');
}

/* =====================================================================
 * Rendering
 * ===================================================================== */
function renderFilterOptions() {
  const current = state.posFilter;
  el.filter.innerHTML =
    '<option value="All">All Positions</option>' +
    state.positions.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  el.filter.value = state.positions.includes(current) ? current : 'All';
  state.posFilter = el.filter.value;
}

function renderStateRow(html) {
  el.tbody.innerHTML = `<tr><td class="state-cell" colspan="${COLUMN_COUNT}">${html}</td></tr>`;
}

function renderAddress(a) {
  const hasStructured = a.barangay || a.city || a.province || a.region || a.postalCode;
  if (!a.street && !hasStructured) {
    return '<span class="never">—</span>';
  }
  if (!hasStructured) {
    return `<div class="line-main">${escapeHtml(a.street)}</div>`;
  }
  const cityLine = [a.barangay ? `Brgy. ${escapeHtml(a.barangay)}` : '', escapeHtml(a.city)].filter(Boolean).join(', ');
  const regionLine = [escapeHtml(a.province), escapeHtml(a.region)].filter(Boolean).join(', ');
  const lastLine = [regionLine, escapeHtml(a.postalCode)].filter(Boolean).join(' · ');
  return `
    ${a.street ? `<div class="line-main">${escapeHtml(a.street)}</div>` : ''}
    ${cityLine ? `<div class="line-sub">${cityLine}</div>` : ''}
    ${lastLine ? `<div class="line-faint">${lastLine}</div>` : ''}`;
}

function renderLastLogin(iso) {
  const ll = formatLastLogin(iso);
  if (!ll) return '<span class="never">Never</span>';
  return `<div class="line-main">${escapeHtml(ll.date)}</div><div class="line-faint">${escapeHtml(ll.time)}</div>`;
}

function renderRow(s) {
  const isActive = s.status === 'Active';
  return `
    <tr class="data-row${isActive ? '' : ' is-inactive'}">
      <td class="cell-id">${escapeHtml(s.id)}</td>
      <td class="cell-name">${escapeHtml(s.name)}</td>
      <td><span class="badge ${positionClass(s.position)}">${escapeHtml(s.position)}</span></td>
      <td class="cell-muted">${escapeHtml(s.contactNumber || '—')}</td>
      <td class="cell-muted">${escapeHtml(s.email || '—')}</td>
      <td class="cell-address">${renderAddress(s.address)}</td>
      <td class="text-center">
        <span class="status-badge ${isActive ? 'status-active' : 'status-inactive'}">
          <span class="dot"></span>${escapeHtml(s.status)}
        </span>
      </td>
      <td class="cell-nowrap">${renderLastLogin(s.lastLogin)}</td>
      <td>
        <div class="row-actions">
          <button type="button" class="icon-btn edit" data-action="edit" data-id="${escapeHtml(s.id)}" title="Edit" aria-label="Edit ${escapeHtml(s.name)}">
            <svg class="icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
          </button>
          <button type="button" class="icon-btn remove" data-action="remove" data-id="${escapeHtml(s.id)}" title="Remove" aria-label="Remove ${escapeHtml(s.name)}">
            <svg class="icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
          </button>
        </div>
      </td>
    </tr>`;
}

function renderTable() {
  if (state.loading) {
    renderStateRow('Loading staff…');
    return;
  }
  if (state.loadError) {
    renderStateRow(
      `<div class="state-error">Couldn’t load staff: ${escapeHtml(state.loadError)}</div>
       <button type="button" class="btn btn-secondary" data-action="retry">Try again</button>`
    );
    return;
  }

  const rows = state.posFilter === 'All'
    ? state.staff
    : state.staff.filter((s) => s.position === state.posFilter);

  if (rows.length === 0) {
    renderStateRow(
      state.staff.length === 0
        ? 'No staff members yet. Use “Add Staff” to create the first one.'
        : 'No staff members hold this position.'
    );
    return;
  }

  el.tbody.innerHTML = rows.map(renderRow).join('');
}

/* =====================================================================
 * Address cascade (Region → Province → City → Barangay via PSGC API)
 * ===================================================================== */
function resetSelect(select, placeholder) {
  select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>`;
  select.disabled = true;
}

function selectedCode(select) {
  return select.selectedOptions[0]?.dataset.code || '';
}

async function loadOptions(select, url, placeholder, selectedName, token) {
  select.disabled = true;
  select.innerHTML = '<option value="">Loading…</option>';

  let items = [];
  try {
    items = toLookupItems(await fetchJson(url));
  } catch (err) {
    console.warn(`Address lookup unavailable (${url}):`, err);
    if (token !== state.addressToken) return null;
    select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>`;
    return null;
  }

  if (token !== state.addressToken) return null;

  select.innerHTML =
    `<option value="">${escapeHtml(placeholder)}</option>` +
    items.map((i) => `<option value="${escapeHtml(i.name)}" data-code="${escapeHtml(i.code)}">${escapeHtml(i.name)}</option>`).join('');
  select.disabled = items.length === 0;
  if (selectedName) select.value = selectedName;
  return items;
}

async function onRegionChange(prefill) {
  const token = ++state.addressToken;
  resetSelect(el.province, 'Select province');
  resetSelect(el.city, 'Select city / municipality');
  resetSelect(el.barangay, 'Select barangay');

  const regionCode = selectedCode(el.region);
  if (!regionCode) return;

  const provinces = await loadOptions(el.province, PSGC.provinces(regionCode), 'Select province', prefill?.province, token);
  if (provinces === null) return;

  if (provinces.length === 0) {
    el.province.innerHTML = '<option value="">Not applicable</option>';
    await loadCities(PSGC.citiesByRegion(regionCode), prefill, token);
  } else if (prefill?.province && selectedCode(el.province)) {
    await loadCities(PSGC.citiesByProvince(selectedCode(el.province)), prefill, token);
  }
}

async function onProvinceChange() {
  const token = ++state.addressToken;
  resetSelect(el.city, 'Select city / municipality');
  resetSelect(el.barangay, 'Select barangay');

  const provinceCode = selectedCode(el.province);
  if (!provinceCode) return;
  await loadCities(PSGC.citiesByProvince(provinceCode), null, token);
}

async function loadCities(url, prefill, token) {
  const cities = await loadOptions(el.city, url, 'Select city / municipality', prefill?.city, token);
  if (cities === null) return;
  if (prefill?.city && selectedCode(el.city)) {
    await loadOptions(el.barangay, PSGC.barangays(selectedCode(el.city)), 'Select barangay', prefill.barangay, token);
  }
}

async function onCityChange() {
  const token = ++state.addressToken;
  resetSelect(el.barangay, 'Select barangay');

  const cityCode = selectedCode(el.city);
  if (!cityCode) return;
  await loadOptions(el.barangay, PSGC.barangays(cityCode), 'Select barangay', null, token);
}

async function initAddress(address) {
  const token = ++state.addressToken;
  resetSelect(el.province, 'Select province');
  resetSelect(el.city, 'Select city / municipality');
  resetSelect(el.barangay, 'Select barangay');

  const regions = await loadOptions(el.region, PSGC.regions(), 'Select region', address.region, token);
  if (regions === null || !address.region || !selectedCode(el.region)) return;
  await onRegionChange(address);
}

/* =====================================================================
 * Modal
 * ===================================================================== */
function setStatus(value) {
  state.status = value;
  el.statusBoxes.forEach((box) => { box.checked = box.dataset.status === value; });
}

function renderPositionOptions(selected) {
  const options = state.positions.map((p) => {
    const taken = SINGLE_HOLDER_POSITIONS.includes(p) &&
      state.staff.some((m) => m.position === p && m.id !== state.editId);
    return `<option value="${escapeHtml(p)}"${taken ? ' disabled' : ''}>${escapeHtml(p)}${taken ? ' (filled)' : ''}</option>`;
  });
  el.position.innerHTML = '<option value="">Select position</option>' + options.join('');
  el.position.value = selected && state.positions.includes(selected) ? selected : '';
}

function showFormError(message) {
  el.formError.textContent = message;
  el.formError.hidden = !message;
}

function openModal(mode, member) {
  state.modal = mode;
  state.editId = mode === 'edit' ? member.id : null;
  state.editDbId = mode === 'edit' ? member.dbId : null;

  const data = member || {
    id: '',
    name: '',
    position: '',
    contactNumber: '',
    email: '',
    status: 'Active',
    address: { street: '', region: '', province: '', city: '', barangay: '', postalCode: '' },
  };

  el.modalTitle.textContent = mode === 'add' ? 'Add Staff' : 'Edit Staff';
  el.saveBtn.textContent = mode === 'add' ? 'Add Staff' : 'Update Staff';

  el.id.value = data.id;
  el.id.disabled = mode === 'edit';
  el.name.value = data.name;
  el.contact.value = data.contactNumber;
  el.email.value = data.email;
  el.street.value = data.address?.street ?? '';
  el.postal.value = data.address?.postalCode ?? '';

  renderPositionOptions(data.position);
  setStatus(data.status || 'Active');
  showFormError('');

  el.modal.hidden = false;
  document.body.style.overflow = 'hidden';
  (mode === 'add' ? el.id : el.name).focus();

  initAddress(data.address || {});
}

function closeModal() {
  state.modal = null;
  state.editId = null;
  state.editDbId = null;
  state.addressToken++;
  el.modal.hidden = true;
  document.body.style.overflow = '';
}

function readForm() {
  const address = {
    street: el.street.value.trim(),
    region: el.region.value,
    province: el.province.value,
    city: el.city.value,
    barangay: el.barangay.value,
    postalCode: el.postal.value.trim(),
  };

  return {
    id: el.id.value.trim(),
    name: el.name.value.trim(),
    position: el.position.value,
    contactNumber: el.contact.value.trim(),
    email: el.email.value.trim(),
    status: state.status,
    address,
  };
}

function validate(data) {
  if (!data.id) return 'Enter a staff code / ID.';
  if (state.modal === 'add' && state.staff.some((s) => s.id.toLowerCase() === data.id.toLowerCase())) {
    return `Staff code ${data.id} is already in use.`;
  }
  if (!data.name) return 'Enter the staff member’s name.';
  if (!data.position) return 'Select a position.';
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return 'Enter a valid email address.';
  return '';
}

async function handleSave(event) {
  event.preventDefault();
  if (state.saving) return;

  const data = readForm();
  const error = validate(data);
  if (error) { showFormError(error); return; }

  state.saving = true;
  el.saveBtn.disabled = true;
  showFormError('');

  const addressStr = formatAddressString(data.address);
  const dbPayload = {
    staff_code: data.id,
    full_name: data.name,
    position: data.position,
    contact_number: data.contactNumber,
    email: data.email,
    status: data.status,
    staff_address: addressStr,
  };

  try {
    if (state.modal === 'add') {
      await persistStaffRow('add', dbPayload);
    } else {
      const matchKey = state.editDbId != null ? 'staff_id' : 'staff_code';
      const matchVal = state.editDbId != null ? state.editDbId : state.editId;
      await persistStaffRow('edit', dbPayload, matchKey, matchVal);
    }
    closeModal();
    await loadStaff();
  } catch (err) {
    console.error('Failed to save staff member:', err);
    showFormError(`Couldn’t save: ${err.message || 'Database error'}`);
  } finally {
    state.saving = false;
    el.saveBtn.disabled = false;
  }
}

async function handleRemove(id) {
  const member = state.staff.find((s) => s.id === id);
  if (!member) return;
  if (!window.confirm(`Remove ${member.name} (${member.id})? This can’t be undone.`)) return;

  try {
    const matchKey = member.dbId != null ? 'staff_id' : 'staff_code';
    const matchVal = member.dbId != null ? member.dbId : member.id;
    const { error } = await supabase
      .from(STAFF_TABLE)
      .delete()
      .eq(matchKey, matchVal);

    if (error) throw error;
    await loadStaff();
  } catch (err) {
    console.error('Failed to remove staff member:', err);
    window.alert(`Couldn’t remove ${member.name}: ${err.message || 'Database error'}`);
  }
}

/* =====================================================================
 * Events
 * ===================================================================== */
el.filter.addEventListener('change', () => {
  state.posFilter = el.filter.value;
  renderTable();
});

el.addBtn.addEventListener('click', () => openModal('add'));

el.tbody.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;

  const { action, id } = button.dataset;
  if (action === 'edit') {
    const member = state.staff.find((s) => s.id === id);
    if (member) openModal('edit', member);
  } else if (action === 'remove') {
    handleRemove(id);
  } else if (action === 'retry') {
    loadStaff();
  }
});

el.form.addEventListener('submit', handleSave);

el.modal.addEventListener('click', (event) => {
  if (event.target === el.modal || event.target.closest('[data-close]')) closeModal();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.modal) closeModal();
});

el.statusBoxes.forEach((box) => {
  box.addEventListener('change', () => setStatus(box.dataset.status));
});

el.region.addEventListener('change', () => onRegionChange(null));
el.province.addEventListener('change', onProvinceChange);
el.city.addEventListener('change', onCityChange);

/* =====================================================================
 * Init
 * ===================================================================== */
renderFilterOptions();
loadStaff();
