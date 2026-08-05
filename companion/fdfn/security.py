"""Validation for untrusted URLs and downloader parameters."""

from __future__ import annotations

import ipaddress
import re
import socket
from urllib.parse import urlsplit, urlunsplit

BLOCKED_HOSTS = {
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata.aws.internal",
    "instance-data",
}
FORMAT_ID_RE = re.compile(r"[A-Za-z0-9._+\-:]{1,64}")


def _is_public_address(value: str) -> bool:
    try:
        address = ipaddress.ip_address(value.split("%", 1)[0])
    except ValueError:
        return False
    return address.is_global


def validate_public_http_url(url: object, *, resolve_dns: bool = True) -> str:
    if not isinstance(url, str):
        raise ValueError("Нужен URL страницы")
    url = url.strip()
    if not url or len(url) > 4096:
        raise ValueError("Некорректная длина URL")

    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError as exc:
        raise ValueError("Некорректный URL") from exc

    if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
        raise ValueError("Поддерживаются только http(s) URL")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("URL с логином или паролем не поддерживается")

    host = parsed.hostname.rstrip(".").lower()
    if host in BLOCKED_HOSTS or host.endswith((".localhost", ".local", ".internal")):
        raise ValueError("Локальные и служебные адреса запрещены")
    if re.fullmatch(r"(?:0x[0-9a-f]+|[0-9]+)(?:\.(?:0x[0-9a-f]+|[0-9]+))*", host):
        raise ValueError("Неоднозначные числовые адреса запрещены")

    try:
        literal = ipaddress.ip_address(host.split("%", 1)[0])
    except ValueError:
        literal = None
    if literal is not None and not literal.is_global:
        raise ValueError("Приватные и локальные IP-адреса запрещены")

    if resolve_dns:
        try:
            addresses = {
                item[4][0]
                for item in socket.getaddrinfo(
                    host,
                    port or (443 if parsed.scheme.lower() == "https" else 80),
                    type=socket.SOCK_STREAM,
                )
            }
        except socket.gaierror as exc:
            raise ValueError("Не удалось определить адрес сайта") from exc
        if not addresses or any(not _is_public_address(item) for item in addresses):
            raise ValueError("Сайт указывает на локальный или приватный адрес")

    hostname = f"[{host}]" if ":" in host else host
    netloc = hostname if port is None else f"{hostname}:{port}"
    return urlunsplit((parsed.scheme.lower(), netloc, parsed.path, parsed.query, ""))


def validate_format_id(value: object) -> str | None:
    if value in (None, ""):
        return None
    result = str(value)
    if not FORMAT_ID_RE.fullmatch(result):
        raise ValueError("Некорректный format_id")
    return result
