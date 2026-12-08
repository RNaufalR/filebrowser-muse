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
| 6 | Mobile-first | S | `src/css/mobile.css`, mode seleksi mobile di FileListing. Bottom bar/swipe belum | 2 |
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
| 14 | Kolom daftar bisa diatur | — | Header list tetap (nama/ukuran/modified) | 2 |
| 15 | Ukuran folder ditampilkan | — | Item folder menampilkan "—"; endpoint recursive ada (`http/resource.go: resourceGetRecursiveHandler`) untuk agregasi | 2 |
| 16 | List/Grid/Gallery | B | Tiga mode sudah ada: `list`, `mosaic`, `mosaic gallery` (`users.ViewMode`, siklus tombol). Fase 1: pemilih mode eksplisit 3 tombol di toolbar (`setViewMode`) | 1 |
| 17 | Virtual scrolling | S | Pemuatan bertahap via scroll (`showLimit` + `scrollEvent`), bukan virtualisasi sejati | 3 |
| 18 | Quick jump & keyboard | S | Shortcut ada: Ctrl+F(shift)/C/X/V/A/S, Delete, F2, Esc, F1 (`FileListing.vue`, `Files.vue`). Ketik-huruf-untuk-lompat & `/` belum | 2 |
| 19 | Favorit & pin | — | Fase 1: bintang untuk item terpilih (header), tersimpan di preferences, daftar favorit tampil di Sidebar | 1 |
| 20 | Halaman Recent | — | Fase 1: route `/recent` (`src/views/files/Recent.vue`) memakai `api.fetchAll` (endpoint recursive bawaan), 100 item terbaru lintas folder, tautan di Sidebar | 1 |

## C. Search
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 21 | Search terindeks instan | — | `search/search.go` memindai filesystem per query (afero.Walk) | QTM/SDC 3 |
| 22 | Search global lintas folder | S | Search berjalan dari scope user dengan filter `type:` dll. (`search/conditions.go`), hasil berupa daftar path | 2 |
| 23 | Filter search lanjutan | S | Sintaks query bawaan mendukung kondisi tipe/kondisi (`search.parseSearch`), UI panel belum ada | 2 |
| 24 | Full-text search isi dokumen | — | Hanya nama file | SDC 3 |
| 25 | Hasil search dengan thumbnail | — | Hasil search teks polos (`src/components/Search.vue`) | 2 |
| 26 | Riwayat & saran search | — | Belum ada | 2 |
| 27 | Deteksi duplikat | — | Checksum backend ada (lihat 51) — fondasi tersedia | SDC 3 |
| 28 | Laporan file raksasa & lama | — | Sebagian kecil tercakup dashboard root (file terbesar di root) | SDC 2 |

## D. Preview & media
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 29 | Thumbnail video | — | `http/preview.go` hanya gambar; tidak ada ffmpeg di repo | QTM 3 |
| 30 | Thumbnail dokumen/PDF | — | Preview service hanya gambar | QTM/SDC 3 |
| 31 | Baca PDF di browser | S | Tipe `pdf` dikenali; preview mengandalkan viewer bawaan browser via raw URL | 2 |
| 32 | Galeri foto layak | S | `ExtendedImage.vue` + mode gallery; EXIF/slideshow belum | 2 |
| 33 | Pemutar video/audio lebih baik | S | `VideoPlayer.vue` (video.js + hotkeys + mobile-ui); ingat posisi/playlist belum | 2 |
| 34 | Preview isi arsip | — | Arsip hanya untuk download (`http/raw.go`) | 3 |
| 35 | Preview kode & markdown++ | B | Ace editor + `marked` + KaTeX (`src/css/mdPreview.css`), CSV viewer khusus | — |
| 36 | Editor teks lebih kuat | S | Ace: folding/language tools ada (`Editor.vue`); cari-ganti ada di Ace, minimap/autosave belum | 2 |

