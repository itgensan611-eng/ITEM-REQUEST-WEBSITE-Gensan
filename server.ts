import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import express, { type NextFunction, type Request, type Response } from 'express';
import nodemailer from 'nodemailer';

const PORT = Number(process.env.PORT) || 3000;
const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS it_admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    role TEXT NOT NULL DEFAULT 'IT Admin',
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );`;

function cleanStaleSqliteSidecars(dbPath: string) {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      try {
        fs.unlinkSync(sidecar);
      } catch {
        // Ignore if cannot unlink sidecar
      }
    }
  }
}

function openAndVerifyWritableDb(dbPath: string): Database.Database {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
  if (fs.existsSync(dbPath)) {
    fs.accessSync(dbPath, fs.constants.R_OK | fs.constants.W_OK);
  }
  cleanStaleSqliteSidecars(dbPath);
  const instance = new Database(dbPath);
  instance.pragma('journal_mode = DELETE');
  instance.pragma('foreign_keys = ON');
  instance.pragma('user_version = 1');
  instance.exec(SCHEMA_SQL);
  return instance;
}

function shouldSeedDbFromLocal(targetDbPath: string, localDbPath: string): boolean {
  if (!fs.existsSync(localDbPath)) return false;
  if (!fs.existsSync(targetDbPath)) return true;
  try {
    const probe = new Database(targetDbPath, { readonly: true });
    const row = probe
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='it_admins'")
      .get();
    let empty = !row;
    if (!empty) {
      const countRow = probe
        .prepare('SELECT COUNT(*) as total FROM it_admins')
        .get() as { total: number };
      empty = countRow.total === 0;
    }
    probe.close();
    return empty;
  } catch {
    return true;
  }
}

function initDatabase(): { db: Database.Database; dbFileLabel: string } {
  const localDir = path.resolve(process.cwd(), 'data');
  const localDbPath = path.resolve(localDir, 'it_requests.db');
  const customDataDir = (process.env.DATA_DIR || '').trim();

  if (customDataDir) {
    try {
      const customDir = path.resolve(customDataDir);
      const customDbPath = path.resolve(customDir, 'it_requests.db');
      fs.mkdirSync(customDir, { recursive: true });
      cleanStaleSqliteSidecars(customDbPath);
      if (shouldSeedDbFromLocal(customDbPath, localDbPath)) {
        fs.copyFileSync(localDbPath, customDbPath);
        cleanStaleSqliteSidecars(customDbPath);
      }
      const customDb = openAndVerifyWritableDb(customDbPath);
      return { db: customDb, dbFileLabel: customDbPath };
    } catch (err) {
      console.warn(
        'Configured DATA_DIR is not writable, falling back:',
        err instanceof Error ? err.message : err
      );
    }
  }

  const tmpDir = path.join(os.tmpdir(), 'sixeleven-it-data');
  const tmpDbPath = path.join(tmpDir, 'it_requests.db');

  try {
    const localDb = openAndVerifyWritableDb(localDbPath);
    return { db: localDb, dbFileLabel: 'data/it_requests.db' };
  } catch (err) {
    console.warn(
      'Primary data directory is not writable, using tmp storage:',
      err instanceof Error ? err.message : err
    );
    fs.mkdirSync(tmpDir, { recursive: true });
    cleanStaleSqliteSidecars(tmpDbPath);

    if (shouldSeedDbFromLocal(tmpDbPath, localDbPath)) {
      fs.copyFileSync(localDbPath, tmpDbPath);
      cleanStaleSqliteSidecars(tmpDbPath);
    }

    const tmpDb = openAndVerifyWritableDb(tmpDbPath);
    return { db: tmpDb, dbFileLabel: tmpDbPath };
  }
}

const { db, dbFileLabel } = initDatabase();

db.exec(`

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (admin_id) REFERENCES it_admins(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS item_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_code TEXT UNIQUE NOT NULL,
    stage TEXT NOT NULL DEFAULT 'inbox',
    department TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    employee_email TEXT NOT NULL,
    item_request TEXT NOT NULL,
    item_request_other TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    request_details TEXT NOT NULL,
    date_needed TEXT NOT NULL,
    checked_by_it TEXT NOT NULL DEFAULT '',
    urgency_level TEXT NOT NULL DEFAULT '',
    inbox_note TEXT NOT NULL DEFAULT '',
    it_directed TEXT NOT NULL DEFAULT '',
    inbox_processed_at TEXT NOT NULL DEFAULT '',
    inventory_available TEXT NOT NULL DEFAULT '',
    date_item_available TEXT NOT NULL DEFAULT '',
    item_delivered_to TEXT NOT NULL DEFAULT '',
    inventory_comments TEXT NOT NULL DEFAULT '',
    inventory_checked_at TEXT NOT NULL DEFAULT '',
    pending_date_available TEXT NOT NULL DEFAULT '',
    pending_notes TEXT NOT NULL DEFAULT '',
    it_appointed TEXT NOT NULL DEFAULT '',
    delivery_date TEXT NOT NULL DEFAULT '',
    checklist_contacted INTEGER NOT NULL DEFAULT 0,
    checklist_removed_inventory INTEGER NOT NULL DEFAULT 0,
    checklist_delivered INTEGER NOT NULL DEFAULT 0,
    checklist_setup_transferred INTEGER NOT NULL DEFAULT 0,
    deployment_comments TEXT NOT NULL DEFAULT '',
    date_task_done TEXT NOT NULL DEFAULT '',
    task_done_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id INTEGER NOT NULL,
    trigger_stage TEXT NOT NULL,
    recipients TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    delivery_method TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT NOT NULL DEFAULT '',
    sent_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (request_id) REFERENCES item_requests(id) ON DELETE CASCADE
  );
