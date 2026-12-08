# Audit & Peta Implementasi 76 Item Improve — CloudVM (fork File Browser v2.63.23)

Basis: `RNaufalR/filebrowser` @ `833d908` (v2.63.23 murni upstream).
Status: **B** = sudah bawaan upstream · **S** = sebagian bawaan · **—** = belum ada.
Fase: 1 = dikerjakan di branch `improve/phase-1` · 2/3 = fase berikut · QTM = lebih murah via migrasi FileBrowser Quantum · SDC = sidecar.

## A. Tampilan & UI/UX
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 1 | Branding penuh | S | `settings/branding.go`, flag `--branding.*` (`cmd/config.go`), override file di `http/static.go`. Fase 1: nama default frontend → "CloudVM" (`src/utils/constants.ts`), palet aksen CloudVM (`src/css/_variables.css`), logo diwarnai ulang, contoh `branding/cloudvm/` (custom.css + logo) | 1 |
| 2 | Tema warna & dark mode | S | Tema light/dark global di `src/utils/theme.ts` + `src/css/_variables.css` (`:root.dark`), dipilih di Pengaturan Global. Belum per-user. Fase 1: palet aksen diperbarui konsisten light/dark | 1 (per-user: 3) |
| 3 | Layout ala Google Drive | — | Sidebar ada (`src/components/Sidebar.vue`) tapi tanpa pohon folder; breadcrumb ada (`Breadcrumbs.vue`) | 3 |
| 4 | Kepadatan & ukuran tampilan | — | Fase 1: density comfortable/compact tersimpan (localStorage) — `src/stores/preferences.ts`, toggle di toolbar & Profil, CSS di `src/css/listing.css` | 1 |
| 5 | Animasi halus | S | Transisi dasar di CSS. Fase 1: fade-in item/dashboard/recent + `prefers-reduced-motion` | 1 |
| 6 | Mobile-first | S | `src/css/mobile.css`, mode seleksi mobile di FileListing. Fase 2: toolbar responsif (kolom di mobile), chip filter scroll horizontal, target sentuh ≥2.9em untuk tombol toolbar (`FileListing.vue` @media 736px). Bottom bar/swipe belum | 2 (polish) |
| 7 | PWA | B | Manifest dinamis di `frontend/public/index.html`, ikon di `public/img/icons/`, `display: standalone` | — |
| 8 | Bahasa Indonesia penuh | — | Locale `id` tidak ada (36 locale lain ada). Fase 1: `src/i18n/id.json` lengkap (paritas kunci 100% dengan en.json, terverifikasi skrip), wiring `src/i18n/index.ts` (deteksi + dayjs `id`), pilihan di `Languages.vue` | 1 |
| 9 | Dashboard beranda | — | Sidebar hanya menampilkan usage. Fase 1: `src/components/files/HomeDashboard.vue` di root — kartu storage (via `api.usage`), jumlah folder/file, 5 terakhir diubah, 5 file terbesar (dari listing root; agregat lintas folder = fase 2) | 1 |
| 10 | Empty state & onboarding | S | Pesan "lonely" polos. Fase 1: judul + petunjuk upload/drag-drop (`files.emptyTitle/emptyHint`) | 1 (onboarding: 2) |

