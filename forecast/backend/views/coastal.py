import json
import logging
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Prefetch
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.views.decorators.cache import cache_control

from backend import interop
from backend.models import WFO
from backend.util import sort_alert_key
from backend.util.alert import set_timing
from spatial.models import WeatherAlertsCache, WeatherStates, WeatherZone

logger = logging.getLogger(__name__)

# Mappings for conditions
CONDITION_KEY_MAPPING = [
    {"value": "temperature", "text": "Air temperature (°F)"},
    {"value": "dewpoint", "text": "Dewpoint (°F)"},
    {"value": "windGust", "text": "Gusts (kts)"},
    {"value": "primarySwellDirection", "text": "Primary Swell Direction (°T)"},
    {"value": "primarySwellHeight", "text": "Primary Swell Height (ft)"},
    {"value": "primarySwellPeriod", "text": "Primary Swell Period (Sec)"},
    {"value": "seaLevelPressure", "text": "Sea Level Pressure (hPa)"},
    {"value": "seaSurfaceTemperature", "text": "Sea Surface Temperature (°F)"},
    {"value": "secondarySwellDirection", "text": "Secondary Swell Direction (°T)"},
    {"value": "secondarySwellHeight", "text": "Secondary Swell Height (ft)"},
    {"value": "secondarySwellPeriod", "text": "Secondary Swell Period (Sec)"},
    {"value": "visibility", "text": "Visibility (mi)"},
    {"value": "waveHeight", "text": "Wave Height (ft)"},
    {"value": "wavePeriod", "text": "Wave Period (sec)"},
    {"value": "windDirection", "text": "Wind Direction (°T)"},
    {"value": "windSpeed", "text": "Wind Speed (kts)"},
]

# This is super clunky, but necessary to map WFO codes to their surf forecast URLs
# since A) not every WFO issues them and B) it's not always a 1:1 WFO match
SURF_FORECAST_URL_MAP = {
    "MOB": "site=MOB&issuedby=MOB",
    "JAX": "site=JAX&issuedby=JAX",
    "MLB": "site=MLB&issuedby=MLB",
    "MFL": "site=MFL&issuedby=MFL",
    "TAE": "site=TAE&issuedby=TAE",
    "TBW": "site=TBW&issuedby=TBW",
    "BOX": "site=BOX&issuedby=BOX",
    "CAR": "site=CAR&issuedby=CAR",
    "GYX": "site=CAR&issuedby=GYX",
    "MHX": "site=MHX&issuedby=MHX",
    "ILM": "site=ILM&issuedby=ILM",
    "OKX": "site=OKX&issuedby=OKX",
    "PHI": "site=PHI&issuedby=PHI",
    "SJU": "site=SJU&issuedby=SJU",
    "CHS": "site=CHS&issuedby=CHS",
    "BRO": "site=BRO&issuedby=BRO",
    "CRP": "site=CRP&issuedby=CRP",
    "AKQ": "site=AKQ&issuedby=AKQ",
    "EKA": "site=EKA&issuedby=EKA",
    "LOX": "site=LOX&issuedby=LOX",
    "MTR": "site=MTR&issuedby=MTR",
    "SGX": "site=SGX&issuedby=SGX",
    "MFR": "site=MFR&issuedby=MFR",
    "PQR": "site=PQR&issuedby=PQR",
    "GUM": "site=GUM&issuedby=MY",
    "HFO": "site=HFO&issuedby=HFO",
    "LOT": "site=LOT&issuedby=LOT",
    "IWX": "site=IWX&issuedby=IWX",
    "DTX": "site=DTX&issuedby=DTX",
    "APX": "site=APX&issuedby=APX",
    "GRR": "site=GRR&issuedby=GRR",
    "MQT": "site=MQT&issuedby=MQT",
    "DLH": "site=DLH&issuedby=DLH",
    "BUF": "site=BUF&issuedby=BUF",
    "CLE": "site=CLE&issuedby=CLE",
    "GRB": "site=GRB&issuedby=GRB",
    "MKX": "site=MKX&issuedby=MKX",
}

ALERT_LEVEL_PRIORITIES = {"warning": 1024, "watch": 512, "other": 0}