## E. Upload/download
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 37 | Upload resumable | B | TUS: `http/tus_handlers.go`, `src/api/tus.ts`, `tus-js-client`; pengaturan chunk/retry di Global Settings | — |
| 38 | Antrian upload jelas | S | Store upload + daftar file (`src/stores/upload.ts`, `UploadFiles.vue`); kecepatan/ETA per file belum | 2 |
| 39 | Upload folder utuh | B | Input `webkitdirectory` + drag-drop scan (`src/utils/upload.ts`) + prompt Upload | — |
| 40 | Download ZIP folder andal | S | `http/raw.go` streaming arsip zip/tar/dll.; indikator progres unduhan browser tidak tersedia | 2 |
| 41 | Import dari URL | — | Belum ada endpoint unduh-URL | SDC 3 |
| 42 | WebDAV | B | Handler DAV terdaftar di `http/http.go` (dibuktikan live `/dav/` 200 pada instalasi berjalan) | — |
| 43 | Notifikasi transfer selesai | S | Toast sukses upload ada; notifikasi sistem/push belum | 2 |

## F. Manajemen file
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 44 | Recycle bin | — | Hapus = permanen (`api.remove` → DELETE). Celah terbesar | 3 (backend) |
| 45 | Undo operasi | — | Pasangan alami 44 | 3 |
| 46 | Operasi massal | S | Multi-select + copy/move/delete/download massal ada; checkbox mode mobile sebagian | 2 |
| 47 | Dialog copy/move pohon folder | S | `prompts/Copy.vue`/`Move.vue` memakai daftar folder (FileList), bukan pohon + search | 2 |
| 48 | Batch rename | — | Rename hanya satu file (`prompts/Rename.vue`) | 2 |
| 49 | Riwayat versi file | — | Belum ada | 3/SDC |
| 50 | Tag & label warna | — | Belum ada model data tag | 3 |
| 51 | Checksum file | B | `files/file.go`: md5/sha1/sha256/sha512; endpoint checksum + dialog Info menampilkannya | — |
| 52 | Properti file lengkap | S | `prompts/Info.vue`: ukuran, modified, jumlah isi; path penuh + salin path + tanggal akses belum | 2 |

## G. Sharing
| # | Item | Status | Bukti / catatan | Fase |
|---|------|--------|-----------------|------|
| 53 | Share link lengkap | S | `share/share.go`: password (hash) + expire + unit jam/hari/dll. Batas jumlah unduhan belum ada | 2 |
| 54 | Share ke user tertentu | — | Share hanya link publik bertoken | QTM 3 |
| 55 | Folder drop tamu | — | Share publik bersifat unduh/lihat | 3 |
| 56 | QR code share | B | `qrcode.vue` dipakai di dialog Share | — |
| 57 | Halaman share bermerek | S | Halaman Share memakai logo/nama instance; warna custom via branding | 2 |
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
| 73 | Kontras & font aksesibel | S | Variabel warna terpusat; mode font besar belum. Fase 1: `prefers-reduced-motion` dihormati | 2 |
| 74 | Keyboard & screen reader | S | aria-label/role di item & header, fokus prompt; urutan tab belum diaudit penuh | 2 |
| 75 | Drag antar panel | S | Drag file ke folder di listing ada (`ListingItem` drop); ke breadcrumb/sidebar belum | 2 |
| 76 | Dialog konfirmasi cerdas | S | Fase 1: dialog Hapus menyebut nama file (tunggal), daftar nama (≤5, massal), jumlah file, dan **total ukuran** + peringatan tidak bisa dibatalkan — `src/components/prompts/Delete.vue` | 1 |

## Ringkasan Fase 1 (branch `improve/phase-1`)
Selesai & terverifikasi build: **1 (polish), 2 (palet), 4, 5 (dasar), 8, 9 (root), 10 (dasar), 11 (per-folder), 12, 13, 16 (pemilih eksplisit), 19, 20, 76**.
Tercatat bawaan (tanpa kerja ulang): 7, 16 (dasar), 35, 37, 39, 42, 51, 56, 58, 67.
Fase 2 (frontend lanjutan): 6, 14, 15, 18, 22, 23, 25, 26, 28, 32, 33, 36, 38, 40, 43, 46, 47, 48, 52, 53, 57, 73, 74, 75.
Fase 3 / keputusan strategis (backend besar atau migrasi Quantum): 3, 17, 21, 24, 27, 29, 30, 34, 41, 44, 45, 49, 50, 54, 55, 59, 60, 61, 62, 63, 64, 65, 68, 69.
