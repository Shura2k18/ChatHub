# База даних: Моделі v1 (MongoDB) -> Схема v2 (PostgreSQL / Prisma)

## 1. Моделі MongoDB/Mongoose у ChatHub v1

У v1 використовувалось 5 колекцій Mongoose (`server/models/`). Нижче наведено їх точну структуру з `legacy_v1`.

### `User` (`user-model.js`)
| Поле | Тип | Обмеження / Дефолт | Примітка |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Автоматично |
| `email` | `String` | `unique`, `required` | Логін |
| `password` | `String` | `required` | Хеш `bcryptjs` (у v1 — лише 3 раунди) |
| `phone` | `String` | `unique`, `required` | Пробіли видаляються при реєстрації |
| `name` | `String` | `required` | Відображуване ім'я |
| `tag` | `String` | `unique`, `required` | Обов'язково містить `@` (мін. 5 символів) |
| `role` | `String` | default `"user"` | **Проблема v1:** приймалася з `req.body` |
| `imageUrl` | `String` | optional | Дефолт `"uploads/users/user.png"` |
| `isActivated` | `Boolean` | default `false` | Посилання активації було закоментоване |
| `activationLink` | `String` | optional | UUID v4 |
| `blockedUsers` | `ObjectId[]` | ref `User` | У бізнес-логіці v1 не використовувалося |
| `createdAt`, `updatedAt` | `Date` | `timestamps: true` | — |

*Індекси v1:* text-індекс `{ name: "text", tag: "text" }` + unique на `email`, `phone`, `tag`.

### `UserContacts` (`user-contacts-model.js`)
| Поле | Тип | Зв'язок | Примітка |
| :--- | :--- | :--- | :--- |
| `userId` | `ObjectId` | ref `User` | Власник списку контактів (індексу не було) |
| `contacts` | `Array` | — | Елементи: `{ contactId: ObjectId (ref User), addedAt: Date }` |

### `Chatroom` (`chatroom-model.js`)
| Поле | Тип | Обмеження | Примітка |
| :--- | :--- | :--- | :--- |
| `name` | `String` | required якщо `type !== "private"` | Назва групи |
| `tag` | `String` | `unique`, required якщо `type !== "private"` | Починається з `$` (мін. 5 символів) |
| `type` | `String` | `required` | `"private"` або груповий (`"group"` / `"public"`) |
| `imageUrl` | `String` | optional | Дефолт `"uploads/chats/chat.png"` |
| `createdBy` | `ObjectId` | ref `User`, `required` | Творець кімнати |
| `createdAt`, `updatedAt` | `Date` | `timestamps: true` | `updatedAt` вручну оновлюється при новому повідомленні |

*Індекси v1:* text-індекс `{ name: "text", tag: "text" }`. **Баг v1:** `tag: { unique: true }` без `sparse: true` конфліктує при створенні >1 приватного чату з `tag: null/undefined`.

### `Roompersist` (`room-participants-model.js`)
Зв'язувальна колекція учасників чатів:
| Поле | Тип | Дефолт / Зв'язок | Примітка |
| :--- | :--- | :--- | :--- |
| `chatroomId` | `ObjectId` | ref `Chatroom` | Індексу не було |
| `user` | `ObjectId` | ref `User` | Індексу не було |
| `role` | `String` | default `"member"` | Значення у v1: `"owner"`, `"member"` (у private обидва `"owner"`) |
| `unreadCount` | `Number` | default `0` | Інкрементується при `sendMessage`, скидається при `markAsRead` |

### `Message` (`message-model.js`)
| Поле | Тип | Дефолт / Зв'язок | Примітка |
| :--- | :--- | :--- | :--- |
| `chatroomId` | `ObjectId` | ref `Chatroom` | Індексу не було |
| `user` | `ObjectId` | ref `User` | Автор повідомлення |
| `messageType` | `String` | — | `"text"`, `"image"`, `"video"`, файл |
| `content` | `String` | required якщо `messageType === "text"` | Текст повідомлення |
| `fileUrl` | `String` | optional | Локальний шлях у `uploads/chats/...` |
| `thumbnail` | `String` | optional | Шлях до `thumbnail.jpg` для відео |
| `isChanged` | `Boolean` | default `false` | Позначка редагування |
| `isRead` | `Boolean` | default `false` | **Обмеження v1:** один булевий прапор на весь чат |

---

## 2. ER-діаграма зв'язків (v1)

