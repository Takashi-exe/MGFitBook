"""Production hardening: HTTPS redirect, secure cookies, HSTS and gunicorn."""

import json
import os
import subprocess
import sys

from django.conf import settings
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient

PRODUCTION_ENV_VARS = (
    "DJANGO_SECURE_SSL_REDIRECT",
    "DJANGO_SESSION_COOKIE_SECURE",
    "DJANGO_CSRF_COOKIE_SECURE",
    "DJANGO_SECURE_HSTS_SECONDS",
    "DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS",
    "DJANGO_SECURE_HSTS_PRELOAD",
)

SETTINGS_SCRIPT = """
import json, os
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
import django
django.setup()
from django.conf import settings
print("SETTINGS_JSON " + json.dumps({
    "debug": settings.DEBUG,
    "ssl_redirect": settings.SECURE_SSL_REDIRECT,
    "session_cookie_secure": settings.SESSION_COOKIE_SECURE,
    "csrf_cookie_secure": settings.CSRF_COOKIE_SECURE,
    "hsts_seconds": settings.SECURE_HSTS_SECONDS,
    "proxy_ssl_header": list(settings.SECURE_PROXY_SSL_HEADER or []),
}))
"""


def load_settings(debug: bool, extra_env: dict | None = None) -> dict:
    """Read the settings module in a fresh interpreter (env is read at import)."""
    env = {**os.environ, "DJANGO_DEBUG": "1" if debug else "0"}
    env["DJANGO_SECRET_KEY"] = "settings-test-secret-key-not-used-for-requests"
    for name in PRODUCTION_ENV_VARS:
        env.pop(name, None)
    env.update(extra_env or {})

    result = subprocess.run(
        [sys.executable, "-c", SETTINGS_SCRIPT],
        cwd=str(settings.BASE_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )
    for line in result.stdout.splitlines():
        if line.startswith("SETTINGS_JSON "):
            return json.loads(line[len("SETTINGS_JSON "):])
    raise AssertionError(f"Settings script printed no JSON: {result.stdout!r} {result.stderr!r}")


class ProductionSettingsTests(SimpleTestCase):
    def test_production_enables_https_redirect_secure_cookies_and_hsts(self):
        values = load_settings(debug=False)

        self.assertFalse(values["debug"])
        self.assertTrue(values["ssl_redirect"])
        self.assertTrue(values["session_cookie_secure"])
        self.assertTrue(values["csrf_cookie_secure"])
        self.assertGreater(values["hsts_seconds"], 0)
        self.assertEqual(values["proxy_ssl_header"], ["HTTP_X_FORWARDED_PROTO", "https"])

    def test_development_does_not_force_https(self):
        values = load_settings(debug=True)

        self.assertTrue(values["debug"])
        self.assertFalse(values["ssl_redirect"])
        self.assertFalse(values["session_cookie_secure"])
        self.assertFalse(values["csrf_cookie_secure"])
        self.assertEqual(values["hsts_seconds"], 0)

    def test_env_can_turn_hardening_off_for_plain_http_testing(self):
        values = load_settings(
            debug=False,
            extra_env={
                "DJANGO_SECURE_SSL_REDIRECT": "0",
                "DJANGO_SESSION_COOKIE_SECURE": "0",
                "DJANGO_CSRF_COOKIE_SECURE": "0",
                "DJANGO_SECURE_HSTS_SECONDS": "0",
            },
        )

        self.assertFalse(values["ssl_redirect"])
        self.assertFalse(values["session_cookie_secure"])
        self.assertFalse(values["csrf_cookie_secure"])
        self.assertEqual(values["hsts_seconds"], 0)


class HttpsEnforcementTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()

    def test_plain_http_requests_redirect_to_https(self):
        with override_settings(SECURE_SSL_REDIRECT=True):
            response = self.client.get("/api/health/")

        self.assertEqual(response.status_code, 301)
        self.assertEqual(response["Location"], "https://testserver/api/health/")

    def test_requests_forwarded_as_https_by_the_proxy_are_not_redirected(self):
        with override_settings(
            SECURE_SSL_REDIRECT=True,
            SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
        ):
            response = self.client.get("/api/health/", HTTP_X_FORWARDED_PROTO="https")

        self.assertEqual(response.status_code, 200)

    def test_hsts_header_is_sent_on_https_responses(self):
        with override_settings(SECURE_SSL_REDIRECT=False, SECURE_HSTS_SECONDS=3600):
            response = self.client.get("/api/health/", secure=True)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Strict-Transport-Security"], "max-age=3600")
