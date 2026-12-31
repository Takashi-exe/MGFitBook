"""Serve the built PWA (frontend/dist) for non-API routes.

In production Django and the API share one origin with the PWA, so app routes
such as /settings must return index.html (browser-history routing and the
service worker's navigation fallback rely on it), with or without DEBUG.
Static assets under /assets and root files (sw.js, manifest.webmanifest,
icons) are served by WhiteNoise from WHITENOISE_ROOT; this view only handles
HTML entry points.
"""

from __future__ import annotations

from pathlib import Path

from django.conf import settings
from django.http import Http404, HttpResponse
from django.views.decorators.http import require_safe


@require_safe
def frontend_app(request, path=""):
    """Return the built index.html, or 404 for missing files and missing builds."""
    if path != "index.html" and "." in path.rsplit("/", 1)[-1]:
        # Looks like a static file (assets/app.js, favicon.png, ...) that
        # WhiteNoise could not find: never answer a missing asset with HTML.
        raise Http404("File not found.")
    index_file = Path(settings.FRONTEND_DIST) / "index.html"
    if not index_file.is_file():
        raise Http404("The frontend build is missing. Run `npm run build` in frontend/.")
    response = HttpResponse(index_file.read_bytes(), content_type="text/html; charset=utf-8")
    # index.html must be revalidated so a new build is picked up; hashed
    # assets under /assets are immutable and served by WhiteNoise.
    response["Cache-Control"] = "no-cache"
    return response
