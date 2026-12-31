"""Gunicorn settings for production (see README -> Deployment).

Run from backend/:
    .venv/bin/gunicorn -c gunicorn.conf.py config.wsgi:application

gunicorn serves plain HTTP on 127.0.0.1; nginx (or another TLS proxy) handles
HTTPS and sets X-Forwarded-Proto, which Django trusts via SECURE_PROXY_SSL_HEADER.
"""

import os

bind = os.environ.get("GUNICORN_BIND", "127.0.0.1:8000")
workers = int(os.environ.get("GUNICORN_WORKERS", "2"))
timeout = int(os.environ.get("GUNICORN_TIMEOUT", "30"))
# Only trust X-Forwarded-* headers from the local reverse proxy.
forwarded_allow_ips = os.environ.get("GUNICORN_FORWARDED_ALLOW_IPS", "127.0.0.1")
accesslog = "-"
errorlog = "-"
