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

    // Track active sockets per user (supports multiple browser tabs)
    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
      io.emit('user_status', { userId, isOnline: true });
    }
    onlineUsers.get(userId).add(socket.id);

    // Join personal room and all existing conversation rooms
    socket.join(`user:${userId}`);
    try {
      const [rows] = await pool.query(
        'SELECT conversation_id FROM conversation_members WHERE user_id = ?',
        [userId]
      );
      for (const row of rows) {
        socket.join(`conversation:${row.conversation_id}`);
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

        // Ensure sender is in the room
        socket.join(`conversation:${convId}`);

        const [result] = await pool.query(
          `INSERT INTO messages (conversation_id, sender_id, content, file_url, file_name, file_type, file_size)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [convId, userId, content, fileUrl, fileName, fileType, fileSize]
        );

        const [msgRows] = await pool.query(
          `SELECT m.id, m.conversation_id, m.sender_id, m.content,
                  m.file_url, m.file_name, m.file_type, m.file_size, m.created_at,
                  u.username AS sender_name, u.avatar_color AS sender_avatar_color
           FROM messages m
           INNER JOIN users u ON u.id = m.sender_id
           WHERE m.id = ?
           LIMIT 1`,
          [result.insertId]
        );

        const message = msgRows[0];

        // Also make sure any online member who hasn't joined this room yet gets notified
        const [members] = await pool.query(
          'SELECT user_id FROM conversation_members WHERE conversation_id = ?',
          [convId]
        );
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
