import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { authMiddleware } from '../middleware/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CHAT_UPLOADS_DIR = path.resolve(__dirname, '../../uploads/chat');

const router = express.Router();

/**
 * Helper to fetch a single enriched conversation for a user.
 */
async function getConversationForUser(conversationId, userId, onlineUsers) {
  const [convRows] = await pool.query(
    `SELECT c.id, c.is_group, c.name, c.created_by, c.created_at
     FROM conversations c
     INNER JOIN conversation_members cm ON cm.conversation_id = c.id
     WHERE c.id = ? AND cm.user_id = ?
     LIMIT 1`,
    [conversationId, userId]
  );

  if (!convRows?.length) return null;
  const conv = convRows[0];

  const [members] = await pool.query(
    `SELECT u.id, u.username, u.email, u.avatar_color, u.avatar_url, cm.role
     FROM conversation_members cm
     INNER JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id = ?
     ORDER BY u.username ASC`,
    [conversationId]
  );

  const enrichedMembers = (members ?? []).map((m) => ({
    ...m,
    is_online: onlineUsers?.has(m.id) ?? false,
  }));

  const [lastMsgRows] = await pool.query(
    `SELECT m.id, m.sender_id, m.content, m.file_url, m.file_name, m.file_type, m.status, m.created_at, u.username AS sender_name
     FROM messages m
     INNER JOIN users u ON u.id = m.sender_id
     WHERE m.conversation_id = ?
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT 1`,
    [conversationId]
  );

  return {
    ...conv,
    is_group: Boolean(conv?.is_group),
    members: enrichedMembers,
    last_message: lastMsgRows?.[0] ?? null,
  };
}

/**
 * GET /api/conversations
 * Lists all 1-to-1 and group conversations the current user belongs to.
 */
router.get('/', authMiddleware, async (req, res) => {
  try {
    const onlineUsers = req.app.get('onlineUsers');
    const [convIds] = await pool.query(
      `SELECT c.id,
              COALESCE(MAX(m.created_at), c.created_at) AS last_activity
       FROM conversations c
       INNER JOIN conversation_members cm ON cm.conversation_id = c.id
       LEFT JOIN messages m ON m.conversation_id = c.id
       WHERE cm.user_id = ?
       GROUP BY c.id, c.created_at
       ORDER BY last_activity DESC`,
      [req.user.id]
    );

    const conversations = await Promise.all(
      convIds.map((row) => getConversationForUser(row.id, req.user.id, onlineUsers))
    );

    return res.json({ conversations: conversations.filter(Boolean) });
  } catch (err) {
    console.error('List conversations error:', err);
    return res.status(500).json({ error: 'Failed to load conversations' });
  }
});

