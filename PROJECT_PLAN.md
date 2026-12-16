# Real-Time Chat & File Sharing Application — Project Plan

## 1. Overview
A self-hosted real-time messaging web application supporting user registration/login, 1-to-1 private chat, group chat, and file sharing—hosted completely on an **Oracle Cloud Free Tier VPS** with **no third-party messaging or storage services**.

---

## 2. Tech Stack

| Layer | Choice | Purpose |
| :--- | :--- | :--- |
| **Language** | TypeScript (or JavaScript) | Shared types/contracts across frontend and backend |
| **Frontend** | React + Vite + Tailwind CSS | Fast SPA UI for auth, chat list, group management, and file previews |
| **Backend** | Node.js + Express | REST API (auth, user search, chat history, file upload) |
| **Real-Time** | Socket.IO | Instant 1-to-1 & group messaging, typing indicators, online status |
| **File Sharing** | **Option A: `multer` + Local VPS Disk** | Self-hosted file uploads stored on the Oracle VPS disk and served via Express/Nginx |
| **Database** | MySQL + Prisma (or `mysql2`) | Persistent storage for users, conversations, group members, and messages |
| **Authentication** | `jsonwebtoken` (JWT) + `bcrypt` | Secure password hashing and token-based REST + Socket.IO auth |
| **Reverse Proxy** | Nginx (or Caddy) | HTTPS/SSL termination, serving static frontend & `/uploads`, proxying API & WebSockets |

---

## 3. Core Architecture

```text
Browser (React + Vite)
   │
   ├── HTTPS (REST API & File Uploads) ──▶ Nginx (SSL + Reverse Proxy)
   │                                            │
   └── WSS (Socket.IO Real-Time) ───────────────┴──▶ Node.js + Express Server
                                                         ├── MySQL (Users, Chats, Messages)
                                                         └── VPS Disk (/uploads) via Multer
```

---

## 4. Database Schema (MySQL — `utf8mb4`)

1. **`users`**
   - `id` (UUID / Serial PK)
   - `username` (unique)
   - `email` (unique)
   - `password_hash`
   - `avatar_url` (nullable)
   - `created_at`

2. **`conversations`** *(handles both 1-to-1 and group chats)*
   - `id` (UUID / Serial PK)
   - `is_group` (boolean)
   - `name` (nullable, used for group chats)
   - `created_by` (FK -> `users.id`)
   - `created_at`

3. **`conversation_members`**
   - `conversation_id` (FK -> `conversations.id`)
   - `user_id` (FK -> `users.id`)
   - `role` (`admin` | `member`)
   - `joined_at`

4. **`messages`**
   - `id` (UUID / Serial PK)
   - `conversation_id` (FK -> `conversations.id`)
   - `sender_id` (FK -> `users.id`)
   - `content` (text, nullable if file-only)
   - `file_url` (nullable)
   - `file_name` (nullable)
   - `file_type` (nullable, MIME type)
   - `file_size` (nullable, bytes)
   - `created_at`

---

## 5. File Sharing Flow (Option A — Self-Hosted on VPS)

1. **Upload:** User selects a file in the chat UI -> Frontend sends `multipart/form-data` to `POST /api/upload` (authenticated with JWT).
2. **Validation & Storage:** `multer` validates file size (e.g., max 10–25 MB) and allowed MIME types, generates a unique filename (e.g., UUID + original extension), and saves it to `/uploads` on the VPS disk.
3. **Response:** Backend returns `{ fileUrl, fileName, fileType, fileSize }`.
4. **Broadcast:** Frontend emits the message via Socket.IO with the file metadata -> Backend saves the message to MySQL and broadcasts it to all members in that conversation room.
5. **Download/Preview:** Files are served from `/uploads/...` via Express or Nginx (with auth/access checks or unguessable UUID filenames).

---

## 6. Planned API & Socket.IO Events

### REST Endpoints
- `POST /api/auth/register` — Register a new user
- `POST /api/auth/login` — Login & receive JWT
- `GET /api/auth/me` — Get current logged-in user
- `GET /api/users?search=...` — Search users to start a 1-to-1 chat or add to group
- `GET /api/conversations` — List user's 1-to-1 and group conversations
- `POST /api/conversations` — Create a 1-to-1 or group conversation
- `GET /api/conversations/:id/messages` — Fetch paginated message history
- `POST /api/upload` — Upload a file via `multer`

### Socket.IO Events
- **Handshake Auth:** Verify JWT on connection; join user to their personal room and all their `conversation_id` rooms.
- `send_message` — Save message (text and/or file metadata) to DB and emit `receive_message` to the conversation room.
- `typing` / `stop_typing` — Broadcast typing status to other members in the room.
- `user_online` / `user_offline` — Track and broadcast active user presence.

---

## 7. Suggested Project Structure

```text
c:\chat_room\
├── PROJECT_PLAN.md
├── backend/
│   ├── src/
│   │   ├── config/        # DB, env, multer config
│   │   ├── middleware/    # JWT auth, error handler
│   │   ├── routes/        # auth, users, conversations, upload
│   │   ├── sockets/       # Socket.IO handlers
│   │   └── server.ts      # Express + HTTP + Socket.IO entry
│   ├── uploads/           # Local file storage (gitignored)
│   └── package.json
└── frontend/
    ├── src/
    │   ├── components/    # ChatWindow, Sidebar, GroupModal, FilePreview
    │   ├── context/       # AuthContext, SocketContext
    │   ├── pages/         # Login, Register, Chat
    │   └── App.tsx
    └── package.json
```

---

## 8. Oracle Cloud VPS Deployment Checklist

- [ ] Provision Oracle Cloud Free Tier VM (ARM Ampere A1 recommended, or AMD Micro).
- [ ] Open ports `80` and `443` in **Oracle VCN Security List** AND in the VM firewall (`ufw` / `iptables`).
- [ ] Install Node.js, MySQL, Nginx, and PM2 (or Docker Compose).
- [ ] Set up persistent `/uploads` directory with proper write permissions.
- [ ] Configure Nginx reverse proxy for `/api` and `/socket.io` (with WebSocket upgrade headers) and `/uploads`.
- [ ] Enable free HTTPS/SSL with Certbot (Let's Encrypt) or Caddy.

---

## 9. Build Phases (When Ready to Start)

1. **Phase 1 — Backend Setup & Auth:** Initialize Node.js + Express, MySQL schema, register/login endpoints with JWT.
2. **Phase 2 — Real-Time Messaging:** Integrate Socket.IO, 1-to-1 & group conversation creation, message persistence.
3. **Phase 3 — File Sharing (Option A):** Add `multer` upload endpoint, size/type validation, and static file serving.
4. **Phase 4 — Frontend UI:** Build React + Vite app with login/register, conversation sidebar, group creation modal, real-time chat, and file upload/preview.
5. **Phase 5 — Deployment:** Deploy to Oracle Cloud VPS with Nginx + SSL.