def _get_border_states(zone):
    """Return a coastal zone's border states, or an empty list on retrieval failure."""
    try:
        return list(zone.border_states.only("id", "state", "name").order_by("name"))
    except Exception:
        logger.exception("Could not retrieve border states for coastal zone %s", zone.zone_code)
        return []


# Shared alert processing across all coastal tabs.
def _get_coastal_alerts(zone_id, zone_info):
    """Fetch and prepare cached alerts for a coastal zone."""
    try:
        timezones = zone_info.get("timeZone") or []
        try:
            localtz = ZoneInfo(timezones[0] if timezones else "UTC")
        except (ZoneInfoNotFoundError, ValueError, TypeError):
            logger.warning("Invalid timezone for coastal zone %s; using UTC", zone_id)
            localtz = ZoneInfo("UTC")

        cached_alerts = list(
            WeatherAlertsCache.objects.filter(zones__contains=[zone_id.upper()]).only(
                "id", "alertjson", "alertkind", "zones"
            )
        )

        cached_alerts.sort(key=lambda alert: sort_alert_key(alert.alertjson))
        alerts = []
        for cached_alert in cached_alerts:
            alert = cached_alert.alertjson
            alert["finish"] = alert.get("finish") or alert.get("ends")
            set_timing(alert, localtz)
            alert["unique_id"] = f"coastal_{cached_alert.pk}"
            alerts.append(alert)

        levels = (alert["metadata"]["level"]["text"] for alert in alerts)
        highest = max(levels, key=lambda level: ALERT_LEVEL_PRIORITIES.get(level, 0), default=None)
    except Exception:
        logger.exception("Could not retrieve or process alerts for coastal zone %s", zone_id)
        return {"items": [], "highestLevel": None, "metadata": {"error": True}}
    else:
        return {"items": alerts, "highestLevel": highest}


@cache_control(public=True, max_age=3600)
def index(request):
    """Render the coastal search index page."""
    coastal_zones = WeatherZone.objects.defer("shape").filter(type__exact="marine:coastal").order_by("name")

    border_states = (
        WeatherStates.objects.defer("shape")
        .prefetch_related(Prefetch("border_marine_zones", queryset=coastal_zones, to_attr="coastal_zones"))
        .filter(border_marine_zones__isnull=False)
        .distinct()
        .order_by("name")
    )

    return render(
        request, "weather/coastal/index.html", {"coastal_zones": coastal_zones, "border_states": border_states}
    )


@cache_control(max_age=120, smax_age=120, public=True)
def coastal_overview(_, zone_id):
    """Render the coastal zone alert or forecast page."""
    zone_info = interop.get_zone_info(zone_id)
    alerts = _get_coastal_alerts(zone_id, zone_info)

    # TODO: Add a check for nearby zones here as well.
    # We hide the tab if there are no alerts for the selected zone AND nearby zones
    # If we get alerts for either the selected zone or nearby zones, we show the alerts tab

    # If there are alerts for this zone, redirect to the alerts
    # tab page
    if len(alerts["items"]) > 0:
        return redirect(
            reverse(
                "coastal_alerts",
                kwargs={
                    "zone_id": zone_id,
                },
            )
        )

    # Otherwise, we redirect to the forecast tab
    return redirect(
        reverse(
            "coastal_forecast",
            kwargs={
                "zone_id": zone_id,
            },
        )
    )


