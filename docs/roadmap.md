# ChatHub v2 — Покроковий план розробки (Roadmap)

Цей документ — твій робочий чек-лист для побудови **ChatHub v2** у гілці `dev`.
План побудований за принципом **вертикальних зрізів**: кожен спринт дає працюючий наскрізний функціонал (БД -> API/WS -> UI), а кожен крок розрахований на **30–60 хвилин** і спирається тільки на вже виконані кроки.

> **Довідники поруч:** [@docs/database.md](./database.md) · [@docs/api.md](./api.md) · [@docs/sockets.md](./sockets.md) · [@docs/frontend.md](./frontend.md)

---

## Спринт 0 — Фінальна підготовка середовища (~30 хв)

- [ ] **0.1 Зафіксувати документацію та дозволити скрипти Prisma**
  - **Що робимо:** Комітимо папку `docs/` у `dev`. Через `npm install-scripts approve prisma @prisma/client @prisma/engines` дозволяємо postinstall-скрипти Prisma у `npm 12`, щоб CLI та движок Prisma працювали локально.
  - **Критерій готовності (DoD):** `git status` чистий, а команда `npx prisma -v` у `server/` виводить версію Prisma без помилок.

- [ ] **0.2 Перевірити підключення до Neon, Redis та MinIO**
  - **Що робимо:** Переконуємось, що `server/.env` містить валідні `DATABASE_URL` (pooled), `DIRECT_URL` (direct) з Neon та креденшали з `docker-compose.yml`.
  - **Критерій готовності (DoD):** `npm run docker:up` піднімає `chathub_redis` та `chathub_minio` (консоль відкривається на `http://localhost:9001`, бакет `chathub-media` існує), а `GET http://localhost:4000/api/health` повертає `status: "ok"`.

---

## Спринт 1 — База даних та Безпечна Авторизація (Вертикальний зріз #1)

*Мета спринту: реальні таблиці в Neon, реєстрація/логін/вихід, Access JWT у пам'яті + Refresh JWT в `httpOnly` cookie, захищений вхід у `/messenger`.*

### Бекенд та Shared
- [ ] **1.1 Описати Prisma-схему Фази 1 та застосувати першу міграцію**
  - **Що робимо:** У `server/prisma/schema.prisma` описуємо 7 моделей із [@docs/database.md](./database.md) (`User`, `RefreshSession`, `Contact`, `Chat`, `ChatMember`, `Message`, `Attachment`), enum-и (`ChatType`, `ChatRole`, `MessageType`, `AttachmentStatus`) та індекси. Запускаємо `prisma migrate dev --name init`.
  - **Критерій готовності (DoD):** Міграція застосувалася до Neon без помилок; у `npm run prisma:studio -w @chathub/server` видно всі 7 порожніх таблиць.

- [ ] **1.2 Створити глобальний `PrismaModule` у NestJS**
  - **Що робимо:** Додаємо `server/src/prisma/prisma.service.ts` (наслідує `PrismaClient`, реалізує `OnModuleInit` / `OnModuleDestroy`) і `prisma.module.ts` (`@Global()`), підключаємо його в `AppModule`.
  - **Критерій готовності (DoD):** `npm run dev:server` стартує без помилок і логує успішне підключення до PostgreSQL.

- [ ] **1.3 Описати Zod-схеми Auth у `@chathub/shared` та `ZodValidationPipe` на сервері**
  - **Що робимо:** У `shared/src/schemas/auth.schema.ts` створюємо `registerSchema` (`email`, `password`, `name`, `tag` з `@`, опційний `phone` — **без поля `role`**), `loginSchema` та `authUserSchema`. У `server/src/common/pipes/zod-validation.pipe.ts` додаємо пайп для валідації тіла запитів.
  - **Критерій готовності (DoD):** `npm run build:shared` збирається без помилок, типи експортуються й імпортуються в `server/` та `client/`.

- [ ] **1.4 Реалізувати `TokenService` та хешування паролів (`AuthService`)**
  - **Що робимо:** Додаємо `@nestjs/jwt` та `argon2` (або `bcryptjs` із cost >= 12) у `server/`. У `server/src/auth/auth.service.ts` реалізуємо `register`, `login`, генерацію пари `accessToken` (15m) + `refreshToken` (7d) і збереження хешу refresh-токена в таблицю `RefreshSession`.
  - **Критерій готовності (DoD):** Сервер компілюється, при реєстрації в БД створюється `User` (пароль захешований, не plain-text) і запис у `RefreshSession`.

