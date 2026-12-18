import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AVATARS_DIR = path.resolve(__dirname, '../../uploads/avatars');

if (!fs.existsSync(AVATARS_DIR)) {
  fs.mkdirSync(AVATARS_DIR, { recursive: true });
}

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const avatarStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      const userId = String(req.user?.id ?? '').replace(/[^0-9]/g, '');
      if (!userId) {
        return cb(new Error('Invalid user for avatar upload'));
      }
      const userDir = path.join(AVATARS_DIR, userId);
      fs.mkdir(userDir, { recursive: true }, (dirErr) => {
        if (dirErr) return cb(dirErr);
        cb(null, userDir);
      });
    } catch (err) {
      cb(err);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file?.originalname ?? '').toLowerCase() || '.png';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadAvatar = multer({
  storage: avatarStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_TYPES.has(file?.mimetype)) {
      return cb(new Error('Only JPG, PNG, WEBP, or GIF images are allowed'));
    }
    return cb(null, true);
  },
});

/**
 * List/search all other registered users so a user can click one to start a 1-to-1 chat
 * or select multiple users for a group chat.
 */
router.get('/', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    const search = String(req.query?.search ?? '').trim();
    const onlineUsers = req.app.get('onlineUsers');

    let query = `
      SELECT u.id, u.username, u.email, u.avatar_color, u.avatar_url,
             cr.id AS request_id,
             cr.sender_id AS request_sender_id,
             cr.status AS raw_request_status
      FROM users u
      LEFT JOIN chat_requests cr
        ON (cr.sender_id = ? AND cr.receiver_id = u.id)
        OR (cr.sender_id = u.id AND cr.receiver_id = ?)
      WHERE u.id != ?
    `;
    const params = [userId, userId, userId];

    if (search) {
      query += ' AND (u.username LIKE ? OR u.email LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY u.username ASC LIMIT 100';

    const [rows] = await pool.query(query, params);
    const users = (rows ?? []).map((u) => {
      let requestStatus = 'none';
      if (u.raw_request_status === 'accepted') {
        requestStatus = 'accepted';
      } else if (u.raw_request_status === 'pending') {
        requestStatus = u.request_sender_id === userId ? 'pending_sent' : 'pending_received';
      } else if (u.raw_request_status === 'declined') {
        requestStatus = u.request_sender_id === userId ? 'declined_by_them' : 'declined_by_me';
      }

      return {
        id: u.id,
        username: u.username,
        email: u.email,
        avatar_color: u.avatar_color,
        avatar_url: u.avatar_url,
        is_online: onlineUsers?.has(u.id) ?? false,
        request_id: u.request_id ?? null,
        request_status: requestStatus,
      };
    });

    return res.json({ users });
  } catch (err) {
    console.error('Users list error:', err);
    return res.status(500).json({ error: 'Failed to fetch users' });
  }
});

/**
 * POST /api/users/avatar
 * Uploads and updates the authenticated user's profile picture.
 */
router.post('/avatar', authMiddleware, (req, res) => {
  uploadAvatar.single('avatar')(req, res, async (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Profile image must be under 5 MB' });
      }
      return res.status(400).json({ error: err.message });
    }
    if (err) {
      return res.status(400).json({ error: err.message || 'Avatar upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }

    const userId = String(req.user?.id ?? '').replace(/[^0-9]/g, '');
    const avatarUrl = `/uploads/avatars/${userId}/${req.file.filename}`;
    try {
      const [existingRows] = await pool.query(
        'SELECT avatar_url FROM users WHERE id = ? LIMIT 1',
        [req.user?.id]
      );
      const oldAvatarUrl = existingRows?.[0]?.avatar_url;

      await pool.query('UPDATE users SET avatar_url = ? WHERE id = ?', [
        avatarUrl,
        req.user?.id,
      ]);

      // Remove previous avatar file if it exists in uploads/avatars
      if (oldAvatarUrl && oldAvatarUrl.startsWith('/uploads/avatars/')) {
        const relativePath = oldAvatarUrl.replace('/uploads/avatars/', '');
        const oldFilePath = path.resolve(AVATARS_DIR, relativePath);
        if (oldFilePath.startsWith(AVATARS_DIR)) {
          fs.unlink(oldFilePath, (unlinkErr) => {
            if (unlinkErr && unlinkErr.code !== 'ENOENT') {
              console.error('Old avatar cleanup error:', unlinkErr);
            }
          });
        }
      }

      const io = req.app.get('io');
      if (io) {
        io.emit('user_avatar_updated', {
          userId: req.user?.id,
          avatarUrl,
        });
      }

      return res.json({ avatar_url: avatarUrl });
    } catch (dbErr) {
      console.error('Update avatar error:', dbErr);
      return res.status(500).json({ error: 'Failed to save profile picture' });
    }
  });
});

export default router;