## B. Sortir & navigasi daftar
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 11 | Sortir lengkap & persisten | S | Backend `files/listing.go`: nama (natural sort `maruel/natural`, case-insensitive), ukuran, modified; tersimpan per-user di `users.Sorting`. Fase 1: pilihan diingat **per folder** (client) dan diterapkan saat folder dibuka — `preferences.sortingByPath` | 1 (sortir tipe/tanggal dibuat: 2) |
| 12 | Folder selalu di atas | S | UI selalu mengelompokkan folder dulu; backend `byName` juga mendahulukan folder. Fase 1: toggle folder-dulu vs campur (urutan server) di toolbar/Profil | 1 |
| 13 | Filter cepat per tipe | — | Fase 1: chip Semua/Folder/Gambar/Video/Audio/Dokumen/Arsip/Kode — `src/utils/fileTypes.ts` + toolbar FileListing | 1 |
| 14 | Kolom daftar bisa diatur | — | Fase 2 SELESAI: kolom ukuran/tipe/modified bisa ditampil/sembunyikan (panel `view_column` di toolbar), tersimpan di `preferences.columns`; kolom **tipe** baru ditambahkan; header & `ListingItem` render kondisional, lebar kolom di `listing.css` | 2 ✓ |
| 15 | Ukuran folder ditampilkan | — | Fase 2 SELESAI: agregasi client-side dari endpoint recursive bawaan, cache sesi + dedupe in-flight (`src/utils/folderSizes.ts`), ukuran tampil untuk folder yang terlihat di listing | 2 ✓ |
| 16 | List/Grid/Gallery | B | Tiga mode sudah ada: `list`, `mosaic`, `mosaic gallery` (`users.ViewMode`, siklus tombol). Fase 1: pemilih mode eksplisit 3 tombol di toolbar (`setViewMode`) | 1 |
| 17 | Virtual scrolling | S | Pemuatan bertahap via scroll (`showLimit` + `scrollEvent`), bukan virtualisasi sejati | 3 |
| 18 | Quick jump & keyboard | S | Shortcut lama tetap. Fase 2 SELESAI: ArrowUp/Down memindah seleksi + scroll, Enter membuka, Backspace naik folder, `/` membuka search, quick-jump ketik huruf awal nama (`keyboardNavigate` di `FileListing.vue`) | 2 ✓ |
| 19 | Favorit & pin | — | Fase 1: bintang untuk item terpilih (header), tersimpan di preferences, daftar favorit tampil di Sidebar | 1 |
| 20 | Halaman Recent | — | Fase 1: route `/recent` (`src/views/files/Recent.vue`) memakai `api.fetchAll` (endpoint recursive bawaan), 100 item terbaru lintas folder, tautan di Sidebar | 1 |

## C. Search
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 21 | Search terindeks instan | — | `search/search.go` memindai filesystem per query (afero.Walk) | QTM/SDC 3 |
| 22 | Search global lintas folder | S | Fase 2 SELESAI: halaman `/search` (`SearchPage.vue`) memuat endpoint recursive bawaan (`api.fetchAll`) dan mencari lintas semua folder; overlay search lama tetap untuk folder aktif + tombol "Cari di semua folder" | 2 ✓ |
| 23 | Filter search lanjutan | S | Fase 2 SELESAI: panel filter tipe/ukuran/tanggal di `/search`. Catatan jujur: parser backend hanya mendukung `type:` & `case:` (`search/conditions.go`), jadi filter ukuran/tanggal diterapkan client-side dari data recursive (yang memang memuat size/modified), bukan dari sintaks query | 2 ✓ |
| 24 | Full-text search isi dokumen | — | Hanya nama file | SDC 3 |
| 25 | Hasil search dengan thumbnail | — | Fase 2 SELESAI: thumbnail gambar (endpoint preview bawaan) di halaman `/search` dan di hasil overlay `Search.vue` (deteksi ekstensi media di `fileTypes.ts`) | 2 ✓ |
| 26 | Riwayat & saran search | — | Fase 2 SELESAI: riwayat 8 pencarian terakhir di localStorage (`src/utils/searchHistory.ts`), tampil sebagai chip di overlay search & halaman `/search`, bisa dihapus | 2 ✓ |
| 27 | Deteksi duplikat | — | Checksum backend ada (lihat 51) — fondasi tersedia | SDC 3 |
| 28 | Laporan file raksasa & lama | — | Fase 2 SELESAI: halaman `/insights` (`Insights.vue`, tautan Sidebar) — 20 file terbesar, 20 terlama, total file & total ukuran, dari `api.fetchAll` | 2 ✓ |

