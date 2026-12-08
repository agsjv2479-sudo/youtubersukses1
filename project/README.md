# CREATOR LNDK99 — Multi-Channel YouTube Hub (Cloudflare Workers)

Dashboard Web Creator untuk mengelola banyak channel YouTube (**ternak akun YouTube**), upload video langsung dari web, melihat total views, watch time, subscriber, estimasi penghasilan (USD / IDR), serta negara penonton — siap dipasang di **Cloudflare Workers**.

## Fitur Utama
- **Connect Banyak Akun YouTube (Google OAuth 2.0 `select_account`)**: Hubungkan banyak channel YouTube dalam satu dashboard; token refresh terenkripsi **AES-256-GCM** di Cloudflare KV (`ACCOUNTS_KV`).
- **Direct Upload Video ke YouTube**: Upload video langsung dari browser ke channel pilihan via **YouTube Resumable Upload** (mendukung file besar dengan progress bar per-chunk 8MB, custom thumbnail, tags, privacy `Public`/`Unlisted`/`Private`, dan jadwal tayang `publishAt`).
- **Multi-Channel Manager (Ternak Akun)**: Kelola label niche tiap channel, edit metadata/privacy video, hapus video, atau sync data live kapan saja.
- **Detailed Analytics & Negara Penonton**:
  - Ringkasan KPI: Total Subscribers, Combined Views, Watch Time (Hours), Estimated Revenue (USD / IDR).
  - Grafik interaktif 7 / 30 / 90 hari (Views vs Net Subscribers).
  - **Audience by Country**: Total views, watch time, subscriber gained, dan estimasi penghasilan per negara (US, ID, GB, IN, JP, dll.) + Export CSV.
  - Traffic Sources & Top Videos breakdown.
- **Proteksi Password Login (`ADMIN_PASSWORD`)**: Dashboard terkunci otomatis dengan kata sandi default `agung192700` (dapat diubah kapan saja lewat Secret `ADMIN_PASSWORD` di Cloudflare).

---

## Cara Pasang di Cloudflare (Tanpa Ribet)

### 1. Siapkan Google Cloud OAuth 2.0
1. Buka [Google Cloud Console](https://console.cloud.google.com/) dan buat Project baru.
2. Buka **APIs & Services → Library**, aktifkan dua API berikut:
   - **YouTube Data API v3**
   - **YouTube Analytics API**
3. Buka **APIs & Services → OAuth consent screen**:
   - Pilih **External**, isi App name (mis. `Creator LNDK99`), email support.
   - Tambahkan **Test users**: masukkan semua alamat email Google/YouTube yang ingin Anda connect (atau Publish App jika siap untuk publik).
4. Buka **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized redirect URIs: masukkan URL Worker Anda + `/api/auth/callback`, contoh:
     `https://creator-lndk99.<subdomain-anda>.workers.dev/api/auth/callback`
5. Simpan **Client ID** dan **Client Secret**.

---

### 2. Deploy ke Cloudflare Workers

#### Opsi A: Via Cloudflare Dashboard + GitHub (Tanpa Install Node.js di PC)
1. Upload folder project ini ke repository GitHub Anda.
2. Buka **Cloudflare Dashboard → Storage & Databases → KV → Create a namespace** bernama `ACCOUNTS_KV`.
3. Buka **Workers & Pages → Create → Workers → Connect to Git** (pilih repo Anda).
   - **Build command**: kosongkan (tidak perlu build!)
   - **Deploy command**: `npx wrangler deploy`
4. Setelah deploy pertama, masuk ke **Worker Settings → Bindings → Add → KV Namespace**:
   - Variable name: `ACCOUNTS_KV`
   - KV namespace: pilih `ACCOUNTS_KV` yang baru dibuat.
5. Masuk ke **Worker Settings → Variables and Secrets → Add** (type: **Secret**):
   - `GOOGLE_CLIENT_ID` = Client ID dari Google Cloud
   - `GOOGLE_CLIENT_SECRET` = Client Secret dari Google Cloud
   - `TOKEN_ENCRYPTION_KEY` = string acak panjang (minimal 32 karakter) untuk enkripsi token
   - `ADMIN_PASSWORD` = *(opsional)* password login dashboard Anda
6. Buka URL Worker Anda, cek **Settings** untuk memastikan Redirect URI cocok dengan yang ada di Google Cloud Console, lalu klik **+ Connected Accounts** untuk menghubungkan akun YouTube pertama Anda!

#### Opsi B: Via Wrangler CLI (Jika Node.js Terpasang)
```bash
npm install
npx wrangler kv namespace create ACCOUNTS_KV
# Salin ID KV yang muncul ke wrangler.toml (uncomment bagian [[kv_namespaces]])

npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put TOKEN_ENCRYPTION_KEY
npx wrangler secret put ADMIN_PASSWORD

npx wrangler deploy
```

---

## Struktur File
- `wrangler.toml` — Konfigurasi Cloudflare Worker + Static Assets (`./public`) + KV binding.
- `src/worker.js` — API routes (`/api/health`, `/api/auth/*`, `/api/channels/*`, `/api/dashboard`, `/api/videos/*`, `/api/schedules`, `/api/settings`).
- `src/youtube.js` — Integrasi Google OAuth 2.0, YouTube Data API v3, YouTube Analytics API v2, dan Resumable Upload.
- `src/crypto.js` — Enkripsi AES-256-GCM & HMAC-SHA256 session signing via Web Crypto API.
- `src/storage.js` — Abstraksi penyimpanan Cloudflare KV.
- `public/` — Frontend `CREATOR LNDK99` (HTML, CSS, ES Modules, interactive SVG charts, chunked uploader).