`);

const ALLOWED_ITEMS = new Set([
  'System unit',
  'Monitor',
  'Mouse',
  'Keyboard',
  'VGA cable',
  'LAN cable',
  'HDMI adapter',
  'Others',
]);

const ALLOWED_STAGES = new Set([
  'inbox',
  'inventory_check',
  'pending',
  'deployment',
  'done',
]);

const ALLOWED_URGENCY = new Set(['', 'Low', 'Medium', 'High', 'Urgent']);
const ALLOWED_ROLES = new Set(['Super Admin', 'IT Admin', 'IT Support']);
const MANDATORY_RECIPIENTS = [
  '611networkitgensan@googlegroups.com',
  'kcarriedo@sixelevencenter.com',
  'itgensan@sixeleven.com',
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AdminRow {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: string;
  password_hash: string;
  is_active: number;
  created_at: string;
}

interface RequestRow {
  id: number;
  ticket_code: string;
  stage: string;
  department: string;
  employee_name: string;
  employee_email: string;
  item_request: string;
  item_request_other: string;
  quantity: number;
  request_details: string;
  date_needed: string;
  checked_by_it: string;
  urgency_level: string;
  inbox_note: string;
  it_directed: string;
  inbox_processed_at: string;
  inventory_available: string;
  date_item_available: string;
  item_delivered_to: string;
  inventory_comments: string;
  inventory_checked_at: string;
  pending_date_available: string;
  pending_notes: string;
  it_appointed: string;
  delivery_date: string;
  checklist_contacted: number;
  checklist_removed_inventory: number;
  checklist_delivered: number;
  checklist_setup_transferred: number;
  deployment_comments: string;
  date_task_done: string;
  task_done_by: string;
  created_at: string;
  updated_at: string;
}

interface EmailLogRow {
  id: number;
  request_id: number;
  ticket_code?: string;
  trigger_stage: string;
  recipients: string;
  subject: string;
  body: string;
  delivery_method: string;
  status: string;
  error_message: string;
  sent_by: string;
  created_at: string;
}

interface AuthenticatedRequest extends Request {
  admin?: {
    id: number;
    username: string;
    fullName: string;
    email: string;
    role: string;
    isActive: boolean;
    createdAt: string;
  };
  sessionTokenHash?: string;
}

function cleanStr(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createSession(adminId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, admin_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, adminId, expires.toISOString(), now.toISOString());
  return rawToken;
}

function serializeAdmin(row: AdminRow) {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

function serializeRequest(row: RequestRow) {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    stage: row.stage,
    department: row.department,
    employeeName: row.employee_name,
    employeeEmail: row.employee_email,
    itemRequest: row.item_request,
    itemRequestOther: row.item_request_other,
    quantity: row.quantity,
    requestDetails: row.request_details,
    dateNeeded: row.date_needed,
    checkedByIt: row.checked_by_it,
    urgencyLevel: row.urgency_level,
    inboxNote: row.inbox_note,
    itDirected: row.it_directed,
    inboxProcessedAt: row.inbox_processed_at,
    inventoryAvailable: row.inventory_available,
    dateItemAvailable: row.date_item_available,
    itemDeliveredTo: row.item_delivered_to,
    inventoryComments: row.inventory_comments,
    inventoryCheckedAt: row.inventory_checked_at,
    pendingDateAvailable: row.pending_date_available,
    pendingNotes: row.pending_notes,
    itAppointed: row.it_appointed,
    deliveryDate: row.delivery_date,
    checklistContacted: Boolean(row.checklist_contacted),
    checklistRemovedInventory: Boolean(row.checklist_removed_inventory),
    checklistDelivered: Boolean(row.checklist_delivered),
    checklistSetupTransferred: Boolean(row.checklist_setup_transferred),
    deploymentComments: row.deployment_comments,
    dateTaskDone: row.date_task_done,
    taskDoneBy: row.task_done_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeEmailLog(row: EmailLogRow) {
  return {
    id: row.id,
    requestId: row.request_id,
    ticketCode: row.ticket_code || '',
    triggerStage: row.trigger_stage,
    recipients: row.recipients,
    subject: row.subject,
    body: row.body,
    deliveryMethod: row.delivery_method,
    status: row.status,
    errorMessage: row.error_message,
    sentBy: row.sent_by,
    createdAt: row.created_at,
  };
}

function formatReadableDate(dateStr: string): string {
  if (!dateStr) return 'Not specified';
  const parsed = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const year = parsed.getFullYear();
  return `${month}/${day}/${year}`;
}

function formatReadableDateTime(dateTimeStr: string): string {
  if (!dateTimeStr) return 'Not specified';
  const parsed = new Date(dateTimeStr);
  if (Number.isNaN(parsed.getTime())) return dateTimeStr;
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const year = parsed.getFullYear();
  const time = parsed.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${month}/${day}/${year}, ${time}`;
}

function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  );
}

function buildMimeRaw(to: string[], subject: string, body: string): string {
  const safeSubject = subject.replace(/[\r\n]+/g, ' ').trim();
  const safeTo = to.map((e) => e.replace(/[\r\n]+/g, '').trim()).join(', ');
  const mime = [
    `To: ${safeTo}`,
    `Subject: =?UTF-8?B?${Buffer.from(safeSubject, 'utf-8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(body, 'utf-8').toString('base64'),
  ].join('\r\n');

  return Buffer.from(mime, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function dispatchEmail(params: {
  requestId: number;
  triggerStage: 'inventory_check' | 'done';
  recipients: string[];
  subject: string;
  body: string;
  sentBy: string;
  gmailAccessToken?: string;
}): Promise<{ log: ReturnType<typeof serializeEmailLog>; gmailAuthExpired: boolean }> {
  const now = new Date().toISOString();
  const validRecipients = params.recipients.filter((r) => EMAIL_REGEX.test(r));
  const recipientsCsv = validRecipients.join(', ');

  let deliveryMethod: 'gmail' | 'smtp' | 'logged' = 'logged';
  let status: 'sent' | 'logged' | 'failed' = 'logged';
  let errorMessage = '';
  let gmailAuthExpired = false;

  if (params.gmailAccessToken) {
    deliveryMethod = 'gmail';
    try {
      const raw = buildMimeRaw(validRecipients, params.subject, params.body);
      const res = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.gmailAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw }),
        }
      );

      if (res.ok) {
        status = 'sent';
      } else {
        const errBody = await res.text();
        status = 'failed';
        if (res.status === 401 || res.status === 403) {
          gmailAuthExpired = true;
          errorMessage = 'Gmail authorization expired or missing permission. Please reconnect Gmail.';
        } else {
          errorMessage = `Gmail API error (${res.status}): ${errBody.slice(0, 220)}`;
        }
      }
    } catch (err) {
      status = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Failed to reach Gmail API';
    }
  } else if (isSmtpConfigured()) {
    deliveryMethod = 'smtp';
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: recipientsCsv,
        subject: params.subject,
        text: params.body,
      });
      status = 'sent';
    } catch (err) {
      status = 'failed';
      errorMessage = err instanceof Error ? err.message : 'SMTP delivery failed';
    }
  } else {
    deliveryMethod = 'logged';
    status = 'logged';
    errorMessage = 'Connect Gmail in the header to send emails directly.';
  }

  const insert = db
    .prepare(
      `INSERT INTO email_logs (request_id, trigger_stage, recipients, subject, body, delivery_method, status, error_message, sent_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.requestId,
      params.triggerStage,
      recipientsCsv,
      params.subject,
      params.body,
      deliveryMethod,
      status,
      errorMessage,
      params.sentBy,
      now
    );

  const row = db
    .prepare(
      `SELECT e.*, r.ticket_code FROM email_logs e
       LEFT JOIN item_requests r ON r.id = e.request_id
       WHERE e.id = ?`
    )
    .get(insert.lastInsertRowid) as EmailLogRow;

  return { log: serializeEmailLog(row), gmailAuthExpired };
}

const SESSION_COOKIE_NAME = 'gensan_it_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || forwardedProto === 'https';
}

function formatSessionCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setSessionCookie(req: Request, res: Response, rawToken: string) {
  res.setHeader('Set-Cookie', formatSessionCookie(req, rawToken, SESSION_MAX_AGE_SECONDS));
}

function clearSessionCookie(req: Request, res: Response) {
  res.setHeader('Set-Cookie', formatSessionCookie(req, '', 0));
}

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      const rawVal = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

function verifyCookieMutationOrigin(req: Request): boolean {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const hostHeader = String(req.headers.host || '').trim().toLowerCase();
  const expectedHost = forwardedHost || hostHeader;

  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (!expectedHost || originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }

  const hasCustomHeader =
    String(req.headers['x-requested-with'] || '').toLowerCase() === 'xmlhttprequest';
  return hasCustomHeader || Boolean(originHeader);
}

function getAdminFromRequest(req: Request): {
  admin: AuthenticatedRequest['admin'];
  tokenHash: string;
  authViaCookie: boolean;
} | null {
  const authHeader = req.headers.authorization;
  let rawToken = '';
  let authViaCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  }
  if (!rawToken) {
    const cookieVal = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
    if (cookieVal) {
      rawToken = cookieVal.trim();
      authViaCookie = true;
    }
  }

  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();

  const sessionRow = db
    .prepare(
      `SELECT a.* FROM sessions s
       JOIN it_admins a ON a.id = s.admin_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND a.is_active = 1`
    )
    .get(tokenHash, nowIso) as AdminRow | undefined;

  if (!sessionRow) return null;
  return { admin: serializeAdmin(sessionRow), tokenHash, authViaCookie };
}

function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const result = getAdminFromRequest(req);
  if (!result) {
    res.status(401).json({ error: 'IT Admin authentication required' });
    return;
  }

  if (
    result.authViaCookie &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !verifyCookieMutationOrigin(req)
  ) {
    res.status(403).json({ error: 'Cross-origin request rejected' });
    return;
  }

  req.admin = result.admin;
  req.sessionTokenHash = result.tokenHash;
  next();
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, smtpConfigured: isSmtpConfigured() });
});

// Auth Status
app.get('/api/auth/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const countRow = db
    .prepare('SELECT COUNT(*) as total FROM it_admins')
    .get() as { total: number };
  const resolved = getAdminFromRequest(req);
  res.json({
    hasAdmins: countRow.total > 0,
    authenticated: Boolean(resolved),
    admin: resolved ? resolved.admin : null,
    smtpConfigured: isSmtpConfigured(),
  });
});

const BOOTSTRAPPED_FIREBASE_ADMIN_EMAIL = 'itgensan611@gmail.com';
let cachedFirebaseProjectId: string | null = null;
let cachedCerts: Record<string, string> = {};
let cachedCertsExpiresAt = 0;

function getFirebaseProjectId(): string {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
      };
      if (parsed.projectId) {
        cachedFirebaseProjectId = parsed.projectId;
        return cachedFirebaseProjectId;
      }
    }
  } catch {
    // Fall back to env if config cannot be read
  }
  return process.env.GOOGLE_CLOUD_PROJECT || '';
}

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < cachedCertsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Unable to fetch Google auth certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = certs;
  cachedCertsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<
    string,
    unknown
  >;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
} | null> {
  const projectId = getFirebaseProjectId();
  if (!projectId) return null;

  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson(headerB64);
    payload = decodeBase64UrlJson(payloadB64);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigNormalized = sigB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigBuf = Buffer.from(
    sigNormalized + '='.repeat((4 - (sigNormalized.length % 4)) % 4),
    'base64'
  );
  if (!verifier.verify(certPem, sigBuf)) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null;

  const email = typeof payload.email === 'string' ? payload.email.toLowerCase().trim() : '';
  const emailVerified = payload.email_verified === true;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!email || !emailVerified) return null;

  return {
    uid: payload.sub,
    email,
    emailVerified,
    name,
  };
}

// IT Admin Google Sign-In (verifies Firebase ID token via Google public certs)
app.post('/api/auth/firebase-login', async (req, res) => {
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
  if (!idToken) {
    res.status(400).json({ error: 'Google ID token is required.' });
    return;
  }

  let verified: Awaited<ReturnType<typeof verifyFirebaseIdToken>> = null;
  try {
    verified = await verifyFirebaseIdToken(idToken);
  } catch {
    res.status(503).json({ error: 'Unable to verify Google credentials right now.' });
    return;
  }

  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired Google sign-in token.' });
    return;
  }

  let row = db
    .prepare('SELECT * FROM it_admins WHERE LOWER(email) = ?')
    .get(verified.email) as AdminRow | undefined;

  if (!row && verified.email === BOOTSTRAPPED_FIREBASE_ADMIN_EMAIL) {
    const now = new Date().toISOString();
    const baseUsername = 'itgensan611';
    const usernameExists = db
      .prepare('SELECT id FROM it_admins WHERE LOWER(username) = ?')
      .get(baseUsername);
    const username = usernameExists
      ? `${baseUsername}_${crypto.randomBytes(2).toString('hex')}`
      : baseUsername;
    const randomUnusablePass = crypto.randomBytes(32).toString('hex');
    const insert = db
      .prepare(
        `INSERT INTO it_admins (username, full_name, email, role, password_hash, is_active, created_at)
         VALUES (?, ?, ?, 'Super Admin', ?, 1, ?)`
      )
      .run(
        username,
        verified.name || 'Gensan IT Admin',
        verified.email,
        hashPassword(randomUnusablePass),
        now
      );
    row = db
      .prepare('SELECT * FROM it_admins WHERE id = ?')
      .get(insert.lastInsertRowid) as AdminRow;
  }

  if (!row) {
    res.status(403).json({
      error: `Google account (${verified.email}) is not registered as an authorized IT Admin.`,
    });
    return;
  }

  if (!row.is_active) {
    res.status(403).json({
      error: 'This IT Admin account is suspended. Contact a Super Admin.',
    });
    return;
  }

  const token = createSession(row.id);
  setSessionCookie(req, res, token);
  res.json({
    token,
    admin: serializeAdmin(row),
  });
});

