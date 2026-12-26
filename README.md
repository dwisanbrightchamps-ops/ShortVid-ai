# ShortCast AI Studio

Studio pembuatan video pendek vertikal (**9:16**, durasi **30–60 detik**) yang berjalan langsung di browser dengan dukungan **Mode Online (Gemini Cloud)**, **Mode Offline / Lokal (Ollama + Aset Lokal)**, maupun **Mode Hybrid (Ollama + Gemini TTS)**.

Semua proyek, karakter, dan cache audio disimpan **100% lokal di browser** (IndexedDB + `localStorage`) tanpa perlu login atau database cloud.

---

## Ringkasan Mode Online vs Offline

| Fitur | Online (Gemini Cloud) | Hybrid (Ollama + Gemini TTS) | Full Offline (Lokal) |
| --- | :---: | :---: | :---: |
| Membuka aplikasi | URL Cloud atau `localhost:3000` | Disarankan `localhost:3000` | Wajib `localhost:3000` |
| Menulis naskah & storyboard | Gemini Cloud (internet) | **Ollama Lokal** (gratis) | **Ollama Lokal** (gratis) |
| Generate background SVG AI | Gemini Cloud (internet) | **Ollama Lokal** | **Ollama Lokal** |
| Upload foto / Wayang SVG / Sitkom SVG | Bisa | Bisa | **Bisa (tanpa internet)** |
| Generate Avatar Kurzgesagt AI | Gemini Cloud | **Ollama Lokal** | **Ollama Lokal** / atur manual |
| Generate suara otomatis (Gemini TTS) | **Bisa** | **Bisa** (hemat kuota) | Tidak (butuh internet) |
| Audio cache, upload MP3/WAV/OGG, rekam mic | Bisa | Bisa | **Bisa (tanpa internet)** |
| Edit Timeline, Mode Sutradara, Undo/Redo | Bisa | Bisa | **Bisa (tanpa internet)** |
| Pustaka Proyek Lokal & Backup JSON | Bisa | Bisa | **Bisa (tanpa internet)** |
| Export Video (MP4 / WebM 30 FPS) | Bisa | Bisa | **Bisa (tanpa internet)** |

> **Catatan:** Aplikasi ini belum menggunakan Service Worker/PWA offline untuk URL cloud. Agar bisa dipakai saat benar-benar tanpa internet, jalankan server lokal di komputer Anda (`npm run dev`).

---

## 1. Instalasi & Menjalankan Secara Lokal

### Prasyarat
- **Node.js** versi terbaru yang mendukung ESM (disarankan Node 20+).
- Browser modern (Chrome, Edge, atau Brave disarankan untuk kualitas export terbaik).

### Langkah Cepat
1. Salin repositori/folder proyek ke komputer Anda, lalu buka terminal di dalam folder proyek.
2. Instal dependensi:
   ```bash
   npm install
   ```
3. *(Opsional untuk fitur Online/Gemini)* Buat file `.env` dari `.env.example`, lalu isi API key Anda:
   ```env
   GEMINI_API_KEY="ISI_API_KEY_GEMINI_ANDA"
   APP_URL="http://localhost:3000"
   ```
   > Anda juga dapat memasukkan **Custom API Key** langsung dari tombol pengaturan AI di header aplikasi tanpa mengedit file `.env`.
4. Jalankan server pengembangan:
   ```bash
   npm run dev
   ```
5. Buka browser ke **`http://localhost:3000`**.

### Perintah Tambahan
- **Cek TypeScript / lint:** `npm run lint`
- **Build produksi:** `npm run build`
- **Jalankan server produksi (setelah build):** `npm start`

---

## 2. Cara Menggunakan Saat **ONLINE** (Gemini Cloud / Shared URL)

Cocok jika Anda ingin langsung memakai aplikasi lewat browser tanpa menyiapkan AI lokal di laptop.

1. Buka aplikasi melalui URL web Anda atau `http://localhost:3000`.
2. Klik tombol status AI di kanan atas header (ikon kunci), pastikan penyedia otak disetel ke **Gemini Cloud**.
   - Jika server belum memiliki `GEMINI_API_KEY`, masukkan **Custom API Key** Gemini Anda di jendela pengaturan tersebut.
