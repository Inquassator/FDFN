# Архитектура FDFN

## Компоненты

1. **Popup и setup (MV3)** — настройки, выбор формата, очередь и onboarding.
2. **Service worker** — единственная точка общения расширения с Companion,
   выдача опциональных разрешений и уведомления.
3. **Content script** — только плавающие кнопки на сайтах, которым пользователь
   отдельно разрешил доступ.
4. **Native host** — короткоживущий процесс со framed JSON-протоколом.
5. **Queue worker** — один отдельный процесс yt-dlp за раз; состояние хранится в
   SQLite и переживает закрытие браузера.

```text
Popup / page button
        │ chrome.runtime message
        ▼
MV3 service worker
        │ chrome.runtime.sendNativeMessage
        ▼
FDFNCompanion.exe ─── config + jobs.sqlite3 (%LOCALAPPDATA%\FDFN)
        │
        └── detached single queue worker
                ├── yt-dlp.exe
                ├── deno.exe (YouTube JS challenges)
                └── ffmpeg.exe / ffprobe.exe
                         │
                         ▼
                  выбранная папка
```

## Native Messaging protocol

Chrome запускает executable из manifest `com.fdfn.companion`. Сообщение — JSON,
перед которым идёт 32-битная длина. Запрос имеет форму
`{"action":"health","payload":{}}`; ответ — `{"ok":true,"result":{...}}` или
`{"ok":false,"error":"..."}`. Текущая версия протокола — `1`.

Основные actions: `health`, `info`, `download`, `job`, `jobs`, `cancel`, `retry`,
`clear_history`, `pick_folder`, `open_downloads`, `update_engine`.

## Границы доверия

- native host разрешает подключение только стабильному ID FDFN;
- веб-страница не может напрямую вызвать Companion;
- обязательного доступа к сайтам и cookies у расширения нет;
- URL принимаются только по HTTP(S), без credentials, приватных IP, localhost и
  внутренних DNS-имён;
- `format_id` валидируется и аргументы передаются subprocess без shell;
- cookies существуют во временном Netscape-файле только локально и удаляются
  после задачи;
- ни HTTP API, ни CORS, ни общий секрет в исходниках больше не нужны.

Детали и порядок сообщения об уязвимостях: [../SECURITY.md](../SECURITY.md).
