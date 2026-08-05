# FDFN Companion

Локальный helper для расширения FDFN. Использует [yt-dlp](https://github.com/yt-dlp/yt-dlp).

## Запуск (Windows)

Двойной клик:

```
start-companion.bat
```

Или вручную:

```bat
pip install -r requirements.txt
python server.py
```

Сервер слушает **только** `http://127.0.0.1:8765`.

## Конфиг

При первом запуске создаётся `config.json` (см. `config.example.json`).

| Поле | Описание |
|------|----------|
| `port` | Порт (по умолчанию 8765) |
| `token` | Секрет для заголовка `X-FDFN-Token` (тот же в настройках расширения) |
| `download_dir` | Куда класть файлы |
| `cookies_from_browser` | `chrome` / `edge` / `off` — cookies профиля для Instagram |

## API

- `GET /health`
- `POST /info` — `{ "url": "...", "cookies": "optional" }`
- `POST /download` — `{ "url", "format_id?", "audio_only?", "cookies?" }`
- `GET /jobs/{id}`

## ffmpeg (рекомендуется)

Для склейки video+audio и извлечения mp3 поставьте [ffmpeg](https://ffmpeg.org/) и добавьте в PATH.
