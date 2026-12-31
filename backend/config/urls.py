from django.contrib import admin
from django.urls import include, path, re_path

from .views import frontend_app

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("sync.urls")),
    # The built PWA: / and every app route return frontend/dist/index.html.
    path("", frontend_app, name="frontend-index"),
    re_path(
        r"^(?!api(?:/|$)|admin(?:/|$)|static(?:/|$))(?P<path>.*)$",
        frontend_app,
        name="frontend-app",
    ),
]