// IT Admin Login (restricted to existing accounts in it_admins)
app.post('/api/auth/login', (req, res) => {
  const identifier = cleanStr(req.body?.identifier, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!identifier || !password) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM it_admins WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(identifier, identifier) as AdminRow | undefined;

  if (!row) {
    res.status(401).json({ error: 'Invalid IT Admin credentials.' });
    return;
  }
  if (!row.is_active) {
    res.status(403).json({
      error: 'This IT Admin account is suspended. Contact a Super Admin.',
    });
    return;
  }

  let valid = verifyPassword(password, row.password_hash);
  const envPasscode = process.env.IT_ADMIN_PASSCODE;
  if (!valid && envPasscode && envPasscode.length > 0) {
    const a = Buffer.from(password, 'utf8');
    const b = Buffer.from(envPasscode, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      valid = true;
    }
  }

  if (!valid) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  const token = createSession(row.id);
  setSessionCookie(req, res, token);
  res.json({
    token,
    admin: serializeAdmin(row),
  });
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
  const resolved = getAdminFromRequest(req);
  if (resolved?.authViaCookie && !verifyCookieMutationOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected' });
    return;
  }
  if (resolved?.tokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(resolved.tokenHash);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// PUBLIC Employee Online IT Item Request submission
app.post('/api/requests', (req, res) => {
  const department = cleanStr(req.body?.department, 120);
  const employeeName = cleanStr(req.body?.employeeName, 120);
  const employeeEmail = cleanStr(req.body?.employeeEmail, 160).toLowerCase();
  const itemRequest = cleanStr(req.body?.itemRequest, 80);
  const itemRequestOther = cleanStr(req.body?.itemRequestOther, 120);
  const quantityRaw = Number(req.body?.quantity);
  const requestDetails = cleanStr(req.body?.requestDetails, 2000);
  const dateNeeded = cleanStr(req.body?.dateNeeded, 30);
  const checkedByIt = cleanStr(req.body?.checkedByIt, 120);

  if (department.length < 2) {
    res.status(400).json({ error: 'Department / Campaign is required.' });
    return;
  }
  if (employeeName.length < 2) {
    res.status(400).json({ error: 'Name of requesting employee is required.' });
    return;
  }
  if (!EMAIL_REGEX.test(employeeEmail)) {
    res.status(400).json({ error: 'A valid employee email address is required.' });
    return;
  }
  if (!ALLOWED_ITEMS.has(itemRequest)) {
    res.status(400).json({ error: 'Please select a valid Item Request.' });
    return;
  }
  if (itemRequest === 'Others' && itemRequestOther.length < 2) {
    res.status(400).json({ error: 'Please specify the item in the Others field.' });
    return;
  }
  if (!Number.isInteger(quantityRaw) || quantityRaw < 1 || quantityRaw > 500) {
    res.status(400).json({ error: 'Quantity must be a whole number between 1 and 500.' });
    return;
  }
  if (requestDetails.length < 3) {
    res.status(400).json({ error: 'Please provide details of the request.' });
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateNeeded)) {
    res.status(400).json({ error: 'Please provide a valid Date needed.' });
    return;
  }

  const now = new Date().toISOString();
  const year = new Date().getFullYear();

  const tx = db.transaction(() => {
    const nowDate = new Date();
    const yearPrefix = `ITR-${year}-`;
    const mm = String(nowDate.getMonth() + 1).padStart(2, '0');
    const dd = String(nowDate.getDate()).padStart(2, '0');
    const existingCodes = db
      .prepare('SELECT ticket_code FROM item_requests WHERE ticket_code LIKE ?')
      .all(`${yearPrefix}%`) as { ticket_code: string }[];

    const usedCodes = new Set<string>(existingCodes.map((r) => r.ticket_code));
    let ticketCode = `${yearPrefix}${mm}${dd}${String(crypto.randomInt(100, 1000))}`;
    while (usedCodes.has(ticketCode)) {
      ticketCode = `${yearPrefix}${mm}${dd}${String(crypto.randomInt(1000, 10000))}`;
    }

    const insert = db
      .prepare(
        `INSERT INTO item_requests (
          ticket_code, stage, department, employee_name, employee_email,
          item_request, item_request_other, quantity, request_details,
          date_needed, checked_by_it, created_at, updated_at
        ) VALUES (?, 'inbox', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ticketCode,
        department,
        employeeName,
        employeeEmail,
        itemRequest,
        itemRequest === 'Others' ? itemRequestOther : '',
        quantityRaw,
        requestDetails,
        dateNeeded,
        checkedByIt,
        now,
        now
      );

    return db
      .prepare('SELECT * FROM item_requests WHERE id = ?')
      .get(insert.lastInsertRowid) as RequestRow;
  });

  const created = tx();
  res.status(201).json({ request: serializeRequest(created) });
});

// PROTECTED: List all requests + active IT team members
app.get('/api/requests', requireAdmin, (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM item_requests ORDER BY id DESC')
    .all() as RequestRow[];
  const teamRows = db
    .prepare(
      'SELECT id, full_name, username, role FROM it_admins WHERE is_active = 1 ORDER BY full_name ASC'
    )
    .all() as { id: number; full_name: string; username: string; role: string }[];

  res.json({
    requests: rows.map(serializeRequest),
    itTeam: teamRows.map((t) => ({
      id: t.id,
      fullName: t.full_name,
      username: t.username,
      role: t.role,
    })),
  });
});

// PROTECTED: Restore requests backed up in Cloud Firestore when local SQLite resets
app.post('/api/requests/restore', requireAdmin, (req, res) => {
  const incomingList = Array.isArray(req.body?.requests) ? req.body.requests : [];
  if (incomingList.length === 0) {
    res.json({ restored: 0 });
    return;
  }

  const now = new Date().toISOString();
  let restored = 0;

  const tx = db.transaction((items: Record<string, unknown>[]) => {
    const findExisting = db.prepare(
      'SELECT id FROM item_requests WHERE ticket_code = ?'
    );
    const insertStmt = db.prepare(
      `INSERT INTO item_requests (
        ticket_code, stage, department, employee_name, employee_email,
        item_request, item_request_other, quantity, request_details, date_needed,
        checked_by_it, urgency_level, inbox_note, it_directed,
        inventory_available, date_item_available, item_delivered_to, inventory_comments,
        pending_date_available, pending_notes, it_appointed, delivery_date,
        checklist_contacted, checklist_removed_inventory, checklist_delivered, checklist_setup_transferred,
        deployment_comments, date_task_done, task_done_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of items.slice(0, 500)) {
      const ticketCode = cleanStr(item?.ticketCode, 40);
      if (!/^ITR-\d{4}-\d{4,8}$/.test(ticketCode)) continue;
      if (findExisting.get(ticketCode)) continue;

      const stage = cleanStr(item?.stage, 30);
      const safeStage = ALLOWED_STAGES.has(stage) ? stage : 'inbox';
      const department = cleanStr(item?.department, 120) || 'General';
      const employeeName = cleanStr(item?.employeeName, 120) || 'Employee';
      const employeeEmail = cleanStr(item?.employeeEmail, 160).toLowerCase();
      if (!EMAIL_REGEX.test(employeeEmail)) continue;

      const itemRequestRaw = cleanStr(item?.itemRequest, 80);
      const itemRequest = ALLOWED_ITEMS.has(itemRequestRaw) ? itemRequestRaw : 'Others';
      const itemRequestOther = cleanStr(item?.itemRequestOther, 120);
      const qtyRaw = Number(item?.quantity);
      const quantity =
        Number.isInteger(qtyRaw) && qtyRaw >= 1 && qtyRaw <= 500 ? qtyRaw : 1;
      const requestDetails = cleanStr(item?.requestDetails, 2000) || 'Restored request';
      const dateNeededRaw = cleanStr(item?.dateNeeded, 30);
      const dateNeeded = /^\d{4}-\d{2}-\d{2}$/.test(dateNeededRaw)
        ? dateNeededRaw
        : now.slice(0, 10);

      const urgencyRaw = cleanStr(item?.urgencyLevel, 20);
      const urgencyLevel = ALLOWED_URGENCY.has(urgencyRaw) ? urgencyRaw : '';
      const invAvailRaw = cleanStr(item?.inventoryAvailable, 10);
      const inventoryAvailable = ['Yes', 'No'].includes(invAvailRaw) ? invAvailRaw : '';

      insertStmt.run(
        ticketCode,
        safeStage,
        department,
        employeeName,
        employeeEmail,
        itemRequest,
        itemRequest === 'Others' ? itemRequestOther : '',
        quantity,
        requestDetails,
        dateNeeded,
        cleanStr(item?.checkedByIt, 120),
        urgencyLevel,
        cleanStr(item?.inboxNote, 1500),
        cleanStr(item?.itDirected, 120),
        inventoryAvailable,
        cleanStr(item?.dateItemAvailable, 40),
        cleanStr(item?.itemDeliveredTo, 160),
        cleanStr(item?.inventoryComments, 1500),
        cleanStr(item?.pendingDateAvailable, 40),
        cleanStr(item?.pendingNotes, 1500),
        cleanStr(item?.itAppointed, 120),
        cleanStr(item?.deliveryDate, 40),
        item?.checklistContacted ? 1 : 0,
        item?.checklistRemovedInventory ? 1 : 0,
        item?.checklistDelivered ? 1 : 0,
        item?.checklistSetupTransferred ? 1 : 0,
        cleanStr(item?.deploymentComments, 1500),
        cleanStr(item?.dateTaskDone, 40),
        cleanStr(item?.taskDoneBy, 120),
        now,
        now
      );
      restored += 1;
    }
  });

  tx(incomingList);
  res.json({ restored });
});

// PROTECTED: Save form fields on a card without moving stage
app.patch('/api/requests/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid request ID' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM item_requests WHERE id = ?')
    .get(id) as RequestRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Item request not found' });
    return;
  }

  const urgencyLevel =
    req.body?.urgencyLevel !== undefined
      ? cleanStr(req.body.urgencyLevel, 20)
      : existing.urgency_level;
  if (!ALLOWED_URGENCY.has(urgencyLevel)) {
    res.status(400).json({ error: 'Invalid urgency level' });
    return;
  }

  const inventoryAvailable =
    req.body?.inventoryAvailable !== undefined
      ? cleanStr(req.body.inventoryAvailable, 10)
      : existing.inventory_available;
  if (!['', 'Yes', 'No'].includes(inventoryAvailable)) {
    res.status(400).json({ error: 'Invalid inventory availability option' });
    return;
  }

  const now = new Date().toISOString();

  db.prepare(
    `UPDATE item_requests SET
      urgency_level = ?,
      inbox_note = ?,
      it_directed = ?,
      inventory_available = ?,
      date_item_available = ?,
      item_delivered_to = ?,
      inventory_comments = ?,
      pending_date_available = ?,
      pending_notes = ?,
      it_appointed = ?,
      delivery_date = ?,
      checklist_contacted = ?,
      checklist_removed_inventory = ?,
      checklist_delivered = ?,
      checklist_setup_transferred = ?,
      deployment_comments = ?,
      date_task_done = ?,
      task_done_by = ?,
      updated_at = ?
    WHERE id = ?`
  ).run(
    urgencyLevel,
    req.body?.inboxNote !== undefined
      ? cleanStr(req.body.inboxNote, 1500)
      : existing.inbox_note,
    req.body?.itDirected !== undefined
      ? cleanStr(req.body.itDirected, 120)
      : existing.it_directed,
    inventoryAvailable,
    req.body?.dateItemAvailable !== undefined
      ? cleanStr(req.body.dateItemAvailable, 40)
      : existing.date_item_available,
    req.body?.itemDeliveredTo !== undefined
      ? cleanStr(req.body.itemDeliveredTo, 120)
      : existing.item_delivered_to,
    req.body?.inventoryComments !== undefined
      ? cleanStr(req.body.inventoryComments, 1500)
      : existing.inventory_comments,
    req.body?.pendingDateAvailable !== undefined
      ? cleanStr(req.body.pendingDateAvailable, 40)
      : existing.pending_date_available,
    req.body?.pendingNotes !== undefined
      ? cleanStr(req.body.pendingNotes, 1500)
      : existing.pending_notes,
    req.body?.itAppointed !== undefined
      ? cleanStr(req.body.itAppointed, 120)
      : existing.it_appointed,
    req.body?.deliveryDate !== undefined
      ? cleanStr(req.body.deliveryDate, 40)
      : existing.delivery_date,
    req.body?.checklistContacted !== undefined
      ? req.body.checklistContacted
        ? 1
        : 0
      : existing.checklist_contacted,
    req.body?.checklistRemovedInventory !== undefined
      ? req.body.checklistRemovedInventory
        ? 1
        : 0
      : existing.checklist_removed_inventory,
    req.body?.checklistDelivered !== undefined
      ? req.body.checklistDelivered
        ? 1
        : 0
      : existing.checklist_delivered,
    req.body?.checklistSetupTransferred !== undefined
      ? req.body.checklistSetupTransferred
        ? 1
        : 0
      : existing.checklist_setup_transferred,
    req.body?.deploymentComments !== undefined
      ? cleanStr(req.body.deploymentComments, 1500)
      : existing.deployment_comments,
    req.body?.dateTaskDone !== undefined
      ? cleanStr(req.body.dateTaskDone, 40)
      : existing.date_task_done,
    req.body?.taskDoneBy !== undefined
      ? cleanStr(req.body.taskDoneBy, 120)
      : existing.task_done_by,
    now,
    id
  );

  const updated = db
    .prepare('SELECT * FROM item_requests WHERE id = ?')
    .get(id) as RequestRow;
  res.json({ request: serializeRequest(updated) });
});

// PROTECTED: Transition card between stages + trigger automated emails
app.post(
  '/api/requests/:id/transition',
  requireAdmin,
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid request ID' });
      return;
    }

    const existing = db
      .prepare('SELECT * FROM item_requests WHERE id = ?')
      .get(id) as RequestRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Item request not found' });
      return;
    }

    const targetStage = cleanStr(req.body?.targetStage, 30);
    if (!ALLOWED_STAGES.has(targetStage)) {
      res.status(400).json({ error: 'Invalid target Kanban stage' });
      return;
    }

    // Validate workflow transitions
    const validTransitions: Record<string, string[]> = {
      inbox: ['inventory_check'],
      inventory_check: ['pending', 'deployment'],
      pending: ['inventory_check'],
      deployment: ['done'],
      done: ['deployment'],
    };

    if (!validTransitions[existing.stage]?.includes(targetStage)) {
      res.status(400).json({
        error: `Cannot move directly from ${existing.stage} to ${targetStage}.`,
      });
      return;
    }

    const fields = req.body?.fields || {};
    const now = new Date().toISOString();

    const urgencyLevel =
      fields.urgencyLevel !== undefined
        ? cleanStr(fields.urgencyLevel, 20)
        : existing.urgency_level;
    if (!ALLOWED_URGENCY.has(urgencyLevel)) {
      res.status(400).json({ error: 'Invalid urgency level' });
      return;
    }

    const inboxNote =
      fields.inboxNote !== undefined
        ? cleanStr(fields.inboxNote, 1500)
        : existing.inbox_note;
    const itDirected =
      fields.itDirected !== undefined
        ? cleanStr(fields.itDirected, 120)
        : existing.it_directed;

    const inventoryAvailable =
      fields.inventoryAvailable !== undefined
        ? cleanStr(fields.inventoryAvailable, 10)
        : existing.inventory_available;
    const dateItemAvailable =
      fields.dateItemAvailable !== undefined
        ? cleanStr(fields.dateItemAvailable, 40)
        : existing.date_item_available;
    const itemDeliveredTo =
      fields.itemDeliveredTo !== undefined
        ? cleanStr(fields.itemDeliveredTo, 120)
        : existing.item_delivered_to;
    const inventoryComments =
      fields.inventoryComments !== undefined
        ? cleanStr(fields.inventoryComments, 1500)
        : existing.inventory_comments;

    const pendingDateAvailable =
      fields.pendingDateAvailable !== undefined
        ? cleanStr(fields.pendingDateAvailable, 40)
        : existing.pending_date_available;
    const pendingNotes =
      fields.pendingNotes !== undefined
        ? cleanStr(fields.pendingNotes, 1500)
        : existing.pending_notes;

    const itAppointed =
      fields.itAppointed !== undefined
        ? cleanStr(fields.itAppointed, 120)
        : existing.it_appointed;
    const deliveryDate =
      fields.deliveryDate !== undefined
        ? cleanStr(fields.deliveryDate, 40)
        : existing.delivery_date;
    const checklistContacted =
      fields.checklistContacted !== undefined
        ? fields.checklistContacted
          ? 1
          : 0
        : existing.checklist_contacted;
    const checklistRemovedInventory =
      fields.checklistRemovedInventory !== undefined
        ? fields.checklistRemovedInventory
          ? 1
          : 0
        : existing.checklist_removed_inventory;
    const checklistDelivered =
      fields.checklistDelivered !== undefined
        ? fields.checklistDelivered
          ? 1
          : 0
        : existing.checklist_delivered;
    const checklistSetupTransferred =
      fields.checklistSetupTransferred !== undefined
        ? fields.checklistSetupTransferred
          ? 1
          : 0
        : existing.checklist_setup_transferred;
    const deploymentComments =
      fields.deploymentComments !== undefined
        ? cleanStr(fields.deploymentComments, 1500)
        : existing.deployment_comments;
    const dateTaskDone =
      fields.dateTaskDone !== undefined
        ? cleanStr(fields.dateTaskDone, 40)
        : existing.date_task_done;
    const taskDoneBy =
      fields.taskDoneBy !== undefined
        ? cleanStr(fields.taskDoneBy, 120)
        : existing.task_done_by;

    // Stage-specific required validation
    if (existing.stage === 'inbox' && targetStage === 'inventory_check') {
      if (!urgencyLevel) {
        res.status(400).json({ error: 'Urgency level is required before moving to Inventory check.' });
        return;
      }
      if (!itDirected) {
        res.status(400).json({ error: 'IT directed to the task is required.' });
        return;
      }
    }

    if (existing.stage === 'inventory_check' && targetStage === 'deployment') {
      if (inventoryAvailable !== 'Yes') {
        res.status(400).json({ error: 'Product must be marked available (Yes) to move to Deployment.' });
        return;
      }
    }

    if (existing.stage === 'inventory_check' && targetStage === 'pending') {
      if (!pendingDateAvailable && !dateItemAvailable && !inventoryComments && !pendingNotes) {
        res.status(400).json({ error: 'Please add availability date or details when moving to Pending.' });
        return;
      }
    }

    if (existing.stage === 'deployment' && targetStage === 'done') {
      if (!taskDoneBy) {
        res.status(400).json({ error: 'Task done by (IT Name) is required before marking Done.' });
        return;
      }
      if (!dateTaskDone) {
        res.status(400).json({ error: 'Date task done is required before marking Done.' });
        return;
      }
    }

    const inboxProcessedAt =
      existing.stage === 'inbox' && targetStage === 'inventory_check'
        ? now
        : existing.inbox_processed_at;
    const inventoryCheckedAt =
      existing.stage === 'inventory_check' ? now : existing.inventory_checked_at;

    db.prepare(
      `UPDATE item_requests SET
        stage = ?,
        urgency_level = ?,
        inbox_note = ?,
        it_directed = ?,
        inbox_processed_at = ?,
        inventory_available = ?,
        date_item_available = ?,
        item_delivered_to = ?,
        inventory_comments = ?,
        inventory_checked_at = ?,
        pending_date_available = ?,
        pending_notes = ?,
        it_appointed = ?,
        delivery_date = ?,
        checklist_contacted = ?,
        checklist_removed_inventory = ?,
        checklist_delivered = ?,
        checklist_setup_transferred = ?,
        deployment_comments = ?,
        date_task_done = ?,
        task_done_by = ?,
        updated_at = ?
      WHERE id = ?`
    ).run(
      targetStage,
      urgencyLevel,
      inboxNote,
      itDirected,
      inboxProcessedAt,
      inventoryAvailable,
      dateItemAvailable,
      itemDeliveredTo,
      inventoryComments,
      inventoryCheckedAt,
      pendingDateAvailable || dateItemAvailable,
      pendingNotes,
      itAppointed,
      deliveryDate,
      checklistContacted,
      checklistRemovedInventory,
      checklistDelivered,
      checklistSetupTransferred,
      deploymentComments,
      dateTaskDone,
      taskDoneBy,
      now,
      id
    );

    const updated = db
      .prepare('SELECT * FROM item_requests WHERE id = ?')
      .get(id) as RequestRow;

    const itemDisplay =
      updated.item_request === 'Others' && updated.item_request_other
        ? `Others (${updated.item_request_other})`
        : updated.item_request;

    const gmailTokenHeader = req.headers['x-gmail-access-token'];
    const gmailAccessToken =
      typeof gmailTokenHeader === 'string' && gmailTokenHeader.trim()
        ? gmailTokenHeader.trim()
        : undefined;

    let emailResult: {
      log: ReturnType<typeof serializeEmailLog>;
      gmailAuthExpired: boolean;
    } | null = null;

    if (
      existing.stage === 'inbox' &&
      targetStage === 'inventory_check' &&
      req.body?.sendEmail !== false
    ) {
      const subject = `Item Request - ${updated.employee_name} - ${itemDisplay}`;
      const body = [
        'Hi IT Team,',
        '',
        'Please process the Item Request',
        '',
        `ITEM Request: ${itemDisplay} (Qty: ${updated.quantity})`,
        `Date Needed: ${formatReadableDate(updated.date_needed)}`,
        '',
        'Request Details:',
        updated.request_details,
        '',
        `Check and advise by IT: ${updated.it_directed || updated.checked_by_it || req.admin?.fullName || 'IT Admin'}`,
      ].join('\n');

      emailResult = await dispatchEmail({
        requestId: updated.id,
        triggerStage: 'inventory_check',
        recipients: [...MANDATORY_RECIPIENTS],
        subject,
        body,
        sentBy: req.admin?.fullName || 'IT Admin',
        gmailAccessToken,
      });
    } else if (
      existing.stage === 'deployment' &&
      targetStage === 'done' &&
      req.body?.sendEmail !== false
    ) {
      const recipients = Array.from(
        new Set([...MANDATORY_RECIPIENTS, updated.employee_email])
      );
      const subject = `DONE Deployment Item Request - ${updated.employee_name} - `;
      const body = [
        "Hi Sir and Ma'am,",
        '',
        'I am writing to inform you that we have already completed your item request.',
        '_______________________________________________',
        `Item Request Details: ${itemDisplay} (Qty: ${updated.quantity})`,
        `Date needed: ${formatReadableDate(updated.date_needed)}`,
        'Details:',
        updated.request_details,
        '',
        'Task IT done by:',
        updated.task_done_by || 'IT Team',
        '',
        'Comments and notes:',
        updated.deployment_comments || 'None',
        '',
        'Date Done:',
        formatReadableDateTime(updated.date_task_done || now),
      ].join('\n');

      emailResult = await dispatchEmail({
        requestId: updated.id,
        triggerStage: 'done',
        recipients,
        subject,
        body,
        sentBy: req.admin?.fullName || 'IT Admin',
        gmailAccessToken,
      });
    }

    res.json({
      request: serializeRequest(updated),
      emailLog: emailResult ? emailResult.log : null,
      gmailAuthExpired: emailResult ? emailResult.gmailAuthExpired : false,
    });
  }
);

