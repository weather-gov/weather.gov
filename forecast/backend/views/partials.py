import json
from zoneinfo import ZoneInfo

import geobuf
from django.http import Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, render
from django.template.loader import render_to_string
from django.views.decorators.cache import cache_control, never_cache
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from backend import interop
from backend.forms import SelectGHWOCountiesForm
from backend.util import (
    get_counties_combo_box_list,
    get_states_combo_box_list,
    process_state_alerts,
    sort_multipolygon_by_area,
)
from backend.views.geometry import SIMPLIFICATION_METERS, simplified_geojson
from backend.views.offices import get_cwa_shape
from backend.views.risk import process_ghwo_data
from risk_data.util import get_risk_data_for_county, get_risk_data_for_state
from spatial.models import WeatherAlertsCache, WeatherCounties, WeatherStates, WeatherZone


@never_cache
def wx_afd_id(_, afd_id):
    """Return _markup only_ for a single parsed AFD product by id."""
    data = interop.get_wx_afd_by_id(afd_id)
    markup = render_to_string("weather/afd/afd.html", {"afd": data})
    return HttpResponse(markup, content_type="text/html")


@never_cache
def wx_afd_versions(_, wfo):
    """Return _markup only_ for the versions of AFDs for the given forecast office."""
    data = interop.get_wx_afd_versions_by_wfo(wfo)
    markup = render_to_string("weather/afd/afd_versions_select.html", {"version_list": data["@graph"]})
    return HttpResponse(markup, content_type="text/html")


def geobuf_response(geojson_dict):
    """Encode a GeoJSON dict as Geobuf and wrap it in a binary response."""
    return HttpResponse(geobuf.encode(geojson_dict), content_type="application/x-protobuf")


def alert_feature(shape, properties):
    """Build a GeoJSON Feature from an alert shape with its polygons ordered largest first."""
    geometry = sort_multipolygon_by_area(json.loads(shape.geojson))
    return {"type": "Feature", "geometry": geometry, "properties": properties}


@never_cache
def wx_state_boundaries_pbf(_, state):
    """Return Geobuf-encoded boundaries for the given state."""
    state_obj = get_object_or_404(WeatherStates, state=state.upper())
    return geobuf_response(json.loads(state_obj.shape.geojson))


@never_cache
def wx_state_alerts_pbf(_, state):
    """Return Geobuf-encoded alerts for a state with internally sorted geometries."""
    state_obj = get_object_or_404(WeatherStates, state=state.upper())
    state_fips = state_obj.fips

    # Get all alerts for the state
    alerts = WeatherAlertsCache.objects.filter(states__contains=[state_fips]).values(
        "id", "alertjson", "alertkind", "counties", "states", "shape"
    )

    # Loop through all alerts and create set of counties
    all_fips = set()
    for a in alerts:
        if a["counties"]:
            all_fips.update(a["counties"])

    features = []
    for alert in alerts:
        if not alert["shape"]:
            continue

        properties = alert["alertjson"]
        properties.pop("geometry", None)

        counties_mapping_count = sum(1 for f in alert["counties"] if str(f).startswith(str(state_fips)))
        properties["total_counties_display"] = counties_mapping_count
        properties["alertkind"] = alert["alertkind"]
        properties["counties"] = alert["counties"]

        features.append(alert_feature(alert["shape"], properties))

    # Process alerts by sorting by timestamp and severity
    sorted_features = process_state_alerts(alert_geojsons=features, state_timezone=state_obj.timezone or "UTC")
    del features

    return geobuf_response({"type": "FeatureCollection", "features": sorted_features})


@never_cache
def wx_county_boundary_pbf(_, countyfips):
    """Return Geobuf-encoded boundaries for the given county."""
    county = get_object_or_404(WeatherCounties, countyfips=countyfips)
    shape = county.shape.transform(3857, clone=True).simplify(SIMPLIFICATION_METERS).transform(4326, clone=True)
    return geobuf_response(json.loads(shape.geojson))


@never_cache
def wx_county_alerts_pbf(_, countyfips):
    """Return Geobuf-encoded alert geometries for a county, keyed by alert id."""
    alerts = WeatherAlertsCache.objects.filter(counties__contains=[countyfips]).values("alertjson", "shape_simplified")

    features = []
    for alert in alerts:
        alert_id = alert["alertjson"].get("id")
        if not alert["shape_simplified"] or not alert_id:
            continue

        features.append(alert_feature(alert["shape_simplified"], {"id": alert_id}))

    return geobuf_response({"type": "FeatureCollection", "features": features})


@never_cache
def wx_cwa_boundary_pbf(_, wfo):
    """Return Geobuf-encoded boundaries for the given forecast office's CWA."""
    shape = get_cwa_shape(wfo.upper())
    if shape is None:
        raise Http404()
    return geobuf_response(shape)


