"""Gunicorn settings for production (see README -> Deployment).

Local / nginx:
    cd backend && .venv/bin/gunicorn -c gunicorn.conf.py config.wsgi:application

Render:
    cd backend && gunicorn -c gunicorn.conf.py config.wsgi:application --bind "$GUNICORN_BIND"

Locally gunicorn serves plain HTTP on 127.0.0.1 and nginx sets X-Forwarded-Proto.
On Render the load balancer terminates TLS, sets X-Forwarded-Proto and provides
FORWARDED_ALLOW_IPS=*; Django trusts that header via SECURE_PROXY_SSL_HEADER.
"""

import os


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value else default


bind = _env("GUNICORN_BIND", "127.0.0.1:8000")
# Render sets WEB_CONCURRENCY (1 on the free plan); GUNICORN_WORKERS wins if set.
workers = int(_env("GUNICORN_WORKERS") or _env("WEB_CONCURRENCY", "2"))
timeout = int(_env("GUNICORN_TIMEOUT", "30"))
# Only trust X-Forwarded-* headers from the local proxy, unless the platform
# (Render sets FORWARDED_ALLOW_IPS=*) says the proxy address is not known.
forwarded_allow_ips = _env("GUNICORN_FORWARDED_ALLOW_IPS") or _env(
    "FORWARDED_ALLOW_IPS", "127.0.0.1"
)
accesslog = "-"
errorlog = "-"
