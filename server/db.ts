import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ConfidenceLabel,
  DiseaseAssessmentResult,
  HistorySummaryItem,
  IdentificationPayload,
  PlantAlternativeMatch,
  PlantCareSummary,
  PlantOrgan,
  SavedPlantItem,
  SupportedLanguage,
  UserProfile,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'plantid.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT 'Garden Explorer',
    email TEXT UNIQUE,
    password_hash TEXT,
    country TEXT NOT NULL DEFAULT 'Jamaica',
    preferred_language TEXT NOT NULL DEFAULT 'en',
    auth_provider TEXT NOT NULL DEFAULT 'anonymous',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    is_anonymous INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS magic_links (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    user_id TEXT,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS uploaded_images (
    filename TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    image_urls TEXT NOT NULL,
    organs TEXT NOT NULL,
    country TEXT NOT NULL,
    language TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'completed',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS identifications (
    id TEXT PRIMARY KEY,
    submission_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    top_species TEXT NOT NULL,
    scientific_name TEXT NOT NULL,
    scientific_authorship TEXT NOT NULL DEFAULT '',
    common_names TEXT NOT NULL,
    local_names TEXT NOT NULL,
    local_names_source TEXT NOT NULL DEFAULT '',
    family TEXT NOT NULL DEFAULT '',
    genus TEXT NOT NULL DEFAULT '',
    confidence REAL NOT NULL,
    confidence_label TEXT NOT NULL,
    is_low_confidence INTEGER NOT NULL DEFAULT 0,
    low_confidence_message TEXT NOT NULL DEFAULT '',
    source_engine TEXT NOT NULL DEFAULT 'plantnet',
    alternatives_json TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    care_json TEXT NOT NULL,
    disclaimer TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS disease_assessments (
    id TEXT PRIMARY KEY,
    identification_id TEXT NOT NULL UNIQUE,
    likely_issue TEXT NOT NULL,
    issue_category TEXT NOT NULL DEFAULT 'healthy',
    confidence REAL NOT NULL,
    severity TEXT NOT NULL,
    symptoms TEXT NOT NULL,
    causes TEXT NOT NULL,
    actions TEXT NOT NULL,
    prevention TEXT NOT NULL,
    needs_expert_review INTEGER NOT NULL DEFAULT 0,
    image_sufficient INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (identification_id) REFERENCES identifications(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS saved_plants (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    identification_id TEXT NOT NULL,
    nickname TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(user_id, identification_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (identification_id) REFERENCES identifications(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_submissions_user ON submissions(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_identifications_user ON identifications(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_saved_plants_user ON saved_plants(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_uploaded_images_user ON uploaded_images(user_id, created_at DESC);
`);

// Safe schema migration for existing SQLite databases
const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
if (!userCols.some((c) => c.name === 'password_hash')) {
  db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
}

// Backfill uploaded_images ownership from existing submissions
{
  const existingSubs = db
    .prepare('SELECT user_id, image_urls, created_at FROM submissions')
    .all() as Array<{ user_id: string; image_urls: string; created_at: string }>;
  const insertOwned = db.prepare(`
    INSERT OR IGNORE INTO uploaded_images (filename, user_id, mime_type, created_at)
    VALUES (?, ?, 'image/jpeg', ?)
  `);
  const backfillTx = db.transaction(() => {
    for (const row of existingSubs) {
      try {
        const urls = JSON.parse(row.image_urls) as string[];
        for (const u of urls) {
          const fname = path.basename(String(u));
          if (/^[a-zA-Z0-9._-]+$/.test(fname)) {
            insertOwned.run(fname, row.user_id, row.created_at);
          }
        }
      } catch {
        // ignore malformed json
      }
    }
  });
  backfillTx();
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    if (typeof raw !== 'string' || !raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function createUserAndSession(opts?: {
  country?: string;
  language?: SupportedLanguage;
}): { token: string; user: UserProfile } {
  const now = new Date().toISOString();
  const userId = `usr_${crypto.randomUUID()}`;
  const token = `pid_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const country = opts?.country || 'Jamaica';
  const language = opts?.language || 'en';

  const insertUser = db.prepare(`
    INSERT INTO users (id, name, email, country, preferred_language, auth_provider, created_at)
    VALUES (?, ?, NULL, ?, ?, 'anonymous', ?)
  `);
  const insertSession = db.prepare(`
    INSERT INTO sessions (token_hash, user_id, is_anonymous, expires_at, created_at)
    VALUES (?, ?, 1, ?, ?)
  `);

  const tx = db.transaction(() => {
    insertUser.run(userId, 'Garden Explorer', country, language, now);
    insertSession.run(tokenHash, userId, expiresAt, now);
  });
  tx();

  return {
    token,
    user: {
      id: userId,
      name: 'Garden Explorer',
      email: null,
      country,
      preferred_language: language,
      is_anonymous: true,
      created_at: now,
    },
  };
}

export function getUserBySessionToken(token: string): UserProfile | null {
  const tokenHash = hashToken(token);
  const now = new Date().toISOString();
  const row = db
    .prepare(`
      SELECT u.id, u.name, u.email, u.country, u.preferred_language, u.auth_provider, u.created_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `)
    .get(tokenHash, now) as
    | {
        id: string;
        name: string;
        email: string | null;
        country: string;
        preferred_language: SupportedLanguage;
        auth_provider: string;
        created_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    country: row.country,
    preferred_language: row.preferred_language,
    is_anonymous: row.auth_provider === 'anonymous',
    created_at: row.created_at,
  };
}

export function updateUserProfile(
  userId: string,
  updates: { name?: string; country?: string; preferred_language?: SupportedLanguage }
): UserProfile | null {
  const current = db
    .prepare('SELECT id, name, email, country, preferred_language, auth_provider, created_at FROM users WHERE id = ?')
    .get(userId) as
    | {
        id: string;
        name: string;
        email: string | null;
        country: string;
        preferred_language: SupportedLanguage;
        auth_provider: string;
        created_at: string;
      }
    | undefined;
  if (!current) return null;

  const nextName = (updates.name?.trim() || current.name).slice(0, 80);
  const nextCountry = (updates.country?.trim() || current.country).slice(0, 80);
  const nextLang = updates.preferred_language || current.preferred_language;

  db.prepare('UPDATE users SET name = ?, country = ?, preferred_language = ? WHERE id = ?').run(
    nextName,
    nextCountry,
    nextLang,
    userId
  );

  return {
    id: current.id,
    name: nextName,
    email: current.email,
    country: nextCountry,
    preferred_language: nextLang,
    is_anonymous: current.auth_provider === 'anonymous',
    created_at: current.created_at,
  };
}

export function registerAccountWithPassword(params: {
  currentUserId?: string;
  email: string;
  password: string;
  name?: string;
}): { ok: true; token: string; user: UserProfile } | { ok: false; reason: 'EMAIL_EXISTS' } {
  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(normalizedEmail) as { id: string } | undefined;

  if (existing) {
    return { ok: false, reason: 'EMAIL_EXISTS' };
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(params.password);
  const cleanName = (params.name?.trim() || normalizedEmail.split('@')[0]).slice(0, 80);
  const sessionToken = `pid_${crypto.randomBytes(32).toString('hex')}`;
  const sessionHash = hashToken(sessionToken);
  const sessionExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  let targetUserId = '';

  const tx = db.transaction(() => {
    if (params.currentUserId) {
      const upgraded = db
        .prepare(`
          UPDATE users
          SET email = ?, name = ?, password_hash = ?, auth_provider = 'password'
          WHERE id = ? AND email IS NULL
        `)
        .run(normalizedEmail, cleanName, passwordHash, params.currentUserId);
      if (upgraded.changes > 0) {
        targetUserId = params.currentUserId;
      }
    }

    if (!targetUserId) {
      targetUserId = `usr_${crypto.randomUUID()}`;
      db.prepare(`
        INSERT INTO users (id, name, email, password_hash, country, preferred_language, auth_provider, created_at)
        VALUES (?, ?, ?, ?, 'Jamaica', 'en', 'password', ?)
      `).run(targetUserId, cleanName, normalizedEmail, passwordHash, now);
    }

    db.prepare(`
      INSERT INTO sessions (token_hash, user_id, is_anonymous, expires_at, created_at)
      VALUES (?, ?, 0, ?, ?)
    `).run(sessionHash, targetUserId, sessionExpires, now);
  });

  tx();

  const userRow = db
    .prepare('SELECT id, name, email, country, preferred_language, auth_provider, created_at FROM users WHERE id = ?')
    .get(targetUserId) as {
    id: string;
    name: string;
    email: string | null;
    country: string;
    preferred_language: SupportedLanguage;
    auth_provider: string;
    created_at: string;
  };

  return {
    ok: true,
    token: sessionToken,
    user: {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      country: userRow.country,
      preferred_language: userRow.preferred_language,
      is_anonymous: false,
      created_at: userRow.created_at,
    },
  };
}

export function loginWithEmailAndPassword(params: {
  email: string;
  password: string;
}): { token: string; user: UserProfile } | null {
  const normalizedEmail = params.email.trim().toLowerCase();
  const row = db
    .prepare(
      'SELECT id, name, email, password_hash, country, preferred_language, auth_provider, created_at FROM users WHERE email = ?'
    )
    .get(normalizedEmail) as
    | {
        id: string;
        name: string;
        email: string | null;
        password_hash: string | null;
        country: string;
        preferred_language: SupportedLanguage;
        auth_provider: string;
        created_at: string;
      }
    | undefined;

  if (!row || !row.password_hash) {
    return null;
  }

  if (!verifyPassword(params.password, row.password_hash)) {
    return null;
  }

  const now = new Date().toISOString();
  const sessionToken = `pid_${crypto.randomBytes(32).toString('hex')}`;
  const sessionHash = hashToken(sessionToken);
  const sessionExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, is_anonymous, expires_at, created_at)
    VALUES (?, ?, 0, ?, ?)
  `).run(sessionHash, row.id, sessionExpires, now);

  return {
    token: sessionToken,
    user: {
      id: row.id,
      name: row.name,
      email: row.email,
      country: row.country,
      preferred_language: row.preferred_language,
      is_anonymous: false,
      created_at: row.created_at,
    },
  };
}

export function registerUploadedImages(
  userId: string,
  files: Array<{ filename: string; mimeType: string }>
): void {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO uploaded_images (filename, user_id, mime_type, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const f of files) {
      stmt.run(f.filename, userId, f.mimeType, now);
    }
  });
  tx();
}

export function unregisterUploadedImages(userId: string, filenames: string[]): void {
  const stmt = db.prepare('DELETE FROM uploaded_images WHERE filename = ? AND user_id = ?');
  const tx = db.transaction(() => {
    for (const name of filenames) {
      stmt.run(name, userId);
    }
  });
  tx();
}

export function userOwnsUploadedImage(userId: string, filename: string): boolean {
  const owned = db
    .prepare('SELECT 1 AS ok FROM uploaded_images WHERE filename = ? AND user_id = ? LIMIT 1')
    .get(filename, userId) as { ok: number } | undefined;
  if (owned) return true;

  // Fallback check against submissions belonging exclusively to this user
  const subs = db
    .prepare('SELECT image_urls FROM submissions WHERE user_id = ?')
    .all(userId) as Array<{ image_urls: string }>;
  for (const row of subs) {
    try {
      const urls = JSON.parse(row.image_urls) as string[];
      if (urls.some((u) => path.basename(String(u)) === filename)) {
        return true;
      }
    } catch {
      // ignore malformed json
    }
  }
  return false;
}

export function deleteSessionToken(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function saveIdentificationRecord(params: {
  userId: string;
  submissionId: string;
  identificationId: string;
  diseaseId: string;
  imageUrls: string[];
  organs: PlantOrgan[];
  country: string;
  language: SupportedLanguage;
  sourceEngine: 'plantnet' | 'gemini_vision' | 'make_webhook';
  primaryMatch: IdentificationPayload['primary_match'];
  alternatives: PlantAlternativeMatch[];
  care: PlantCareSummary;
  disease: DiseaseAssessmentResult;
  disclaimer: string;
}): void {
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO submissions (id, user_id, image_urls, organs, country, language, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'completed', ?)
    `).run(
      params.submissionId,
      params.userId,
      JSON.stringify(params.imageUrls),
      JSON.stringify(params.organs),
      params.country,
      params.language,
      now
    );

    db.prepare(`
      INSERT INTO identifications (
        id, submission_id, user_id, top_species, scientific_name, scientific_authorship,
        common_names, local_names, local_names_source, family, genus,
        confidence, confidence_label, is_low_confidence, low_confidence_message,
        source_engine, alternatives_json, description, care_json, disclaimer, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.identificationId,
      params.submissionId,
      params.userId,
      params.primaryMatch.scientific_name,
      params.primaryMatch.scientific_name,
      params.primaryMatch.scientific_authorship,
      JSON.stringify(params.primaryMatch.common_names),
      JSON.stringify(params.primaryMatch.local_names),
      params.primaryMatch.local_names_source,
      params.primaryMatch.family,
      params.primaryMatch.genus,
      params.primaryMatch.confidence_percent,
      params.primaryMatch.confidence_label,
      params.primaryMatch.is_low_confidence ? 1 : 0,
      params.primaryMatch.low_confidence_message || '',
      params.sourceEngine,
      JSON.stringify(params.alternatives),
      params.primaryMatch.description,
      JSON.stringify(params.care),
      params.disclaimer,
      now
    );

    db.prepare(`
      INSERT INTO disease_assessments (
        id, identification_id, likely_issue, issue_category, confidence, severity,
        symptoms, causes, actions, prevention, needs_expert_review, image_sufficient, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.diseaseId,
      params.identificationId,
      params.disease.likely_issue,
      params.disease.issue_category,
      params.disease.confidence,
      params.disease.severity,
      JSON.stringify(params.disease.visible_symptoms),
      JSON.stringify(params.disease.possible_causes),
      JSON.stringify(params.disease.immediate_actions),
      JSON.stringify(params.disease.prevention),
      params.disease.needs_expert_review ? 1 : 0,
      params.disease.image_sufficient ? 1 : 0,
      now
    );
  });

  tx();
}

export function getIdentificationForUser(identificationId: string, userId: string): IdentificationPayload | null {
  const row = db
    .prepare(`
      SELECT
        i.*,
        s.image_urls, s.organs, s.country, s.language,
        d.id AS disease_id, d.likely_issue, d.issue_category, d.confidence AS disease_confidence,
        d.severity, d.symptoms, d.causes, d.actions, d.prevention, d.needs_expert_review, d.image_sufficient,
        sp.id AS saved_plant_id
      FROM identifications i
      JOIN submissions s ON s.id = i.submission_id AND s.user_id = i.user_id
      JOIN disease_assessments d ON d.identification_id = i.id
      LEFT JOIN saved_plants sp ON sp.identification_id = i.id AND sp.user_id = i.user_id
      WHERE i.id = ? AND i.user_id = ?
    `)
    .get(identificationId, userId) as Record<string, unknown> | undefined;

  if (!row) return null;

  return {
    submission_id: String(row.submission_id),
    identification_id: String(row.id),
    created_at: String(row.created_at),
    language: row.language as SupportedLanguage,
    country: String(row.country),
    image_urls: safeJsonParse<string[]>(row.image_urls, []),
    organs: safeJsonParse<PlantOrgan[]>(row.organs, []),
    source_engine: row.source_engine as IdentificationPayload['source_engine'],
    primary_match: {
      scientific_name: String(row.scientific_name),
      scientific_authorship: String(row.scientific_authorship || ''),
      common_names: safeJsonParse<string[]>(row.common_names, []),
      local_names: safeJsonParse<string[]>(row.local_names, []),
      local_names_source: String(row.local_names_source || ''),
      family: String(row.family || ''),
      genus: String(row.genus || ''),
      score: Number(row.confidence) / 100,
      confidence_percent: Number(row.confidence),
      confidence_label: row.confidence_label as ConfidenceLabel,
      is_low_confidence: Boolean(row.is_low_confidence),
      low_confidence_message: row.low_confidence_message ? String(row.low_confidence_message) : undefined,
      description: String(row.description || ''),
    },
    alternatives: safeJsonParse<PlantAlternativeMatch[]>(row.alternatives_json, []),
    care: safeJsonParse<PlantCareSummary>(row.care_json, {
      light: 'Not provided',
      water: 'Not provided',
      soil: 'Not provided',
      temperature: 'Not provided',
      toxicity: 'Not provided',
      is_toxic: false,
      toxicity_targets: [],
    }),
    disease: {
      id: String(row.disease_id),
      likely_issue: String(row.likely_issue),
      issue_category: row.issue_category as DiseaseAssessmentResult['issue_category'],
      confidence: Number(row.disease_confidence),
      severity: row.severity as DiseaseAssessmentResult['severity'],
      visible_symptoms: safeJsonParse<string[]>(row.symptoms, []),
      possible_causes: safeJsonParse<string[]>(row.causes, []),
      immediate_actions: safeJsonParse<string[]>(row.actions, []),
      prevention: safeJsonParse<string[]>(row.prevention, []),
      needs_expert_review: Boolean(row.needs_expert_review),
      image_sufficient: Boolean(row.image_sufficient),
    },
    disclaimer: String(row.disclaimer),
    saved_plant_id: row.saved_plant_id ? String(row.saved_plant_id) : null,
  };
}

export function getUserHistory(
  userId: string,
  page = 1,
  limit = 20
): { items: HistorySummaryItem[]; total: number; page: number; limit: number } {
  const offset = (page - 1) * limit;
  const totalRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM identifications WHERE user_id = ?')
    .get(userId) as { cnt: number };

  const rows = db
    .prepare(`
      SELECT
        i.id AS identification_id,
        i.submission_id,
        i.created_at,
        i.scientific_name,
        i.common_names,
        i.confidence,
        i.confidence_label,
        i.is_low_confidence,
        s.image_urls,
        s.country,
        s.language,
        d.likely_issue,
        d.severity,
        sp.id AS saved_plant_id
      FROM identifications i
      JOIN submissions s ON s.id = i.submission_id
      JOIN disease_assessments d ON d.identification_id = i.id
      LEFT JOIN saved_plants sp ON sp.identification_id = i.id AND sp.user_id = i.user_id
      WHERE i.user_id = ?
      ORDER BY i.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(userId, limit, offset) as Array<Record<string, unknown>>;

  const items: HistorySummaryItem[] = rows.map((r) => {
    const urls = safeJsonParse<string[]>(r.image_urls, []);
    return {
      identification_id: String(r.identification_id),
      submission_id: String(r.submission_id),
      created_at: String(r.created_at),
      thumbnail_url: urls[0] || '',
      scientific_name: String(r.scientific_name),
      common_names: safeJsonParse<string[]>(r.common_names, []),
      confidence_percent: Number(r.confidence),
      confidence_label: r.confidence_label as ConfidenceLabel,
      is_low_confidence: Boolean(r.is_low_confidence),
      likely_issue: String(r.likely_issue),
      severity: r.severity as HistorySummaryItem['severity'],
      country: String(r.country),
      language: r.language as SupportedLanguage,
      saved_plant_id: r.saved_plant_id ? String(r.saved_plant_id) : null,
    };
  });

  return { items, total: totalRow.cnt, page, limit };
}

export function savePlantForUser(params: {
  userId: string;
  identificationId: string;
  nickname: string;
  location: string;
  notes: string;
}): SavedPlantItem | null {
  const owns = db
    .prepare('SELECT id FROM identifications WHERE id = ? AND user_id = ?')
    .get(params.identificationId, params.userId) as { id: string } | undefined;
  if (!owns) return null;

  const existing = db
    .prepare('SELECT id FROM saved_plants WHERE user_id = ? AND identification_id = ?')
    .get(params.userId, params.identificationId) as { id: string } | undefined;

  const now = new Date().toISOString();
  const savedId = existing?.id || `plt_${crypto.randomUUID()}`;

  if (existing) {
    db.prepare(`
      UPDATE saved_plants SET nickname = ?, location = ?, notes = ?
      WHERE id = ? AND user_id = ?
    `).run(params.nickname.trim(), params.location.trim(), params.notes.trim(), savedId, params.userId);
  } else {
    db.prepare(`
      INSERT INTO saved_plants (id, user_id, identification_id, nickname, location, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      savedId,
      params.userId,
      params.identificationId,
      params.nickname.trim(),
      params.location.trim(),
      params.notes.trim(),
      now
    );
  }

  return getSavedPlantsForUser(params.userId).find((item) => item.id === savedId) || null;
}

export function getSavedPlantsForUser(userId: string): SavedPlantItem[] {
  const rows = db
    .prepare(`
      SELECT
        sp.id, sp.identification_id, sp.nickname, sp.location, sp.notes, sp.created_at,
        i.scientific_name, i.common_names, i.confidence, i.care_json,
        s.image_urls,
        d.likely_issue, d.severity
      FROM saved_plants sp
      JOIN identifications i ON i.id = sp.identification_id AND i.user_id = sp.user_id
      JOIN submissions s ON s.id = i.submission_id AND s.user_id = sp.user_id
      JOIN disease_assessments d ON d.identification_id = i.id
      WHERE sp.user_id = ?
      ORDER BY sp.created_at DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const urls = safeJsonParse<string[]>(r.image_urls, []);
    const care = safeJsonParse<Partial<PlantCareSummary>>(r.care_json, {});
    return {
      id: String(r.id),
      identification_id: String(r.identification_id),
      nickname: String(r.nickname || ''),
      location: String(r.location || ''),
      notes: String(r.notes || ''),
      created_at: String(r.created_at),
      scientific_name: String(r.scientific_name),
      common_names: safeJsonParse<string[]>(r.common_names, []),
      thumbnail_url: urls[0] || '',
      confidence_percent: Number(r.confidence),
      is_toxic: Boolean(care.is_toxic),
      likely_issue: String(r.likely_issue),
      severity: r.severity as SavedPlantItem['severity'],
    };
  });
}

export function deleteSavedPlantForUser(savedId: string, userId: string): boolean {
  const result = db
    .prepare('DELETE FROM saved_plants WHERE id = ? AND user_id = ?')
    .run(savedId, userId);
  return result.changes > 0;
}

export function cleanupExpiredSessionsAndOrphanedUploads(uploadsDir: string): {
  expiredSessionsRemoved: number;
  orphanedFilesRemoved: number;
} {
  const now = new Date().toISOString();
  const sessionRes = db
    .prepare('DELETE FROM sessions WHERE expires_at <= ?')
    .run(now);
  db.prepare('DELETE FROM magic_links WHERE expires_at <= ?').run(now);

  let orphanedFilesRemoved = 0;
  if (fs.existsSync(uploadsDir)) {
    const referencedUrls = new Set<string>();
    const rows = db.prepare('SELECT image_urls FROM submissions').all() as Array<{ image_urls: string }>;
    for (const row of rows) {
      try {
        const urls = JSON.parse(row.image_urls) as string[];
        for (const u of urls) {
          referencedUrls.add(path.basename(u));
        }
      } catch {
        // ignore malformed row
      }
    }

    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const deleteUploadedMeta = db.prepare('DELETE FROM uploaded_images WHERE filename = ?');
    for (const entry of fs.readdirSync(uploadsDir)) {
      const fullPath = path.join(uploadsDir, entry);
      if (!referencedUrls.has(entry)) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile() && stat.mtimeMs < cutoffMs) {
            fs.unlinkSync(fullPath);
            deleteUploadedMeta.run(entry);
            orphanedFilesRemoved++;
          }
        } catch {
          // ignore race
        }
      }
    }
  }

  return {
    expiredSessionsRemoved: sessionRes.changes,
    orphanedFilesRemoved,
  };
}