- [ ] **1.5 Реалізувати `AuthController` (cookie-сесії) та `JwtAuthGuard`**
  - **Що робимо:** У `server/src/auth/auth.controller.ts` додаємо `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh` (ротація токена з перевіркою `revokedAt`), `POST /api/auth/logout`. Створюємо `JwtAuthGuard` та декоратор `@CurrentUser()`.
  - **Критерій готовності (DoD):** Через Postman/Insomnia: `POST /api/auth/register` повертає `{ accessToken, user }` і встановлює `Set-Cookie: refreshToken=...; HttpOnly`; `POST /api/auth/refresh` видає новий `accessToken`; `POST /api/auth/logout` відкликає сесію і чистить cookie.

- [ ] **1.6 Додати ендпоінт `GET /api/users/me`**
  - **Що робимо:** Створюємо `UsersModule` / `UsersController` із захищеним `@UseGuards(JwtAuthGuard)` маршрутом `GET /api/users/me`, який повертає безпечний `UserDto` (без `passwordHash`).
  - **Критерій готовності (DoD):** Запит без токена повертає `401 Unauthorized`; з валідним `Bearer <accessToken>` повертає профіль користувача без хешу пароля.

### Фронтенд
- [ ] **1.7 Налаштувати `useAuthStore` та Axios із авто-refresh інтерсептором**
  - **Що робимо:** У `client/src/stores/useAuthStore.ts` зберігаємо `accessToken` **тільки в пам'яті** (без `localStorage`). У `client/src/lib/api.ts` створюємо інстанс Axios (`withCredentials: true`), який підставляє `Authorization: Bearer` і при `401` один раз викликає `POST /api/auth/refresh` та повторює запит.
  - **Критерій готовності (DoD):** У DevTools -> Application -> Local Storage немає жодних токенів; при старті застосунку тихий запит `/api/auth/refresh` відновлює сесію, якщо є cookie.

- [ ] **1.8 Створити роутинг та сторінки Login / Register + захищений `/messenger`**
  - **Що робимо:** Додаємо `react-router-dom` у `client/`, створюємо сторінки `/login`, `/register` (валідація через Zod-схеми з `@chathub/shared`), компонент `ProtectedRoute` та заглушку `MessengerPage` із кнопкою Logout.
  - **Критерій готовності (DoD):** Можна зареєструватись у браузері -> потрапити на `/messenger` -> оновити сторінку (F5) і залишитись залогіненим -> натиснути Logout і потрапити на `/login`.

---

## Спринт 2 — Профіль, Контакти, Пошук та Чати (Вертикальний зріз #2)

*Мета спринту: повноцінний 3-панельний інтерфейс, редагування профілю, пошук юзерів/чатів, контакти, створення 1-на-1 та групових чатів із ролями.*

### Бекенд та Shared
- [ ] **2.1 Додати Zod-схеми профілю, контактів та чатів у `@chathub/shared`**
  - **Що робимо:** У `shared/src/schemas/` додаємо `user.schema.ts` (`updateProfileSchema`, `changePasswordSchema`) та `chat.schema.ts` (`createDirectChatSchema`, `createGroupChatSchema`, `updateGroupChatSchema`).
  - **Критерій готовності (DoD):** `npm run build:shared` проходить чисто, схеми відхиляють невалідні теги (без `@` для юзера / без `$` для групи) і зайві поля.

- [ ] **2.2 Реалізувати оновлення профілю та безпечний пошук користувачів**
  - **Що робимо:** У `UsersModule` додаємо `PATCH /api/users/me` (строгий whitelist: тільки `name`, `tag`, `phone`), `PATCH /api/users/me/password` (перевірка старого пароля) та `GET /api/users/search?q=...` через Prisma `contains` + `mode: 'insensitive'` (без `RegExp`).
  - **Критерій готовності (DoD):** Спроба передати `role` у `PATCH /api/users/me` ігнорується або відхиляється; пошук знаходить юзерів за `@tag`, ім'ям та телефоном і ділить на контакти / інші.

- [ ] **2.3 Реалізувати CRUD контактів (`ContactsModule`)**
  - **Що робимо:** Додаємо `GET /api/contacts`, `POST /api/contacts` (`{ contactId }`) та `DELETE /api/contacts/:contactId` із захистом від додавання самого себе та дублікатів.
  - **Критерій готовності (DoD):** Через API можна додати юзера в контакти, побачити його в списку та видалити; повторне додавання повертає коректний `409 Conflict`.

