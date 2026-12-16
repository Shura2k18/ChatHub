# REST API: Довідник маршрутів v1 -> План v2

Усі маршрути у ChatHub v1 монтувалися в `server/index.js` під префіксом `/api`.
Авторизація (де позначено **Auth: JWT**) здійснювалася через заголовок `Authorization: Bearer <accessToken>` (`auth-middleware.js`).

---

## 1. Auth (`/api/auth`)

| Метод | Шлях | Auth | Параметри / Тіло | Відповідь | Бізнес-логіка v1 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/reg` | Public | `body`: `{ email, password, name, tag, phone, role }` | `200`: `{ token: { accessToken }, user: UserDto }` | Перевіряє унікальність `email`, наявність `@` у `tag`, хешує пароль (`bcrypt`, 3 раунди), ставить дефолтний аватар `uploads/users/user.png`, генерує JWT на 30 днів. Відправка пошти закоментована. |
| `POST` | `/api/auth/login` | Public | `body`: `{ email, password }` | `200`: `{ token: { accessToken }, user: UserDto }` | Шукає юзера за `email`, звіряє пароль через `bcrypt.compare`, повертає `{ token, user }`. |
| `GET` | `/api/auth/activate/:link` | Public | `params`: `link` (UUID) | `302` Redirect на `CLIENT_URL` | Знаходить юзера за `activationLink`, встановлює `isActivated = true`. |

**Що міняємо у v2:**
- Прибрати `role` з `req.body` (критична вразливість v1).
- Додати `POST /api/auth/refresh`, `POST /api/auth/logout`, `POST /api/auth/logout-all`.
- Access JWT (15 хв) повертається в JSON і зберігається в пам'яті клієнта; Refresh JWT (7–30 дн.) — в `httpOnly; Secure; SameSite=Lax` cookie з ротацією в БД.

---

## 2. Users & Contacts (`/api/user`)

| Метод | Шлях | Auth | Параметри / Тіло | Відповідь | Бізнес-логіка v1 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/user/me` | JWT | — | `200`: `UserDto` | Повертає профіль поточного користувача. |
| `GET` | `/api/user/` | JWT | — | `200`: `UserDto[]` | Повертає всіх користувачів, крім поточного. |
| `GET` | `/api/user/:id` | JWT | `params`: `id` | `200`: `UserDto` | Повертає користувача за ID. |
| `GET` | `/api/user/findUsers/:text` | JWT | `params`: `text` | `200`: `{ myData: UserDto[], searchResult: UserDto[] }` | Пошук за префіксом: `@...` -> по `tag`, `+123...` -> по `phone`, тільки цифри -> `name` або `phone`, текст -> по `name`. Ділить результат на наявні контакти (`myData`) та інших (`searchResult`). |
| `PATCH` | `/api/user/updateData` | JWT | `body`: `{ [key]: value }` (1 пара ключ-значення) | `200` (порожнє тіло) | Оновлює `name`, `tag`, `phone` або `password`. Шле WS-події `newUserData` релевантним юзерам і `updateMyData` активним сесіям власника. **Діра v1:** приймає довільний `key` без whitelist. |
| `PATCH` | `/api/user/updateImage` | JWT | `multipart/form-data`: `imageUrl` (1 файл) | `200` (порожнє тіло) | Зберігає файл у `uploads/users/<userId>/`, видаляє старий аватар, оновлює БД, емітить `newUserData` і `updateMyData`. |
| `GET` | `/api/user/getContacts` | JWT | — | `200`: `UserDto[]` | Повертає список контактів поточного користувача. |
| `POST` | `/api/user/addContact` | JWT | `body`: `{ contactId }` | `200` (фактично порожнє тіло) | Додає `contactId` у `UserContacts`, емітить `addContact` на всі сесії юзера. |
| `DELETE` | `/api/user/deleteContact` | JWT | `body`: `{ contactId }` | `204` | Видаляє `contactId` з `UserContacts`, емітить `deleteContact` на всі сесії юзера. |

---

## 3. Chatrooms (`/api/chatroom`)

