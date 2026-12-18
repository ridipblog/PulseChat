import express from 'express';
import pool from '../config/db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

/**
 * GET /api/requests
 * Lists incoming and outgoing pending chat requests for the current user.
 */
router.get('/', authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    const onlineUsers = req.app.get('onlineUsers');

    const [incomingRows] = await pool.query(
      `SELECT cr.id, cr.sender_id, cr.receiver_id, cr.status, cr.created_at,
              u.username, u.email, u.avatar_color, u.avatar_url
       FROM chat_requests cr
       INNER JOIN users u ON u.id = cr.sender_id
       WHERE cr.receiver_id = ? AND cr.status = 'pending'
       ORDER BY cr.created_at DESC`,
      [userId]
    );

    const [outgoingRows] = await pool.query(
      `SELECT cr.id, cr.sender_id, cr.receiver_id, cr.status, cr.created_at,
              u.username, u.email, u.avatar_color, u.avatar_url
       FROM chat_requests cr
       INNER JOIN users u ON u.id = cr.receiver_id
       WHERE cr.sender_id = ? AND cr.status = 'pending'
       ORDER BY cr.created_at DESC`,
      [userId]
    );

    const incoming = (incomingRows ?? []).map((r) => ({
      ...r,
      is_online: onlineUsers?.has(r.sender_id) ?? false,
    }));

    const outgoing = (outgoingRows ?? []).map((r) => ({
      ...r,
      is_online: onlineUsers?.has(r.receiver_id) ?? false,
    }));

    return res.json({ incoming, outgoing });
  } catch (err) {
    console.error('List chat requests error:', err);
    return res.status(500).json({ error: 'Failed to load chat requests' });
  }
});

/**
 * POST /api/requests
 * Sends a chat request to targetUserId.
 */
