'use strict';
// Opt-in Coklu Hesap Profilleri (N6 + E10, A6 kurallariyla uyumlu):
// - Kullanici acikca acmadan ve saglayici kullanim sartlari bildirimi onaylanmadan asla aktif olmaz.
// - Claude icin CLAUDE_CONFIG_DIR, Codex icin CODEX_HOME izole klasorlerini yonetir.

const fs = require('node:fs');
const path = require('node:path');

const SUPPORTED_ENGINES = new Set(['claude', 'codex']);
const TERMS_NOTICE = 'Coklu hesap profili yalniz kendi yetkili hesaplariniz ve saglayicinin (Anthropic / OpenAI) kullanim sartlari cercevesinde kullanilmalidir. Katman otomatik hesap gecisini kullanici acikca onaylamadan baslatmaz.';

function normalizeProfile(raw = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim().slice(0, 64);
  const name = String(raw.name || '').trim().slice(0, 80);
  const engine = String(raw.engine || '').trim().toLowerCase();
  const configDir = String(raw.configDir || '').trim().slice(0, 400);
  if (!id || !name || !SUPPORTED_ENGINES.has(engine) || !configDir) return null;
  if (!path.isAbsolute(configDir) || configDir.includes('..')) return null;
  return {
    id,
    name,
    engine,
    configDir: path.resolve(configDir),
    enabled: raw.enabled !== false,
    priority: Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : 0
  };
}

function validateConfigState(state = {}) {
  const enabled = Boolean(state?.enabled);
  const termsAccepted = Boolean(state?.termsAccepted);
  const profiles = (Array.isArray(state?.profiles) ? state.profiles : [])
    .map(normalizeProfile)
    .filter(Boolean);
  return {
    enabled: enabled && termsAccepted,
    termsAccepted,
    termsNotice: TERMS_NOTICE,
    profiles
  };
}

function envForProfile(engine, profile, { termsAccepted = false } = {}) {
  if (!termsAccepted || !profile || !profile.enabled) return {};
  const eng = String(engine || '').toLowerCase();
  if (eng !== profile.engine) return {};
  const dir = path.resolve(String(profile.configDir || ''));
  if (!path.isAbsolute(dir) || dir.includes('..')) return {};
  try {
    if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()) return {};
  } catch { return {}; }
  if (eng === 'claude') return { CLAUDE_CONFIG_DIR: dir };
  if (eng === 'codex') return { CODEX_HOME: dir };
  return {};
}

function pickNextProfile(configState, engine, exhaustedIds = new Set()) {
  const cfg = validateConfigState(configState);
  if (!cfg.enabled || !cfg.termsAccepted) return null;
  const ex = exhaustedIds instanceof Set ? exhaustedIds : new Set(Array.isArray(exhaustedIds) ? exhaustedIds : []);
  const candidates = cfg.profiles
    .filter(p => p.enabled && p.engine === engine && !ex.has(p.id))
    .sort((a, b) => a.priority - b.priority);
  return candidates[0] || null;
}

module.exports = {
  SUPPORTED_ENGINES,
  TERMS_NOTICE,
  normalizeProfile,
  validateConfigState,
  envForProfile,
  pickNextProfile
};
