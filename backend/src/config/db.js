import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const DB_NAME = process.env.DB_NAME || 'chat_room';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: DB_NAME,
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

/**
 * Ensures the MySQL database and required tables exist on startup.
 */
export async function initDb() {
  const bootstrapConn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    charset: 'utf8mb4',
  });

  try {
    await bootstrapConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await bootstrapConn.end();
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      username VARCHAR(60) NOT NULL,
      email VARCHAR(191) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      avatar_color VARCHAR(20) NOT NULL DEFAULT '#6366f1',
      avatar_url VARCHAR(512) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_users_username (username),
      UNIQUE KEY uq_users_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Auto-migrate existing users table to add avatar_url if missing
  const [avatarCol] = await pool.query(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'avatar_url'
     LIMIT 1`,
    [DB_NAME]
  );
  if (avatarCol.length === 0) {
    await pool.query('ALTER TABLE users ADD COLUMN avatar_url VARCHAR(512) NULL AFTER avatar_color');
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversations (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      is_group TINYINT(1) NOT NULL DEFAULT 0,
      name VARCHAR(120) NULL,
      created_by INT UNSIGNED NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_conversations_created_by (created_by),
      CONSTRAINT fk_conversations_created_by
        FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id INT UNSIGNED NOT NULL,
      user_id INT UNSIGNED NOT NULL,
      role ENUM('admin', 'member') NOT NULL DEFAULT 'member',
      joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (conversation_id, user_id),
      KEY idx_cm_user_id (user_id),
      CONSTRAINT fk_cm_conversation
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
      CONSTRAINT fk_cm_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      conversation_id INT UNSIGNED NOT NULL,
      sender_id INT UNSIGNED NOT NULL,
      content TEXT NULL,
      file_url VARCHAR(512) NULL,
      file_name VARCHAR(255) NULL,
      file_type VARCHAR(120) NULL,
      file_size INT UNSIGNED NULL,
      status ENUM('sent', 'delivered', 'read') NOT NULL DEFAULT 'sent',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_messages_conv_created (conversation_id, created_at),
      KEY idx_messages_sender (sender_id),
      CONSTRAINT fk_messages_conversation
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
      CONSTRAINT fk_messages_sender
        FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Auto-migrate existing messages table to add status if missing
  const [statusCol] = await pool.query(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'status'
     LIMIT 1`,
    [DB_NAME]
  );
  if (statusCol.length === 0) {
    await pool.query(
      "ALTER TABLE messages ADD COLUMN status ENUM('sent', 'delivered', 'read') NOT NULL DEFAULT 'sent' AFTER file_size"
    );
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_requests (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      sender_id INT UNSIGNED NOT NULL,
      receiver_id INT UNSIGNED NOT NULL,
      status ENUM('pending', 'accepted', 'declined') NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_chat_request_pair (sender_id, receiver_id),
      KEY idx_cr_receiver_status (receiver_id, status),
      CONSTRAINT fk_cr_sender
        FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
      CONSTRAINT fk_cr_receiver
        FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Auto-seed accepted requests for any pre-existing 1-to-1 conversations
  await pool.query(`
    INSERT IGNORE INTO chat_requests (sender_id, receiver_id, status)
    SELECT LEAST(cm1.user_id, cm2.user_id), GREATEST(cm1.user_id, cm2.user_id), 'accepted'
    FROM conversations c
    INNER JOIN conversation_members cm1 ON cm1.conversation_id = c.id
    INNER JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm1.user_id < cm2.user_id
    WHERE c.is_group = 0
      AND NOT EXISTS (
        SELECT 1 FROM chat_requests cr
        WHERE (cr.sender_id = cm1.user_id AND cr.receiver_id = cm2.user_id)
           OR (cr.sender_id = cm2.user_id AND cr.receiver_id = cm1.user_id)
      )
  `);
}

export default pool;
