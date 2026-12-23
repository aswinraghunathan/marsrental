// MARS Equipment's Chennai - Production Backend Server
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

import { db } from './database.js';
import {
  sendEmailOtp,
  sendPhoneOtp,
  sendBookingAlertEmail,
  sendWelcomeEmail,
  isEmailConfigured,
  isSmsConfigured
} from './services/notifier.js';
import { EQUIPMENT_CATEGORIES, CHENNAI_ZONES } from './scripts/equipment-data.js';
import { calculateRentalCost } from './scripts/pricing.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;

// When true (default outside production) OTPs are shown on screen if a real delivery channel is not configured.
// In production OTPs are NEVER returned by the API.
const exposeDevOtp = process.env.EXPOSE_DEV_OTP ? process.env.EXPOSE_DEV_OTP === 'true' : !isProd;
const OTP_SECRET = process.env.JWT_SECRET || 'mars-dev-secret-change-me';

const OTP_TTL_MS = 5 * 60 * 1000;
const RESET_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const RESERVED_USERNAMES = new Set(['admin', 'administrator', 'root', 'support', 'staff', 'mars', 'system']);
const BOOKING_STATUSES = ['Under Dispatch Review', 'Dispatched to Site', 'Active on Site', 'Completed', 'Cancelled'];
const INQUIRY_STATUSES = ['New Lead', 'Contacted', 'Converted', 'Closed'];

