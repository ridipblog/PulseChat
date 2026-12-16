# GitHub + Oracle Cloud VPS Deployment Guide

> **Important:** GitHub Pages only hosts static websites and cannot run Node.js, Socket.IO, MySQL, or file uploads.  
> The best free setup is: **Host your code on GitHub** and **run the live server on your Oracle Cloud Free Tier VPS** by pulling from GitHub.

---

## 1. Project Versions & Configuration Summary

| Component | Package / Software | Version Used |
| :--- | :--- | :--- |
| **Runtime** | Node.js | `v24.x` (LTS 22+ also supported) |
| **Backend** | Express | `^4.21.2` |
| **Real-Time** | Socket.IO | `^4.8.1` |
| **Database** | MySQL (`mysql2`) | MySQL `8.x` (`utf8mb4`) / `mysql2 ^3.12.0` |
| **File Uploads** | Multer (Option A — VPS Disk) | `^1.4.5-lts.1` (default max `20 MB`) |
| **Auth & Security** | `bcrypt`, `jsonwebtoken`, `express-rate-limit` | `^5.1.1`, `^9.0.2`, `^7.5.0` |
| **Frontend** | React + Vite + Tailwind CSS | React `^18.3.1`, Vite `^6.0.5`, Tailwind `^4.0.0` |
| **Process Manager** | PM2 | Latest (`npm i -g pm2`) |
| **Web Server & SSL** | Nginx + Certbot (Let's Encrypt) | Latest |

### Required Ports
- `22` (SSH)
- `80` (HTTP — redirected to HTTPS)
- `443` (HTTPS + WSS WebSockets)

---

## 2. Step 1 — Push Your Project to GitHub (From Your Windows PC)

1. Make sure `.gitignore` is in `c:\chat_room\.gitignore` so `node_modules/`, `.env`, `dist/`, and uploaded user files are **never** pushed to GitHub.
2. Create a new empty repository on [github.com](https://github.com/new) (for example, `pulsechat`).
3. Run these commands in PowerShell inside `c:\chat_room`:

```powershell
cd c:\chat_room
git init
git add .
git commit -m "Initial commit: PulseChat full-stack app"
git branch -M main
git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/pulsechat.git
git push -u origin main
```

---

## 3. Step 2 — Open Ports on Oracle Cloud VPS

You must open ports `80` and `443` in **two places**:

1. **Oracle Cloud Console (VCN Security List):**
   - Go to **Networking → Virtual Cloud Networks → Your VCN → Public Subnet → Default Security List**.
   - Add **Ingress Rules** for Source CIDR `0.0.0.0/0`:
     - TCP port `80`
     - TCP port `443`
2. **Inside your Ubuntu VPS (Firewall):**

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

*(If you use `ufw`, also run `sudo ufw allow 80/tcp && sudo ufw allow 443/tcp`.)*

---

## 4. Step 3 — Install Node.js, MySQL, Nginx & PM2 on the VPS

SSH into your Oracle VPS and run:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git nginx mysql-server curl

# Install Node.js 24 LTS
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs

# Verify versions
node -v
npm -v
mysql --version

# Install PM2 globally
sudo npm install -g pm2
```

---

## 5. Step 4 — Configure MySQL Database & User on the VPS

1. Secure MySQL and create a dedicated database user:

```bash
sudo mysql
```

Inside the MySQL prompt, run (replace `STRONG_DB_PASSWORD` with your own password):

```sql
CREATE DATABASE IF NOT EXISTS chat_room CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'chatapp'@'localhost' IDENTIFIED BY 'STRONG_DB_PASSWORD';
GRANT ALL PRIVILEGES ON chat_room.* TO 'chatapp'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

*(Note: The backend `initDb()` automatically creates the 4 tables `users`, `conversations`, `conversation_members`, and `messages` on startup.)*

---

## 6. Step 5 — Clone from GitHub & Configure `.env`

```bash
cd /var/www
sudo git clone https://github.com/<YOUR_GITHUB_USERNAME>/pulsechat.git
sudo chown -R $USER:$USER /var/www/pulsechat
cd /var/www/pulsechat
```

### Backend Setup & `.env`

```bash
cd /var/www/pulsechat/backend
npm install --omit=dev
cp .env.example .env
nano .env
```

Set your production values in `/var/www/pulsechat/backend/.env`:

```env
PORT=5000
CLIENT_URL=https://yourapp.duckdns.org
JWT_SECRET=paste_a_long_64_char_random_secret_here
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=chatapp
DB_PASSWORD=STRONG_DB_PASSWORD
DB_NAME=chat_room
MAX_FILE_SIZE_MB=20
```

*(Generate a strong `JWT_SECRET` using: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)*

### Frontend Build

```bash
cd /var/www/pulsechat/frontend
npm install
npm run build
```

This creates `/var/www/pulsechat/frontend/dist`.

---

## 7. Step 6 — Start Backend with PM2

```bash
cd /var/www/pulsechat/backend
pm2 start src/server.js --name pulsechat-api
pm2 save
pm2 startup
```

*(Run the `sudo env PATH=...` command that `pm2 startup` prints so your server auto-starts on VPS reboot.)*

Check logs to confirm MySQL connected:

```bash
pm2 logs pulsechat-api --lines 20
```

---

## 8. Step 7 — Configure Nginx Reverse Proxy & Free HTTPS (SSL)

1. Point a free domain (e.g., `yourapp.duckdns.org` from [duckdns.org](https://www.duckdns.org)) to your Oracle VPS **Public IP**.
2. Create an Nginx config:

```bash
sudo nano /etc/nginx/sites-available/pulsechat
```

Paste this configuration (replace `yourapp.duckdns.org` with your domain or VPS IP):

```nginx
server {
    listen 80;
    server_name yourapp.duckdns.org;

    client_max_body_size 25M;

    root /var/www/pulsechat/frontend/dist;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /uploads/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

Enable the site and reload Nginx:

```bash
sudo ln -s /etc/nginx/sites-available/pulsechat /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl restart nginx
```

### Enable Free HTTPS with Certbot

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourapp.duckdns.org
```

Certbot will automatically configure HTTPS (`443`) and auto-renew your SSL certificate!

---

## 9. Step 8 — How to Update Your Live App After Future Changes

Whenever you push new code to GitHub from your PC:

**On your PC:**
```powershell
cd c:\chat_room
git add .
git commit -m "Update features"
git push
```

**On your Oracle VPS:**
```bash
cd /var/www/pulsechat
git pull origin main
cd backend && npm install --omit=dev
cd ../frontend && npm install && npm run build
pm2 restart pulsechat-api
```