- [ ] **2.4 Реалізувати створення і список чатів (`ChatsModule`) без N+1**
  - **Що робимо:** Додаємо `POST /api/chats/direct` (формує `directKey = [u1, u2].sort().join(':')`, повертає існуючий чат, якщо вже є), `POST /api/chats/group` (ставить творцю `OWNER`, іншим `MEMBER`) та `GET /api/chats` (одним оптимізованим запитом Prisma повертає чати з `lastMessage`, `unreadCount` та учасниками).
  - **Критерій готовності (DoD):** Повторний `POST /api/chats/direct` з тим самим юзером не створює дублікат; `GET /api/chats` повертає відсортований список чатів з останнім повідомленням.

- [ ] **2.5 Додати `ChatRoleGuard` та управління групами**
  - **Що робимо:** Створюємо `ChatMemberGuard` і `@RequireChatRoles('OWNER', 'ADMIN')`. Додаємо `GET /api/chats/:chatId`, `GET /api/chats/search?q=...`, `PATCH /api/chats/:chatId` (`OWNER`/`ADMIN`), `POST /api/chats/:chatId/join`, `POST /api/chats/:chatId/leave`, `DELETE /api/chats/:chatId` (тільки `OWNER`).
  - **Критерій готовності (DoD):** Звичайний `MEMBER` отримує `403 Forbidden` при спробі перейменувати або видалити групу; сторонній юзер отримує `403` на `GET /api/chats/:chatId`.

### Фронтенд
- [ ] **2.6 Побудувати 3-панельний каркас `MessengerPage` + `useUiStore`**
  - **Що робимо:** Створюємо адаптивний layout (`SideMenu`, `ChatsMenu`, `ChatArea`), `client/src/stores/useUiStore.ts` (активна вкладка, відкриті модалки, активний `chatId` через URL `/messenger/:chatId`) та хуки TanStack Query `useChatsQuery`, `useContactsQuery`.
  - **Критерій готовності (DoD):** У браузері відображається список чатів і контактів із реального API, перемикання між чатами оновлює URL без зайвих ре-рендерів.

- [ ] **2.7 Реалізувати пошук, контакти та створення чатів в UI**
  - **Що робимо:** Додаємо `SearchMenu` (з debounce 300 мс), кнопки «Додати/видалити контакт», «Написати» (викликає `POST /chats/direct`) та модалку створення нової групи (назва, `$tag`, вибір учасників).
  - **Критерій готовності (DoD):** Можна знайти другого зареєстрованого користувача, додати в контакти, створити з ним приватний чат і групу — обидва одразу з'являються у списку.

- [ ] **2.8 Реалізувати модалку налаштувань профілю та `InfoMenu` чату**
  - **Що робимо:** Додаємо екран редагування профілю (`name`, `@tag`, `phone`, зміна пароля) та бокову панель `InfoMenu` для перегляду учасників, перейменування/виходу/видалення групи (з урахуванням ролі).
  - **Критерій готовності (DoD):** Зміна імені або назви групи одразу оновлює інтерфейс через `queryClient.invalidateQueries` / `setQueryData`.

---

## Спринт 3 — Real-time Повідомлення, Курсорна Пагінація та Socket.io (Вертикальний зріз #3)

*Мета спринту: повноцінний живий месенджер — обмін повідомленнями в реальному часі між двома браузерами, курсорна пагінація, онлайн-статуси в Redis, typing та прочитання.*

### Бекенд та Shared
- [ ] **3.1 Зафіксувати події Socket.io та схеми повідомлень у `@chathub/shared`**
  - **Що робимо:** Розширюємо `shared/src/events/socket-events.ts` усіма подіями Фази 1 (типізовані payload-и) та додаємо `shared/src/schemas/message.schema.ts` (`sendMessageSchema`, `editMessageSchema`, `messagesCursorQuerySchema`).
  - **Критерій готовності (DoD):** `npm run build:shared` збирається чисто; події та їхні типи доступні на сервері й клієнті.

- [ ] **3.2 Створити `RedisModule` та `PresenceService`**
  - **Що робимо:** Підключаємо `ioredis` у `server/src/redis/redis.module.ts`. У `PresenceService` реалізуємо додавання/видалення `socket.id` у Redis Set `presence:sessions:<userId>`, heartbeat без витоків таймерів і масову перевірку статусів (`getOnlineUserIds(userIds[])`).
  - **Критерій готовності (DoD):** Підключення/відключення сокета коректно оновлює ключі в Redis (перевіряється через `redis-cli`); після `disconnect` не залишається активних таймерів чи «мертвих» сесій.

