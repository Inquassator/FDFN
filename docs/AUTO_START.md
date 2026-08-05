# Автозапуск companion вместе с расширением

## Принцип

Chrome **не умеет** сам запустить `.bat`/Python. Нужен **Native Messaging host** — крошечный мост, который Chrome может вызвать.

```
Расширение (service worker)
    → chrome.runtime.sendNativeMessage("com.fdfn.companion", {action:"ensure_running"})
    → run_host.bat → fdfn_native_host.py
    → если :8765 мёртв → стартует server.py в фоне
```

## Что НЕ делаем

- Автозагрузка при входе в Windows
- Фоновый сервис 24/7 без браузера

## Что делаем

| Событие | Действие |
|---------|----------|
| Установка расширения | Скачать файлы + открыть мастер setup |
| `onStartup` (Chrome стартанул) | `ensure_running` |
| Холодный старт service worker | `ensure_running` |
| Открытие popup | `ensure_running` |

## Одноразовая установка моста

1. Python 3 в PATH  
2. Мастер → скачать файлы  
3. `install-native-host.bat` (ID расширения внутри)  
4. Реестр HKCU: `...\NativeMessagingHosts\com.fdfn.companion`

После смены папки extension (другой ID) — прогнать bat снова.