// PROTECTED: Delete invalid request card
app.delete('/api/requests/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid request ID' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM item_requests WHERE id = ?')
    .get(id);
  if (!existing) {
    res.status(404).json({ error: 'Item request not found' });
    return;
  }

  db.prepare('DELETE FROM item_requests WHERE id = ?').run(id);
  res.json({ ok: true });
});

// PROTECTED: Email logs & resend
app.get('/api/email-logs', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT e.*, r.ticket_code FROM email_logs e
       LEFT JOIN item_requests r ON r.id = e.request_id
       ORDER BY e.id DESC LIMIT 200`
    )
    .all() as EmailLogRow[];
  res.json({ logs: rows.map(serializeEmailLog) });
});

app.post(
  '/api/email-logs/:id/resend',
  requireAdmin,
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid email log ID' });
      return;
    }

    const logRow = db
      .prepare('SELECT * FROM email_logs WHERE id = ?')
      .get(id) as EmailLogRow | undefined;
    if (!logRow) {
      res.status(404).json({ error: 'Email log not found' });
      return;
    }

    const gmailTokenHeader = req.headers['x-gmail-access-token'];
    const gmailAccessToken =
      typeof gmailTokenHeader === 'string' && gmailTokenHeader.trim()
        ? gmailTokenHeader.trim()
        : undefined;

    if (!gmailAccessToken && !isSmtpConfigured()) {
      res.status(400).json({
        error: 'Connect Gmail first before resending this email.',
      });
      return;
    }

    const recipients = logRow.recipients
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const result = await dispatchEmail({
      requestId: logRow.request_id,
      triggerStage:
        logRow.trigger_stage === 'done' ? 'done' : 'inventory_check',
      recipients,
      subject: logRow.subject,
      body: logRow.body,
      sentBy: req.admin?.fullName || 'IT Admin',
      gmailAccessToken,
    });

    res.json({
      log: result.log,
      gmailAuthExpired: result.gmailAuthExpired,
    });
  }
);

// PROTECTED: IT Login Management
app.get('/api/admins', requireAdmin, (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM it_admins ORDER BY id ASC')
    .all() as AdminRow[];
  res.json({ admins: rows.map(serializeAdmin) });
});

app.post('/api/admins', requireAdmin, (req: AuthenticatedRequest, res) => {
  if (req.admin?.role === 'IT Support') {
    res.status(403).json({
      error: 'Only Super Admin or IT Admin accounts can add IT logins.',
    });
    return;
  }

  const fullName = cleanStr(req.body?.fullName, 120);
  const username = cleanStr(req.body?.username, 60).toLowerCase();
  const email = cleanStr(req.body?.email, 160).toLowerCase();
  const role = cleanStr(req.body?.role, 30) || 'IT Admin';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (fullName.length < 2) {
    res.status(400).json({ error: 'Full name is required (at least 2 characters).' });
    return;
  }
  if (!/^[a-z0-9._@-]{3,80}$/.test(username)) {
    res.status(400).json({
      error: 'Username must be 3-80 characters (letters, numbers, ., _, -, @).',
    });
    return;
  }
  if (!EMAIL_REGEX.test(email)) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  if (!ALLOWED_ROLES.has(role)) {
    res.status(400).json({ error: 'Invalid IT role.' });
    return;
  }
  if (role === 'Super Admin' && req.admin?.role !== 'Super Admin') {
    res.status(403).json({
      error: 'Only a Super Admin can create another Super Admin account.',
    });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be 6-128 characters.' });
    return;
  }

  const duplicate = db
    .prepare('SELECT id FROM it_admins WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(username, email);
  if (duplicate) {
    res.status(409).json({
      error: 'An IT account with that username or email already exists.',
    });
    return;
  }

  const now = new Date().toISOString();
  const insert = db
    .prepare(
      `INSERT INTO it_admins (username, full_name, email, role, password_hash, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    )
    .run(username, fullName, email, role, hashPassword(password), now);

  const created = db
    .prepare('SELECT * FROM it_admins WHERE id = ?')
    .get(insert.lastInsertRowid) as AdminRow;
  res.status(201).json({ admin: serializeAdmin(created) });
});