## D. Preview & media
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 29 | Thumbnail video | — | `http/preview.go` hanya gambar; tidak ada ffmpeg di repo | QTM 3 |
| 30 | Thumbnail dokumen/PDF | — | Preview service hanya gambar | QTM/SDC 3 |
| 31 | Baca PDF di browser | S | Tipe `pdf` dikenali; preview mengandalkan viewer bawaan browser via raw URL | 2 |
| 32 | Galeri foto layak | S | Terverifikasi Fase 2: `Preview.vue` SUDAH punya navigasi prev/next antar media + keyboard (←/→/Enter/Esc) + prefetch — tanpa perubahan kode. EXIF/slideshow belum (fase 3) | 2 (bawaan) |
| 33 | Pemutar video/audio lebih baik | S | Terverifikasi Fase 2: `VideoPlayer.vue` (video.js + hotkeys + mobile-ui) & audio HTML5 native dengan kontrol standar sudah layak — tanpa perubahan kode. Ingat posisi/playlist belum (fase 3) | 2 (bawaan) |
| 34 | Preview isi arsip | — | Arsip hanya untuk download (`http/raw.go`) | 3 |
| 35 | Preview kode & markdown++ | B | Ace editor + `marked` + KaTeX (`src/css/mdPreview.css`), CSV viewer khusus | — |
| 36 | Editor teks lebih kuat | S | Fase 2: toggle word-wrap di header Editor (tersimpan, default on) melengkapi font-size yang sudah tersimpan; Ace folding/cari-ganti bawaan. Minimap/autosave belum | 2 (sebagian) |

## E. Upload/download
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 37 | Upload resumable | B | TUS: `http/tus_handlers.go`, `src/api/tus.ts`, `tus-js-client`; pengaturan chunk/retry di Global Settings | — |
| 38 | Antrian upload jelas | S | Ternyata kecepatan/ETA/% keseluruhan SUDAH ada di `UploadFiles.vue`. Fase 2: tambah % per file di daftar antrian. Pause per file DITUNDA: store hanya mendukung abort global & memotong tus per file invasif terhadap antrean | 2 (sebagian) |
| 39 | Upload folder utuh | B | Input `webkitdirectory` + drag-drop scan (`src/utils/upload.ts`) + prompt Upload | — |
| 40 | Download ZIP folder andal | S | Terverifikasi dari kode Fase 2: dialog Download menawarkan zip (pilihan pertama) + 8 format lain, `api.download` → `http/raw.go` streaming; folder aktif bisa diunduh tanpa seleksi. Tanpa perubahan kode; belum diuji live (instalasi berjalan di luar repo & tidak boleh disentuh fase ini) | 2 (bawaan) |
| 41 | Import dari URL | — | Belum ada endpoint unduh-URL | SDC 3 |
| 42 | WebDAV | B | Handler DAV terdaftar di `http/http.go` (dibuktikan live `/dav/` 200 pada instalasi berjalan) | — |
| 43 | Notifikasi transfer selesai | S | Fase 2 SELESAI: Notification API saat unggahan selesai & tab tidak fokus (opt-in lewat tombol lonceng di panel unggahan, izin diminta eksplisit); toast bawaan tetap untuk tab aktif (`stores/upload.ts`, `UploadFiles.vue`) | 2 ✓ |

## F. Manajemen file
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 44 | Recycle bin | — | Hapus = permanen (`api.remove` → DELETE). Celah terbesar | 3 (backend) |
| 45 | Undo operasi | — | Pasangan alami 44 | 3 |
| 46 | Operasi massal | S | Bawaan sudah lengkap (multi-select + copy/move/delete/download massal + Ctrl+A). Fase 2: pintu batch-rename massal ditambahkan ke seleksi >1 item (lihat 48). Checkbox mode mobile tetap sebagian | 2 (bawaan+) |
| 47 | Dialog copy/move pohon folder | S | Fase 2 SELESAI: `FileList.vue` ditulis ulang jadi pohon folder expandable (`FileTreeNode.vue`) dari endpoint recursive; folder yang dikecualikan hilang beserta seluruh isinya; `createDir` memuat ulang pohon | 2 ✓ |
| 48 | Batch rename | — | Fase 2 SELESAI: prompt `batch-rename` (`BatchRename.vue`) — cari/ganti + awalan + akhiran (sebelum ekstensi) dengan pratinjau per file, memakai `api.move` per berkas; tombol muncul saat >1 item terpilih | 2 ✓ |
| 49 | Riwayat versi file | — | Belum ada | 3/SDC |
| 50 | Tag & label warna | — | Belum ada model data tag | 3 |
| 51 | Checksum file | B | `files/file.go`: md5/sha1/sha256/sha512; endpoint checksum + dialog Info menampilkannya | — |
| 52 | Properti file lengkap | S | Fase 2 SELESAI: `Info.vue` tambah jalur lengkap (full path) + tombol salin jalur + tipe/ekstensi; checksum md5/sha1/sha256/sha512 memang sudah ada. Tanggal akses tidak disediakan backend | 2 ✓ |