@cache_control(max_age=120, smax_age=120, public=True)
def coastal_alerts(request, zone_id):
    """Render the coastal zone alert page."""
    # Currently querying with endswith until column with zone_id is ready
    zone = get_object_or_404(
        WeatherZone.objects.only("id", "zone_code", "name", "shape"),
        zone_code__exact=zone_id.upper(),
        type__exact="marine:coastal",
    )

    wfo_code = WFO.normalize_code(zone.wfo) if zone.wfo else None
    wfo = WFO.objects.filter(code=wfo_code).first() if wfo_code else None
    surf_forecast_path = SURF_FORECAST_URL_MAP.get(wfo_code)
    surf_forecast_url = (
        f"https://forecast.weather.gov/product.php?{surf_forecast_path}&product=SRF" if surf_forecast_path else None
    )

    zone_info = interop.get_zone_info(zone_id)

    # If the zone type is not coastal, skip the rest and render a not supported response.
    # TODO: add custom 404 handling

    alerts = _get_coastal_alerts(zone_id, zone_info)

    levels_seen = {alert["metadata"]["level"]["text"] for alert in alerts["items"]}
    sorted_levels = sorted(
        list(levels_seen), key=lambda level_priority: ALERT_LEVEL_PRIORITIES.get(level_priority, 0), reverse=True
    )
    legend_levels = [
        {
            "name": level,
            "css_class": f"wx_alert_map_legend--{level if level != 'other' else 'advisory'}",
            "translation_key": f"alerts.legend.{level if level != 'other' else 'advisory'}-area.01",
        }
        for level in sorted_levels
    ]

    return render(
        request,
        "weather/coastal/alerts.html",
        {
            "zone_id": zone_id,
            "zone": zone,
            "zone_properties": zone_info,
            "zone_shape": json.loads(zone.shape.geojson),
            "wfo": wfo,
            "alerts": alerts["items"],
            "alerts_error": alerts.get("metadata", {}).get("error", False),
            "data": {"alert_levels": legend_levels},
            "title_trans_args": {"zone": zone_id},
            "surf_forecast_url": surf_forecast_url,
            "border_states": _get_border_states(zone),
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

    wfo_code = WFO.normalize_code(zone.wfo) if zone.wfo else None
    wfo = WFO.objects.filter(code=wfo_code).first() if wfo_code else None
    surf_forecast_path = SURF_FORECAST_URL_MAP.get(wfo_code)
    surf_forecast_url = (
        f"https://forecast.weather.gov/product.php?{surf_forecast_path}&product=SRF" if surf_forecast_path else None
    )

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
    alerts = _get_coastal_alerts(zone_id, zone_info)

    return render(
        request,
        "weather/coastal/forecast.html",
        {
            "alerts": alerts["items"],
            "alerts_error": alerts.get("metadata", {}).get("error", False),
            "zone_id": zone_id,
            "zone": zone,
            "zone_shape": json.loads(zone.shape.geojson),
            "data": {"alert_levels": []},
            "synopsis": None,
            "periods": periods,
            "forecast_error": forecast_error,
            "wfo": wfo,
            "zone_metadata_error": bool(zone_info.get("error")),
            "title_trans_args": {"zone": zone_id},
            "surf_forecast_url": surf_forecast_url,
            "border_states": _get_border_states(zone),
        },
    )


@cache_control(max_age=120, smax_age=120, public=True)
def coastal_conditions(request, zone_id):
    """Render the coastal zone conditions page."""
    zone = get_object_or_404(
        WeatherZone.objects.only("id", "name", "shape"),
        zone_code__exact=zone_id.upper(),
        type__exact="marine:coastal",
    )

    wfo_code = WFO.normalize_code(zone.wfo) if zone.wfo else None
    wfo = WFO.objects.filter(code=wfo_code).first() if wfo_code else None
    surf_forecast_path = SURF_FORECAST_URL_MAP.get(wfo_code)
    surf_forecast_url = (
        f"https://forecast.weather.gov/product.php?{surf_forecast_path}&product=SRF" if surf_forecast_path else None
    )

    zone_info = interop.get_zone_info(zone_id)
    alerts = _get_coastal_alerts(zone_id, zone_info)

    observation_data = {}
    available_conditions = CONDITION_KEY_MAPPING

    sources = []

    return render(
        request,
        "weather/coastal/conditions.html",
        {
            "zone_id": zone_id,
            "zone": zone,
            "zone_info": zone_info,
            "alerts": alerts["items"],
            "alerts_error": alerts.get("metadata", {}).get("error", False),
            "title_trans_args": {"zone": zone_id},
            "surf_forecast_url": surf_forecast_url,
            "wfo": wfo,
            "border_states": _get_border_states(zone),
            "sources": sources,
            "selected_source": None,
            "observation_data": observation_data,
            "conditions": available_conditions,
            "selected_condition": available_conditions[0] if available_conditions else None,
        },
    )
