# ChatHub — Технічна документація (v1 Reference -> v2 Plan)

Ця папка містить модульний технічний довідник попередньої версії **ChatHub v1** (заархівованої у гілці `legacy_v1`) та орієнтири її трансформації в **ChatHub v2** (розробляється у гілці `dev`).

Кожен файл присвячений окремому шару, щоб до нього можна було точково звертатися в роботі (`@docs/...`) без перевантаження контексту.

---

## Навігація по документації

| Файл | Зміст |
| :--- | :--- |
| [database.md](./database.md) | Моделі MongoDB/Mongoose із v1, ER-діаграма та план трансформації у PostgreSQL + Prisma (v2). |
| [api.md](./api.md) | Повний перелік REST-ендпоінтів v1 (Auth, Users, Chats, Messages, Files) + ключові проблеми та зміни у v2. |
| [sockets.md](./sockets.md) | Карта подій Socket.io (`Client <-> Server`), логіка кімнат, Redis-присутність та WebRTC-сигналінг. |
| [frontend.md](./frontend.md) | Сторінки, компоненти, Redux-слайси, сценарії користувача у v1 та мапінг стану на TanStack Query + Zustand. |

---

## Порівняння стеку: v1 vs v2

| Шар | ChatHub v1 (`legacy_v1`) | ChatHub v2 (`dev`) |
| :--- | :--- | :--- |
| **Мова** | JavaScript (без типізації) | TypeScript (монорепозиторій + `@chathub/shared` + Zod) |
| **Бекенд** | Express 4 (CommonJS/ESM мікс) | NestJS 11 (DI, Guards, Pipes, Gateways) |
| **БД та ORM** | MongoDB + Mongoose 7 | PostgreSQL (Neon: pooled + direct URL) + Prisma 6 |
| **Кеш / Присутність** | Redis 4 (онлайн-сесії в Set + TTL) | Redis 7 (`ioredis`, Docker) — присутність + черги (Фаза 2) |
| **Файли / Медіа** | Локальний диск (`server/uploads` + `express.static`) | S3-сумісне сховище (`pgsty/silo` / MinIO) + Presigned URLs |
| **Авторизація** | 1 JWT на 30 днів у `localStorage` + `?token=` у WS | Access JWT у пам'яті (15 хв) + Refresh JWT в `httpOnly` cookie |
| **Фронтенд** | Create React App (React 18, SCSS) | Vite 6 + React 19 + Tailwind CSS v4 |
| **Стан клієнта** | Redux Toolkit (7 слайсів + thunks) + Context API | TanStack Query (серверний стан) + Zustand (UI/сесія/сокети) |
| **Відео / Дзвінки** | `fluent-ffmpeg` у HTTP-запиті + Shaka Player + WebRTC (STUN) | Фаза 2: BullMQ + `ffmpeg` (HLS/DASH) + Shaka Player + WebRTC (STUN/TURN) |

---

## Зведена таблиця фіч (v1 -> Фаза 1 / Фаза 2)

Усі фічі першої версії збережені в дорожній карті v2, але розділені на дві фази для впровадження вертикальними зрізами:

| Функціональність | Статус у v1 | План у v2 | Ключові покращення у v2 |
| :--- | :--- | :--- | :--- |
| Реєстрація, логін, активація акаунта | Реалізовано (активація закоментована) | **Фаза 1 (MVP)** | Прибрано `role` з `req.body`, Argon2/bcrypt >=12, Access + Refresh ротація в `httpOnly` cookie |
| Профіль користувача (ім'я, `@tag`, телефон, пароль, аватар) | Реалізовано | **Фаза 1 (MVP)** | Явний whitelist полів (Zod DTO), аватари через S3 Presigned URL |
| Контакти (додати, видалити, список) | Реалізовано | **Фаза 1 (MVP)** | Окрема зв'язувальна таблиця з унікальним індексом `(userId, contactId)` |
| Пошук користувачів (`@tag`, телефон, ім'я) та чатів (`$tag`, назва) | Реалізовано | **Фаза 1 (MVP)** | Заміна небезпечного `new RegExp` (ReDoS) на параметризовані `ILIKE` / `pg_trgm` |
| Приватні (1-на-1) та групові чати | Реалізовано | **Фаза 1 (MVP)** | Унікальність приватного чату між парою юзерів, ролі `OWNER` / `ADMIN` / `MEMBER` |
| Повідомлення (текст, редагування, видалення, прочитання, лічильники) | Реалізовано | **Фаза 1 (MVP)** | Курсорна пагінація (`createdAt, id`), композитні індекси, усунення N+1 |
| Real-time Socket.io (кімнати, typing, онлайн-статус у Redis) | Реалізовано | **Фаза 1 (MVP)** | Авторизація кімнат на сервері, очищення таймерів при `disconnect`, без `?token=` у URL |
| Завантаження файлів (фото, відео, документи) + прогрес / скасування | Реалізовано (до 2 ГБ на диск) | **Фаза 1 (MVP)** | Пряме завантаження у S3/MinIO через Presigned URLs, перевірка MIME і прав доступу |
| Теми (`dark`/`light`), акцентний колір, розмір шрифту | Реалізовано | **Фаза 1 (MVP)** | CSS-змінні + Tailwind + Zustand persist |
| Мультимовність (`uk`, `en`, `de`, `es`, `fr`, `ru`) | Реалізовано (`i18next`) | **Фаза 2** | Типізовані неймспейси `react-i18next`, lazy-завантаження локалей |
| Генерація прев'ю та адаптивний стрімінг відео (`ffmpeg` + Shaka Player) | Частково (синхронний `ffmpeg` + MP4) | **Фаза 2** | Асинхронний воркер BullMQ + Redis, транскодування в HLS/DASH для Shaka Player |
| Аудіо- та відеодзвінки (WebRTC) | Базовий P2P (тільки STUN) | **Фаза 2** | Повноцінний сигналінг + власний TURN-сервер (Coturn) + обробка станів зайнятості |
| Блокування користувачів (`blockedUsers`) | Лише поле в моделі | **Фаза 2** | Окрема таблиця `UserBlock` + перевірки на рівні API та Socket.io |

---

## Базова архітектура v2 (високорівнева)

```mermaid
flowchart LR
  Client["Client (Vite + React + TS)"]
  Server["Server (NestJS + Prisma + Socket.io)"]
  Neon[("PostgreSQL (Neon)")]
  Redis[("Redis (Presence / BullMQ)")]
  S3[("S3 / MinIO (Media)")]

  Client -- "REST (Access JWT + httpOnly Cookie)" --> Server
  Client <-- "Socket.io (Auth Handshake)" --> Server
  Client -- "Direct Upload / Download (Presigned URL)" --> S3
  Server --> Neon
  Server --> Redis
  Server -- "Sign URLs / Metadata" --> S3
```