app.patch('/api/admins/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
  if (req.admin?.role === 'IT Support') {
    res.status(403).json({
      error: 'Only Super Admin or IT Admin accounts can modify IT logins.',
    });
    return;
  }

  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid admin ID' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM it_admins WHERE id = ?')
    .get(id) as AdminRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'IT Admin account not found' });
    return;
  }

  const fullName =
    req.body?.fullName !== undefined
      ? cleanStr(req.body.fullName, 120)
      : existing.full_name;
  const email =
    req.body?.email !== undefined
      ? cleanStr(req.body.email, 160).toLowerCase()
      : existing.email;
  const role =
    req.body?.role !== undefined
      ? cleanStr(req.body.role, 30)
      : existing.role;
  const isActive =
    req.body?.isActive !== undefined
      ? req.body.isActive
        ? 1
        : 0
      : existing.is_active;
  const newPassword =
    typeof req.body?.password === 'string' && req.body.password.length > 0
      ? req.body.password
      : null;

  if (fullName.length < 2) {
    res.status(400).json({ error: 'Full name is required.' });
    return;
  }
  if (!EMAIL_REGEX.test(email)) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  if (!ALLOWED_ROLES.has(role)) {
    res.status(400).json({ error: 'Invalid IT role.' });
    return;
  }
  if (
    (existing.role === 'Super Admin' || role === 'Super Admin') &&
    req.admin?.role !== 'Super Admin'
  ) {
    res.status(403).json({
      error: 'Only a Super Admin can modify Super Admin roles.',
    });
    return;
  }
  if (id === req.admin?.id && !isActive) {
    res.status(400).json({ error: 'You cannot suspend your own active account.' });
    return;
  }

  if (existing.role === 'Super Admin' && (role !== 'Super Admin' || !isActive)) {
    const superCount = db
      .prepare(
        "SELECT COUNT(*) as total FROM it_admins WHERE role = 'Super Admin' AND is_active = 1 AND id != ?"
      )
      .get(id) as { total: number };
    if (superCount.total === 0) {
      res.status(400).json({
        error: 'At least one active Super Admin account must remain.',
      });
      return;
    }
  }

  if (newPassword !== null && (newPassword.length < 6 || newPassword.length > 128)) {
    res.status(400).json({ error: 'New password must be 6-128 characters.' });
    return;
  }

  const passwordHash = newPassword ? hashPassword(newPassword) : existing.password_hash;

  db.prepare(
    `UPDATE it_admins SET full_name = ?, email = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ?`
  ).run(fullName, email, role, isActive, passwordHash, id);

  if (!isActive) {
    db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(id);
  }

  const updated = db
    .prepare('SELECT * FROM it_admins WHERE id = ?')
    .get(id) as AdminRow;
  res.json({ admin: serializeAdmin(updated) });
});

