"""One shared HTTP client for the free services, with short timeouts and clear errors."""

import threading
import time
from typing import Any

import httpx
from django.conf import settings


class ServiceError(Exception):
    """A third-party service did not give a usable answer."""

    def __init__(self, service: str, detail: str, answer: str = "") -> None:
        super().__init__(f"{service}: {detail}")
        self.service = service
        self.detail = detail
        self.answer = answer  # What the service wrote, when it answered at all.


class RateLimiter:
    """Leaves at least `interval` seconds between the starts of two requests."""

    def __init__(self, interval: float) -> None:
        self._interval = interval
        self._lock = threading.Lock()
        self._next = 0.0

    def wait(self) -> None:
        with self._lock:
            now = time.monotonic()
            start = max(now, self._next)
            self._next = start + self._interval
        time.sleep(start - now)


_client = httpx.Client(
    http2=True,
    follow_redirects=True,
    headers={"User-Agent": settings.APP_USER_AGENT},
    limits=httpx.Limits(max_connections=40),
)


def fetch_json(
    service: str,
    url: str,
    *,
    params: dict[str, Any] | None = None,
    body: dict[str, Any] | None = None,
    timeout: float,
) -> Any:
    """GET, or POST when there is a body. Raises ServiceError for anything but a 200 with JSON."""
    try:
        response = _client.request(
            "GET" if body is None else "POST", url, params=params, json=body, timeout=timeout
        )
    except httpx.TimeoutException as error:
        raise ServiceError(service, f"no answer within {timeout:g} s") from error
    except httpx.HTTPError as error:
        raise ServiceError(service, "could not be reached") from error
    if response.status_code != httpx.codes.OK:
        detail = f"answered with status {response.status_code}"
        raise ServiceError(service, detail, response.text)
    try:
        return response.json()
    except ValueError as error:
        raise ServiceError(service, "sent an answer that is not JSON") from error