3. Ikuti 4 alur kerja studio:
   - **1. Karakter:** Tambah karakter, pilih suara (`Kore`, `Aoede`, `Puck`, dll.), dan pilih gaya visual:
     - Foto/gambar statis (Potongan, Lingkaran, atau Komik).
     - **Avatar Kurzgesagt** (bisa di-generate otomatis atau diatur manual).
     - **Wayang SVG Rig** (mendukung sendi 2-ruas, 14 gestur, 10 ekspresi kartun, kedip otomatis, dan lip-sync 3 tahap).
   - **2. Cerita:** Tulis topik, pilih durasi (`30`/`45`/`60` detik), bahasa, vibe visual, dan **Posisi Panggung Tetap** (`Kiri`/`Tengah`/`Kanan`). Pilih latar dari **Upload SVG Sitkom**, **5 Preset Sitkom**, atau **Generate AI SVG**.
   - **3. Timeline:**
     - Gunakan tombol generate suara (mendukung mode **Hemat Kuota TTS** / batch per pembicara dan jeda aman RPM `21` detik agar terhindar dari limit 429).
     - Atur posisi karakter & kotak kamera `9:16` langsung dengan drag-and-drop di **Mode Sutradara (`1800×1920`)**, atau cek hasil akhir di **Preview 9:16**.
     - Gunakan tombol **Undo/Redo** (`Ctrl+Z` / `Ctrl+Y`) untuk membatalkan atau mengulangi perubahan.
   - **4. Export:** Pilih resolusi (**720p Anti-Lag** disarankan atau **1080p HD**), atur **Mode Performa Preview** (`Ringan` / `Seimbang` / `Tinggi`), subtitle, musik latar (BGM) + auto-ducking, lalu klik **Mulai Render Video**.

---

## 3. Cara Menggunakan Saat **OFFLINE** (100% Lokal Tanpa Internet)

Anda tetap bisa memproduksi video dari awal hingga export MP4/WebM tanpa koneksi internet dengan kombinasi **Ollama Lokal** + **Audio Lokal / Cache**.

### A. Menyiapkan Ollama Lokal (Otak AI Offline)
1. Instal **Ollama** di komputer Anda, lalu unduh model ringan yang direkomendasikan (misalnya `qwen3.5:4b` atau model Qwen lain):
   ```bash
   ollama pull qwen3.5:4b
   ```
2. **Aktifkan izin akses browser (CORS)** agar web lokal dapat menghubungi Ollama:
   - **Windows:** Tambahkan Environment Variable `OLLAMA_ORIGINS=*`, lalu restart aplikasi Ollama.
   - **macOS / Linux:** Jalankan sebelum menyalakan server Ollama:
     ```bash
     export OLLAMA_ORIGINS="*"
     ollama serve
     ```
3. Pastikan Ollama berjalan di `http://localhost:11434`.
4. Di ShortCast Studio, buka pengaturan AI (ikon kunci di header):
   - Pilih mode **Ollama Lokal**.
   - Pastikan Base URL adalah `http://localhost:11434` dan pilih model (mis. `qwen3.5:4b`).
   - *(Rekomendasi laptop 16 GB)* Aktifkan opsi **Kosongkan RAM Ollama saat mulai Export Video** agar model melepas ~4–5 GB RAM sebelum render dimulai.

### B. Menyiapkan Suara Tanpa Internet
Karena **Gemini TTS** memerlukan internet, pada mode full offline Anda punya 3 opsi suara:
1. **Gunakan Cache Audio IndexedDB:** Semua suara yang pernah dibuat saat online otomatis tersimpan di browser dan tetap bisa diputar/di-export saat offline.
2. **Upload File Audio Manual:** Pada setiap baris dialog di Tahap **3. Timeline**, upload file rekaman Anda (`.mp3`, `.wav`, atau `.ogg`).
3. **Rekam Mikrofon Langsung:** Rekam dialog langsung dari tombol mikrofon di setiap baris Tahap **3. Timeline**.

### C. Menyiapkan Background Sitkom Offline (Opsional)
Agar 5 tombol **Preset Sitkom** bisa langsung dimuat tanpa upload ulang, simpan file `.svg` berikut di dalam folder `public/backgrounds/`:
- `public/backgrounds/set1-kafe-warkop-wide.svg`
- `public/backgrounds/set2-ruang-tamu-wide.svg`
- `public/backgrounds/set3-studio-podcast-wide.svg`
- `public/backgrounds/set4-teras-rooftop-wide.svg`
- `public/backgrounds/set5-pedagang-kaki-lima-wide.svg`