- [ ] **3.3 Реалізувати `ChatGateway` (Socket.io) із безпечною авторизацією**
  - **Що робимо:** У `server/src/realtime/chat.gateway.ts` валідуємо `handshake.auth.token` при `handleConnection`, автоматично підписуємо сокет на `user:<userId>` та всі `chat:<chatId>` користувача з БД, обробляємо `typing:start` / `typing:stop` (тільки в межах кімнати `chat:<chatId>`, з перевіркою членства).
  - **Критерій готовності (DoD):** Підключення без токена або з битим токеном одразу відхиляється; подія `typing` приходить тільки учасникам цього чату.

- [ ] **3.4 Реалізувати `MessagesModule` (курсорна пагінація + відправка)**
  - **Що робимо:** Додаємо `GET /api/chats/:chatId/messages?cursor=...&limit=30` (захищено `ChatMemberGuard`, сортування `(createdAt DESC, id DESC)`, повертає `{ items, nextCursor }`) та `POST /api/chats/:chatId/messages` (у транзакції створює `Message`, оновлює `Chat.lastMessageAt`, інкрементує `unreadCount` іншим учасникам і емітить WS `message:new`).
  - **Критерій готовності (DoD):** Запит першої та другої сторінки через `nextCursor` повертає повідомлення без дублікатів і пропусків; після `POST` інший підключений клієнт миттєво отримує подію `message:new`.

- [ ] **3.5 Реалізувати редагування, видалення та позначку прочитання повідомлень**
  - **Що робимо:** Додаємо `PATCH /api/messages/:messageId` (тільки автор, ставить `editedAt`), `DELETE /api/messages/:messageId` (автор або `OWNER`/`ADMIN`, ставить `deletedAt`), `PATCH /api/chats/:chatId/read` (оновлює `ChatMember.lastReadAt`, скидає `unreadCount = 0`) із відповідними WS-подіями (`message:updated`, `message:deleted`, `chat:read`).
  - **Критерій готовності (DoD):** Редагування, видалення і прочитання коректно оновлюють БД та миттєво розсилають події в кімнату `chat:<chatId>`.

### Фронтенд
- [ ] **3.6 Створити `useSocketStore`, `usePresenceStore` та хук синхронізації кешу**
  - **Що робимо:** Підключаємо `socket.io-client` із передачею `{ auth: { token } }` після авторизації. Створюємо хук `useRealtimeSync()`, який слухає події сокета й точково оновлює TanStack Query кеш (`['chats']`, `['messages', chatId]`) та `usePresenceStore` (онлайн-юзери + `typingByChat`).
  - **Критерій готовності (DoD):** При відкритті двох вкладок під різними юзерами обидві бачать зелений індикатор онлайн одна одної і миттєво реагують на закриття вкладки.

- [ ] **3.7 Побудувати повноцінний `ChatArea` (історія, infinite scroll, відправка, ПКМ)**
  - **Що робимо:** У `Messages.tsx` підключаємо `useInfiniteQuery` + `IntersectionObserver` для підвантаження старіших повідомлень при скролі вгору. У `BottomMenu.tsx` реалізуємо відправку, режим редагування та debounced `typing`. Додаємо контекстне меню повідомлення (редагувати/видалити) та автоматичний `markAsRead` при відкритті чату.
  - **Критерій готовності (DoD):** Два юзери в різних вікнах браузера можуть переписуватися в реальному часі, бачити індикатор «друкує...», редагувати/видаляти повідомлення, бачити оновлення лічильника непрочитаних і скролити історію вгору.

---

## Спринт 4 — Медіафайли (S3 / MinIO), Теми та Завершення Фази 1 (Вертикальний зріз #4)

*Мета спринту: безпечне завантаження файлів і аватарів напряму в MinIO через Presigned URLs, налаштування вигляду та доведення Фази 1 до релізу в `main`.*

### Бекенд та Shared
- [ ] **4.1 Створити `StorageModule` для S3 / MinIO (`Presigned URLs`)**
  - **Що робимо:** У `server/src/storage/storage.service.ts` налаштовуємо `S3Client` (`forcePathStyle: true` для MinIO) та методи `createPresignedUploadUrl`, `createPresignedDownloadUrl`, `headObject`, `deleteObject`.
  - **Критерій готовності (DoD):** Сервер генерує валідний presigned PUT URL, за яким `curl -X PUT --upload-file ...` успішно кладе файл у бакет `chathub-media`.

