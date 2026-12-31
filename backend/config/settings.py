"""Django settings for MG Fit Book.

Values come from environment variables (see backend/.env.example). Real
secrets never live in this file.
"""

from pathlib import Path
import os

import dj_database_url

from .env import env_bool, env_list, load_project_env

load_project_env()

BASE_DIR = Path(__file__).resolve().parent.parent

DEBUG = env_bool("DJANGO_DEBUG", False)

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "dev-only-insecure-key-set-DJANGO_SECRET_KEY"
    else:
        raise RuntimeError(
            "DJANGO_SECRET_KEY is not set. Copy backend/.env.example to backend/.env "
            "and fill it in."
        )

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost 127.0.0.1")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework.authtoken",
    "corsheaders",
    "sync",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# Database: DATABASE_URL wins when set (Render/Neon, Neon CLI, or a Neon branch
# on a laptop); otherwise the individual POSTGRES_* variables are used locally.
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
if DATABASE_URL:
    DATABASES = {
        "default": dj_database_url.parse(
            DATABASE_URL,
            # Neon's free compute suspends after 5 minutes idle; short-lived
            # connections plus health checks replace connections Neon closed.
            conn_max_age=int(os.environ.get("DB_CONN_MAX_AGE", "300")),
            conn_health_checks=True,
        )
    }
    # Neon's pooler (hostname ending in -pooler) is PgBouncer in transaction
    # mode, which does not support Django's server-side cursors.
    if "-pooler" in str(DATABASES["default"].get("HOST", "")):
        DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = True
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.environ.get("POSTGRES_DB", "mgfitbook"),
            "USER": os.environ.get("POSTGRES_USER", "mgfitbook"),
            "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
            "HOST": os.environ.get("POSTGRES_HOST", "127.0.0.1"),
            "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        }
    }

# Neon requires TLS. A URL that already carries sslmode keeps it; otherwise
# PGSSLMODE (e.g. PGSSLMODE=require on Render) supplies the default.
PGSSLMODE = os.environ.get("PGSSLMODE", "").strip()
if PGSSLMODE:
    DATABASES["default"].setdefault("OPTIONS", {}).setdefault("sslmode", PGSSLMODE)

# Tests can run against SQLite instead of Postgres when no database server is
# available: set TEST_DATABASE_SQLITE=1. Normal runs and production must use
# Postgres; this is only for quick local checks and CI without services.
if env_bool("TEST_DATABASE_SQLITE", False):
    DATABASES["default"] = {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "test.sqlite3",
    }

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.TokenAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
    ],
    # Only POST auth/login/ is throttled (it is the only view with a scope).
    "DEFAULT_THROTTLE_RATES": {
        "login": os.environ.get("LOGIN_THROTTLE_RATE", "5/min"),
    },
}

# CORS: the Vite dev/preview server can live on another port/origin.
CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS")
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS")
# Token auth (no cookies) does not need CORS credentials.
CORS_ALLOW_CREDENTIALS = False

# Render sets RENDER_EXTERNAL_HOSTNAME (e.g. mg-fit-book.onrender.com) and
# RENDER_EXTERNAL_URL (https://mg-fit-book.onrender.com). Trust both so the
# service, health checks and Django admin work without extra config; custom
# domains still go in DJANGO_ALLOWED_HOSTS / CSRF_TRUSTED_ORIGINS.
RENDER_EXTERNAL_HOSTNAME = os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip()
if RENDER_EXTERNAL_HOSTNAME:
    ALLOWED_HOSTS = list(dict.fromkeys(ALLOWED_HOSTS + [RENDER_EXTERNAL_HOSTNAME]))
RENDER_EXTERNAL_URL = os.environ.get("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
if RENDER_EXTERNAL_URL:
    CSRF_TRUSTED_ORIGINS = list(dict.fromkeys(CSRF_TRUSTED_ORIGINS + [RENDER_EXTERNAL_URL]))

if DEBUG:
    # Django's default DEBUG sites are useful during local development only.
    CORS_ALLOWED_ORIGINS = list(
        dict.fromkeys(
            CORS_ALLOWED_ORIGINS
            + [
                "http://localhost:5173",
                "http://127.0.0.1:5173",
                "http://localhost:4173",
                "http://127.0.0.1:4173",
            ]
        )
    )

# Production hardening. HTTPS redirect, secure cookies and HSTS switch on when
# DEBUG is off; every flag has an env override for plain-HTTP LAN testing or a
# deployment that terminates TLS in a different way (see backend/.env.example).
SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", not DEBUG)
# gunicorn speaks HTTP; nginx (or another TLS proxy) must set X-Forwarded-Proto.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = env_bool("DJANGO_SESSION_COOKIE_SECURE", not DEBUG)
CSRF_COOKIE_SECURE = env_bool("DJANGO_CSRF_COOKIE_SECURE", not DEBUG)
SECURE_HSTS_SECONDS = int(
    os.environ.get("DJANGO_SECURE_HSTS_SECONDS", "0" if DEBUG else "31536000")
)
SECURE_HSTS_INCLUDE_SUBDOMAINS = env_bool(
    "DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS", not DEBUG
)
SECURE_HSTS_PRELOAD = env_bool("DJANGO_SECURE_HSTS_PRELOAD", False)

# When Django also serves the built PWA (frontend/dist), WhiteNoise handles
# its static assets and root files (sw.js, manifest, icons); config.views
# serves index.html for the app routes. The folder may not exist during early
# development.
FRONTEND_DIST = BASE_DIR.parent / "frontend" / "dist"
WHITENOISE_ROOT = str(FRONTEND_DIST) if FRONTEND_DIST.exists() else None

# Only strings the frontend packager needs are exposed to templates.
SYNC_PUSH_BATCH_LIMIT = 500
SYNC_PULL_DEFAULT_LIMIT = 200
SYNC_PULL_MAX_LIMIT = 500