router.post('/', authMiddleware, async (req, res) => {
  try {
    const senderId = req.user?.id;
    const targetUserId = Number(req.body?.targetUserId);

    if (!Number.isInteger(targetUserId) || targetUserId <= 0 || targetUserId === senderId) {
      return res.status(400).json({ error: 'Valid targetUserId is required' });
    }

    const [targetRows] = await pool.query(
      'SELECT id, username, email, avatar_color, avatar_url FROM users WHERE id = ? LIMIT 1',
      [targetUserId]
    );
    const targetUser = targetRows?.[0];
    if (!targetUser) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    const [existingRows] = await pool.query(
      `SELECT id, sender_id, receiver_id, status
       FROM chat_requests
       WHERE (sender_id = ? AND receiver_id = ?)
          OR (sender_id = ? AND receiver_id = ?)
       LIMIT 1`,
      [senderId, targetUserId, targetUserId, senderId]
    );

    const existing = existingRows?.[0];
    if (existing) {
      if (existing.status === 'accepted') {
        return res.status(409).json({ error: 'You are already connected with this user' });
      }
      if (existing.status === 'pending') {
        return res.status(409).json({
          error:
            existing.sender_id === senderId
              ? 'Chat request already sent'
              : 'This user already sent you a request — check your Requests tab',
        });
      }
      if (existing.status === 'declined' && existing.sender_id === senderId) {
        return res.status(403).json({ error: 'Your previous request was declined by this user' });
      }
    }

    let requestId;
    if (existing && existing.status === 'declined' && existing.receiver_id === senderId) {
      // Previously declined by current user; allow them to initiate a new request back
      await pool.query(
        'UPDATE chat_requests SET sender_id = ?, receiver_id = ?, status = ? WHERE id = ?',
        [senderId, targetUserId, 'pending', existing.id]
      );
      requestId = existing.id;
    } else {
      const [insertRes] = await pool.query(
        'INSERT INTO chat_requests (sender_id, receiver_id, status) VALUES (?, ?, ?)',
        [senderId, targetUserId, 'pending']
      );
      requestId = insertRes.insertId;
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${targetUserId}`).emit('request_received', {
        requestId,
        senderId,
        senderName: req.user?.username,
      });
    }

    return res.status(201).json({
      request: {
        id: requestId,
        sender_id: senderId,
        receiver_id: targetUserId,
        status: 'pending',
      },
    });
  } catch (err) {
    console.error('Send chat request error:', err);
    return res.status(500).json({ error: 'Failed to send chat request' });
  }
});

/**
 * PATCH /api/requests/:id
 * Accepts or declines an incoming pending chat request.
 */
router.patch('/:id', authMiddleware, async (req, res) => {
  try {
    const requestId = Number(req.params?.id);
    const action = req.body?.action;
    const userId = req.user?.id;

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'Invalid request ID' });
    }
    if (action !== 'accept' && action !== 'decline') {
      return res.status(400).json({ error: "Action must be 'accept' or 'decline'" });
    }

    const [rows] = await pool.query(
      'SELECT id, sender_id, receiver_id, status FROM chat_requests WHERE id = ? LIMIT 1',
      [requestId]
    );
    const chatReq = rows?.[0];
    if (!chatReq) {
      return res.status(404).json({ error: 'Chat request not found' });
    }
    if (chatReq.receiver_id !== userId) {
      return res.status(403).json({ error: 'Only the recipient can respond to this request' });
    }
    if (chatReq.status !== 'pending') {
      return res.status(409).json({ error: `Request is already ${chatReq.status}` });
    }

    const io = req.app.get('io');

    if (action === 'decline') {
      await pool.query("UPDATE chat_requests SET status = 'declined' WHERE id = ?", [requestId]);
      if (io) {
        io.to(`user:${chatReq.sender_id}`).emit('request_declined', {
          requestId,
          receiverId: userId,
        });
      }
      return res.json({ ok: true, status: 'declined' });
    }

    // Accept: update request status and ensure 1-to-1 conversation exists
    const conn = await pool.getConnection();
    let conversationId;
    try {
      await conn.beginTransaction();

      await conn.query("UPDATE chat_requests SET status = 'accepted' WHERE id = ?", [requestId]);

      const [existingConv] = await conn.query(
        `SELECT c.id
         FROM conversations c
         INNER JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
         INNER JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
         WHERE c.is_group = 0
         LIMIT 1`,
        [chatReq.sender_id, chatReq.receiver_id]
      );

      if (existingConv?.length > 0) {
        conversationId = existingConv[0].id;
      } else {
        const [convRes] = await conn.query(
          'INSERT INTO conversations (is_group, name, created_by) VALUES (0, NULL, ?)',
          [chatReq.sender_id]
        );
        conversationId = convRes.insertId;

        await conn.query(
          'INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, ?), (?, ?, ?)',
          [conversationId, chatReq.sender_id, 'member', conversationId, chatReq.receiver_id, 'member']
        );
      }

      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    if (io) {
      io.to(`user:${chatReq.sender_id}`)
        .to(`user:${chatReq.receiver_id}`)
        .emit('request_accepted', {
          requestId,
          conversationId,
          senderId: chatReq.sender_id,
          receiverId: chatReq.receiver_id,
        });
    }

    return res.json({ ok: true, status: 'accepted', conversationId });
  } catch (err) {
    console.error('Respond chat request error:', err);
    return res.status(500).json({ error: 'Failed to respond to chat request' });
  }
});

/**
 * DELETE /api/requests/:id
 * Cancels an outgoing pending chat request.
 */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const requestId = Number(req.params?.id);
    const userId = req.user?.id;

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'Invalid request ID' });
    }

    const [rows] = await pool.query(
      'SELECT id, sender_id, receiver_id, status FROM chat_requests WHERE id = ? LIMIT 1',
      [requestId]
    );
    const chatReq = rows?.[0];
    if (!chatReq) {
      return res.status(404).json({ error: 'Chat request not found' });
    }
    if (chatReq.sender_id !== userId) {
      return res.status(403).json({ error: 'Only the sender can cancel this request' });
    }
    if (chatReq.status !== 'pending') {
      return res.status(409).json({ error: 'Only pending requests can be cancelled' });
    }

    await pool.query('DELETE FROM chat_requests WHERE id = ?', [requestId]);

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${chatReq.receiver_id}`).emit('request_cancelled', {
        requestId,
        senderId: userId,
      });
    }

    return res.json({ ok: true, deletedId: requestId });
  } catch (err) {
    console.error('Cancel chat request error:', err);
    return res.status(500).json({ error: 'Failed to cancel chat request' });
  }
});

export default router;