- [ ] **4.2 Додати `MediaModule` та прив'язку `Attachment` до повідомлень і аватарів**
  - **Що робимо:** Додаємо `POST /api/media/presign-upload` (перевіряє MIME whitelist, ліміт розміру, членство в чаті, створює `Attachment` зі статусом `PENDING`), `GET /api/media/:attachmentId/url` (перевіряє доступ до чату, видає короткоживучий GET URL), підтримку `attachmentIds` у `POST /api/chats/:chatId/messages` та `PATCH /api/users/me/avatar` / `PATCH /api/chats/:chatId/avatar`.
  - **Критерій готовності (DoD):** Файл неможливо завантажити чи відкрити без авторизації та прав на чат; повідомлення з фото зберігає зв'язок `Attachment` зі статусом `READY`.

### Фронтенд
- [ ] **4.3 Реалізувати завантаження файлів у `BottomMenu` + відображення медіа**
  - **Що робимо:** Додаємо вибір файлів, прев'ю перед відправкою, прямий `axios.put(uploadUrl, file)` із прогрес-баром та `AbortController` для скасування, відправку повідомлення після завершення аплоаду, відображення зображень/файлів у `Message` та лайтбокс `ImageViewer`. Додаємо завантаження аватара в профілі та групі.
  - **Критерій готовності (DoD):** Користувач завантажує фото або файл -> бачить прогрес -> інший учасник миттєво бачить повідомлення з картинкою і може відкрити її на весь екран; скасування під час завантаження коректно перериває запит.

- [ ] **4.4 Реалізувати теми (`dark`/`light`), акцентний колір і розмір шрифту**
  - **Що робимо:** Додаємо в `useUiStore` (`zustand/middleware` `persist`) збереження `theme`, `accentColor`, `fontSize` і синхронізацію з CSS-змінними / `data-theme` на `<html>`, плюс UI-екран у `SettingsMenu`.
  - **Критерій готовності (DoD):** Зміна теми, кольору або шрифту миттєво застосовується до інтерфейсу і зберігається після F5.

### Стабілізація та реліз Фази 1
- [ ] **4.5 Написати базові тести критичних модулів і провести фінальне рев'ю**
  - **Що робимо:** Додаємо unit/integration тести на `AuthService` (реєстрація, ротація refresh-токена, неможливість підміни ролі), `ChatRoleGuard` та `MessagesService` (курсорна пагінація). Перевіряємо Docker, CORS, env-валідацію при старті сервера.
  - **Критерій готовності (DoD):** Тести зелені, `npm run build` проходить без попереджень, гілка `dev` готова до мерджу в `main` як **v2.0-mvp**.

---

## Фаза 2 — Розширені фічі (оглядовий план після стабілізації Фази 1)

Кожен спринт Фази 2 додається поверх стабільного ядра окремим вертикальним зрізом:

### Спринт 5 — Мультимовність (i18n) та Блокування користувачів
- [ ] **5.1** Підключити `i18next` + `react-i18next` із типізованими ключами, lazy-завантаженням 6 локалей (`uk`, `en`, `de`, `es`, `fr`, `ru`) та екраном вибору мови в `SettingsMenu`.
- [ ] **5.2** Додати таблицю `UserBlock` у Prisma, ендпоінти блокування/розблокування та перевірки в `ChatsModule`, `MessagesModule` і `ChatGateway`.

### Спринт 6 — Асинхронна обробка відео (BullMQ + `ffmpeg`) та Shaka Player
- [ ] **6.1** Підключити `@nestjs/bullmq` (через уже наявний Redis) і створити воркер обробки відео (`Attachment.status: PENDING -> PROCESSING -> READY | FAILED`).
- [ ] **6.2** У воркері генерувати `thumbnail.jpg` та адаптивні HLS/DASH сегменти через `ffmpeg` і заливати їх у S3/MinIO (жодного `ffmpeg` всередині HTTP-запитів).
- [ ] **6.3** Портувати `ShakaVideoPlayer` на React + TypeScript + Tailwind з підтримкою перемикання якості HLS/DASH та ледачим завантаженням за кліком на прев'ю.

### Спринт 7 — Аудіо- та відеодзвінки (WebRTC)
- [ ] **7.1** Додати контейнер **Coturn** (STUN/TURN) у `docker-compose.yml` та ендпоінт видачі тимчасових TURN-креденшалів.
- [ ] **7.2** Реалізувати типізований WebRTC-сигналінг у `ChatGateway` (`rtc:offer`, `rtc:answer`, `rtc:ice-candidate`, `rtc:reject`, `rtc:busy`, `rtc:end-call`).
- [ ] **7.3** Створити хук `useWebRtcCall` та компонент `VideoCallModal` (аудіо/відео, mute, перемикання камери, коректний cleanup усіх медіатреків).
