from django.http import HttpResponse
from django.shortcuts import render
from django.views.decorators.cache import cache_control, never_cache

from backend import interop


@cache_control(public=True, max_age=3600)
def index(request):
    """Render the home page."""
    return render(request, "weather/index.html")


@never_cache
def liveness(_):
    """Return app liveness for health checks."""
    # NB. this should not touch the database, interop, etc, it is deliberately a
    # plain response.
    return HttpResponse("OK", content_type="text/plain")


@never_cache
def readiness(_):
    """Return app readiness for health checks."""
    response = interop.get_health()
    if "ok" in response and response["ok"]:
        return HttpResponse("OK", content_type="text/plain")
    return HttpResponse("Interop layer is unavailable.", content_type="text/plain", status=503)