| Метод | Шлях | Auth | Параметри / Тіло | Відповідь | Бізнес-логіка v1 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/chatroom/getRooms` | JWT | — | `200`: `Array<{ chat, members }>` | Повертає всі чати користувача з масивом учасників та `unreadCount`. **Проблема v1:** N+1 запити в Mongo на кожен чат. |
| `GET` | `/api/chatroom/getRoom/:chatroom` | JWT | `params`: `chatroom` (ID) | `200`: `{ chatroom, members }` | Перевіряє участь юзера, повертає дані кімнати та учасників. |
| `GET` | `/api/chatroom/findRooms/:text` | JWT | `params`: `text` | `200`: `{ myData: Chat[], searchResult: Chat[] }` | Пошук: `$...` -> по `tag`, інакше по `name`; якщо порожньо — шукає серед приватних чатів за іменем співрозмовника (у v1 — повний скан усіх private-чатів БД). |
| `POST` | `/api/chatroom/createRoom` | JWT | `multipart/form-data`: `type`, `users` (JSON-масив ID), опційно `name`, `tag` (`$...`), `imageUrl` | `200` (порожнє тіло) | Створює `Chatroom` та записи `Roompersist` (творець = `owner`; у `private` обидва = `owner`). Переміщує аватар з `temp`. Емітить `newChatroom` учасникам. |
| `POST` | `/api/chatroom/joinRoom` | JWT | `body`: `{ chatroomId }` | `200`: `{ chatroom, members }` | Дозволяє приєднатися до не-приватного чату. Емітить `joinNewUser` у кімнату. |
| `POST` | `/api/chatroom/leaveRoom` | JWT | `body`: `{ chatroomId }` | `204` | Видаляє запис `Roompersist`, емітить `leaveChatroom`. |
| `DELETE` | `/api/chatroom/deleteRoom` | JWT | `body`: `{ chatroomId }` | `200` | Тільки для `role === "owner"`. Видаляє чат, учасників, повідомлення, папку `uploads/chats/<id>`, емітить `deleteChatroom`. |
| `PATCH` | `/api/chatroom/updateName` | JWT | `body`: `{ chatroomId, newName }` *(валідатор перевіряв `name` — баг v1)* | `200`: `Chatroom` | Оновлює назву чату (у v1 не перевірялася роль `owner`/`admin`). |
| `PATCH` | `/api/chatroom/updateImage` | JWT | `multipart/form-data`: `chatroomId`, `imageUrl` | `200`: `Chatroom` | Оновлює аватар чату, видаляє попередній файл (без перевірки ролі `owner`/`admin`). |

---

## 4. Messages (`/api/message`)

| Метод | Шлях | Auth | Параметри / Тіло | Відповідь | Бізнес-логіка v1 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/message/sendMessage` | JWT | `multipart/form-data`: `chatroomId`, `messageType` (`text`/`image`/`video`/...), `content?`, `files[]` (до 10 файлів, макс. 2 ГБ) | `201` (порожнє тіло) | Перевіряє участь у чаті, створює `Message`, переміщує файли з `temp` у `uploads/chats/<chatId>/messages/<msgId>/`. Для `video` без клієнтського `thumbnail.jpg` запускає `fluent-ffmpeg` прямо в запиті. Оновлює `Chatroom.updatedAt`, інкрементує `unreadCount` іншим учасникам, емітить `newMessage`. |
| `PATCH` | `/api/message/editMessage` | JWT | `body`: `{ chatroomId, messageId, message }` | `204` | Перевіряє авторство і наявність тексту, ставить `isChanged = true`, емітить `editMessage`. |
| `PATCH` | `/api/message/markAsRead` | JWT | `body`: `{ chatroomId }` | `204` | Ставить `isRead = true` усім чужим повідомленням у чаті, обнуляє `unreadCount` поточного юзера, емітить `messagesRead`. |
| `DELETE` | `/api/message/deleteMessage` | JWT | `body`: `{ chatroomId, messageId }` | `204` | Дозволено автору або не-`member` (тобто `owner`). Видаляє папку медіа з диска (`fs.rmSync`), видаляє запис у БД, емітить `deleteMessage`. |
| `GET` | `/api/message/getMessages/:chatroomId` | JWT | `params`: `chatroomId`; `query`: `page=1`, `limit=50` | `200`: `Message[]` або `{ messages, mediaCounters }` (якщо `page === 1 && limit !== 1`) | Offset-пагінація (`skip/limit`) від новіших до старіших. **Діра v1:** не перевіряє, чи юзер є учасником чату! На 1-й сторінці додатково рахує кількість фото/відео у чаті. |
| `GET` | `/api/message/findMessages/` | JWT | `query`: `chatroomId`, `message` | `200`: `Message[]` | Пошук повідомлень за `RegExp` (у v1 шукав по полю `message` замість `content` — непрацюючий баг + ризик ReDoS + без перевірки участі в чаті). |

---

## 5. Files & Media (v1 -> v2)

- **У v1:** усі файли зберігалися в `server/uploads/` через `multer.diskStorage` (`file-middleware.js`) і віддавалися **публічно без авторизації** через `app.use("/api/uploads", express.static("uploads"))`.
- **У v2 (Фаза 1):**
  1. `POST /api/media/presign-upload` (Auth: JWT) -> перевіряє права на чат, MIME-тип і розмір -> повертає `{ uploadUrl, storageKey }`.
  2. Клієнт завантажує файл напряму у S3/MinIO (`PUT uploadUrl`) із прогресом і `AbortController`.
  3. Клієнт надсилає `POST /api/chats/:chatId/messages` із `attachmentKeys` -> сервер перевіряє наявність об'єкта у S3 і створює `Message` + `Attachment`.
  4. Видача приватних медіа — через короткоживучі Presigned Download URLs лише для учасників чату.