## G. Sharing
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 53 | Share link lengkap | S | Terverifikasi Fase 2: UI `Share.vue` SUDAH mengekspos semua yang backend dukung — expiry 0 (permanen) + satuan detik/menit/jam/hari + password opsional. Tanpa perubahan kode. Batas jumlah unduhan butuh backend (fase 3) | 2 (bawaan) |
| 54 | Share ke user tertentu | — | Share hanya link publik bertoken | QTM 3 |
| 55 | Folder drop tamu | — | Share publik bersifat unduh/lihat | 3 |
| 56 | QR code share | B | `qrcode.vue` dipakai di dialog Share | — |
| 57 | Halaman share bermerek | S | Fase 2 SELESAI: footer bermerek nama instance (CloudVM) di halaman share publik (`Share.vue`); logo & nama di header memang sudah dari branding Fase 1 | 2 ✓ |
| 58 | Kelola semua share | B | Halaman Pengaturan → Shares (`src/views/settings/Shares.vue`) | — |

## H. User & keamanan
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 59 | Sesi/JWT bisa dicabut | — | Token JWT tanpa daftar revoke (peringatan README upstream). **Prioritas keamanan tertinggi** | 3 (backend) |
| 60 | 2FA TOTP | — | Tidak ada TOTP di backend | QTM/3 |
| 61 | OIDC/passkey | S | Ada auth proxy & hook (`auth/`), tidak ada OIDC/passkey bawaan | QTM 3 |
| 62 | Izin per-folder (ACL) | S | `users.Rules` (allow/disallow per path/regex) ada — fondasi ACL, bukan ACL per-user-per-folder penuh | 3 |
| 63 | Kuota per user | — | Usage total per scope ada (`/api/usage`), kuota per user tidak ada | 3 |
| 64 | Log aktivitas/audit | — | Hanya log server standar | SDC 3 |
| 65 | Notifikasi login baru | — | Belum ada | SDC 3 |
| 66 | Kunci command runner mati | S | Flag `--disable-exec` tersedia (`cmd/root.go`, `settings.EnableExec`); verifikasi konfigurasi instalasi berjalan = operasional, di luar repo | 1 (dok) |

## I. Performa & keandalan
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 67 | Cache thumbnail | B | `diskcache/` (file cache) dipakai preview service (`http/preview.go`) | — |
| 68 | Multi-sumber folder | — | Satu scope per user | QTM 3 |
| 69 | Update real-time | — | Tidak ada websocket/SSE untuk listing | QTM 3 |
| 70 | Backup otomatis | — | Di luar repo (operasional VM) | SDC |
| 71 | Watchdog auto-restart | — | Di luar repo (operasional VM) | SDC |
| 72 | TLS/auth tambahan saat diekspos | — | Di luar repo (tunnel/proxy VM); README mewajibkan auth di depan | SDC |

## J. Aksesibilitas & kenyamanan
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 73 | Kontras & font aksesibel | S | Fase 2: `:focus-visible` global (outline 2px) di `base.css`; palet terpusat tetap. Mode font besar belum | 2 (sebagian) |
| 74 | Keyboard & screen reader | S | Fase 2: aria-label/aria-pressed pada chip filter & semua tombol toolbar listing, navigasi keyboard penuh di listing (lihat 18). Audit urutan tab menyeluruh belum | 2 (sebagian) |
| 75 | Drag antar panel | S | DITUNDA dengan alasan: tidak ada fondasi dua panel di codebase (layout satu panel + sidebar navigasi), jadi "antar panel" tidak punya target; drag file ke folder di listing tetap bawaan sebagian | tunda |
| 76 | Dialog konfirmasi cerdas | S | Fase 1: dialog Hapus menyebut nama file (tunggal), daftar nama (≤5, massal), jumlah file, dan **total ukuran** + peringatan tidak bisa dibatalkan — `src/components/prompts/Delete.vue` | 1 |

