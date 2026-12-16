# Фронтенд: Архітектура v1 -> Міграція на TanStack Query + Zustand (v2)

## 1. Маршрути та сторінки у ChatHub v1

Роутинг у `client/src/App.jsx` (`react-router-dom` v7) складався з 3 сторінок:

| Шлях | Компонент | Призначення |
| :--- | :--- | :--- |
| `/` | `MainPage` | Лендінг (`Header`, `FirstBlock`, `Footer`) + модальна форма `AuthForm` (`Login` / `Register` через `formik` + `yup`). |
| `/messenger`, `/messenger/:chatroomId` | `MessengerPage` (lazy) | Основний 3-панельний інтерфейс месенджера. |
| `*` | `ErrorPage` (lazy) | Сторінка 404. |

> **Зауваження з v1:** у `App.jsx` та `MessengerPage.jsx` були зашиті штучні затримки `MIN_LOADING_TIME` (2000 мс + 1000 мс = 3 с гарантованого `GlobalPreloader`). У v2 прибираємо штучні затримки повністю.

---

## 2. Ієрархія ключових компонентів `MessengerPage` (v1)

```text
MessengerPage
├── SideMenu                     # Навігація: Чати, Контакти, Нова група, Налаштування, Вихід
│   └── NewGroupMenu             # 2-кроковий візард: NameAndLogoScreen -> MembersScreen
├── ChatsMenu                    # Ліва колонка: пошук + список чатів або контактів
│   ├── SearchMenu               # Пошук по @tag / $tag / телефону / імені
│   ├── Chats / Chat             # Список чатів з останнім повідомленням, unread badge, typing
│   ├── Contacts / Contact       # Список контактів + швидкий старт приватного чату
│   └── ContentPanel             # Універсальний список елементів із ContextMenuBlock (ПКМ)
├── ChatArea                     # Права колонка активного чату
│   ├── TopMenu                  # Назва/аватар чату, статус онлайн/typing, кнопка відеодзвінка, InfoMenu
│   ├── Messages                 # Історія повідомлень + infinite scroll (useObserver) + FileLoader
│   │   └── Message              # Текст, PhotosGallery, ImageViewer, ShakaVideoPlayer, LinksPlayer, ПКМ-меню
│   └── BottomMenu               # Поле вводу, режим редагування, typing-еміт, вибір файлів + UploadConfirmation
└── Модальні / висувні екрани (Elements/)
    ├── SettingsMenu             # MainScreen -> ProfileScreen (EditingScreen: ім'я/тег/номер/пароль/аватар), ThemeScreen, LanguageScreen
    ├── InfoMenu                 # Інфо про чат/юзера, список Members, MediaGallery, EditChatroomScreen
    └── VideoCallComponent       # UI вхідного/активного дзвінка (local + remote <video>)
```

---

## 3. Стан у v1 (Redux Toolkit + Context API)

У v1 `redux/store.js` мав **7 слайсів** + 3 React-контексти:

| Слайс / Контекст v1 | Що зберігав | Джерело оновлень |
| :--- | :--- | :--- |
| `userSlice` | `{ data, loading, err }` — поточний користувач | `fetchAuthMe`, `loginThunk`, `registerThunk`, WS `updateMyData` |
| `chatroomsSlice` | `{ data: Chat[], loading, err }` — список чатів + `unreadCount` + сортування за `updatedAt` | `fetchChatroomsThunk`, `fetchChatroomThunk`, WS `newMessage`, `messagesRead`, `deleteChatroom` |
| `membersSlice` | `{ data: Member[], loading, err }` — учасники чатів + їхній `isTyping` | `fetchChatroomsThunk`, WS `updateTypingStatus`, `newUserData`, `leaveChatroom` |
| `contactsSlice` | `{ data: User[], loading, err }` — контакти | `fetchContactsThunk`, WS `addContact`, `deleteContact`, `newUserData` |
| `messagesSlice` | Нормалізований кеш: `messages{id}`, `chatMessages{chatId: ids[]}`, `chatPagination{chatId}`, `mediaCounters{chatId}` | `fetchMessagesThunk`, `fetchLastMessageThunk`, WS `newMessage`, `editMessage`, `deleteMessage`, `messagesRead` |
| `onlineStatusSlice` | `{ data: Array<{ userId, status }> }` | WS `updateStatus`, `userStatusResponse` |
| `searchSlice` | `{ data: { myData, searchResult }, loading, err }` | `searchUsersThunk`, `searchChatroomsThunk` |
| `SocketProvider` / `SocketContext` | Інстанс `socket.io-client`, `isConnected` | Ручний `initSocket.connect()` |
| `ThemeContext` | `theme` (`dark`/`light`), `color` (`#f48225`) у `localStorage` | CSS-атрибут `data-theme` + `--color` |
| `FontSizeContext` | `fontSize` (множник, default `1`) у `localStorage` | CSS-змінна `--initial-font-size` |

