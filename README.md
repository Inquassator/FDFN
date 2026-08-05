# FDFN — Fast Download From Net

Open-source загрузчик **видео и аудио** для Chrome / Edge.

**FDFN = расширение браузера + локальный Companion (yt-dlp)**  
Работает с **YouTube, Instagram, TikTok** и 1000+ сайтами через [yt-dlp](https://github.com/yt-dlp/yt-dlp).  
Никаких чужих облаков: companion слушает только `127.0.0.1` на твоём ПК.

> Для личного использования. DRM (Netflix и т.п.) не обходим.  
> См. [docs/LEGAL.md](docs/LEGAL.md).

---

## Что нужно

1. **Chrome** или **Edge**
2. **Python 3.10+** ([скачать](https://www.python.org/downloads/), галочка *Add to PATH*)
3. (Желательно) **ffmpeg** в PATH — для склейки дорожек и mp3

---

## Установка за 2 шага

### 1. Запусти Companion

Папка `companion` → двойной клик:

```
start-companion.bat
```

Должно появиться что-то вроде:

```
FDFN Companion
http://127.0.0.1:8765
token: fdfn-dev-token-change-me
```

Окно **не закрывай**, пока качаешь.

### 2. Поставь расширение

1. Открой `chrome://extensions` (или `edge://extensions`)
2. Включи **Режим разработчика**
3. **Загрузить распакованное расширение**
4. Укажи папку:

```
...\FDFN\extension
```

5. На иконке FDFN статус должен стать **● online**

Токен в настройках popup по умолчанию совпадает с `companion/config.json`.

---

## Как качать

### Быстрый способ (Instagram / YouTube / TikTok)

На странице справа — синяя кнопка **↓** (FDFN):

1. Открой reel / видео
2. Жми **↓** — качает best  
   Нижняя кнопка — только аудио
3. Тост справа покажет прогресс; файл в `downloads/`

### Через popup

1. Открой ролик → иконка **FDFN**
2. Форматы **подгружаются сами** (не нужно жать «Обновить»)
3. Сразу можно **Скачать best** / **Аудио**, либо выбрать формат из списка

Cookies для Instagram — **cookie-файл из расширения** (не копируем cookie DB Chrome, пока браузер открыт).

### Куда сохранять
В popup → Настройки:
- **Выбрать папку…** — проводник Windows, путь запоминается
- **Всегда в выбранную папку** — без лишних вопросов
- **Каждый раз «Сохранить как…»** — диалог на каждый файл

Список форматов в popup **как был**.

### Companion: установка + автозапуск с расширением

1. При **первой установке** — мастер + файлы в `Загрузки\FDFN-companion`.
2. **Один раз:** `install-native-host.bat` (нужен Python 3) — мост Native Messaging.
3. Дальше companion **сам поднимается**, когда живёт расширение (Chrome / popup).  
   **Не** при входе в Windows.

Подробности: [docs/AUTO_START.md](docs/AUTO_START.md).

Кнопка на странице **перетаскивается**; при скачивании **не уезжает**.

---

## Структура

```
FDFN/
  extension/     ← браузерное расширение (Load unpacked)
  companion/     ← локальный Python + yt-dlp
  downloads/     ← готовые файлы
  docs/          ← архитектура, legal, supported
```

---

## Обновить yt-dlp

Площадки часто меняются. Если что-то перестало качаться:

```bat
pip install -U yt-dlp
```

Потом снова `start-companion.bat`.

---

## Безопасность

- Companion **только** на localhost
- Запросы с токеном `X-FDFN-Token`
- Не принимаются произвольные shell-команды — только URL + format
- Cookies — только если ты сам включил опцию

---

## Roadmap

- [x] 0.1 — extension + companion + YouTube/IG/TikTok через yt-dlp
- [ ] Детекция медиа в DOM/сети без companion
- [ ] HLS-сборка в расширении
- [ ] Side panel, история, Firefox

---

## Лицензия

[MIT](LICENSE)