## Ringkasan Fase 1 (branch `improve/phase-1`)
Selesai & terverifikasi build: **1 (polish), 2 (palet), 4, 5 (dasar), 8, 9 (root), 10 (dasar), 11 (per-folder), 12, 13, 16 (pemilih eksplisit), 19, 20, 76**.
Tercatat bawaan (tanpa kerja ulang): 7, 16 (dasar), 35, 37, 39, 42, 51, 56, 58, 67.
Fase 2 (frontend lanjutan): 6, 14, 15, 18, 22, 23, 25, 26, 28, 32, 33, 36, 38, 40, 43, 46, 47, 48, 52, 53, 57, 73, 74, 75.
Fase 3 / keputusan strategis (backend besar atau migrasi Quantum): 3, 17, 21, 24, 27, 29, 30, 34, 41, 44, 45, 49, 50, 54, 55, 59, 60, 61, 62, 63, 64, 65, 68, 69.

## Ringkasan Fase 2 (branch `improve/phase-2`, dari `improve/phase-1`)
Selesai & terverifikasi build: **14, 15, 18, 22, 23, 25, 26, 28, 43, 47, 48, 52, 57** penuh; **6, 36, 38, 73, 74** sebagian (polish terukur); **46** bawaan + pintu batch-rename.
Terverifikasi bawaan tanpa kerja ulang: **32, 33, 40, 53** (yang backend dukung).
Ditunda dengan alasan tertulis: **75** (tidak ada fondasi dua panel), pause-per-file di **38**, EXIF/slideshow di **32**, ingat-posisi media di **33**, batas unduhan share di **53** (backend, fase 3).
Verifikasi Fase 2: `pnpm run build` (vue-tsc + vite) lolos SETELAH seluruh kode final & setelah eslint --fix (✓ ±1m26s, hanya peringatan ukuran chunk bawaan); eslint file diubah 0 error. Tidak ada file Go yang diubah di Fase 2, jadi `go build` tidak diwajibkan. Belum di-push & belum di-deploy.

## Ringkasan Fase 3 (branch `improve/phase-3`, dari `improve/phase-2`)
Mendahului Fase 3: perbaikan picker copy/move menjadi lazy-load per folder (commit terpisah di `improve/phase-2`, terdeploy sebagai v2.63.23-cloudvm.2) — pemuatan rekursif `fetchAll` kolaps pada root besar (±256 ribu entri).
Selesai & terverifikasi (build + test): **44** recycle bin (pindah ke `cloudvm-trash/`, metadata nama folder entri, halaman `/trash`: restore/hapus permanen/kosongkan), **50** tags & label warna (penyimpanan lokal seperti favorit, chip di listing, filter tag), **64** audit log (middleware Go → JSON-lines append-only `audit.log`, halaman admin `/audit`), **59** sesi dapat dicabut (token-version per user di JWT, tombol "Keluar dari semua perangkat"; `TestTokenVersionRevokesOldTokens` lulus), **41** import dari URL (endpoint POST `/api/import`, validasi skema/batas 512MiB/tanpa timpa; `TestImportFromURL` lulus), **53** batas unduhan share (field `maxDownloads` + penghitung ditegakkan di handler unduh publik, 410 saat habis; `TestPublicDownloadLimit` lulus), **27** pencari duplikat (halaman `/duplicates`, kandidat nama+ukuran di folder aktif, konfirmasi checksum dengan progres & batal).
Dilewati dengan alasan: **17** virtual scrolling — listing sudah memakai pemuatan progresif (showLimit); windowing sejati berisiko merusak model seleksi berbasis indeks, navigasi keyboard Fase 2, dan drag & drop.
Tetap ditunda (keputusan sadar): **21 & 24** (perlu layanan pengindeks), **29 & 30** (ffmpeg/pdf tools tidak tersedia), **34** (pratinjau isi arsip), **45** (undo umum; sebagian tercakup recycle bin), **49** (riwayat versi file), **60 & 61** (rombak auth), **62 & 63** (rombak model izin), **65** (perlu infra email), **68** (wilayah FileBrowser Quantum), **69** (websocket real-time), **75** (dua panel), **38** (pause per file), **3** (redesain Drive-like penuh), **32** (EXIF/slideshow), **54 & 55** (belum dikerjakan di Fase 3 ini).