---

## 4. Ключові сценарії користувача у v1

1. **Авторизація та ініціалізація:**
   `App.jsx` перевіряв `localStorage.token` -> `fetchAuthMe()` -> редірект на `/messenger` -> `MessengerPage` підключав сокет (`initSocket.connect()`), запускав `fetchChatroomsThunk()` та `fetchContactsThunk()`, а потім у циклі слав `fetchLastMessageThunk(chatId)` на кожен чат (N+1 запитів).
2. **Завантаження файлів (`BottomMenu` + `UploadConfirmation` + `FileLoader`):**
   Користувач обирає файли -> відкривається прев'ю `UploadConfirmation` (для відео клієнт генерує прев'ю через `generateThumbnailUtils.js` на `<canvas>`) -> `axios.post` з `onUploadProgress` оновлює `uploadProgress[chatId]` та зберігає `AbortController` для скасування завантаження.
3. **Відеоплеєр (`ShakaVideoPlayer.jsx`, Фаза 2):**
   Обгортка над `shaka-player` з ледачим завантаженням після кліку на `Thumbnail`, кастомними контролами (play/pause, seek, гучність у `localStorage`, швидкість, fullscreen, перемикання якості `getVariantTracks()`). У v1 віддавав сирий MP4; у v2 (Фаза 2) працюватиме з HLS/DASH-маніфестами від BullMQ + `ffmpeg`.
4. **Відеодзвінки (`useVideoCall.jsx` + `VideoCallComponent.jsx`, Фаза 2):**
   Стейт-машина `idle -> calling / incoming -> connected -> ended`. Використовує `RTCPeerConnection` (у v1 — тільки Google STUN) та 4 події Socket.io (`rtc:offer`, `rtc:answer`, `rtc:ice-candidate`, `rtc:end-call`) з буферизацією `pendingIceCandidates`.
5. **Мультимовність (`i18next.js`, Фаза 2):**
   6 локалей (`uk`, `en`, `de`, `es`, `fr`, `ru`) з автодетектом `localStorage -> navigator` і fallback на `uk`.

---

## 5. Мапінг стану: Redux (v1) -> TanStack Query + Zustand (v2)

У ChatHub v2 чітко розділяємо **серверний кеш** (TanStack Query) і **клієнтський/real-time стан** (Zustand):

| Дані / Стан | Було у v1 | Стає у v2 | Як синхронізується з Socket.io |
| :--- | :--- | :--- | :--- |
| Поточний юзер (`me`) + `accessToken` | `userSlice` + `localStorage` | **Zustand (`useAuthStore`)** для `accessToken` у пам'яті + **TanStack Query (`['me']`)** для профілю | `updateMyData` -> `queryClient.setQueryData(['me'], ...)` |
| Список чатів + останнє повідомлення + `unreadCount` | `chatroomsSlice` + N запитів `fetchLastMessageThunk` | **TanStack Query (`['chats']`)** — сервер одразу повертає `lastMessage` та `unreadCount` | `newMessage` / `messagesRead` / `newChatroom` / `deleteChatroom` -> оновлення кешу `['chats']` |
| Учасники конкретного чату | `membersSlice` | **TanStack Query (`['chats', chatId, 'members']`)** | `leaveChatroom` / `joinNewUser` / `newUserData` -> `setQueryData` / `invalidateQueries` |
| Історія повідомлень чату | `messagesSlice` (offset `page`) | **TanStack Query `useInfiniteQuery(['messages', chatId])`** з курсорною пагінацією | `newMessage` / `editMessage` / `deleteMessage` -> патч першої сторінки кешу `['messages', chatId]` |
| Контакти | `contactsSlice` | **TanStack Query (`['contacts']`)** | `addContact` / `deleteContact` -> `setQueryData(['contacts'], ...)` |
| Пошук юзерів і чатів | `searchSlice` | **TanStack Query (`['search', type, debouncedQuery]`)** з `enabled: query.length >= 2` | Не потребує WS |
| Онлайн-статуси (`Set` / `Map`) та `typingUsers` | `onlineStatusSlice` + `membersSlice` | **Zustand (`usePresenceStore`)** — швидкі ефемерні real-time оновлення без перевантаження Query-кешу | `updateStatus`, `updateTypingStatus` -> прямий `set()` у Zustand |
| Стан сокета (`socket`, `isConnected`) | `SocketProvider` | **Zustand (`useSocketStore`)** + один централізований хук підписок | Підключається після появи `accessToken` |
| UI-стан (відкриті меню, активний чат, тема, колір, шрифт, прогрес аплоаду) | Локальні `useState` у `MessengerPage` + `ThemeContext` + `FontSizeContext` | **Zustand (`useUiStore` з `persist` для теми/шрифту + `useUploadStore`)** | Локально на клієнті |