app.delete('/api/admins/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
  if (req.admin?.role !== 'Super Admin') {
    res.status(403).json({
      error: 'Only a Super Admin can delete IT accounts.',
    });
    return;
  }

  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid admin ID' });
    return;
  }
  if (id === req.admin?.id) {
    res.status(400).json({ error: 'You cannot delete your own account.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM it_admins WHERE id = ?')
    .get(id) as AdminRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'IT Admin account not found' });
    return;
  }

  if (existing.role === 'Super Admin') {
    const superCount = db
      .prepare(
        "SELECT COUNT(*) as total FROM it_admins WHERE role = 'Super Admin' AND is_active = 1 AND id != ?"
      )
      .get(id) as { total: number };
    if (superCount.total === 0) {
      res.status(400).json({ error: 'Cannot delete the last Super Admin.' });
      return;
    }
  }

  db.prepare('DELETE FROM it_admins WHERE id = ?').run(id);
  res.json({ ok: true });
});

// PROTECTED: Safe Database Overview for IT Admins
app.get('/api/database/overview', requireAdmin, (_req, res) => {
  const requests = db
    .prepare('SELECT * FROM item_requests ORDER BY id DESC LIMIT 200')
    .all() as RequestRow[];
  const admins = db
    .prepare('SELECT * FROM it_admins ORDER BY id ASC')
    .all() as AdminRow[];
  const emailLogs = db
    .prepare(
      `SELECT e.*, r.ticket_code FROM email_logs e
       LEFT JOIN item_requests r ON r.id = e.request_id
       ORDER BY e.id DESC LIMIT 200`
    )
    .all() as EmailLogRow[];

  res.json({
    dbFile: dbFileLabel,
    counts: {
      itemRequests: requests.length,
      itAdmins: admins.length,
      emailLogs: emailLogs.length,
    },
    requests: requests.map(serializeRequest),
    admins: admins.map(serializeAdmin),
    emailLogs: emailLogs.map(serializeEmailLog),
  });
});

