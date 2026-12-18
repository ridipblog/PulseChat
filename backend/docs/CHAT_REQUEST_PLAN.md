# Chat / Message Request Feature Plan

## 1. Goal
Prevent users from messaging each other directly without consent by introducing a **Chat Request** flow:
1. A user sends a **Chat Request** to another user from the **People** tab.
2. The receiver sees the request in a **Requests** tab (with a live pending count badge) and can **Accept** or **Decline**.
3. Only after a request is **Accepted** is the 1-to-1 conversation unlocked for real-time messaging and file sharing.

---

## 2. Database Schema (MySQL — `utf8mb4`)

Add a `chat_requests` table in `backend/src/config/db.js` (`initDb()`) and `backend/src/config/schema.sql`:

```sql
CREATE TABLE IF NOT EXISTS `chat_requests` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `sender_id` INT UNSIGNED NOT NULL,
  `receiver_id` INT UNSIGNED NOT NULL,
  `status` ENUM('pending', 'accepted', 'declined') NOT NULL DEFAULT 'pending',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_chat_request_pair` (`sender_id`, `receiver_id`),
  KEY `idx_cr_receiver_status` (`receiver_id`, `status`),
  CONSTRAINT `fk_cr_sender`
    FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cr_receiver`
    FOREIGN KEY (`receiver_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### Pair Rules
- A connection is considered **accepted** if a row exists with `status = 'accepted'` for `(userA, userB)` in **either** direction (`(sender=A, receiver=B)` OR `(sender=B, receiver=A)`).
- Existing 1-to-1 conversations created before this feature can be auto-seeded as `'accepted'` during `initDb()`.

---

## 3. Backend API Design (`backend/src/routes/requests.js`)

All endpoints require `authMiddleware` (JWT).

| Method & Path | Body / Params | Behavior |
| :--- | :--- | :--- |
| `GET /api/requests` | — | Returns `{ incoming: [...], outgoing: [...] }` for `pending` requests with user details (`id`, `username`, `email`, `avatar_color`, `avatar_url`). |
| `POST /api/requests` | `{ targetUserId }` | Validates `targetUserId !== req.user.id`. Checks if already accepted or pending in either direction. Inserts/updates `pending` request and emits `request_received` to `user:<targetUserId>`. |
| `PATCH /api/requests/:id` | `{ action: 'accept' \| 'decline' }` | Verifies `receiver_id === req.user.id` and current status is `pending`. On `accept`: updates status to `accepted`, creates the 1-to-1 `conversations` + `conversation_members` rows in a transaction, and emits `request_accepted` to both users. On `decline`: updates status to `declined` and emits `request_declined`. |
| `DELETE /api/requests/:id` | — | Verifies `sender_id === req.user.id` and status is `pending`. Deletes the pending request and emits `request_cancelled` to `user:<receiver_id>`. |

---

## 4. Existing Backend Updates

1. **`GET /api/users` (`backend/src/routes/users.js`):**
   - Attach `request_status` (`'none' | 'pending_sent' | 'pending_received' | 'accepted' | 'declined'`) and `request_id` for each user relative to `req.user.id`.
2. **`POST /api/conversations` (`backend/src/routes/conversations.js`):**
   - For 1-to-1 chats (`!isGroup`), verify an `'accepted'` request exists in `chat_requests` between `req.user.id` and `targetUserId` (return `403` if not accepted).
   - *(Optional)* For group chats, restrict `memberIds` to accepted contacts only.
3. **Socket.IO Events (`backend/src/sockets/chatSocket.js`):**
   - `request_received` -> Sent to `user:<receiverId>`
   - `request_accepted` -> Sent to `user:<senderId>` and `user:<receiverId>`
   - `request_declined` -> Sent to `user:<senderId>`
   - `request_cancelled` -> Sent to `user:<receiverId>`

---

## 5. Frontend UI Plan

1. **Navigation Rail (`NavRail.jsx`) & Mobile Nav (`ChatDashboard.jsx`):**
   - Add a **Requests** tab with a live badge showing `incomingRequests.length`.
2. **People Tab (`MessagesPanel.jsx`):**
   - Show action buttons per user based on `request_status`:
     - `none` / `declined` -> **Send Request** button
     - `pending_sent` -> **Requested** badge + **Cancel** button
     - `pending_received` -> **Accept** / **Decline** buttons
     - `accepted` -> **Message** button (opens 1-to-1 chat immediately)
   - Quick-start avatar strip at the top shows **accepted** contacts only.
3. **Requests Tab (`MessagesPanel.jsx`):**
   - **Incoming Requests** section with **Accept** and **Decline** buttons.
   - **Sent Requests** section with **Cancel** button.
4. **Real-Time State Sync (`ChatDashboard.jsx`):**
   - Listen to `request_received`, `request_accepted`, `request_declined`, and `request_cancelled` via Socket.IO to refresh `requests`, `users`, and `conversations` in real time.

---

## 6. Implementation Checklist
- [ ] Add `chat_requests` table & auto-migration in `backend/src/config/db.js` and `schema.sql`.
- [ ] Create `backend/src/routes/requests.js` and mount `/api/requests` in `server.js`.
- [ ] Update `GET /api/users` and `POST /api/conversations` with request status & permission checks.
- [ ] Add **Requests** tab, request buttons in **People**, and live Socket.IO listeners in the frontend.
- [ ] Verify with `node --check` and `npm.cmd run build`.
