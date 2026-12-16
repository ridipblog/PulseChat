# Phase-Wise Build Plan — Self-Hosted Chat & File Sharing App

This document breaks down the step-by-step build plan for the **100% free, self-hosted** messaging application (Node.js + Express + Socket.IO + MySQL + Multer + React/Vite on Oracle Cloud Free Tier VPS).

---

## Phase 1: Backend Setup, MySQL Database & Authentication
**Goal:** Working Express API with MySQL connection and secure user registration/login.

### Tasks
1. Initialize `backend/` Node.js project (`package.json`, TypeScript or JS config, `.env` setup).
2. Install core dependencies: `express`, `cors`, `dotenv`, `mysql2` (or `prisma`), `bcrypt`, `jsonwebtoken`.
3. Set up MySQL database with `utf8mb4` encoding (to support emojis) and create the 4 tables:
   - `users`
   - `conversations`
   - `conversation_members`
   - `messages`
   - Add index on `messages (conversation_id, created_at)` for fast history queries.
4. Build authentication middleware (`verifyJWT`) to protect private routes.
5. Implement Auth endpoints:
   - `POST /api/auth/register` (validate input, hash password with `bcrypt`, insert user)
   - `POST /api/auth/login` (verify password, return JWT token + user profile)
   - `GET /api/auth/me` (return current authenticated user)

### Done When
- You can register a user, log in, receive a JWT, and call `/api/auth/me` successfully.

---

## Phase 2: Conversations (1-to-1 & Group) + Real-Time Messaging
**Goal:** Users can find each other, create 1-to-1 or group chats, and send/receive messages in real time.

### Tasks
1. Install `socket.io` and attach it to the Express HTTP server.
2. Implement Socket.IO JWT authentication middleware on the handshake so only logged-in users can connect.
3. Implement Conversation & User REST endpoints:
   - `GET /api/users?search=` — Search users by username/email.
   - `GET /api/conversations` — List all 1-to-1 and group chats for the logged-in user (with last message preview).
   - `POST /api/conversations` — Create or return existing 1-to-1 chat, or create a new group chat with selected member IDs.
   - `POST /api/conversations/:id/members` — Add/remove members in a group chat (admin check).
   - `GET /api/conversations/:id/messages?limit=50&offset=0` — Paginated message history (verify user is a member).
4. Implement Socket.IO real-time events:
   - On connect: join user to a personal room (`user:<id>`) and all their `conversation:<id>` rooms.
   - `send_message`: save text message to MySQL, broadcast `receive_message` to `conversation:<id>`.
   - `typing` / `stop_typing`: broadcast typing indicator to others in the room.
   - `user_online` / `user_offline`: track active socket connections in memory (or Map) and notify contacts.

### Done When
- Two logged-in clients can send and receive 1-to-1 and group messages instantly, and messages persist in MySQL after refresh.

---

## Phase 3: Self-Hosted File Sharing (Option A — Multer + VPS Disk)
**Goal:** Users can upload and share images, PDFs, and documents in any chat without third-party storage.

### Tasks
1. Install `multer` and `uuid` (or use `crypto.randomUUID()`).
2. Create `backend/uploads/` directory and configure `multer` disk storage:
   - Rename files with a unique UUID + safe original extension.
   - Set file size limit (e.g., 10–25 MB) and validate allowed MIME types.
3. Build `POST /api/upload` (protected by JWT):
   - Accepts a single file (`multipart/form-data`), saves to `uploads/`, returns `{ fileUrl, fileName, fileType, fileSize }`.
4. Serve uploaded files via `/uploads` route in Express (or Nginx in production).
5. Update `send_message` socket handler and `messages` table queries to accept and return optional file metadata (`file_url`, `file_name`, `file_type`, `file_size`).

### Done When
- A user can upload a file, send it in a 1-to-1 or group chat, and other members can preview/download it.

---

## Phase 4: Frontend Application (React + Vite + Tailwind CSS)
**Goal:** Clean, responsive web UI for login, registration, 1-to-1/group chats, and file sharing.

### Tasks
1. Initialize `frontend/` with Vite + React + Tailwind CSS.
2. Install `socket.io-client` and `axios` (or use `fetch`).
3. Build `AuthContext` (stores JWT + current user) and `SocketContext` (connects/disconnects Socket.IO with JWT).
4. Build pages & components:
   - **Login & Register pages** with form validation and error display.
   - **Sidebar:** User search bar, "New Group" button, conversation list (1-to-1 & groups) with online indicators.
   - **New Group Modal:** Select multiple users, enter group name, create group.
   - **Chat Window:** Message list (auto-scroll, pagination for older messages), typing indicator, text input, and file attachment button.
   - **File Preview & Download:** Inline image previews + downloadable file cards for PDFs/docs.

### Done When
- Full end-to-end flow works smoothly in the browser: register -> login -> search user -> 1-to-1 chat -> create group -> share files.

---

## Phase 5: Security, Testing & Oracle Cloud VPS Deployment
**Goal:** Production-ready deployment on your Oracle Cloud Free Tier VPS with free HTTPS/SSL.

### Tasks
1. **Security hardening:**
   - Rate-limit auth and upload endpoints (`express-rate-limit`).
   - Restrict CORS to your frontend domain/IP.
   - Validate conversation membership on every message fetch and socket send.
2. **Oracle Cloud VPS Setup:**
   - Open ports `80` and `443` in **Oracle VCN Security List** AND VM firewall (`ufw` / `iptables`).
   - Install Node.js, MySQL, Nginx, and PM2.
   - Build frontend (`npm run build`) and serve `dist/` with Nginx.
   - Run backend with PM2 (`pm2 start`) so it auto-restarts on crash/reboot.
   - Configure Nginx reverse proxy for `/api`, `/uploads`, and `/socket.io` (with WebSocket `Upgrade` headers).
3. **Free Domain & HTTPS:**
   - Point a free subdomain (e.g., DuckDNS) or custom domain to your VPS public IP.
   - Install free SSL certificate using **Certbot (Let's Encrypt)** or **Caddy**.

### Done When
- The app is live over `https://`, real-time WebSockets (`wss://`) work, and files upload/download reliably on your Oracle VPS.
