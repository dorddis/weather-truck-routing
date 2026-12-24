import os

os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings"
os.environ["DJANGO_SECRET_KEY"] = "only-for-tests"

import django

django.setup()

import httpx
import pytest
from django.core.cache import caches
from django.test.utils import setup_test_environment

from planner import http
from tests.fakes import FakeServices

setup_test_environment()


@pytest.fixture(autouse=True)
def _empty_cache() -> None:
    for cache in caches.all():
        cache.clear()


@pytest.fixture(autouse=True)
def services(monkeypatch: pytest.MonkeyPatch) -> FakeServices:
    """Replaces every free service, so no test needs the network."""
    fake = FakeServices()
    monkeypatch.setattr(http, "_client", httpx.Client(transport=httpx.MockTransport(fake.answer)))
    monkeypatch.setattr(http.RateLimiter, "wait", lambda self: None)
    return fake