Jika file tersebut belum ada di folder `public/backgrounds/`, Anda tetap bisa meng-upload file `.svg` sitkom atau gambar PNG/JPG/WebP secara manual langsung dari antarmuka Tahap 2 atau Tahap 3.

### D. Mengedit & Export Offline
1. Buka `http://localhost:3000` (pastikan `npm run dev` sedang berjalan di terminal).
2. Buat naskah menggunakan **Ollama Lokal**, atur karakter & latar lokal, isi/rekam suara, lalu edit kamera dan gestur di **Mode Sutradara**.
3. Di Tahap **4. Export**, pilih **720p Anti-Lag** dan klik **Mulai Render Video**. Seluruh proses rendering berjalan 100% di browser dan menghasilkan file **MP4 (H.264)** atau **WebM (VP8/VP9)** sesuai dukungan browser Anda.

---

## 4. Mode Hybrid (Paling Direkomendasikan)

Untuk hasil paling hemat kuota sekaligus ringan di perangkat:
1. Setel **Otak AI** ke **Ollama Lokal** (bebas kuota untuk menulis naskah & background SVG).
2. Tetap sambungkan internet hanya saat menekan **Generate Suara** menggunakan **Gemini TTS** (gunakan batch per pembicara agar sangat hemat request).
3. Setelah semua klip suara masuk ke cache **IndexedDB**, Anda bisa mematikan internet dan melanjutkan editing serta **Export Video** sepenuhnya secara offline.

---

## 5. Manajemen Multi-Proyek & Backup Data

Klik menu **Proyek** di kanan atas header:
- **Pustaka Proyek:** Buat banyak proyek terpisah di dalam IndexedDB browser (`shortcast_projects_v1`), lengkap dengan fitur **Buka**, **Ubah Nama**, **Duplikat**, dan **Hapus** (termasuk membersihkan audio terkait).
- **Simpan JSON:** Mengunduh cadangan proyek (karakter, pengaturan cerita, storyboard, dan preferensi export) ke file `.json`.
- **Muat JSON:** Memulihkan proyek dari file `.json` (berguna untuk pindah perangkat atau cadangan ekstra).
- **Reset Proyek:** Mengembalikan proyek aktif ke kondisi awal dengan karakter contoh.

> **Penting:** File `.json` hanya menyimpan data proyek & gambar/SVG — **cache audio tersimpan terpisah di IndexedDB browser**. Hindari menghapus *site data / browser storage* jika Anda belum selesai melakukan export video.

---

## 6. Tips Performa (Laptop Menengah & HP)

- Gunakan **Mode Performa Preview** (`Ringan` atau `Seimbang`) di Tahap **4. Export** saat mengedit di laptop spek menengah atau HP — hasil video export tetap tajam dengan kualitas penuh.
- Pilih **720p Anti-Lag** saat melakukan render video 30–60 detik agar proses ekspor mulus tanpa tersendat.
- Jika memakai **Ollama Lokal**, biarkan opsi **Kosongkan RAM Ollama saat mulai Export Video** tetap aktif (atau klik tombol **Lepaskan RAM Model Ollama** secara manual sebelum render).
- Biarkan tab browser tetap aktif selama proses render agar sinkronisasi audio dan video tetap akurat.

---

## 7. Pemecahan Masalah Singkat

- **Ollama tidak terhubung / error CORS:** Pastikan `ollama serve` sedang berjalan di `http://localhost:11434`, variabel lingkungan `OLLAMA_ORIGINS=*` sudah disetel, lalu restart Ollama.
- **Tombol Preset Sitkom menampilkan pesan file belum tersedia:** Tambahkan file SVG yang sesuai ke folder `public/backgrounds/` atau gunakan tombol upload file `.svg` manual.
- **Error kuota 429 saat memakai Gemini TTS:** Gunakan mode batch per karakter dan jeda aman antar-request di Tahap **3. Timeline**, atau masukkan Custom API Key pribadi Anda.
- **Suara hilang setelah membuka proyek di browser/perangkat lain:** Cache audio tersimpan lokal di browser asal; generate ulang atau upload file audio di perangkat baru.
- **Render video tersendat atau memori penuh:** Tutup tab berat lain, gunakan **720p Anti-Lag**, lepaskan RAM Ollama, dan pastikan tab tetap fokus selama proses export.