async function startServer() {
  const distDir = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.resolve(distDir, 'index.html');
  const distMediaDir = path.resolve(distDir, 'assets', 'aistudio');
  const publicMediaDir = path.resolve(process.cwd(), 'public', 'assets', 'aistudio');
  const isProduction = process.env.NODE_ENV === 'production';

  // Serve static video/logo assets reliably with range requests and caching in all environments
  const mediaStaticOpts = { maxAge: '1d', acceptRanges: true };
  if (fs.existsSync(distMediaDir)) {
    app.use('/assets/aistudio', express.static(distMediaDir, mediaStaticOpts));
  }
  if (fs.existsSync(publicMediaDir)) {
    app.use('/assets/aistudio', express.static(publicMediaDir, mediaStaticOpts));
  }

  let viteMounted = false;
  if (!isProduction) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      viteMounted = true;
    } catch (err) {
      console.warn(
        'Vite dev middleware unavailable, falling back to static dist/:',
        err instanceof Error ? err.message : err
      );
    }
  }

  if (!viteMounted) {
    if (!fs.existsSync(indexHtmlPath)) {
      try {
        console.log('dist/index.html not found; building client bundle...');
        const { build } = await import('vite');
        await build();
      } catch (err) {
        console.error(
          'On-demand Vite build failed:',
          err instanceof Error ? err.message : err
        );
      }
    }

    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
