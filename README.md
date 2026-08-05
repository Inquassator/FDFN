# FDFN — Fast Download From Net

Локальный open-source загрузчик видео и аудио для Chrome и Edge на Windows.
Расширение даёт удобный интерфейс, а установленный на компьютере Companion
запускает [yt-dlp](https://github.com/yt-dlp/yt-dlp), FFmpeg и Deno.

[English README](README.en.md) · [Установка](docs/INSTALL.md) ·
[Решение проблем](docs/TROUBLESHOOTING.md) · [Приватность](PRIVACY.md) ·
[Чек-лист релиза](docs/RELEASE.md) · [Настройка GitHub](docs/GITHUB_SETUP.md)

> Проект находится в beta. Он не обходит DRM. Скачивайте только тот контент,
> который вы вправе сохранять; подробнее — в [правовой памятке](docs/LEGAL.md).

## Что уже умеет

- скачать лучшее видео или MP3 в два клика;
- показать доступные форматы, разрешение и примерный размер;
- работать с YouTube, Instagram, TikTok и другими сайтами, которые поддерживает
  yt-dlp;
- сохранять очередь и историю после закрытия браузера;
- отменять и повторять загрузки;
- спрашивать папку каждый раз или использовать постоянную;
- использовать cookies только после отдельного согласия пользователя;
- обновлять yt-dlp из настроек.

Все файлы идут напрямую с исходного сайта в выбранную локальную папку. У FDFN
нет облачного сервера, аккаунта, аналитики или открытого localhost-порта.

## Установка для пользователя

1. Скачайте `FDFN-Extension.zip` и `FDFN-Setup.exe` из
   [последнего релиза](https://github.com/Inquassator/FDFN/releases/latest).
2. Запустите `FDFN-Setup.exe`. Python, FFmpeg и ручная настройка не нужны.
3. Распакуйте `FDFN-Extension.zip`, откройте `chrome://extensions` или
   `edge://extensions`, включите режим разработчика и нажмите
   **«Загрузить распакованное расширение»**.
4. Откройте FDFN и нажмите **«Проверить Companion»**.

Пока расширение не опубликовано в Chrome Web Store / Edge Add-ons, третий шаг
нельзя убрать средствами обычного open-source установщика. Полная инструкция,
проверка SHA-256 и обновление описаны в [docs/INSTALL.md](docs/INSTALL.md).

## Разрешения без сюрпризов

При установке FDFN не получает доступ ко всем страницам и cookies.

| Разрешение | Зачем |
|---|---|
| `activeTab` | Взять URL вкладки после нажатия на значок FDFN |
| `nativeMessaging` | Обратиться к локальному Companion без сетевого порта |
| `storage` | Сохранить настройки интерфейса |
| `alarms`, `notifications` | Следить за очередью и сообщить о завершении |
| Доступ к поддерживаемым сайтам | Опциональные плавающие кнопки на странице |
| `cookies` | Опционально для приватного контента; по умолчанию выключено |

## Структура

```text
FDFN/
├─ extension/          расширение Manifest V3
├─ companion/          Native Messaging host и очередь загрузок
├─ installer/          per-user установщик Windows (Inno Setup)
├─ scripts/            проверяемая сборка релиза
├─ tests/              unit- и policy-тесты
├─ docs/               установка, архитектура и ограничения
└─ .github/workflows/  проверки и сборка релиза по тегу
```

Архитектура и границы доверия описаны в
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Запуск тестов и сборка

```powershell
python -m pip install -r companion/requirements-dev.txt
python -m unittest discover -s tests -p "test_*.py" -v
ruff check companion tests
node tests/check_extension.mjs
```

Сборка Windows-релиза:

```powershell
.\scripts\build-release.ps1
```

Нужны Python 3.12 и Inno Setup 6. Скрипт проверяет SHA-256 скачанных runtime-
компонентов. Для разработки без готового установщика см.
[CONTRIBUTING.md](CONTRIBUTING.md).

## Лицензии

Код FDFN распространяется по [MIT](LICENSE). Собираемые рядом yt-dlp, FFmpeg,
Deno, Python и PyInstaller сохраняют собственные лицензии; см.
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
