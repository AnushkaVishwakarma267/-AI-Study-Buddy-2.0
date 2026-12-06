const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { OAuth2Client } = require('google-auth-library');
const db = require('../db/database');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'studybuddy_super_secret_2026';
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID || '');

function isValidGmail(email) {
  return /^[a-zA-Z0-9._%+-]+@gmail\.com$/i.test(String(email || '').trim());
}

function createToken(user) {
  return jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, {
    expiresIn: '7d',
  });
}

async function sendOtpEmail(toEmail, otp) {
  console.log(`\n🔐 [GMAIL OTP] ${toEmail} ke liye verification code hai: ${otp}\n`);

  if (!process.env.SMTP_EMAIL || !process.env.SMTP_APP_PASSWORD) return;

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.SMTP_EMAIL,
      pass: process.env.SMTP_APP_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: `"AI Study Buddy" <${process.env.SMTP_EMAIL}>`,
    to: toEmail,
    subject: 'Verify your Gmail - AI Study Buddy OTP',
    html: `<h2>Your Verification OTP: <b>${otp}</b></h2><p>Valid for 10 minutes.</p>`,
  });
}

// 1. SIGN UP (Name + Gmail + Set Password -> OTP bhejega)
router.post('/signup', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, Gmail aur Password teeno zaroori hain.' });
    }
    if (!isValidGmail(email)) {
      return res.status(400).json({ error: 'Sirf valid @gmail.com address hi allowed hai.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password kam se kam 6 characters ka hona chahiye.' });
    }

    const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (existing && existing.is_verified === 1) {
      return res.status(409).json({ error: 'Yeh Gmail pehle se registered hai. Please Login karein.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const otpExpires = Date.now() + 10 * 60 * 1000;

    if (existing) {
      db.prepare(
        'UPDATE users SET name = ?, password_hash = ?, otp_code = ?, otp_expires_at = ? WHERE email = ?'
      ).run(name, passwordHash, otp, otpExpires, email);
    } else {
      db.prepare(
        'INSERT INTO users (name, email, password_hash, is_verified, otp_code, otp_expires_at) VALUES (?, ?, ?, 0, ?, ?)'
      ).run(name, email, passwordHash, otp, otpExpires);
    }

    await sendOtpEmail(email, otp);
    res.json({ requiresOtp: true, email, message: 'OTP sent to your Gmail (check terminal/inbox).' });
  } catch (err) {
    console.error('Signup Error:', err);
    res.status(500).json({ error: 'Signup mein error aaya.' });
  }
});

// 2. VERIFY OTP
router.post('/verify-otp', (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const otp = String(req.body.otp || '').trim();

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || user.otp_code !== otp || Date.now() > user.otp_expires_at) {
      return res.status(400).json({ error: 'Galat ya expire ho chuka OTP.' });
    }

    db.prepare('UPDATE users SET is_verified = 1, otp_code = NULL, otp_expires_at = NULL WHERE id = ?').run(user.id);
    res.json({ token: createToken(user), user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ error: 'OTP verify nahi ho paya.' });
  }
});

// 3. LOGIN (Gmail + Password)
router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || user.is_verified !== 1) {
      return res.status(404).json({ error: 'Verified account nahi mila. Pehle Sign Up karein.' });
    }
    if (!user.password_hash) {
      return res.status(400).json({ error: 'Yeh account Google Sign-In se bana hai. Continue with Google use karein.' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Galat password.' });
    }

    res.json({ token: createToken(user), user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ error: 'Login error.' });
  }
});

// 4. CONTINUE WITH GOOGLE
router.post('/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(400).json({ error: 'GOOGLE_CLIENT_ID abhi .env mein set nahi hai.' });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const email = payload.email.toLowerCase();
    const name = payload.name || email.split('@')[0];

    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) {
      const info = db
        .prepare('INSERT INTO users (name, email, google_id, is_verified) VALUES (?, ?, ?, 1)')
        .run(name, email, payload.sub);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    } else if (user.is_verified === 0) {
      db.prepare('UPDATE users SET is_verified = 1, google_id = ? WHERE id = ?').run(payload.sub, user.id);
    }

    res.json({ token: createToken(user), user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    console.error('Google Auth Error:', err);
    res.status(401).json({ error: 'Google Sign-In verify nahi ho paya.' });
  }
});

// 5. PUBLIC CONFIG & CURRENT USER CHECK
router.get('/config', (req, res) => {
  res.json({ googleClientId: process.env.GOOGLE_CLIENT_ID || '' });
});

router.get('/me', (req, res) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  try {
    res.json({ user: jwt.verify(token, JWT_SECRET) });
  } catch {
    res.status(401).json({ error: 'Session expired' });
  }
});

module.exports = router;