// MARS Equipment's Chennai - Persistent Backend Database Engine (JSON file store)
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { fileURLToPath } from 'url';
import { EQUIPMENT_DATA } from './scripts/equipment-data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// DATA_DIR can point at a persistent disk on the hosting provider (e.g. Render disk)
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const EMPTY_DB = () => ({
  users: [],
  pendingRegistrations: [],
  sessions: [],
  bookings: [],
  inquiries: [],
  equipment: [],
  equipmentStatus: {},
  media: {},
  passwordResets: [],
  otpLogs: []
});

// Demo data is only seeded outside production
function demoSeed() {
  const data = EMPTY_DB();
  data.users = [
    {
      id: 'usr_001',
      name: 'Ramesh Kumar',
      username: 'builder_ramesh',
      email: 'ramesh.infra@gmail.com',
      phone: '+91 98401 23456',
      company: 'Ramesh Infra & Builders Chennai',
      gstin: '33AABCR1234F1Z5',
      passwordHash: bcrypt.hashSync('Chennai@2026', 10),
      isVerified: true,
      isDemo: true,
      role: 'customer',
      createdAt: '2026-01-15T10:30:00.000Z'
    },
    {
      id: 'usr_002',
      name: 'Anand Kumar',
      username: 'contractor_anand',
      email: 'anand.marina@gmail.com',
      phone: '+91 98402 34567',
      company: 'Marina Skylines Ltd',
      gstin: '33AABCM5678G2Z1',
      passwordHash: bcrypt.hashSync('Rental@2026', 10),
      isVerified: true,
      isDemo: true,
      role: 'customer',
      createdAt: '2026-02-10T14:20:00.000Z'
    }
  ];
  data.bookings = [
    {
      id: 'BKG-2026-89101',
      userId: 'usr_001',
      userName: 'Ramesh Kumar',
      equipmentId: 'excavator-210',
      equipmentName: 'Hydra-Force HF-210 Hydraulic Crawler Excavator',
      durationDays: 14,
      zone: 'Sriperumbudur & Oragadam Hub',
      operatorIncluded: true,
      totalAmount: 142000,
      status: 'Active on Site',
      startDate: '2026-08-28',
      endDate: '2026-09-11',
      createdAt: '2026-08-28T09:00:00.000Z'
    },
    {
      id: 'BKG-2026-74202',
      userId: 'usr_001',
      userName: 'Ramesh Kumar',
      equipmentId: 'generator-gentec-125kva',
      equipmentName: 'GenTec 125 kVA Acoustic Silent Diesel Generator',
      durationDays: 7,
      zone: 'Saligramam, Vadapalani & Central Chennai',
      operatorIncluded: false,
      totalAmount: 31860,
      status: 'Completed',
      startDate: '2026-08-10',
      endDate: '2026-08-17',
      createdAt: '2026-08-10T11:30:00.000Z'
    }
  ];
  return data;
}

class Database {
  constructor() {
    this.pool = null;
    this._cache = null;
    this._pgQueue = Promise.resolve();
    this.init();
  }

  init() {
    if (!fs.existsSync(DB_FILE)) {
      const isProd = process.env.NODE_ENV === 'production';
      this.writeDb(isProd ? EMPTY_DB() : demoSeed());
      console.log('📦 Database initialized at:', DB_FILE);
    }
  }

  isCloudDbActive() {
    return Boolean(this.pool);
  }

