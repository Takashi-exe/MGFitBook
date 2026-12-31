"""The built PWA is served by Django with an index.html fallback for app routes."""

import tempfile
from pathlib import Path

from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient

MARKER = "MG Fit Book TEST INDEX"


class FrontendServingTests(SimpleTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dist = Path(self.tmp.name)
        (self.dist / "index.html").write_text(
            f"<!doctype html><html><title>{MARKER}</title></html>", encoding="utf-8"
        )
        self.client = APIClient()

    def get(self, path, **extra):
        with override_settings(DEBUG=False, FRONTEND_DIST=self.dist):
            return self.client.get(path, **extra)

    def test_root_and_app_routes_serve_index_html_without_debug(self):
        for path in ("/", "/settings", "/settings/backup", "/customers/abc-123/edit"):
            response = self.get(path)
            self.assertEqual(response.status_code, 200, path)
            self.assertEqual(
                response["Content-Type"], "text/html; charset=utf-8", path
            )
            self.assertIn(MARKER, response.content.decode(), path)
            self.assertEqual(response["Cache-Control"], "no-cache", path)

    def test_missing_build_returns_404(self):
        self.dist.joinpath("index.html").unlink()
        response = self.get("/")
        self.assertEqual(response.status_code, 404)
        self.assertNotIn(MARKER, response.content.decode())

    def test_api_and_admin_are_not_caught_by_the_spa_fallback(self):
        api_missing = self.get("/api/does-not-exist/")
        self.assertEqual(api_missing.status_code, 404)
        self.assertNotIn(MARKER, api_missing.content.decode())

        admin = self.get("/admin/")
        self.assertIn(admin.status_code, (200, 302))
        self.assertNotIn(MARKER, admin.content.decode())

        static_missing = self.get("/static/missing.css")
        self.assertEqual(static_missing.status_code, 404)
        self.assertNotIn(MARKER, static_missing.content.decode())

        # Without a trailing slash these still go to Django (slash redirect), not the SPA.
        for path in ("/api", "/admin", "/static"):
            self.assertNotIn(MARKER, self.get(path).content.decode(), path)

    def test_missing_asset_like_paths_are_404_not_index_html(self):
        # Real assets in frontend/dist (sw.js, icons, ...) are served by
        # WhiteNoise before Django; these paths exist in no build.
        for path in ("/assets/missing.js", "/pwa-999.png", "/favicon-999.svg"):
            response = self.get(path)
            self.assertEqual(response.status_code, 404, path)
            self.assertNotIn(MARKER, response.content.decode(), path)
