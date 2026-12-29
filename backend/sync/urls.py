from django.urls import path

from . import views_auth, views_sync

urlpatterns = [
    path("health/", views_auth.health, name="health"),
    path("auth/login/", views_auth.login, name="auth-login"),
    path("auth/logout/", views_auth.logout, name="auth-logout"),
    path("auth/me/", views_auth.me, name="auth-me"),
    path("sync/push/", views_sync.push, name="sync-push"),
    path("sync/pull/", views_sync.pull, name="sync-pull"),
]