/**
 * POST /api/conversations
 * - For 1-to-1: pass { targetUserId } -> finds existing 1-to-1 chat or creates a new one immediately.
 * - For group: pass { isGroup: true, name, memberIds: [...] } -> creates a group chat.
 */
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { targetUserId, isGroup, name, memberIds } = req.body ?? {};
    const onlineUsers = req.app.get('onlineUsers');
    const io = req.app.get('io');

    if (!isGroup) {
      const targetId = Number(targetUserId);
      if (!targetId || targetId === req.user.id) {
        return res.status(400).json({ error: 'Valid targetUserId is required' });
      }

      const [targetRows] = await pool.query('SELECT id FROM users WHERE id = ? LIMIT 1', [targetId]);
      if (targetRows.length === 0) {
        return res.status(404).json({ error: 'Target user not found' });
      }

      // Require an accepted chat request before opening a 1-to-1 conversation
      const [acceptedRows] = await pool.query(
        `SELECT id FROM chat_requests
         WHERE status = 'accepted'
           AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
         LIMIT 1`,
        [req.user.id, targetId, targetId, req.user.id]
      );
      if (!acceptedRows?.length) {
        return res.status(403).json({
          error: 'Chat request must be accepted before messaging this user',
        });
      }

      // Check if a 1-to-1 conversation already exists between these two users
      const [existing] = await pool.query(
        `SELECT c.id
         FROM conversations c
         INNER JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
         INNER JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
         WHERE c.is_group = 0
         LIMIT 1`,
        [req.user.id, targetId]
      );

      if (existing.length > 0) {
        const conversation = await getConversationForUser(existing[0].id, req.user.id, onlineUsers);
        return res.json({ conversation, created: false });
      }

      const conn = await pool.getConnection();
      let newConvId;
      try {
        await conn.beginTransaction();
        const [convRes] = await conn.query(
          'INSERT INTO conversations (is_group, name, created_by) VALUES (0, NULL, ?)',
          [req.user.id]
        );
        newConvId = convRes.insertId;

        await conn.query(
          'INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, ?), (?, ?, ?)',
          [newConvId, req.user.id, 'member', newConvId, targetId, 'member']
        );
        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }

      const conversation = await getConversationForUser(newConvId, req.user.id, onlineUsers);

      if (io) {
        io.to(`user:${req.user.id}`).to(`user:${targetId}`).emit('conversation_created', {
          conversationId: newConvId,
        });
      }

      return res.status(201).json({ conversation, created: true });
    }

    // Group chat creation
    const cleanName = (name || '').trim();
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Group name must be at least 2 characters' });
    }

    const uniqueMembers = Array.from(
      new Set([req.user.id, ...(Array.isArray(memberIds) ? memberIds.map(Number).filter(Boolean) : [])])
    );

    if (uniqueMembers.length < 2) {
      return res.status(400).json({ error: 'Select at least 1 other member for a group chat' });
    }

    const conn = await pool.getConnection();
    let groupConvId;
    try {
      await conn.beginTransaction();
      const [convRes] = await conn.query(
        'INSERT INTO conversations (is_group, name, created_by) VALUES (1, ?, ?)',
        [cleanName, req.user.id]
      );
      groupConvId = convRes.insertId;

      const memberValues = uniqueMembers.map((uid) => [
        groupConvId,
        uid,
        uid === req.user.id ? 'admin' : 'member',
      ]);
      await conn.query(
        'INSERT INTO conversation_members (conversation_id, user_id, role) VALUES ?',
        [memberValues]
      );
      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    const conversation = await getConversationForUser(groupConvId, req.user.id, onlineUsers);

    if (io) {
      for (const uid of uniqueMembers) {
        io.to(`user:${uid}`).emit('conversation_created', { conversationId: groupConvId });
      }
    }

    return res.status(201).json({ conversation, created: true });
  } catch (err) {
    console.error('Create conversation error:', err);
    return res.status(500).json({ error: 'Failed to create conversation' });
  }
});

/**
 * GET /api/conversations/:id/messages
 * Fetches message history for a conversation (verifies membership).
 */