// ---------------------------------------------------------------------------------
// Startup: connect free cloud DB (if DATABASE_URL set), migrate data, seed admin
// ---------------------------------------------------------------------------------
await db.connect();
db.migrate({ production: isProd });
const adminBoot = db.ensureAdmin({
  username: process.env.ADMIN_USERNAME || 'admin',
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
  name: process.env.ADMIN_NAME || 'MARS Admin',
  phone: process.env.ADMIN_PHONE || '',
  production: isProd
});
if (adminBoot.generatedPassword) {
  console.log('🔐 ==============================================================');
  console.log(`🔐 ADMIN ACCOUNT CREATED  username: ${adminBoot.username}`);
  console.log(`🔐 GENERATED PASSWORD (shown once): ${adminBoot.generatedPassword}`);
  console.log('🔐 Set ADMIN_PASSWORD in your environment variables to choose your own.');
  console.log('🔐 ==============================================================');
} else if (adminBoot.usedDevDefault) {
  console.warn(`⚠️  Dev admin created: ${adminBoot.username} / Admin@MARS2026  (set ADMIN_PASSWORD in .env!)`);
} else if (adminBoot.rotated) {
  console.log('🔐 Admin password updated from ADMIN_PASSWORD.');
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// ---------------------------------------------------------------------------------
// Security middleware
// ---------------------------------------------------------------------------------
if (isProd) {
  app.use((req, res, next) => {
    const proto = req.headers['x-forwarded-proto'];
    if (proto && proto !== 'https') {
      return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
    }
    next();
  });
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(cors({ origin: process.env.SITE_URL || false }));
app.post('/api/admin/upload', express.json({ limit: '6mb' }), requireAdmin, (req, res) => {
  try {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const m = dataUrl.match(/^data:(image\/(jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!m) {
      return res.status(400).json({ success: false, message: 'Please upload a valid JPG, PNG, or WebP image.' });
    }
    const mimeType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
    const ext = m[2].toLowerCase() === 'jpeg' ? 'jpg' : m[2].toLowerCase();
    const buf = Buffer.from(m[3], 'base64');
    if (buf.length > 5 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'Image must be 5 MB or smaller.' });
    }
    const id = `eq-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    db.saveMedia(id, { mimeType, base64: m[3] });
    return res.json({ success: true, url: `/api/media/${id}` });
  } catch (err) {
    console.error('Upload error:', err);
    return res.status(500).json({ success: false, message: 'Failed to save image.' });
  }
});

app.get('/api/media/:id', (req, res) => {
  const item = db.getMedia(req.params.id);
  if (!item) return res.status(404).send('Not found');
  res.setHeader('Content-Type', item.mimeType || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.send(Buffer.from(item.base64, 'base64'));
});
app.use(express.json({ limit: '50kb' }));

function rateLimit({ windowMs, max, keyFn, message }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, Math.max(windowMs, 60000)).unref();
  return (req, res, next) => {
    const key = keyFn ? keyFn(req) : req.ip;
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset < now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.reset - now) / 1000));
      return res.status(429).json({ success: false, message: message || 'Too many requests. Please try again in a few minutes.' });
    }
    next();
  };
}

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40 });
const otpSendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 15, message: 'Too many verification requests. Please try again later.' });
const otpVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40 });
const inquiryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 15, message: 'Too many requests. Please call us on +91 97507 77577.' });
const bookingLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 40 });

// Failed-login lockout (per identifier)
const failedLogins = new Map();
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60 * 1000;
const lockKey = (id) => String(id || '').trim().toLowerCase();
function isLocked(id) {
  const e = failedLogins.get(lockKey(id));
  if (!e) return 0;
  if (e.until && e.until > Date.now()) return Math.ceil((e.until - Date.now()) / 60000);
  if (e.until && e.until <= Date.now()) failedLogins.delete(lockKey(id));
  return 0;
}
function recordFailedLogin(id) {
  const k = lockKey(id);
  const e = failedLogins.get(k) || { count: 0, until: 0 };
  e.count++;
  if (e.count >= LOCK_AFTER) {
    e.until = Date.now() + LOCK_MS;
    e.count = 0;
  }
  failedLogins.set(k, e);
}

// ---------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------
const generateOTP = () => crypto.randomInt(100000, 1000000).toString();
const hashOtp = (otp) => crypto.createHmac('sha256', OTP_SECRET).update(String(otp)).digest('hex');
const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const phoneOtpRequired = () => isSmsConfigured() || exposeDevOtp;
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 100) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain both letters and numbers.';
  return null;
}

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return 'your registered email';
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(6, local.length - 1)))}@${domain}`;
}

function safeUser(user) {
  if (!user) return null;
  const { passwordHash, plainPassword, ...rest } = user;
  return rest;
}

function getAuth(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7);
  const session = db.getSession(token);
  if (!session) return null;
  const user = db.getUserById(session.userId);
  if (!user || user.disabled) return null;
  return { user, session, token };
}

function requireAuth(req, res, next) {
  const auth = getAuth(req);
  if (!auth) return res.status(401).json({ success: false, message: 'Please sign in to continue.' });
  req.auth = auth;
  next();
}

function requireAdmin(req, res, next) {
  const auth = getAuth(req);
  if (!auth) return res.status(401).json({ success: false, message: 'Please sign in to continue.' });
  if (auth.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Admin access required.' });
  req.auth = auth;
  next();
}

// ---------------------------------------------------------------------------------
// Realtime (Server-Sent Events) - role aware
// ---------------------------------------------------------------------------------
const sseClients = new Set();

function broadcastRealtime(event, payload, { adminOnly = false, userId = null } = {}) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    if (adminOnly && !client.isAdmin) continue;
    if (userId && client.userId !== userId) continue;
    try {
      client.res.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

// ---------------------------------------------------------------------------------
// Public pages & static assets (ONLY whitelisted files/folders are served)
// ---------------------------------------------------------------------------------
const PAGES = ['index', 'login', 'register', 'admin', 'invoice'];
for (const page of PAGES) {
  const routes = [`/${page}.html`];
  routes.push(page === 'index' ? '/' : `/${page}`);
  app.get(routes, (req, res) => {
    if (page === 'admin' || page === 'invoice') res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, `${page}.html`));
  });
}
app.use('/assets', express.static(path.join(__dirname, 'assets'), { maxAge: '7d' }));
app.use('/scripts', express.static(path.join(__dirname, 'scripts'), { maxAge: 0, etag: true }));
app.use('/styles', express.static(path.join(__dirname, 'styles'), { maxAge: 0, etag: true }));

const siteUrlFor = (req) => (process.env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /admin.html\nDisallow: /invoice.html\nDisallow: /api/\n\nSitemap: ${siteUrlFor(req)}/sitemap.xml\n`
  );
});

app.get('/sitemap.xml', (req, res) => {
  const base = siteUrlFor(req);
  const today = new Date().toISOString().split('T')[0];
  const urls = ['/', '/register.html', '/login.html'];
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(u => `  <url><loc>${base}${u}</loc><lastmod>${today}</lastmod></url>`).join('\n') +
    `\n</urlset>\n`
  );
});

// ---------------------------------------------------------------------------------
// Public config / health / live fleet
// ---------------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({ success: true, service: "MARS Equipment's Chennai", uptimeSeconds: Math.round(process.uptime()), timestamp: new Date().toISOString() });
});

app.get('/api/config', (req, res) => {
  res.json({
    success: true,
    phoneOtpRequired: phoneOtpRequired(),
    demoAccounts: !isProd,
    companyGstin: process.env.COMPANY_GSTIN || ''
  });
});

app.get('/api/equipment', (req, res) => {
  res.json({ success: true, equipment: db.getEquipment(), statuses: db.getEquipmentStatuses() });
});

app.get('/api/realtime/events', (req, res) => {
  if (sseClients.size >= 500) return res.status(503).end();

  let user = null;
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (token) {
    const session = db.getSession(token);
    if (session) {
      const u = db.getUserById(session.userId);
      if (u && !u.disabled) user = u;
    }
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client = { res, userId: user?.id || null, isAdmin: user?.role === 'admin' };
  sseClients.add(client);

  res.write(`event: connected\ndata: ${JSON.stringify({
    ok: true,
    role: user?.role || 'guest',
    equipment: db.getEquipment(),
    statuses: db.getEquipmentStatuses(),
    serverTime: new Date().toISOString()
  })}\n\n`);

  const heartbeat = setInterval(() => {
    try { res.write(`: ping ${Date.now()}\n\n`); } catch { clearInterval(heartbeat); sseClients.delete(client); }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(client);
  });
});

// ---------------------------------------------------------------------------------
// Authentication: registration with real OTP verification (customers only)
// ---------------------------------------------------------------------------------
async function deliverRegistrationOtps(pending, emailOtp, phoneOtp, logType) {
  const emailResult = await sendEmailOtp({ email: pending.email, name: pending.name, emailOtp });
  const emailReal = Boolean(emailResult.success && emailResult.isRealSmtp);

  let phoneResult = null;
  let phoneReal = false;
  if (pending.phoneRequired) {
    phoneResult = await sendPhoneOtp({ phone: pending.phone, name: pending.name, phoneOtp });
    phoneReal = Boolean(phoneResult.success && phoneResult.isRealSms);
  }

  db.logOtp({
    type: logType,
    email: pending.email,
    phone: pending.phone,
    emailDelivered: emailReal,
    phoneDelivered: pending.phoneRequired ? phoneReal : null,
    emailError: emailReal ? null : (emailResult.error || null)
  });

  if (!emailReal && !exposeDevOtp) {
    return { error: { status: 503, message: 'We could not send the verification email right now. Please try again in a few minutes or contact us on WhatsApp +91 97507 77577.' } };
  }
  if (pending.phoneRequired && !phoneReal && !exposeDevOtp) {
    return { error: { status: 503, message: 'We could not send the SMS verification code right now. Please try again shortly.' } };
  }

  return {
    payload: {
      emailOtp: !emailReal && exposeDevOtp ? emailOtp : undefined,
      phoneOtp: pending.phoneRequired && !phoneReal && exposeDevOtp ? phoneOtp : undefined,
      emailPreviewUrl: exposeDevOtp ? emailResult.previewUrl || null : null,
      whatsappLink: exposeDevOtp && phoneResult ? phoneResult.whatsappLink || null : null,
      emailDelivered: emailReal,
      smsDelivered: phoneReal
    }
  };
}

app.post('/api/auth/register-init', authLimiter, otpSendLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const name = str(b.name, 80);
    const username = str(b.username, 30).toLowerCase();
    const email = str(b.email, 120).toLowerCase();
    const phoneRaw = str(b.phone, 20);
    const password = typeof b.password === 'string' ? b.password : '';
    const company = str(b.company, 120);
    const gstin = str(b.gstin, 15).toUpperCase();

    if (!name || !username || !email || !phoneRaw || !password) {
      return res.status(400).json({ success: false, message: 'All required fields must be filled.' });
    }
    if (name.length < 2) return res.status(400).json({ success: false, message: 'Please enter your full name.' });
    if (!/^[a-z0-9_.-]{4,30}$/.test(username)) {
      return res.status(400).json({ success: false, message: 'Username must be 4-30 characters (letters, numbers, . _ -).' });
    }
    if (RESERVED_USERNAMES.has(username)) {
      return res.status(400).json({ success: false, message: 'That username is reserved. Please choose another.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    const digits = phoneRaw.replace(/\D/g, '');
    if (digits.length < 10) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
    }
    const pwProblem = passwordProblem(password);
    if (pwProblem) return res.status(400).json({ success: false, message: pwProblem });
    if (gstin && !GSTIN_RE.test(gstin)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 15-character GSTIN or leave it blank.' });
    }

    if (db.getUserByIdentifier(username) || db.getUserByIdentifier(email)) {
      return res.status(400).json({ success: false, message: 'An account with this username or email already exists. Please sign in instead.' });
    }

    const formattedPhone = `+91 ${digits.slice(-10)}`;
    const emailOtp = generateOTP();
    const needPhone = phoneOtpRequired();
    const phoneOtp = needPhone ? generateOTP() : null;

    const pending = {
      name,
      username,
      email,
      phone: formattedPhone,
      passwordHash: await bcrypt.hash(password, 10),
      company,
      gstin,
      emailOtpHash: hashOtp(emailOtp),
      phoneOtpHash: needPhone ? hashOtp(phoneOtp) : null,
      phoneRequired: needPhone,
      attempts: 0,
      lastSentAt: Date.now(),
      expiresAt: Date.now() + OTP_TTL_MS
    };
    db.savePendingRegistration(pending);

    const delivery = await deliverRegistrationOtps(pending, emailOtp, phoneOtp, 'REGISTRATION_OTP');
    if (delivery.error) {
      db.removePendingRegistration(email);
      return res.status(delivery.error.status).json({ success: false, message: delivery.error.message });
    }

    return res.json({
      success: true,
      message: needPhone ? 'Verification codes sent to your email and mobile number.' : 'Verification code sent to your email.',
      email,
      phone: formattedPhone,
      phoneOtpRequired: needPhone,
      ...delivery.payload
    });
  } catch (err) {
    console.error('Registration Init Error:', err);
    return res.status(500).json({ success: false, message: 'Server error while sending verification codes. Please try again.' });
  }
});

app.post('/api/auth/resend-otp', otpSendLimiter, async (req, res) => {
  try {
    const email = str(req.body?.email, 120).toLowerCase();
    if (!email) return res.status(400).json({ success: false, message: 'Email is required.' });

    const pending = db.getPendingRegistration(email);
    if (!pending) return res.status(400).json({ success: false, message: 'No pending registration found. Please register again.' });

    const waitMs = RESEND_COOLDOWN_MS - (Date.now() - (pending.lastSentAt || 0));
    if (waitMs > 0) {
      return res.status(429).json({ success: false, message: `Please wait ${Math.ceil(waitMs / 1000)} seconds before requesting a new code.` });
    }

    const emailOtp = generateOTP();
    const phoneOtp = pending.phoneRequired ? generateOTP() : null;
    pending.emailOtpHash = hashOtp(emailOtp);
    pending.phoneOtpHash = pending.phoneRequired ? hashOtp(phoneOtp) : null;
    pending.attempts = 0;
    pending.lastSentAt = Date.now();
    pending.expiresAt = Date.now() + OTP_TTL_MS;
    db.savePendingRegistration(pending);

    const delivery = await deliverRegistrationOtps(pending, emailOtp, phoneOtp, 'REGISTRATION_OTP_RESEND');
    if (delivery.error) return res.status(delivery.error.status).json({ success: false, message: delivery.error.message });

    return res.json({
      success: true,
      message: 'New verification code sent!',
      email: pending.email,
      phone: pending.phone,
      phoneOtpRequired: pending.phoneRequired,
      ...delivery.payload
    });
  } catch (err) {
    console.error('Resend OTP Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to resend codes. Please try again.' });
  }
});

app.post('/api/auth/register-verify', otpVerifyLimiter, async (req, res) => {
  try {
    const email = str(req.body?.email, 120).toLowerCase();
    const enteredEmailOtp = str(req.body?.enteredEmailOtp, 10);
    const enteredPhoneOtp = str(req.body?.enteredPhoneOtp, 10);

    if (!email || !enteredEmailOtp) {
      return res.status(400).json({ success: false, message: 'Email and verification code are required.' });
    }

    const pending = db.getPendingRegistration(email);
    if (!pending) {
      return res.status(400).json({ success: false, message: 'No pending registration found. Please register again.' });
    }
    if (pending.phoneRequired && !enteredPhoneOtp) {
      return res.status(400).json({ success: false, message: 'Please enter the SMS code sent to your mobile number.' });
    }
    if (Date.now() > pending.expiresAt) {
      db.removePendingRegistration(email);
      return res.status(400).json({ success: false, message: 'Verification codes have expired. Please request a new code.' });
    }
    if ((pending.attempts || 0) >= MAX_OTP_ATTEMPTS) {
      db.removePendingRegistration(email);
      return res.status(429).json({ success: false, message: 'Too many incorrect attempts. Please register again.' });
    }

    const emailOk = safeEqual(hashOtp(enteredEmailOtp), pending.emailOtpHash);
    const phoneOk = !pending.phoneRequired || safeEqual(hashOtp(enteredPhoneOtp), pending.phoneOtpHash);
    if (!emailOk || !phoneOk) {
      pending.attempts = (pending.attempts || 0) + 1;
      db.savePendingRegistration(pending);
      const left = MAX_OTP_ATTEMPTS - pending.attempts;
      const which = !emailOk ? 'Email' : 'SMS';
      return res.status(400).json({ success: false, message: `Incorrect ${which} code. ${left} attempt${left === 1 ? '' : 's'} left.` });
    }

    if (db.getUserByIdentifier(pending.username) || db.getUserByIdentifier(pending.email)) {
      db.removePendingRegistration(email);
      return res.status(400).json({ success: false, message: 'An account with these details already exists. Please sign in.' });
    }

    const newUser = db.createUser({
      name: pending.name,
      username: pending.username,
      email: pending.email,
      phone: pending.phone,
      company: pending.company,
      gstin: pending.gstin,
      passwordHash: pending.passwordHash,
      role: 'customer',
      avatar: 'assets/images/logo.jpg'
    });
    db.removePendingRegistration(email);

    const token = 'cer_tok_' + crypto.randomBytes(24).toString('hex');
    db.createSession(newUser.id, token);
    console.log(`🎉 New customer registered: ${newUser.username} (${newUser.email})`);
    sendWelcomeEmail({ email: newUser.email, name: newUser.name }).catch(() => {});

    return res.json({ success: true, message: 'Account verified and created successfully!', user: safeUser(newUser), token });
  } catch (err) {
    console.error('Registration Verify Error:', err);
    return res.status(500).json({ success: false, message: 'Server error during verification.' });
  }
});

// ---------------------------------------------------------------------------------
// Authentication: login (customer + admin share one login), session, profile
// ---------------------------------------------------------------------------------
app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const identifier = str(req.body?.identifier, 120);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!identifier || !password) {
      return res.status(400).json({ success: false, message: 'Please enter your username/email and password.' });
    }

    const lockedMins = isLocked(identifier);
    if (lockedMins) {
      return res.status(429).json({ success: false, message: `Too many failed attempts. Try again in ${lockedMins} minute${lockedMins === 1 ? '' : 's'}.` });
    }

    const user = db.getUserByIdentifier(identifier);
    const hash = user?.passwordHash && /^\$2[aby]\$/.test(user.passwordHash) ? user.passwordHash : DUMMY_HASH;
    const match = await bcrypt.compare(password, hash);

    if (!user || !match) {
      recordFailedLogin(identifier);
      return res.status(401).json({ success: false, message: 'Incorrect username/email or password.' });
    }
    if (user.disabled) {
      return res.status(403).json({ success: false, message: "This account has been suspended. Please contact MARS Equipment's Chennai." });
    }

    failedLogins.delete(lockKey(identifier));
    const token = 'cer_tok_' + crypto.randomBytes(24).toString('hex');
    db.createSession(user.id, token);
    console.log(`🔑 ${user.role} signed in: ${user.username}`);

    return res.json({
      success: true,
      message: `Welcome back, ${user.name}!`,
      user: safeUser(user),
      token,
      redirect: user.role === 'admin' ? 'admin.html' : 'index.html'
    });
  } catch (err) {
    console.error('Login Error:', err);
    return res.status(500).json({ success: false, message: 'Server error during login.' });
  }
});

app.get('/api/auth/me', (req, res) => {
  const auth = getAuth(req);
  if (!auth) return res.status(401).json({ success: false, user: null });
  return res.json({ success: true, user: safeUser(auth.user) });
});

app.post('/api/auth/logout', (req, res) => {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) db.removeSession(header.slice(7));
  return res.json({ success: true, message: 'Signed out successfully.' });
});

app.patch('/api/auth/profile', requireAuth, (req, res) => {
  const b = req.body || {};
  const updates = {};
  if (b.name !== undefined) {
    const name = str(b.name, 80);
    if (name.length < 2) return res.status(400).json({ success: false, message: 'Please enter your full name.' });
    updates.name = name;
  }
  if (b.company !== undefined) updates.company = str(b.company, 120);
  if (b.gstin !== undefined) {
    const gstin = str(b.gstin, 15).toUpperCase();
    if (gstin && !GSTIN_RE.test(gstin)) return res.status(400).json({ success: false, message: 'Please enter a valid 15-character GSTIN or leave it blank.' });
    updates.gstin = gstin;
  }
  const updated = db.updateUser(req.auth.user.id, updates);
  return res.json({ success: true, user: safeUser(updated) });
});

app.post('/api/auth/change-password', authLimiter, requireAuth, async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const ok = await bcrypt.compare(currentPassword, req.auth.user.passwordHash || DUMMY_HASH);
  if (!ok) return res.status(400).json({ success: false, message: 'Your current password is incorrect.' });
  const problem = passwordProblem(newPassword);
  if (problem) return res.status(400).json({ success: false, message: problem });
  db.updateUser(req.auth.user.id, { passwordHash: await bcrypt.hash(newPassword, 10) });
  db.removeUserSessions(req.auth.user.id, req.auth.token);
  return res.json({ success: true, message: 'Password changed. Other devices have been signed out.' });
});

// ---------------------------------------------------------------------------------
// Forgot / reset password (OTP, no account enumeration)
// ---------------------------------------------------------------------------------
app.post('/api/auth/forgot-password', authLimiter, otpSendLimiter, async (req, res) => {
  try {
    const identifier = str(req.body?.identifier, 120);
    if (!identifier) return res.status(400).json({ success: false, message: 'Please enter your username or email.' });

    const user = db.getUserByIdentifier(identifier);
    const generic = {
      success: true,
      message: 'If an account exists, a 6-digit reset code has been sent to its registered email.',
      maskedEmail: user ? maskEmail(user.email) : 'your registered email'
    };
    if (!user || user.disabled) return res.json(generic);

    const existing = db.getPasswordReset(user.email);
    if (existing && Date.now() - (existing.lastSentAt || 0) < RESEND_COOLDOWN_MS) {
      return res.status(429).json({ success: false, message: 'Please wait 30 seconds before requesting another code.' });
    }

    const resetOtp = generateOTP();
    db.savePasswordReset({
      userId: user.id,
      email: user.email,
      otpHash: hashOtp(resetOtp),
      attempts: 0,
      lastSentAt: Date.now(),
      expiresAt: Date.now() + RESET_TTL_MS
    });

    const emailResult = await sendEmailOtp({ email: user.email, name: user.name, emailOtp: resetOtp, purpose: 'password_reset' });
    const emailReal = Boolean(emailResult.success && emailResult.isRealSmtp);
    db.logOtp({ type: 'PASSWORD_RESET_OTP', email: user.email, emailDelivered: emailReal, emailError: emailReal ? null : (emailResult.error || null) });

    if (!emailReal && exposeDevOtp) {
      return res.json({ ...generic, resetOtp, emailPreviewUrl: emailResult.previewUrl || null });
    }
    if (!emailReal) console.warn(`⚠️  Password reset email could not be delivered to ${user.email}`);
    return res.json(generic);
  } catch (err) {
    console.error('Forgot Password Error:', err);
    return res.status(500).json({ success: false, message: 'Server error. Please try again.' });
  }
});

app.post('/api/auth/reset-password', otpVerifyLimiter, async (req, res) => {
  try {
    const identifier = str(req.body?.identifier, 120);
    const otp = str(req.body?.otp, 10);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!identifier || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: 'All fields are required.' });
    }
    const problem = passwordProblem(newPassword);
    if (problem) return res.status(400).json({ success: false, message: problem });

    const user = db.getUserByIdentifier(identifier);
    const record = user ? db.getPasswordReset(user.email) : null;
    if (!user || !record) return res.status(400).json({ success: false, message: 'Invalid or expired reset code.' });

    if (Date.now() > record.expiresAt) {
      db.removePasswordReset(user.email);
      return res.status(400).json({ success: false, message: 'Invalid or expired reset code.' });
    }
    if ((record.attempts || 0) >= MAX_OTP_ATTEMPTS) {
      db.removePasswordReset(user.email);
      return res.status(429).json({ success: false, message: 'Too many incorrect attempts. Please request a new code.' });
    }
    if (!safeEqual(hashOtp(otp), record.otpHash)) {
      record.attempts = (record.attempts || 0) + 1;
      db.savePasswordReset(record);
      return res.status(400).json({ success: false, message: 'Incorrect reset code.' });
    }

    db.updateUser(user.id, { passwordHash: await bcrypt.hash(newPassword, 10) });
    db.removePasswordReset(user.email);
    db.removeUserSessions(user.id);
    failedLogins.delete(lockKey(identifier));
    console.log(`✅ Password reset for ${user.email}`);
    return res.json({ success: true, message: 'Password updated successfully! You can now sign in with your new password.' });
  } catch (err) {
    console.error('Reset Password Error:', err);
    return res.status(500).json({ success: false, message: 'Server error. Please try again.' });
  }
});

// ---------------------------------------------------------------------------------
// Customer bookings (price is always computed on the server)
// ---------------------------------------------------------------------------------
function resolveBookingInput(body) {
  const equip = db.getEquipmentById(body?.equipmentId);
  if (!equip) return { error: 'Please choose a valid machine.' };
  const zone = CHENNAI_ZONES.find(z => z.id === body?.zoneId) || CHENNAI_ZONES[0];
  const days = parseInt(body?.durationDays, 10);
  if (!days || days < 1 || days > 180) return { error: 'Rental duration must be between 1 and 180 days.' };
  const dieselLevel = body?.dieselLevel === 'half' ? 'half' : 'full';
  const pricing = calculateRentalCost(equip, zone, days, dieselLevel);
  return { equip, zone, days, dieselLevel, operatorIncluded: true, pricing };
}

app.get('/api/bookings', requireAuth, (req, res) => {
  return res.json({ success: true, bookings: db.getBookings(req.auth.user.id) });
});

app.get('/api/bookings/:id', requireAuth, (req, res) => {
  const booking = db.getBookingById(req.params.id);
  if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
  const isOwner = booking.userId === req.auth.user.id;
  if (!isOwner && req.auth.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'You do not have access to this booking.' });
  }
  const owner = db.getUserById(booking.userId);
  return res.json({
    success: true,
    booking,
    customer: owner ? { name: owner.name, email: owner.email, phone: owner.phone, company: owner.company, gstin: owner.gstin } : null
  });
});

app.post('/api/bookings', bookingLimiter, requireAuth, (req, res) => {
  const input = resolveBookingInput(req.body);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const { equip, zone, days, dieselLevel, operatorIncluded, pricing } = input;

  const live = db.getEquipmentStatuses()[equip.id];
  if (live && live.available === false) {
    return res.status(409).json({ success: false, message: `${equip.shortName} is currently on site with another client. Please call +91 97507 77577 for availability.` });
  }

  const user = req.auth.user;
  const start = new Date();
  const end = new Date(start.getTime() + days * 86400000);
  const booking = db.createBooking({
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    userPhone: user.phone,
    equipmentId: equip.id,
    equipmentName: equip.name,
    durationDays: days,
    zone: zone.name,
    zoneId: zone.id,
    site: str(req.body?.site, 160) || 'Chennai City Site',
    operatorIncluded,
    dieselLevel,
    paymentTerms: '100% Advance Payment',
    totalAmount: pricing.grandTotal,
    deposit: equip.deposit,
    advancePayable: pricing.advancePayable,
    pricing,
    status: 'Under Dispatch Review',
    startDate: start.toISOString().split('T')[0],
    endDate: end.toISOString().split('T')[0]
  });

  console.log(`📋 New booking ${booking.id}: ${booking.equipmentName} for ${user.username}`);
  broadcastRealtime('booking_created', { id: booking.id, equipmentName: booking.equipmentName, status: booking.status }, { userId: user.id });
  broadcastRealtime('admin_booking_created', booking, { adminOnly: true });
  sendBookingAlertEmail({ eventType: 'NEW_BOOKING', record: booking, customerEmail: user.email }).catch(() => {});

  return res.json({ success: true, booking });
});

app.post('/api/bookings/:id/cancel', requireAuth, (req, res) => {
  const booking = db.getBookingById(req.params.id);
  if (!booking || booking.userId !== req.auth.user.id) {
    return res.status(404).json({ success: false, message: 'Booking not found.' });
  }
  if (booking.status !== 'Under Dispatch Review') {
    return res.status(400).json({ success: false, message: 'Only bookings under review can be cancelled online. Please call +91 97507 77577.' });
  }
  const updated = db.updateBookingStatus(booking.id, 'Cancelled');
  broadcastRealtime('booking_updated', { id: updated.id, equipmentName: updated.equipmentName, status: updated.status }, { userId: updated.userId });
  broadcastRealtime('admin_booking_updated', updated, { adminOnly: true });
  sendBookingAlertEmail({ eventType: 'BOOKING_CANCELLED', record: updated, customerEmail: req.auth.user.email }).catch(() => {});
  return res.json({ success: true, booking: updated });
});

// ---------------------------------------------------------------------------------
// Guest quote inquiries (public)
// ---------------------------------------------------------------------------------
app.post('/api/inquiries', inquiryLimiter, (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 80);
  const phoneDigits = str(b.phone, 20).replace(/\D/g, '');
  if (!name || phoneDigits.length < 10) {
    return res.status(400).json({ success: false, message: 'Please enter your name and a valid 10-digit phone number.' });
  }
  const input = resolveBookingInput(b);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const { equip, zone, days, dieselLevel, operatorIncluded, pricing } = input;

  const inquiry = db.createInquiry({
    name,
    phone: `+91 ${phoneDigits.slice(-10)}`,
    equipmentId: equip.id,
    equipmentName: equip.name,
    durationDays: days,
    zone: zone.name,
    site: str(b.site, 160) || 'Chennai City Site',
    operatorIncluded,
    dieselLevel,
    paymentTerms: '100% Advance Payment',
    totalAmount: pricing.grandTotal,
    advancePayable: pricing.advancePayable
  });

  console.log(`⚡ New inquiry ${inquiry.id}: ${inquiry.name} - ${inquiry.equipmentName}`);
  broadcastRealtime('admin_inquiry_created', inquiry, { adminOnly: true });
  sendBookingAlertEmail({ eventType: 'NEW_INQUIRY', record: inquiry }).catch(() => {});
  return res.json({ success: true, inquiry });
});

// ---------------------------------------------------------------------------------
// Admin API (role = admin)
// ---------------------------------------------------------------------------------
app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const bookings = db.getBookings();
  const users = db.getUsers().filter(u => u.role === 'customer');
  const inquiries = db.getInquiries();
  const live = bookings.filter(b => b.status !== 'Cancelled');
  const statuses = db.getEquipmentStatuses();
  const fleet = db.getEquipment();
  const byStatus = {};
  for (const s of BOOKING_STATUSES) byStatus[s] = bookings.filter(b => b.status === s).length;
  res.json({
    success: true,
    stats: {
      customers: users.length,
      activeBookings: bookings.filter(b => !['Completed', 'Cancelled'].includes(b.status)).length,
      totalBookings: bookings.length,
      newLeads: inquiries.filter(i => i.status === 'New Lead').length,
      revenueBooked: live.reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0),
      revenueCompleted: bookings.filter(b => b.status === 'Completed').reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0),
      fleetReady: fleet.filter(e => e.available !== false && statuses[e.id]?.available !== false).length,
      fleetTotal: fleet.length,
      byStatus
    }
  });
});

app.get('/api/admin/bookings', requireAdmin, (req, res) => {
  res.json({ success: true, bookings: db.getBookings() });
});

app.patch('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  const updates = {};
  if (req.body?.status !== undefined) {
    if (!BOOKING_STATUSES.includes(req.body.status)) return res.status(400).json({ success: false, message: 'Invalid booking status.' });
    updates.status = req.body.status;
  }
  if (req.body?.endDate !== undefined) updates.endDate = str(req.body.endDate, 20);
  if (req.body?.notes !== undefined) updates.notes = str(req.body.notes, 300);
  if (Object.keys(updates).length === 0) return res.status(400).json({ success: false, message: 'No updates provided.' });

  const updated = db.updateBooking(req.params.id, updates);
  if (!updated) return res.status(404).json({ success: false, message: 'Booking not found.' });

  broadcastRealtime('booking_updated', { id: updated.id, equipmentName: updated.equipmentName, status: updated.status, endDate: updated.endDate }, { userId: updated.userId });
  broadcastRealtime('admin_booking_updated', updated, { adminOnly: true });

  if (updates.status) {
    const owner = updated.userId ? db.getUserById(updated.userId) : null;
    sendBookingAlertEmail({ eventType: 'STATUS_UPDATE', record: updated, customerEmail: owner?.email || null }).catch(() => {});
  }
  return res.json({ success: true, booking: updated });
});

app.get('/api/admin/inquiries', requireAdmin, (req, res) => {
  res.json({ success: true, inquiries: db.getInquiries() });
});

app.patch('/api/admin/inquiries/:id', requireAdmin, (req, res) => {
  const status = req.body?.status;
  if (!INQUIRY_STATUSES.includes(status)) return res.status(400).json({ success: false, message: 'Invalid inquiry status.' });
  const updated = db.updateInquiryStatus(req.params.id, status);
  if (!updated) return res.status(404).json({ success: false, message: 'Inquiry not found.' });
  broadcastRealtime('admin_inquiry_updated', updated, { adminOnly: true });
  return res.json({ success: true, inquiry: updated });
});

function sanitizeEquipmentPayload(body, existing = null) {
  const b = body || {};
  const name = str(b.name, 140) || existing?.name || '';
  const shortName = str(b.shortName, 80) || existing?.shortName || name;
  const catObj = EQUIPMENT_CATEGORIES.find(c => c.id === b.category);
  const category = catObj ? catObj.id : (existing?.category || 'earthmoving');
  const categoryLabel = str(b.categoryLabel, 50) || catObj?.name || existing?.categoryLabel || 'Heavy Machinery';
  const dailyRate = b.dailyRate !== undefined ? Math.max(0, Number(b.dailyRate) || 0) : (existing?.dailyRate ?? 0);
  const weeklyRate = b.weeklyRate !== undefined ? Math.max(0, Number(b.weeklyRate) || 0) : (existing?.weeklyRate ?? Math.round(dailyRate * 6));
  const monthlyRate = b.monthlyRate !== undefined ? Math.max(0, Number(b.monthlyRate) || 0) : (existing?.monthlyRate ?? Math.round(dailyRate * 21));
  const deposit = b.deposit !== undefined ? Math.max(0, Number(b.deposit) || 0) : (existing?.deposit ?? 10000);
  const operatorRatePerDay = b.operatorRatePerDay !== undefined ? Math.max(0, Number(b.operatorRatePerDay) || 0) : (existing?.operatorRatePerDay ?? 800);
  const image = str(b.image, 300) || existing?.image || 'assets/images/excavator.jpg';
  const badge = str(b.badge, 30) || existing?.badge || 'Ready Stock';
  const fuelType = str(b.fuelType, 60) || existing?.fuelType || 'Diesel';
  const capacity = str(b.capacity, 120) || existing?.capacity || 'Standard Commercial Capacity';
  const idealFor = str(b.idealFor, 240) || existing?.idealFor || 'Construction & industrial sites in Chennai.';
  const available = typeof b.available === 'boolean' ? b.available : (existing ? existing.available !== false : true);
  const expectedReturnDate = b.expectedReturnDate !== undefined ? str(b.expectedReturnDate, 20) : (existing?.expectedReturnDate || '');

  let specs = existing?.specs || {};
  if (b.specs && typeof b.specs === 'object' && !Array.isArray(b.specs)) {
    specs = {};
    for (const [k, v] of Object.entries(b.specs)) {
      const ck = str(k, 60);
      const cv = str(v, 140);
      if (ck && cv) specs[ck] = cv;
    }
  }

  let features = existing?.features || ['Serviced and safety-checked before dispatch', '2-hour breakdown support across Chennai'];
  if (Array.isArray(b.features)) {
    features = b.features.map(f => str(f, 160)).filter(Boolean).slice(0, 10);
  }

  return {
    name,
    shortName,
    category,
    categoryLabel,
    image,
    badge,
    featured: b.featured !== undefined ? Boolean(b.featured) : (existing?.featured ?? false),
    available,
    expectedReturnDate,
    rating: existing?.rating ?? 4.9,
    reviewsCount: existing?.reviewsCount ?? 1,
    dailyRate,
    weeklyRate,
    monthlyRate,
    deposit,
    operatorRatePerDay,
    fuelType,
    capacity,
    specs,
    features,
    idealFor
  };
}

app.post('/api/admin/equipment', requireAdmin, (req, res) => {
  const payload = sanitizeEquipmentPayload(req.body);
  if (!payload.name || payload.dailyRate <= 0) {
    return res.status(400).json({ success: false, message: 'Machine name and positive daily rate are required.' });
  }
  const baseSlug = payload.shortName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'machine';
  const id = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
  const created = db.createEquipment({ id, ...payload });
  broadcastRealtime('fleet_changed', { action: 'created', item: created, equipment: db.getEquipment() });
  return res.json({ success: true, item: created });
});

app.put('/api/admin/equipment/:id', requireAdmin, (req, res) => {
  const existing = db.getEquipmentById(req.params.id);
  if (!existing) return res.status(404).json({ success: false, message: 'Machine not found.' });
  const payload = sanitizeEquipmentPayload(req.body, existing);
  if (!payload.name || payload.dailyRate <= 0) {
    return res.status(400).json({ success: false, message: 'Machine name and positive daily rate are required.' });
  }
  const updated = db.updateEquipment(req.params.id, payload);
  broadcastRealtime('fleet_changed', { action: 'updated', item: updated, equipment: db.getEquipment() });
  return res.json({ success: true, item: updated });
});

app.patch('/api/admin/equipment/:id', requireAdmin, (req, res) => {
  if (!db.getEquipmentById(req.params.id)) {
    return res.status(404).json({ success: false, message: 'Unknown equipment.' });
  }
  const updates = {};
  if (typeof req.body?.available === 'boolean') updates.available = req.body.available;
  if (req.body?.expectedReturnDate !== undefined) updates.expectedReturnDate = str(req.body.expectedReturnDate, 20);
  const updated = db.setEquipmentStatus(req.params.id, updates);
  broadcastRealtime('equipment_updated', updated);
  broadcastRealtime('fleet_changed', { action: 'status', item: db.getEquipmentById(req.params.id), equipment: db.getEquipment() });
  return res.json({ success: true, equipment: updated });
});

app.delete('/api/admin/equipment/:id', requireAdmin, (req, res) => {
  const removed = db.deleteEquipment(req.params.id);
  if (!removed) return res.status(404).json({ success: false, message: 'Machine not found.' });
  broadcastRealtime('fleet_changed', { action: 'deleted', id: req.params.id, equipment: db.getEquipment() });
  return res.json({ success: true, id: req.params.id });
});

app.get('/api/admin/users', requireAdmin, (req, res) => {
  const bookings = db.getBookings();
  const users = db.getUsers().map(u => ({
    ...safeUser(u),
    bookingCount: bookings.filter(b => b.userId === u.id).length
  }));
  res.json({ success: true, total: users.length, users });
});

app.patch('/api/admin/users/:id', requireAdmin, (req, res) => {
  const target = db.getUserById(req.params.id);
  if (!target) return res.status(404).json({ success: false, message: 'User not found.' });
  if (target.role === 'admin') return res.status(400).json({ success: false, message: 'Admin accounts cannot be suspended here.' });
  if (typeof req.body?.disabled !== 'boolean') return res.status(400).json({ success: false, message: 'Invalid request.' });
  const updated = db.updateUser(target.id, { disabled: req.body.disabled });
  if (req.body.disabled) db.removeUserSessions(target.id);
  return res.json({ success: true, user: safeUser(updated) });
});

app.get('/api/admin/system', requireAdmin, (req, res) => {
  const data = db.readDb();
  res.json({
    success: true,
    system: {
      nodeEnv: process.env.NODE_ENV || 'development',
      cloudDb: db.isCloudDbActive(),
      emailLive: isEmailConfigured(),
      smsLive: isSmsConfigured(),
      phoneOtpRequired: phoneOtpRequired(),
      devOtpOnScreen: exposeDevOtp,
      siteUrl: process.env.SITE_URL || '',
      adminEmail: process.env.ADMIN_EMAIL || '',
      uptimeSeconds: Math.round(process.uptime()),
      realtimeClients: sseClients.size,
      deliveryLogs: (data.otpLogs || []).slice(0, 30)
    }
  });
});

// ---------------------------------------------------------------------------------
// 404s
// ---------------------------------------------------------------------------------
app.all('/api/*', (req, res) => {
  res.status(404).json({ success: false, message: 'API endpoint not found.' });
});

app.get('*', (req, res) => {
  // Block dotfiles (/.env, /.git, etc.) and unknown files with extensions
  if (path.basename(req.path).startsWith('.') || path.extname(req.path)) {
    return res.status(404).send('Not found');
  }
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ success: false, message: 'Invalid request data.' });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 MARS Equipment's Chennai Server live at http://localhost:${PORT}`);
  console.log(`📁 Database: ${process.env.DATA_DIR || 'data/'}database.json | env: ${process.env.NODE_ENV || 'development'}`);
  console.log(`✉️  Email OTP: ${isEmailConfigured() ? 'LIVE (SMTP)' : (exposeDevOtp ? 'dev mode (codes shown on screen)' : 'NOT CONFIGURED')} | 📱 SMS OTP: ${isSmsConfigured() ? 'LIVE' : 'not configured'}`);
});
