
/* OFFLINE Brand — Express server */
const path = require('path');
const fs = require('fs');
const fsp = require('fs').promises;
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Security + logging
app.use(helmet());
app.use(morgan('dev'));

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiting basic
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
app.use('/api/', apiLimiter);

// Static files
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (/\.(css|js|svg|png|jpg|jpeg|webp|ico)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800'); // 7 days
    }
  }
}));

// --- Simple JSON "DB"
const DB_DIR = path.join(__dirname, 'db');
const USERS_FILE = path.join(DB_DIR, 'users.json');
const CONTACTS_FILE = path.join(DB_DIR, 'contacts.json');

async function ensureDb() {
  await fsp.mkdir(DB_DIR, { recursive: true });
  for (const f of [USERS_FILE, CONTACTS_FILE]) {
    try {
      await fsp.access(f);
    } catch {
      await fsp.writeFile(f, '[]\n', 'utf-8');
    }
  }
}

async function readJson(file) {
  const raw = await fsp.readFile(file, 'utf-8');
  try { return JSON.parse(raw); } catch { return []; }
}

async function writeJsonAtomic(file, data) {
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf-8');
  await fsp.rename(tmp, file);
}

// --- Routes
app.get('/config', (req, res) => {
  res.json({
    paypalClientId: process.env.PAYPAL_CLIENT_ID || null,
    mpesaEnabled: !!(process.env.MPESA_CONSUMER_KEY && process.env.MPESA_CONSUMER_SECRET && process.env.MPESA_SHORT_CODE && process.env.MPESA_PASSKEY)
  });
});

app.post('/api/subscribe', async (req, res) => {
  const { email, tier, paymentMethod, phone } = req.body || {};
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ ok: false, error: 'Invalid email' });
  }
  const allowedTiers = ['premium', 'vip'];
  if (!allowedTiers.includes(tier)) {
    return res.status(400).json({ ok: false, error: 'Invalid tier' });
  }
  const allowedPay = ['mpesa', 'paypal'];
  if (!allowedPay.includes(paymentMethod)) {
    return res.status(400).json({ ok: false, error: 'Invalid payment method' });
  }

  await ensureDb();
  const users = await readJson(USERS_FILE);
  const newUser = {
    email,
    tier,
    paymentMethod,
    phone: phone || null,
    date: new Date().toISOString(),
    userAgent: req.headers['user-agent'] || null,
    ip: req.ip
  };
  users.push(newUser);
  await writeJsonAtomic(USERS_FILE, users);

  // Simulated payments (safe defaults).
  if (paymentMethod === 'mpesa') {
    const mpesaEnabled = !!(process.env.MPESA_CONSUMER_KEY && process.env.MPESA_CONSUMER_SECRET && process.env.MPESA_SHORT_CODE && process.env.MPESA_PASSKEY);
    if (!mpesaEnabled) {
      return res.json({ ok: true, status: 'Simulated M‑Pesa flow (configure .env to enable live STK push).' });
    }
    // In production, trigger STK push here with Safaricom API.
    return res.json({ ok: true, status: 'M‑Pesa request initiated. Check your phone.' });
  } else if (paymentMethod === 'paypal') {
    return res.json({ ok: true, status: 'Proceeding to PayPal…' });
  }
});

app.post('/api/contact', async (req, res) => {
  const { email, message, hp_confirm } = req.body || {};
  // Honeypot trap
  if (hp_confirm) return res.status(200).json({ ok: true, status: 'Thanks!' });
  if (!email || !message) return res.status(400).json({ ok: false, error: 'Email and message required' });

  await ensureDb();
  const contacts = await readJson(CONTACTS_FILE);
  contacts.push({ email, message, date: new Date().toISOString() });
  await writeJsonAtomic(CONTACTS_FILE, contacts);
  res.json({ ok: true, status: 'Message received. We’ll reply soon.' });
});

// Fallback to index.html for unknown routes (single-page routing friendliness)
app.get('*', (req, res, next) => {
  const allowed = ['/index.html', '/subscribe.html', '/404.html'];
  if (req.path.startsWith('/api') || req.path.startsWith('/config')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(4000, () => {
  console.log("OFFLINE server running at http://localhost:4000");
});

