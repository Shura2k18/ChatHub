# Socket.io: Карта подій, кімнати та присутність (v1 -> v2)

У ChatHub v1 WebSocket-сервер реалізовано в `server/WebSocket/websocket.js` (Socket.io 4, `path: "/socket.io"`).
На клієнті підключення керувалося через `SocketProvider.jsx` та три хуки: `useSocketChatEvents.jsx`, `useSocketUserEvents.jsx`, `useOnlineStatus.jsx` (+ `useVideoCall.jsx` для WebRTC).

---

## 1. Підключення, кімнати (Rooms) та Redis-присутність у v1

### Handshake та автентифікація
- **v1:** клієнт передавав JWT у query-рядку (`io(URL, { query: { token } })`). Middleware у `websocket.js` викликав `tokenService.validateAccessToken(token)` і записував результат у `socket.user`.
  - *Проблеми v1:* токен світиться в URL/логах; `catch (err) {}` не викликав `next(err)`; відсутній токен призводив до падіння на `socket.user._id`.
- **v2:** токен передається виключно через `socket.handshake.auth.token` (без query-рядка), перевіряється у NestJS WsGuard, невалідне з'єднання одразу відхиляється.

### Структура кімнат (Rooms) у v1
| Патерн кімнати | Хто в ній знаходиться | Призначення |
| :--- | :--- | :--- |
| `status:<userId>` | Усі активні сокети користувача `<userId>` | Персональні сповіщення: онлайн-статуси, `newChatroom`, `newUserData`, `updateTypingStatus`, WebRTC-сигналінг (`rtc:*`). |
| `chatroom:<chatroomId>` | Сокети учасників, які емітнули `connectToChatroom` | Події конкретного чату: `newMessage`, `editMessage`, `deleteMessage`, `messagesRead`, `leaveChatroom`, `deleteChatroom`. |
| `<socket.id>` | Конкретна вкладка/сесія | Синхронізація власних змін між вкладками (`updateMyData`, `addContact`, `deleteContact`). |

> **Критична діра v1:** подія `connectToChatroom` не перевіряла в БД, чи є `socket.user._id` учасником `roomId`. У v2 сервер сам підписує сокет на кімнати юзера при підключенні або перевіряє членство в `ChatMember` перед `socket.join()`.