  async connect() {
    const dbUrl = (process.env.DATABASE_URL || '').trim();
    if (!dbUrl || dbUrl.startsWith('your_') || dbUrl.includes('user:password@')) {
      return false;
    }
    try {
      const useSsl = !dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1');
      this.pool = new pg.Pool({
        connectionString: dbUrl,
        ssl: useSsl ? { rejectUnauthorized: false } : false,
        max: 3,
        connectionTimeoutMillis: 10000
      });
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS mars_store (
          key TEXT PRIMARY KEY,
          value JSONB NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      const res = await this.pool.query('SELECT value FROM mars_store WHERE key = $1', ['main']);
      if (res.rows.length > 0 && res.rows[0].value) {
        this._cache = res.rows[0].value;
        this._writeLocalFile(this._cache);
        console.log('☁️  Connected to Free PostgreSQL Cloud Database (data synced)');
      } else {
        const seed = this.readDb();
        await this.pool.query(
          'INSERT INTO mars_store (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()',
          ['main', JSON.stringify(seed)]
        );
        console.log('☁️  Connected to Free PostgreSQL Cloud Database (initial seed uploaded)');
      }
      return true;
    } catch (err) {
      console.warn('⚠️  PostgreSQL connection failed (falling back to local JSON):', err.message);
      this.pool = null;
      return false;
    }
  }

  _writeLocalFile(data) {
    try {
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.error('Error writing database:', err);
    }
  }

  readDb() {
    if (this._cache) return this._cache;
    try {
      const content = fs.readFileSync(DB_FILE, 'utf8');
      this._cache = JSON.parse(content);
      return this._cache;
    } catch (err) {
      console.error('Error reading database:', err.message);
      try {
        const backup = `${DB_FILE}.corrupt-${Date.now()}`;
        if (fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, backup);
        console.error('Corrupt database copied to', backup);
      } catch {}
      this._cache = EMPTY_DB();
      return this._cache;
    }
  }

  // Atomic local write + async write-through to PostgreSQL when DATABASE_URL is configured
  writeDb(data) {
    this._cache = data;
    this._writeLocalFile(data);
    if (this.pool) {
      const payload = JSON.stringify(data);
      this._pgQueue = this._pgQueue
        .then(() => this.pool.query(
          'INSERT INTO mars_store (key, value, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()',
          ['main', payload]
        ))
        .catch(err => console.error('PostgreSQL sync error:', err.message));
    }
  }

  // --- Uploaded Media Store (persisted in DB so uploads survive free-tier restarts) ---
  saveMedia(id, { mimeType, base64 }) {
    const data = this.readDb();
    if (!data.media) data.media = {};
    data.media[id] = { mimeType, base64, createdAt: new Date().toISOString() };
    this.writeDb(data);
    return id;
  }

  getMedia(id) {
    const data = this.readDb();
    return (data.media || {})[id] || null;
  }

  // --- Startup migration & clean-up -------------------------------------------------
  migrate({ production = false } = {}) {
    const data = this.readDb();
    const base = EMPTY_DB();
    for (const key of Object.keys(base)) {
      if (data[key] === undefined) data[key] = base[key];
    }

    // Seed persistent equipment catalog from defaults on first run
    if (!Array.isArray(data.equipment) || data.equipment.length === 0) {
      data.equipment = JSON.parse(JSON.stringify(EQUIPMENT_DATA)).map(eq => {
        const live = (data.equipmentStatus || {})[eq.id];
        return {
          ...eq,
          available: live && typeof live.available === 'boolean' ? live.available : eq.available,
          expectedReturnDate: live?.expectedReturnDate || ''
        };
      });
    }

    for (const u of data.users) {
      // Never keep plaintext passwords
      if (u.plainPassword !== undefined) {
        if (typeof u.plainPassword === 'string' && u.plainPassword) {
          u.passwordHash = bcrypt.hashSync(u.plainPassword, 10);
        }
        delete u.plainPassword;
      }
      if (!u.role || u.role === 'contractor') u.role = 'customer';
      if (u.id === 'usr_001' || u.id === 'usr_002') u.isDemo = true;
      if (!u.phone) u.phone = '';
    }

    if (production) {
      const demoIds = new Set(data.users.filter(u => u.isDemo).map(u => u.id));
      if (demoIds.size) {
        data.users = data.users.filter(u => !demoIds.has(u.id));
        data.bookings = data.bookings.filter(b => !demoIds.has(b.userId));
        data.sessions = data.sessions.filter(s => !demoIds.has(s.userId));
      }
    }

    const now = Date.now();
    data.sessions = data.sessions.filter(s => !s.expiresAt || new Date(s.expiresAt).getTime() > now);
    data.pendingRegistrations = data.pendingRegistrations.filter(p => p.expiresAt > now);
    data.passwordResets = data.passwordResets.filter(r => r.expiresAt > now);

    // OTP codes must never be stored in logs
    for (const log of data.otpLogs) {
      delete log.emailOtp;
      delete log.phoneOtp;
      delete log.otp;
    }

    this.writeDb(data);
  }

  ensureAdmin({ username, email, password, name, phone, production }) {
    const data = this.readDb();
    const uname = (username || 'admin').toLowerCase();
    let admin = data.users.find(u => u.role === 'admin' && u.username.toLowerCase() === uname);
    let generatedPassword = null;
    let usedDevDefault = false;

    if (!admin) {
      let pwd = password;
      if (!pwd) {
        if (data.users.some(u => u.role === 'admin')) return { created: false, generatedPassword: null, usedDevDefault: false, username: uname };
        if (production) {
          pwd = crypto.randomBytes(9).toString('base64url');
          generatedPassword = pwd;
        } else {
          pwd = 'Admin@MARS2026';
          usedDevDefault = true;
        }
      }
      admin = {
        id: 'adm_' + crypto.randomBytes(4).toString('hex'),
        name: name || "MARS Admin",
        username: uname,
        email: (email || 'admin@marsequipments.local').toLowerCase(),
        phone: phone || '',
        company: "MARS Equipment's Chennai",
        gstin: '',
        passwordHash: bcrypt.hashSync(pwd, 10),
        isVerified: true,
        role: 'admin',
        createdAt: new Date().toISOString()
      };
      data.users.push(admin);
      this.writeDb(data);
      return { created: true, generatedPassword, usedDevDefault, username: uname };
    }

    // Keep admin password in sync with ADMIN_PASSWORD env (lets you rotate it by changing env + restart)
    if (password && !bcrypt.compareSync(password, admin.passwordHash)) {
      admin.passwordHash = bcrypt.hashSync(password, 10);
      admin.updatedAt = new Date().toISOString();
      this.writeDb(data);
      return { created: false, rotated: true, generatedPassword: null, usedDevDefault: false, username: uname };
    }
    return { created: false, generatedPassword: null, usedDevDefault: false, username: uname };
  }

  // --- Users Operations ---
  getUsers() {
    return this.readDb().users || [];
  }

  getUserById(id) {
    return this.getUsers().find(u => u.id === id) || null;
  }

  getUserByIdentifier(identifier) {
    if (typeof identifier !== 'string') return null;
    const clean = identifier.trim().toLowerCase();
    if (!clean) return null;
    const cleanPhone = clean.replace(/\s+/g, '');
    return this.getUsers().find(u =>
      (u.username || '').toLowerCase() === clean ||
      (u.email || '').toLowerCase() === clean ||
      ((u.phone || '').replace(/\s+/g, '') !== '' && (u.phone || '').replace(/\s+/g, '') === cleanPhone)
    ) || null;
  }

  createUser(userData) {
    const data = this.readDb();
    const newUser = {
      id: 'usr_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
      ...userData,
      isVerified: true,
      createdAt: new Date().toISOString()
    };
    data.users.push(newUser);
    this.writeDb(data);
    return newUser;
  }

  updateUser(id, updates) {
    const data = this.readDb();
    const index = data.users.findIndex(u => u.id === id);
    if (index === -1) return null;
    data.users[index] = { ...data.users[index], ...updates, updatedAt: new Date().toISOString() };
    this.writeDb(data);
    return data.users[index];
  }

  // --- Pending OTP Registrations ---
  savePendingRegistration(pendingData) {
    const data = this.readDb();
    data.pendingRegistrations = data.pendingRegistrations.filter(p =>
      p.email.toLowerCase() !== pendingData.email.toLowerCase() &&
      p.username.toLowerCase() !== pendingData.username.toLowerCase()
    );
    data.pendingRegistrations.push(pendingData);
    this.writeDb(data);
    return pendingData;
  }

  getPendingRegistration(email) {
    const data = this.readDb();
    const clean = String(email || '').trim().toLowerCase();
    return data.pendingRegistrations.find(p => p.email.toLowerCase() === clean) || null;
  }

  removePendingRegistration(email) {
    const data = this.readDb();
    const clean = String(email || '').trim().toLowerCase();
    data.pendingRegistrations = data.pendingRegistrations.filter(p => p.email.toLowerCase() !== clean);
    this.writeDb(data);
  }

  // --- Sessions Operations ---
  createSession(userId, token) {
    const data = this.readDb();
    const now = Date.now();
    // purge expired sessions and cap sessions per user (keep newest 8)
    data.sessions = (data.sessions || []).filter(s => !s.expiresAt || new Date(s.expiresAt).getTime() > now);
    const mine = data.sessions.filter(s => s.userId === userId);
    if (mine.length >= 8) {
      const drop = new Set(mine.slice(0, mine.length - 7).map(s => s.token));
      data.sessions = data.sessions.filter(s => !drop.has(s.token));
    }
    const session = {
      token,
      userId,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString()
    };
    data.sessions.push(session);
    this.writeDb(data);
    return session;
  }

  getSession(token) {
    const data = this.readDb();
    const session = (data.sessions || []).find(s => s.token === token) || null;
    if (!session) return null;
    if (session.expiresAt && new Date(session.expiresAt).getTime() < Date.now()) {
      this.removeSession(token);
      return null;
    }
    return session;
  }

  removeSession(token) {
    const data = this.readDb();
    data.sessions = (data.sessions || []).filter(s => s.token !== token);
    this.writeDb(data);
  }

  removeUserSessions(userId, exceptToken = null) {
    const data = this.readDb();
    data.sessions = (data.sessions || []).filter(s => s.userId !== userId || s.token === exceptToken);
    this.writeDb(data);
  }

  // --- Bookings Operations ---
  getBookings(userId = null) {
    const data = this.readDb();
    if (!userId) return data.bookings || [];
    return (data.bookings || []).filter(b => b.userId === userId);
  }

  getBookingById(id) {
    return (this.readDb().bookings || []).find(b => b.id === id) || null;
  }

  createBooking(bookingData) {
    const data = this.readDb();
    if (!data.bookings) data.bookings = [];
    let id;
    do {
      id = `BKG-${new Date().getFullYear()}-${crypto.randomInt(10000, 100000)}`;
    } while (data.bookings.some(b => b.id === id));
    const newBooking = { id, createdAt: new Date().toISOString(), ...bookingData };
    data.bookings.unshift(newBooking);
    this.writeDb(data);
    return newBooking;
  }

  updateBookingStatus(id, status) {
    return this.updateBooking(id, { status });
  }

  updateBooking(id, updates) {
    const data = this.readDb();
    const idx = (data.bookings || []).findIndex(b => b.id === id);
    if (idx === -1) return null;
    data.bookings[idx] = { ...data.bookings[idx], ...updates, updatedAt: new Date().toISOString() };
    this.writeDb(data);
    return data.bookings[idx];
  }

  // --- Guest & Quote Inquiries Operations ---
  getInquiries() {
    return this.readDb().inquiries || [];
  }

  createInquiry(inquiryData) {
    const data = this.readDb();
    if (!data.inquiries) data.inquiries = [];
    let id;
    do {
      id = `INQ-${new Date().getFullYear()}-${crypto.randomInt(10000, 100000)}`;
    } while (data.inquiries.some(i => i.id === id));
    const newInquiry = { id, status: 'New Lead', createdAt: new Date().toISOString(), ...inquiryData };
    data.inquiries.unshift(newInquiry);
    if (data.inquiries.length > 500) data.inquiries = data.inquiries.slice(0, 500);
    this.writeDb(data);
    return newInquiry;
  }

  updateInquiryStatus(id, status) {
    const data = this.readDb();
    const idx = (data.inquiries || []).findIndex(i => i.id === id);
    if (idx === -1) return null;
    data.inquiries[idx] = { ...data.inquiries[idx], status, updatedAt: new Date().toISOString() };
    this.writeDb(data);
    return data.inquiries[idx];
  }

  // --- Live Equipment Catalog & Availability ---
  getEquipment() {
    return this.readDb().equipment || [];
  }

  getEquipmentById(id) {
    return this.getEquipment().find(e => e.id === id) || null;
  }

  createEquipment(item) {
    const data = this.readDb();
    if (!data.equipment) data.equipment = [];
    if (!data.equipmentStatus) data.equipmentStatus = {};
    const record = { ...item, createdAt: new Date().toISOString() };
    data.equipment.push(record);
    data.equipmentStatus[record.id] = {
      available: record.available !== false,
      expectedReturnDate: record.expectedReturnDate || '',
      updatedAt: new Date().toISOString()
    };
    this.writeDb(data);
    return record;
  }

  updateEquipment(id, updates) {
    const data = this.readDb();
    if (!data.equipment) data.equipment = [];
    const idx = data.equipment.findIndex(e => e.id === id);
    if (idx === -1) return null;
    data.equipment[idx] = { ...data.equipment[idx], ...updates, updatedAt: new Date().toISOString() };
    if (!data.equipmentStatus) data.equipmentStatus = {};
    data.equipmentStatus[id] = {
      ...(data.equipmentStatus[id] || {}),
      available: data.equipment[idx].available !== false,
      expectedReturnDate: data.equipment[idx].expectedReturnDate || '',
      updatedAt: new Date().toISOString()
    };
    this.writeDb(data);
    return data.equipment[idx];
  }

  deleteEquipment(id) {
    const data = this.readDb();
    const before = (data.equipment || []).length;
    data.equipment = (data.equipment || []).filter(e => e.id !== id);
    if (data.equipmentStatus) delete data.equipmentStatus[id];
    if (data.equipment.length === before) return false;
    this.writeDb(data);
    return true;
  }

  getEquipmentStatuses() {
    return this.readDb().equipmentStatus || {};
  }

  setEquipmentStatus(equipmentId, updates) {
    const data = this.readDb();
    if (!data.equipmentStatus) data.equipmentStatus = {};
    const prev = data.equipmentStatus[equipmentId] || { available: true };
    data.equipmentStatus[equipmentId] = { ...prev, ...updates, updatedAt: new Date().toISOString() };
    const idx = (data.equipment || []).findIndex(e => e.id === equipmentId);
    if (idx !== -1) {
      data.equipment[idx] = {
        ...data.equipment[idx],
        available: data.equipmentStatus[equipmentId].available,
        expectedReturnDate: data.equipmentStatus[equipmentId].expectedReturnDate || '',
        updatedAt: new Date().toISOString()
      };
    }
    this.writeDb(data);
    return { id: equipmentId, ...data.equipmentStatus[equipmentId] };
  }

  // --- Password Reset Operations ---
  savePasswordReset(resetData) {
    const data = this.readDb();
    if (!data.passwordResets) data.passwordResets = [];
    data.passwordResets = data.passwordResets.filter(r => r.email.toLowerCase() !== resetData.email.toLowerCase());
    data.passwordResets.push(resetData);
    this.writeDb(data);
    return resetData;
  }

  getPasswordReset(email) {
    const data = this.readDb();
    const clean = String(email || '').trim().toLowerCase();
    return (data.passwordResets || []).find(r => r.email.toLowerCase() === clean) || null;
  }

  removePasswordReset(email) {
    const data = this.readDb();
    const clean = String(email || '').trim().toLowerCase();
    data.passwordResets = (data.passwordResets || []).filter(r => r.email.toLowerCase() !== clean);
    this.writeDb(data);
  }

  // --- OTP Delivery Logs (delivery status only - never the codes) ---
  logOtp(logData) {
    const data = this.readDb();
    const { emailOtp, phoneOtp, otp, ...safe } = logData;
    const log = { id: 'otp_' + Date.now().toString(36), timestamp: new Date().toISOString(), ...safe };
    if (!data.otpLogs) data.otpLogs = [];
    data.otpLogs.unshift(log);
    if (data.otpLogs.length > 100) data.otpLogs = data.otpLogs.slice(0, 100);
    this.writeDb(data);
    return log;
  }
}

export const db = new Database();