@cache_control(public=True, max_age=3600)
def wx_coastal_zones_pbf(_):
    """Return Geobuf-encoded shapes for every coastal marine zone."""
    zones = (
        WeatherZone.objects.filter(type__exact="marine:coastal")
        .annotate(geojson=simplified_geojson(SIMPLIFICATION_METERS, preserve_topology=False))
        .values_list("zone_code", "name", "geojson")
    )

    features = []
    for zone_code, name, geojson in zones:
        features.append(
            {
                "type": "Feature",
                "geometry": json.loads(geojson),
                "properties": {"id": zone_code, "name": name},
            }
        )

    return geobuf_response({"type": "FeatureCollection", "features": features})


def wx_select_state_counties(_request, state_fips):
    """Respond with a list of combo-box items in JSON for counties in the given state."""
    results = []
    for county in WeatherCounties.objects.filter(state__fips=state_fips).order_by("countyname"):
        results.append(
            {
                "text": f"{county.countyname}, {county.state.state}",
                "value": county.countyfips,
            },
        )

    return JsonResponse(
        {
            "stateFips": state_fips,
            "state": county.state.state,
            "items": results,
        },
    )

def wx_select_state_coastal_zones(_request, state_fips):
    """Respond with a list of coastal marine zones for combo-box item in JSON."""
    results = []
    for zone in WeatherZone.objects.filter(border_states__fips=state_fips).order_by("name"):
        results.append(
            {
                "text": zone.name,
                "value": zone.id.rsplit("/", 1)[-1]
            },
        )
    return JsonResponse({
        "stateFips": state_fips,
        "state": zone.border_states.state,
        "items": results,
    })


@require_POST
@csrf_exempt
@never_cache
def wx_select_ghwo_counties(request):
    """Respond with markup for a <wx-county-ghwo-selector> element.

    Will respond with the HTML for the element partial only,
    using the state and county information provided in the POST
    data.
    """
    form = SelectGHWOCountiesForm(request.POST)
    if not form.is_valid():
        return render(
            request,
            "errors/500.html",
            {},
            status=422 # unprocessable, invalid form data
        )
    current_state = form.cleaned_data["current_state"]
    current_county = form.cleaned_data["current_county"]
    selected_state = form.cleaned_data.get("state", current_state)
    selected_county = form.cleaned_data.get("county", current_county)


    # By default, we assume there is no incoming county
    # (which results in listing all counties)
    county = None

    try:
        # If the current state does not match the selected
        # state, then we assume the state has changed
        # and that we should render the form with data for
        # the new state
        if current_state != selected_state:
            state = WeatherStates.objects.defer("shape").get(state=selected_state)

            # Otherwise, we render as if the selected county
            # is the one we wish to render the form/page for
        elif selected_county != "all":
            county = WeatherCounties.objects.defer("shape").get(countyfips=selected_county)
            state = county.state
        else:
            state = WeatherStates.objects.defer("shape").get(state=current_state)

        # Get the needed state dropdown data
        states = get_states_combo_box_list(selected_state)

        # Get the needed county dropdown data
        if county:
            counties = get_counties_combo_box_list(state.state, county.countyfips)
        else:
            counties = get_counties_combo_box_list(state.state, "")
    except Exception as e:
        raise Http404() from e

    return render(
        request,
        "weather/partials/wx-county-ghwo-selector.html",
        {
            "counties": counties,
            "states": states,
            "county": county,
            "state": state,
        },
    )


@require_GET
@never_cache
def wx_ghwo_counties(request, county_fips):
    """Respond with markup for the County GHWO details.

    Will respond with the HTML for a partial only,
    using the county FIPS code provided in the
    URL param.
    """
    county = get_object_or_404(WeatherCounties.objects.defer("shape"), countyfips=county_fips)

    # Get timezone information
    localtz = ZoneInfo("UTC")
    if county.timezone:
        localtz = ZoneInfo(county.timezone)

    # Attempt to retrieve county risk data from the db
    ghwo_data = get_risk_data_for_county(county_fips, county.primarywfo.wfo)

    # Process ghwo data, adding timezone info
    # as needed
    process_ghwo_data(ghwo_data, localtz)

    # Render the partial
    return render(
        request,
        "weather/partials/ghwo-details.html",
        {"ghwo": ghwo_data, "county": county, "state": county.state},
    )


@require_GET
@never_cache
def wx_ghwo_all_counties_for_state(request, state_code):
    """Respond with the markup for the GHWO details for the whole state.

    Wil respond with the HTML for a partial only,
    using the state abbrev code provided in the URL
    param.
    """
    state = get_object_or_404(WeatherStates.objects.defer("shape"), state=state_code)

    # Get timezone information
    localtz = ZoneInfo("UTC")
    if state.timezone:
        localtz = ZoneInfo(state.timezone)

    # Retrieve state ghwo data from the database
    ghwo_data = get_risk_data_for_state(state.state)

    # Process ghwo data, adding timezone information
    # as needed
    process_ghwo_data(ghwo_data, localtz)

    # Render the partial
    return render(
        request,
        "weather/partials/ghwo-details.html",
        {
            "ghwo": ghwo_data,
            "county": None,
            "state": state,
        },
    )