### Логіка онлайн-статусів у Redis (v1)
1. При `connection`:
   - Записує `socket.id` у Redis Set `onlineSessions:<userId>`.
   - Встановлює ключ `online:<userId> = "online"` з `EX 300` (5 хв).
   - Запускає `setInterval` кожні 60 с для продовження TTL (**витік пам'яті v1:** інтервал не очищався при `disconnect`).
   - Знаходить усіх «релевантних» користувачів (`getRelevantUsers`: контакти, хто додав мене в контакти, співучасники спільних чатів) та шле їм `updateStatus: { userId, status: "online" }`.
2. При `disconnecting` / `disconnect`:
   - Видаляє `socket.id` з `onlineSessions:<userId>`.
   - Якщо `sCard === 0`, видаляє ключ `online:<userId>` і розсилає `updateStatus: { userId, status: "offline" }`.

---

## 2. Події Client -> Server

| Подія | Payload (v1) | Дія сервера |
| :--- | :--- | :--- |
| `connectToChatroom` | `roomId: string` | `socket.join("chatroom:" + roomId)`. |
| `leaveRoom` | `{ chatroomId, userId }` *(інколи просто `chatroomId` — розбіжність v1)* | `socket.leave("chatroom:" + chatroomId)`. |
| `checkUserStatus` | `targetUserId: string` | Перевіряє `redis.exists("online:" + targetUserId)` і відповідає подією `userStatusResponse`. |
| `typing` | `{ chatroomId, isTyping: boolean }` | Розсилає `updateTypingStatus` релевантним юзерам *(у v2 — тільки в кімнату `chatroom:<chatId>`, а не всім контактам!)*. |
| `rtc:offer` | `{ to: userId, offer: RTCSessionDescriptionInit }` | Пересилає `rtc:offer` з `{ from: userId, offer }` у `status:<to>`. |
| `rtc:answer` | `{ to: userId, answer: RTCSessionDescriptionInit }` | Пересилає `rtc:answer` з `{ from: userId, answer }` у `status:<to>`. |
| `rtc:ice-candidate` | `{ to: userId, candidate: RTCIceCandidateInit }` | Пересилає `rtc:ice-candidate` з `{ from: userId, candidate }` у `status:<to>`. |
| `rtc:end-call` | `{ to: userId }` | Пересилає `rtc:end-call` з `{ from: userId }` у `status:<to>`. |

---

## 3. Події Server -> Client

### Чати та повідомлення
| Подія | Payload (v1) | Куди емітиться | Тригер |
| :--- | :--- | :--- | :--- |
| `newChatroom` | `{ roomId: string }` | `status:<memberId>` | `POST /api/chatroom/createRoom` |
| `deleteChatroom` | `{ chatroomId: string }` | `chatroom:<chatroomId>` | `DELETE /api/chatroom/deleteRoom` |
| `leaveChatroom` | `{ chatroomId, userId }` | `chatroom:<chatroomId>` | `POST /api/chatroom/leaveRoom` |
| `joinNewUser` | `{ chatroom, members }` | `<chatroomId>` *(без префікса `chatroom:` — баг v1)* | `POST /api/chatroom/joinRoom` |
| `newMessage` | `{ chatroomId, message, unreadCounts, userId }` | `chatroom:<chatroomId>` | `POST /api/message/sendMessage` |
| `editMessage` | `{ messageId, content }` | `chatroom:<chatroomId>` | `PATCH /api/message/editMessage` |
| `deleteMessage` | `{ chatroomId, messageId, messageType }` | `chatroom:<chatroomId>` | `DELETE /api/message/deleteMessage` |
| `messagesRead` | `{ chatroomId, userId, unreadCounts }` | `chatroom:<chatroomId>` | `PATCH /api/message/markAsRead` |
| `updateTypingStatus` | `{ chatroomId, isTyping, userId }` | `status:<relevantUserId>` | Подія `typing` |

### Користувачі, контакти та статуси
| Подія | Payload (v1) | Куди емітиться | Тригер |
| :--- | :--- | :--- | :--- |
| `updateStatus` | `{ userId, status: "online" \| "offline" }` | `status:<relevantUserId>` | `connection` / `disconnect` |
| `userStatusResponse` | `{ userId, status: "online" \| "offline" }` | Поточний `socket` | `checkUserStatus` |
| `newUserData` | `{ userId, data: UserDto }` | `status:<relevantUserId>` | `PATCH /api/user/updateData` або `updateImage` |
| `updateMyData` | `{ data: UserDto }` | Усі `onlineSessions:<userId>` | `PATCH /api/user/updateData` або `updateImage` |
| `addContact` | `{ contact: UserDto }` | Усі `onlineSessions:<userId>` | `POST /api/user/addContact` |
| `deleteContact` | `{ contactId: string }` | Усі `onlineSessions:<userId>` | `DELETE /api/user/deleteContact` |

### WebRTC (Фаза 2 у v2)
- `rtc:offer` (`{ from, offer }`)
- `rtc:answer` (`{ from, answer }`)
- `rtc:ice-candidate` (`{ from, candidate }`)
- `rtc:end-call` (`{ from }`)

---

## 4. Діаграма базового обміну подіями

```mermaid
sequenceDiagram
  participant A as Client A
  participant S as Server (HTTP + Socket.io)
  participant R as Redis
  participant B as Client B

  A->>S: WS connect (auth.token)
  S->>R: SADD onlineSessions:A + SET online:A EX 300
  S-->>B: updateStatus { userId: A, status: "online" }

  A->>S: emit("typing", { chatId, isTyping: true })
  S-->>B: emit("updateTypingStatus", { chatId, userId: A, isTyping: true })

  A->>S: POST /api/chats/:id/messages (REST)
  S-->>A: newMessage { chatId, message }
  S-->>B: newMessage { chatId, message, unreadCount }

  B->>S: PATCH /api/chats/:id/read
  S-->>A: messagesRead { chatId, userId: B }
  S-->>B: messagesRead { chatId, userId: B, unreadCount: 0 }
```
