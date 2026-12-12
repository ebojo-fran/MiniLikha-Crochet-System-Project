import bcrypt from 'bcryptjs';
import { supabase } from './supabaseClient.js';

export const SESSION_STORAGE_KEY = 'minilikha_session';
export const STAFF_TABLE = 'staff_management';
export const LOGIN_HISTORY_TABLE = 'login_history';
export const STAFF_AUTH_COLUMNS =
  'staff_id,staff_code,full_name,email,position,contact_number,staff_address,security_questions,password_hash,updated_at,staff_image';

const BCRYPT_PATTERN = /^\$2[aby]\$\d{2}\$/;

export function isBcryptHash(value) {
  return typeof value === 'string' && BCRYPT_PATTERN.test(value);
}

export async function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash) return false;
  if (isBcryptHash(storedHash)) {
    return bcrypt.compare(plainPassword, storedHash);
  }
  return plainPassword === storedHash;
}

export async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, 12);
}

export function getSession() {
  const stores = [sessionStorage, localStorage];
  for (const store of stores) {
    try {
      const raw = store.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.staff_id != null || parsed.email)) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage or JSON parse errors
    }
  }
  return null;
}

export function setSession(session) {
  const payload = JSON.stringify(session);
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, payload);
    if (session?.email) sessionStorage.setItem('userEmail', session.email);
  } catch {
    // Ignore storage errors
  }
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, payload);
    if (session?.email) localStorage.setItem('userEmail', session.email);
    if (session?.staff_image) localStorage.setItem('userAvatarUrl', session.staff_image);
    else if (session && Object.prototype.hasOwnProperty.call(session, 'staff_image')) {
      localStorage.removeItem('userAvatarUrl');
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem('userEmail');
  } catch {
    // Ignore storage errors
  }
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userAvatarUrl');
  } catch {
    // Ignore storage errors
  }
}

export function splitFullName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export async function findStaffByEmail(email) {
  const trimmed = String(email || '').trim();
  if (!trimmed) return null;

  const { data, error } = await supabase
    .from(STAFF_TABLE)
    .select(STAFF_AUTH_COLUMNS)
    .ilike('email', trimmed)
    .limit(1);

  if (error) throw error;
  return data?.[0] ?? null;
}

export async function findStaffById(staffId) {
  if (staffId == null) return null;

  const { data, error } = await supabase
    .from(STAFF_TABLE)
    .select(STAFF_AUTH_COLUMNS)
    .eq('staff_id', staffId)
    .maybeSingle();

  if (error) throw error;
  return data ?? null;
}

export async function recordLoginHistory({ staffId, status = 'Successful' }) {
  const entry = {
    staff_id: staffId,
    logged_in_at: new Date().toISOString(),
    status,
  };

  const { data, error } = await supabase
    .from(LOGIN_HISTORY_TABLE)
    .insert([entry])
    .select('login_id,staff_id,logged_in_at,logged_out_at,status')
    .single();

  if (error) throw error;
  return data;
}

export async function recordLogoutHistory(loginId) {
  if (loginId == null) return null;

  const { data, error } = await supabase
    .from(LOGIN_HISTORY_TABLE)
    .update({ logged_out_at: new Date().toISOString() })
    .eq('login_id', loginId)
    .select('login_id,staff_id,logged_in_at,logged_out_at,status')
    .maybeSingle();

  if (error) throw error;
  return data ?? null;
}

export async function getLoginHistory(staffId, limit = 25) {
  if (staffId == null) return [];

  const { data, error } = await supabase
    .from(LOGIN_HISTORY_TABLE)
    .select('login_id,staff_id,logged_in_at,logged_out_at,status')
    .eq('staff_id', staffId)
    .order('logged_in_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data ?? [];
}
