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
const CHAT_UPLOADS_DIR = path.resolve(__dirname, '../../uploads/chat');

if (!fs.existsSync(CHAT_UPLOADS_DIR)) {
  fs.mkdirSync(CHAT_UPLOADS_DIR, { recursive: true });
}

const MAX_FILE_SIZE_BYTES = Number(process.env.MAX_FILE_SIZE_MB || 20) * 1024 * 1024;
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.msi', '.vbs', '.ps1',
  '.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs',
  '.php', '.jsp', '.asp', '.aspx',
]);

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      const convId = String(req.conversationId ?? '').replace(/[^0-9]/g, '');
      if (!convId) {
        return cb(new Error('Valid conversationId is required'));
      }
      const convDir = path.join(CHAT_UPLOADS_DIR, convId);
      fs.mkdir(convDir, { recursive: true }, (dirErr) => {
        if (dirErr) return cb(dirErr);
        cb(null, convDir);
      });
    } catch (err) {
      cb(err);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file?.originalname ?? '').toLowerCase();
    const uniqueName = `${crypto.randomUUID()}${ext}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file?.originalname ?? '').toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
      return cb(new Error('Executable files are not allowed for security reasons'));
    }
    return cb(null, true);
  },
});

async function verifyConversationMember(req, res, next) {
  try {
    const conversationId = Number(req.query?.conversationId ?? req.body?.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Valid conversationId is required for file upload' });
    }

    const [rows] = await pool.query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
      [conversationId, req.user?.id]
    );
    if (!rows?.length) {
      return res.status(403).json({ error: 'Access denied to upload to this conversation' });
    }

    req.conversationId = conversationId;
    return next();
  } catch (err) {
    console.error('Upload membership check error:', err);
    return res.status(500).json({ error: 'Failed to verify conversation membership' });
  }
}

router.post('/', authMiddleware, verifyConversationMember, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          error: `File too large. Max size is ${process.env.MAX_FILE_SIZE_MB || 20} MB`,
        });
      }
      return res.status(400).json({ error: err.message });
    }
    if (err) {
      return res.status(400).json({ error: err.message || 'File upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    return res.status(201).json({
      fileUrl: `/uploads/chat/${req.conversationId}/${req.file.filename}`,
      fileName: req.file.originalname,
      fileType: req.file.mimetype,
      fileSize: req.file.size,
    });
  });
});

export default router;
