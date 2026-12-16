import express from 'express';
import pool from '../config/db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

/**
 * List/search all other registered users so a user can click one to start a 1-to-1 chat
 * or select multiple users for a group chat.
 */
router.get('/', authMiddleware, async (req, res) => {
  try {
    const search = String(req.query?.search ?? '').trim();
    const onlineUsers = req.app.get('onlineUsers');

    let query = `
      SELECT id, username, email, avatar_color
      FROM users
      WHERE id != ?
    `;
    const params = [req.user?.id];

    if (search) {
      query += ' AND (username LIKE ? OR email LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY username ASC LIMIT 100';

    const [rows] = await pool.query(query, params);
    const users = (rows ?? []).map((u) => ({
      ...u,
      is_online: onlineUsers?.has(u.id) ?? false,
    }));

    return res.json({ users });
  } catch (err) {
    console.error('Users list error:', err);
    return res.status(500).json({ error: 'Failed to fetch users' });
  }
});

export default router;
