import json
import logging

from django.shortcuts import get_object_or_404, render
from django.views.decorators.cache import cache_control

from backend import interop
from spatial.models import WeatherZone

logger = logging.getLogger(__name__)


@cache_control(public=True, max_age=3600)
def index(request):
    """Render the coastal search index page."""
    coastal_zones = WeatherZone.objects.defer("shape").filter(type__exact="marine:coastal")

    return render(request, "weather/coastal/index.html", {"coastal_zones": coastal_zones})


@cache_control(max_age=120, smax_age=120, public=True)
def coastal_alerts(request, zone_id):
    """Render the coastal zone alert page."""
    # Currently querying with endswith until column with zone_id is ready
    zone = get_object_or_404(
        WeatherZone.objects.only("id", "zone_code", "name", "shape"),
        zone_code__exact=zone_id.upper(),
        type__exact="marine:coastal",
    )

    return render(
        request,
        "weather/coastal/alerts.html",
        {
            "zone_id": zone_id,
            "zone": zone,
            "zone_shape": json.loads(zone.shape.geojson),
            "alerts": [],
            "alerts_error": False,
            "data": {"alert_levels": []},
            "title_trans_args": {"zone": zone_id},
        },
    )


@cache_control(max_age=120, smax_age=120, public=True)
def coastal_forecast(request, zone_id):
    """Render the coastal zone forecast page."""
    zone = get_object_or_404(
        WeatherZone.objects.only("id", "zone_code", "name", "shape"),
        zone_code__exact=zone_id.upper(),
        # TODO: This will need to be removed for custom messaging to work, though
        type__exact="marine:coastal",
    )

    zone_info = interop.get_zone_info(zone_id)

    # If the zone type is not coastal, skip the rest and render a not supported response.
    # TODO: We might even check this at the zone Object level before we even get here
    # TODO: content working on custom messaging
    # if zone_properties.get("type", None) != "coastal":
    #         raise Http404(
    #             {
    #                 "error": True,
    #                 "status": 404,
    #                 "reason": "not-supported",
    #                 "zone_id": {
    #                     "zone_id": zone_id
    #                 },
    #             }
    #         )

    forecast = interop.get_coastal_forecast(zone_id)
    forecast_error = bool(forecast.get("error"))
    periods = forecast.get("periods") or []

    return render(
        request,
        "weather/coastal/forecast.html",
        {
            "alerts": [],
            "alerts_error": False,
            "zone_id": zone_id,
            "zone": zone,
            "synopsis": None,
            "periods": periods,
            "forecast_error": forecast_error,
            "wfo": zone_info.get("cwa", []),
            "zone_metadata_error": bool(zone_info.get("error")),
            "title_trans_args": {"zone": zone_id},
        },
    )


@cache_control(max_age=120, smax_age=120, public=True)
def coastal_conditions(request, zone_id):
    """Render the coastal zone conditions page."""
    zone = get_object_or_404(
        WeatherZone.objects.defer("shape"), zone_code__exact=zone_id.upper(), type__exact="marine:coastal"
    )
    return render(
        request,
        "weather/coastal/conditions.html",
        {"zone_id": zone_id, "zone": zone, "title_trans_args": {"zone": zone_id}},
    )