```mermaid
erDiagram
  USER ||--o| USER_CONTACTS : "owns list"
  USER ||--o{ ROOM_PERSIST : "participates"
  CHATROOM ||--o{ ROOM_PERSIST : "has members"
  CHATROOM ||--o{ MESSAGE : "contains"
  USER ||--o{ MESSAGE : "sends"
  USER ||--o{ CHATROOM : "creates"

  USER {
    ObjectId _id PK
    string email UK
    string phone UK
    string tag UK
    string role
    string name
    string imageUrl
  }
  CHATROOM {
    ObjectId _id PK
    string type
    string name
    string tag UK
    ObjectId createdBy FK
  }
  ROOM_PERSIST {
    ObjectId _id PK
    ObjectId chatroomId FK
    ObjectId user FK
    string role
    int unreadCount
  }
  MESSAGE {
    ObjectId _id PK
    ObjectId chatroomId FK
    ObjectId user FK
    string messageType
    string content
    string fileUrl
    string thumbnail
    bool isChanged
    bool isRead
  }
```

---

## 3. Трансформація у PostgreSQL + Prisma (ChatHub v2)

При перенесенні в PostgreSQL (Neon) ми усуваємо архітектурні дефекти v1:

| Проблема v1 | Рішення у v2 (PostgreSQL + Prisma) |
| :--- | :--- |
| Немає refresh-токенів і відкликання сесій | Нова таблиця **`RefreshSession`** (`id`, `userId`, `tokenHash`, `userAgent`, `expiresAt`, `revokedAt`). |
| `role` передавалася з клієнта, глобальна роль і роль у чаті змішані | Глобальний enum `SystemRole` (`USER`, `MODERATOR`) ставиться тільки сервером; у чатах — окремий enum **`ChatRole`** (`OWNER`, `ADMIN`, `MEMBER`) у таблиці `ChatMember`. |
| `UserContacts` зберігав масив ID без унікальності | Нормалізована таблиця **`Contact`** (`userId`, `contactId`, `createdAt`) з композитним PK/unique `@@unique([userId, contactId])`. |
| N+1 запити (`getChatrooms`, пошук приватних чатів, `UserModel.distinct("_id")`) | Реляційні `JOIN` / `include` у Prisma, `directKey` (`min(u1,u2):max(u1,u2)`) з `unique` на таблиці `Chat` для миттєвої перевірки дубліката 1-на-1 чату. |
| Offset-пагінація (`skip/limit`) + відсутність індексів на `Message` | Курсорна пагінація за `(createdAt DESC, id DESC)` із композитним індексом `@@index([chatId, createdAt(sort: Desc), id(sort: Desc)])`. |
| Один `fileUrl` у `Message` і локальний диск | Окрема таблиця **`Attachment`** (`id`, `messageId`, `storageKey`, `mimeType`, `sizeBytes`, `width`, `height`, `durationSec`, `thumbnailKey`, `processingStatus`) для S3/MinIO та майбутньої обробки через BullMQ/ffmpeg. |
| Один `isRead: Boolean` на повідомлення не працює для групових чатів | Поле **`lastReadMessageId`** / **`lastReadAt`** у таблиці `ChatMember` (+ `unreadCount` або підрахунок за курсором) замість мутації кожного повідомлення. |

### Ключові таблиці Фази 1 (v2)
1. **`User`** (`id` UUID, `email` unique, `phone` unique nullable, `tag` unique, `name`, `passwordHash`, `avatarKey`, `isVerified`, `createdAt`, `updatedAt`)
2. **`RefreshSession`** (`id`, `userId` FK, `tokenHash` unique, `expiresAt`, `revokedAt`, `createdAt`)
3. **`Contact`** (`userId` FK, `contactId` FK, `createdAt`, `@@id([userId, contactId])`)
4. **`Chat`** (`id`, `type` enum `DIRECT | GROUP`, `name`, `tag` unique nullable, `directKey` unique nullable, `avatarKey`, `createdById` FK, `lastMessageAt`, `createdAt`)
5. **`ChatMember`** (`id`, `chatId` FK, `userId` FK, `role` enum `OWNER | ADMIN | MEMBER`, `lastReadAt`, `unreadCount`, `joinedAt`, `@@unique([chatId, userId])`)
6. **`Message`** (`id`, `chatId` FK, `senderId` FK, `type` enum `TEXT | IMAGE | VIDEO | FILE`, `content`, `editedAt`, `deletedAt`, `createdAt`)
7. **`Attachment`** (`id`, `messageId` FK, `storageKey`, `fileName`, `mimeType`, `sizeBytes`, `thumbnailKey`, `status` enum `PENDING | READY | FAILED`)
