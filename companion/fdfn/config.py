"""Persistent user configuration without credentials or shared secrets."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .paths import CONFIG_PATH, ensure_data_dirs


def default_download_dir() -> Path:
    downloads = Path.home() / "Downloads"
    return downloads if downloads.parent.exists() else Path.home()


def _defaults() -> dict[str, Any]:
    return {
        "download_dir": str(default_download_dir()),
        "max_concurrent_downloads": 1,
    }


def load_config() -> dict[str, Any]:
    ensure_data_dirs()
    config = _defaults()
    if CONFIG_PATH.is_file():
        try:
            loaded = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                config.update(loaded)
        except (OSError, ValueError):
            pass

    path = Path(str(config.get("download_dir") or default_download_dir())).expanduser()
    path.mkdir(parents=True, exist_ok=True)
    config["download_dir"] = str(path.resolve())
    config["max_concurrent_downloads"] = 1
    save_config(config)
    return config


def save_config(config: dict[str, Any]) -> None:
    ensure_data_dirs()
    tmp = CONFIG_PATH.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(config, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    tmp.replace(CONFIG_PATH)


def set_download_dir(value: str) -> dict[str, Any]:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Папка загрузок не указана")
    path = Path(value.strip()).expanduser()
    path.mkdir(parents=True, exist_ok=True)
    if not path.is_dir():
        raise ValueError("Выбранный путь не является папкой")
    config = load_config()
    config["download_dir"] = str(path.resolve())
    save_config(config)
    return config
