from django.core.cache import cache
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from .helpers import client_for, make_user


class AuthTests(TestCase):
    def setUp(self):
        # Throttle counters live in the cache (shared across tests in a run).
        cache.clear()
        self.user = make_user(password="correct-horse-1")
        self.client = APIClient()

    def tearDown(self):
        cache.clear()

    def test_health_is_public(self):
        response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"ok": True})

    def test_login_returns_token_and_reuses_it(self):
        first = self.client.post(
            "/api/auth/login/", {"username": "designer", "password": "correct-horse-1"}, format="json"
        )
        self.assertEqual(first.status_code, 200)
        body = first.json()
        self.assertEqual(body["username"], "designer")
        self.assertTrue(body["token"])

        second = self.client.post(
            "/api/auth/login/", {"username": "designer", "password": "correct-horse-1"}, format="json"
        )
        self.assertEqual(second.json()["token"], body["token"])

    def test_login_with_wrong_password_or_user(self):
        wrong = self.client.post(
            "/api/auth/login/", {"username": "designer", "password": "nope"}, format="json"
        )
        self.assertEqual(wrong.status_code, 400)
        self.assertIn("Incorrect", wrong.json()["detail"])

        missing = self.client.post(
            "/api/auth/login/", {"username": "ghost", "password": "x"}, format="json"
        )
        self.assertEqual(missing.status_code, 400)

    def test_login_validates_payload(self):
        response = self.client.post("/api/auth/login/", {"username": "designer"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_me_requires_authentication_and_returns_username(self):
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

        authed = client_for(self.user)
        response = authed.get("/api/auth/me/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"username": "designer"})

    def test_logout_revokes_the_token(self):
        authed = client_for(self.user)
        self.assertEqual(authed.post("/api/auth/logout/").status_code, 204)
        self.assertIn(authed.get("/api/auth/me/").status_code, (401, 403))

    def test_sync_endpoints_require_authentication(self):
        self.assertEqual(self.client.post("/api/sync/push/", {}, format="json").status_code, 401)
        self.assertEqual(self.client.get("/api/sync/pull/").status_code, 401)

    def test_admin_login_exists(self):
        self.assertEqual(self.client.get("/admin/login/").status_code, 200)
        self.assertEqual(reverse("auth-me"), "/api/auth/me/")


class LoginRateLimitTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = make_user(password="correct-horse-1")
        self.client = APIClient()

    def tearDown(self):
        cache.clear()

    def test_login_is_rate_limited(self):
        # The default rate is 5/min per IP; the sixth attempt is refused.
        for attempt in range(5):
            response = self.client.post(
                "/api/auth/login/",
                {"username": "designer", "password": "wrong-password"},
                format="json",
            )
            self.assertEqual(response.status_code, 400, f"attempt {attempt + 1}")

        blocked = self.client.post(
            "/api/auth/login/",
            {"username": "designer", "password": "correct-horse-1"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 429)
        self.assertIn("throttled", blocked.json()["detail"].lower())

    def test_other_endpoints_are_not_throttled_by_the_login_scope(self):
        cache.clear()
        for _ in range(6):
            response = self.client.get("/api/health/")
            self.assertEqual(response.status_code, 200)
