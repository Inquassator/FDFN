# Архитектура FDFN

## Компоненты

1. **Browser extension (MV3)** — UI, URL текущей вкладки, статус companion, (позже) детекция медиа в DOM/сети.
2. **Companion** — локальный HTTP API на `127.0.0.1`, вызывает [yt-dlp](https://github.com/yt-dlp/yt-dlp).
3. **downloads/** — папка загрузок по умолчанию (рядом с проектом).

## Поток «скачать с YouTube / IG / TikTok»

```
Popup → service worker → GET/POST http://127.0.0.1:8765
                              ↓
                         yt-dlp extract / download
                              ↓
                         файл в downloads/
```

## API companion

| Метод | Путь | Описание |
|-------|------|----------|
| GET | `/health` | Жив ли сервер, версия yt-dlp |
| POST | `/info` | Метаданные и список форматов |
| POST | `/download` | Старт загрузки |
| GET | `/jobs/{id}` | Статус / прогресс |

Заголовок: `X-FDFN-Token: <token>`

## Безопасность

- Bind только `127.0.0.1`
- Shared secret token
- Не принимаем произвольные shell-команды — только URL + format_id
