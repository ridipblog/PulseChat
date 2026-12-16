import express from 'express';
import bcrypt from 'bcrypt';
import pool from '../config/db.js';
import { authMiddleware, signToken } from '../middleware/auth.js';

const router = express.Router();

const AVATAR_COLORS = [
  '#6366f1', '#ec4899', '#14b8a6', '#f59e0b',
  '#8b5cf6', '#06b6d4', '#10b981', '#f43f5e',
];

router.post('/register', async (req, res) => {
  try {
    const { username, email, password } = req.body ?? {};
    const cleanUsername = String(username ?? '').trim();
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const rawPassword = String(password ?? '');

    if (!cleanUsername || cleanUsername.length < 2 || cleanUsername.length > 60) {
      return res.status(400).json({ error: 'Name must be between 2 and 60 characters' });
    }
    if (!/^[\p{L}\p{N} ._-]{2,60}$/u.test(cleanUsername)) {
      return res.status(400).json({
        error: 'Name can only contain letters, numbers, spaces, dots, underscores, or hyphens',
      });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    if (!rawPassword || rawPassword.length < 6 || rawPassword.length > 100) {
      return res.status(400).json({ error: 'Password must be between 6 and 100 characters' });
    }
    if (!/(?=.*[A-Za-z])(?=.*\d)/.test(rawPassword)) {
      return res.status(400).json({
        error: 'Password must include at least one letter and one number',
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1',
      [cleanEmail, cleanUsername]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Username or email is already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const [result] = await pool.query(
      'INSERT INTO users (username, email, password_hash, avatar_color) VALUES (?, ?, ?, ?)',
      [cleanUsername, cleanEmail, passwordHash, avatarColor]
    );

    const user = {
      id: result.insertId,
      username: cleanUsername,
      email: cleanEmail,
      avatar_color: avatarColor,
      avatar_url: null,
    };

    const token = signToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Failed to register user' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const rawPassword = String(password ?? '');

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    if (!rawPassword || rawPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const [rows] = await pool.query(
      'SELECT id, username, email, password_hash, avatar_color, avatar_url FROM users WHERE email = ? LIMIT 1',
      [cleanEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const userRow = rows?.[0];
    if (!userRow) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const valid = await bcrypt.compare(password, userRow.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = {
      id: userRow.id,
      username: userRow.username,
      email: userRow.email,
      avatar_color: userRow.avatar_color,
      avatar_url: userRow.avatar_url ?? null,
    };

    const token = signToken(user);
    return res.json({ token, user });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Failed to login' });
  }
});

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, username, email, avatar_color, avatar_url, created_at FROM users WHERE id = ? LIMIT 1',
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.json({ user: rows[0] });
  } catch (err) {
    console.error('Auth me error:', err);
    return res.status(500).json({ error: 'Failed to load profile' });
  }
});

export default router;