router.get('/:id/messages', authMiddleware, async (req, res) => {
  try {
    const conversationId = Number(req.params?.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID' });
    }
    const limit = Math.min(Number(req.query?.limit ?? 60), 100);
    const offset = Math.max(Number(req.query?.offset ?? 0), 0);

    const [membership] = await pool.query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
      [conversationId, req.user.id]
    );
    if (membership.length === 0) {
      return res.status(403).json({ error: 'Access denied to this conversation' });
    }

    const [rows] = await pool.query(
      `SELECT m.id, m.conversation_id, m.sender_id, m.content,
              m.file_url, m.file_name, m.file_type, m.file_size, m.status, m.created_at,
              u.username AS sender_name, u.avatar_color AS sender_avatar_color, u.avatar_url AS sender_avatar_url
       FROM messages m
       INNER JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT ? OFFSET ?`,
      [conversationId, limit, offset]
    );

    return res.json({ messages: rows.reverse() });
  } catch (err) {
    console.error('Fetch messages error:', err);
    return res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

/**
 * DELETE /api/conversations/:id
 * Deletes a group conversation (only group creator or admin).
 */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const conversationId = Number(req.params?.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID' });
    }

    const [convRows] = await pool.query(
      'SELECT id, is_group, created_by FROM conversations WHERE id = ? LIMIT 1',
      [conversationId]
    );
    const conv = convRows?.[0];
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    if (!conv.is_group) {
      return res.status(400).json({ error: 'Only group conversations can be deleted' });
    }

    const [memberRows] = await pool.query(
      'SELECT user_id, role FROM conversation_members WHERE conversation_id = ?',
      [conversationId]
    );

    const currentMember = (memberRows ?? []).find((m) => m.user_id === req.user?.id);
    const isAdmin = conv.created_by === req.user?.id || currentMember?.role === 'admin';
    if (!isAdmin) {
      return res.status(403).json({ error: 'Only the group admin can delete this group' });
    }

    await pool.query('DELETE FROM conversations WHERE id = ?', [conversationId]);

    // Remove the deleted group's uploaded files folder from disk
    const convUploadDir = path.resolve(CHAT_UPLOADS_DIR, String(conversationId));
    if (convUploadDir.startsWith(CHAT_UPLOADS_DIR)) {
      fs.rm(convUploadDir, { recursive: true, force: true }, (rmErr) => {
        if (rmErr) {
          console.error('Failed to cleanup group upload folder:', rmErr);
        }
      });
    }

    const io = req.app.get('io');
    if (io) {
      for (const m of memberRows ?? []) {
        io.to(`user:${m.user_id}`).emit('conversation_deleted', { conversationId });
      }
    }

    return res.json({ ok: true, deletedId: conversationId });
  } catch (err) {
    console.error('Delete group error:', err);
    return res.status(500).json({ error: 'Failed to delete group' });
  }
});

/**
 * DELETE /api/conversations/:id/messages/:messageId
 * Deletes a message (and its shared file on disk if present) for both sides.
 * Allowed for the message sender or a group admin.
 */
router.delete('/:id/messages/:messageId', authMiddleware, async (req, res) => {
  try {
    const conversationId = Number(req.params?.id);
    const messageId = Number(req.params?.messageId);
    if (
      !Number.isInteger(conversationId) ||
      conversationId <= 0 ||
      !Number.isInteger(messageId) ||
      messageId <= 0
    ) {
      return res.status(400).json({ error: 'Invalid conversation or message ID' });
    }

    const [convRows] = await pool.query(
      'SELECT id, is_group, created_by FROM conversations WHERE id = ? LIMIT 1',
      [conversationId]
    );
    const conv = convRows?.[0];
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    const [memberRows] = await pool.query(
      'SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
      [conversationId, req.user?.id]
    );
    const member = memberRows?.[0];
    if (!member) {
      return res.status(403).json({ error: 'Access denied to this conversation' });
    }

    const [msgRows] = await pool.query(
      'SELECT id, sender_id, file_url FROM messages WHERE id = ? AND conversation_id = ? LIMIT 1',
      [messageId, conversationId]
    );
    const msg = msgRows?.[0];
    if (!msg) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const isSender = msg.sender_id === req.user?.id;
    const isGroupAdmin =
      Boolean(conv.is_group) &&
      (conv.created_by === req.user?.id || member.role === 'admin');

    if (!isSender && !isGroupAdmin) {
      return res.status(403).json({ error: 'You can only delete your own messages' });
    }

    await pool.query('DELETE FROM messages WHERE id = ? AND conversation_id = ?', [
      messageId,
      conversationId,
    ]);

    if (msg.file_url && msg.file_url.startsWith('/uploads/chat/')) {
      const relativePath = msg.file_url.replace('/uploads/chat/', '');
      const filePath = path.resolve(CHAT_UPLOADS_DIR, relativePath);
      if (filePath.startsWith(CHAT_UPLOADS_DIR)) {
        fs.unlink(filePath, (unlinkErr) => {
          if (unlinkErr && unlinkErr.code !== 'ENOENT') {
            console.error('Failed to delete shared file from disk:', unlinkErr);
          }
        });
      }
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`conversation:${conversationId}`).emit('message_deleted', {
        conversationId,
        messageId,
      });
    }

    return res.json({ ok: true, conversationId, messageId });
  } catch (err) {
    console.error('Delete message error:', err);
    return res.status(500).json({ error: 'Failed to delete message' });
  }
});

export default router;
