import pool from '../config/db.js';
import { verifyToken } from '../middleware/auth.js';

export function registerChatSockets(io, onlineUsers) {
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error('Authentication required'));
    }
    try {
      socket.user = verifyToken(token);
      return next();
    } catch {
      return next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.user.id;

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
      io.emit('user_status', { userId, isOnline: true });
    }
    onlineUsers.get(userId).add(socket.id);

    socket.join(`user:${userId}`);
    try {
      const [rows] = await pool.query(
        'SELECT conversation_id FROM conversation_members WHERE user_id = ?',
        [userId]
      );
      for (const row of rows) {
        socket.join(`conversation:${row.conversation_id}`);
      }

      // Mark any pending 'sent' messages in this user's conversations as 'delivered'
      if (rows.length > 0) {
        const convIds = rows.map((r) => r.conversation_id);
        const [updateRes] = await pool.query(
          `UPDATE messages
           SET status = 'delivered'
           WHERE conversation_id IN (?) AND sender_id != ? AND status = 'sent'`,
          [convIds, userId]
        );
        if (updateRes.affectedRows > 0) {
          for (const cid of convIds) {
            io.to(`conversation:${cid}`).emit('messages_delivered', {
              conversationId: cid,
              receiverId: userId,
            });
          }
        }
      }
    } catch (err) {
      console.error('Error joining conversation rooms:', err);
    }

    socket.on('join_conversation', async ({ conversationId }) => {
      try {
        const convId = Number(conversationId);
        if (!convId) return;
        const [rows] = await pool.query(
          'SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
          [convId, userId]
        );
        if (rows.length > 0) {
          socket.join(`conversation:${convId}`);
        }
      } catch (err) {
        console.error('join_conversation error:', err);
      }
    });

    socket.on('mark_read', async (payload) => {
      try {
        const convId = Number(payload?.conversationId);
        if (!convId) return;

        const [membership] = await pool.query(
          'SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
          [convId, userId]
        );
        if (membership.length === 0) return;

        const [res] = await pool.query(
          `UPDATE messages
           SET status = 'read'
           WHERE conversation_id = ? AND sender_id != ? AND status != 'read'`,
          [convId, userId]
        );
        if (res.affectedRows > 0) {
          io.to(`conversation:${convId}`).emit('messages_read', {
            conversationId: convId,
            readerId: userId,
          });
        }
      } catch (err) {
        console.error('mark_read error:', err);
      }
    });

    socket.on('send_message', async (payload, callback) => {
      try {
        const convId = Number(payload?.conversationId);
        const content = payload?.content ? String(payload.content).trim() : null;
        const fileUrl = payload?.fileUrl || null;
        const fileName = payload?.fileName || null;
        const fileType = payload?.fileType || null;
        const fileSize = payload?.fileSize ? Number(payload.fileSize) : null;

        if (!convId || (!content && !fileUrl)) {
          return callback?.({ error: 'Message content or file is required' });
        }

        const [membership] = await pool.query(
          'SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
          [convId, userId]
        );
        if (membership.length === 0) {
          return callback?.({ error: 'Not a member of this conversation' });
        }

        socket.join(`conversation:${convId}`);

        const [members] = await pool.query(
          'SELECT user_id FROM conversation_members WHERE conversation_id = ?',
          [convId]
        );
        const anyRecipientOnline = members.some(
          (m) => m.user_id !== userId && onlineUsers.has(m.user_id)
        );
        const initialStatus = anyRecipientOnline ? 'delivered' : 'sent';

        const [result] = await pool.query(
          `INSERT INTO messages (conversation_id, sender_id, content, file_url, file_name, file_type, file_size, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [convId, userId, content, fileUrl, fileName, fileType, fileSize, initialStatus]
        );

        const [msgRows] = await pool.query(
          `SELECT m.id, m.conversation_id, m.sender_id, m.content,
                  m.file_url, m.file_name, m.file_type, m.file_size, m.status, m.created_at,
                  u.username AS sender_name, u.avatar_color AS sender_avatar_color, u.avatar_url AS sender_avatar_url
           FROM messages m
           INNER JOIN users u ON u.id = m.sender_id
           WHERE m.id = ?
           LIMIT 1`,
          [result.insertId]
        );

        const message = msgRows[0];

        for (const m of members) {
          if (onlineUsers.has(m.user_id)) {
            io.in(`user:${m.user_id}`).socketsJoin(`conversation:${convId}`);
          }
        }

        io.to(`conversation:${convId}`).emit('receive_message', message);
        callback?.({ ok: true, message });
      } catch (err) {
        console.error('send_message error:', err);
        callback?.({ error: 'Failed to send message' });
      }
    });

    socket.on('typing', (payload) => {
      try {
        const conversationId = Number(payload?.conversationId);
        if (!conversationId) return;
        socket.to(`conversation:${conversationId}`).emit('user_typing', {
          conversationId,
          userId,
          username: socket.user?.username ?? 'Someone',
        });
      } catch (err) {
        console.error('typing handler error:', err);
      }
    });

    socket.on('stop_typing', (payload) => {
      try {
        const conversationId = Number(payload?.conversationId);
        if (!conversationId) return;
        socket.to(`conversation:${conversationId}`).emit('user_stop_typing', {
          conversationId,
          userId,
        });
      } catch (err) {
        console.error('stop_typing handler error:', err);
      }
    });

    // Relay WebRTC signaling (offer/answer/ICE candidates) for Private P2P file transfer
    socket.on('p2p_signal', async (payload, callback) => {
      try {
        const targetUserId = Number(payload?.targetUserId);
        const conversationId = Number(payload?.conversationId);
        const signal = payload?.signal;

        if (!targetUserId || !conversationId || !signal) {
          return callback?.({ error: 'Invalid P2P signal payload' });
        }

        const [rows] = await pool.query(
          `SELECT COUNT(*) AS cnt
           FROM conversation_members
           WHERE conversation_id = ? AND user_id IN (?, ?)`,
          [conversationId, userId, targetUserId]
        );
        if ((rows?.[0]?.cnt ?? 0) < 2) {
          return callback?.({ error: 'Both users must be members of this conversation' });
        }

        io.to(`user:${targetUserId}`).emit('p2p_signal', {
          fromUserId: userId,
          fromUsername: socket.user?.username ?? 'User',
          conversationId,
          signal,
        });

        callback?.({ ok: true });
      } catch (err) {
        console.error('p2p_signal error:', err);
        callback?.({ error: 'Failed to relay P2P signal' });
      }
    });

    socket.on('disconnect', () => {
      try {
        const sockets = onlineUsers.get(userId);
        if (sockets) {
          sockets.delete(socket.id);
          if (sockets.size === 0) {
            onlineUsers.delete(userId);
            io.emit('user_status', { userId, isOnline: false });
          }
        }
      } catch (err) {
        console.error('disconnect handler error:', err);
      }
    });
  });
}
