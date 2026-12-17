from django.conf import settings
from django.urls import include, path, re_path, register_converter
from django.views.generic.base import RedirectView, TemplateView
from wagtail.admin import urls as wagtailadmin_urls
from wagtail.documents import urls as wagtaildocs_urls

from backend.views import coastal, county, errors, index, location_search, offices, partials, point, risk, state
from backend.views.cms_logout import cms_logout

from .url_converters import (
    AFDIdentifierConverter,
    FIPSConverter,
    FloatConverter,
    PlaceNameConverter,
    StateCodeConverter,
    WFOConverter,
    ZoneIdConverter,
)

register_converter(FloatConverter, "float")
register_converter(WFOConverter, "wfocode")
register_converter(AFDIdentifierConverter, "afdid")
register_converter(FIPSConverter, "fips")
register_converter(StateCodeConverter, "statecode")
register_converter(PlaceNameConverter, "placename")
register_converter(ZoneIdConverter, "zoneid")

# Page titles are in django.po with keys like "site.meta.titles.<url_name>".
# These are parsed by the set_title_and_description templatetag.
# IF YOU ADD ROUTES (or change their names), please update django.po.

urlpatterns = [
    path("", index.index, name="index"),
    # Temporary redirect to volunteer sign-up bage for IAEM.
    path("volunteer/", RedirectView.as_view(url="https://www.weather.gov/weathergovsurvey")),
    # Our URLs should have trailing slashes. Django will automatically add
    # trailing slashes to requests that don't have them, so if our URLs DON'T
    # have trailing slashes, they'll never match.
    # Forecast specific URLS
    path("about/offices/<wfocode:wfo>/", offices.offices_specific, name="office"),
    path("tools/afd/", point.afd_index, name="afd_index"),
    path("tools/afd/<wfocode:wfo>/", point.afd_by_office, name="afd_by_office"),
    path("tools/afd/<wfocode:wfo>/<afdid:afd_id>/", point.afd_by_office_and_id, name="afd_by_office_and_id"),
    # Marine landing (redirect to coastal for now)
    path("forecast/marine/", RedirectView.as_view(url="coastal")),
    # Marine Coastal pages
    path("forecast/marine/coastal/", coastal.index, name="coastal_index"),
    path("forecast/marine/coastal/<zoneid:zone_id>/", coastal.coastal_overview, name="coastal_overview"),
    path("forecast/marine/coastal/<zoneid:zone_id>/alerts/", coastal.coastal_alerts, name="coastal_alerts"),
    path("forecast/marine/coastal/<zoneid:zone_id>/overview/", coastal.coastal_forecast, name="coastal_forecast"),
    path("forecast/marine/coastal/<zoneid:zone_id>/conditions/", coastal.coastal_conditions, name="coastal_conditions"),
    # County pages
    path("forecast/county/", county.index, name="county_index"),
    re_path(r"forecast/county/(?P<county_slug>[\w|-]+-\w+)/$", county.county_overview, name="county_state_overview"),
    path("forecast/county/<fips:countyfips>/", county.county_overview, name="county_overview"),
    path("forecast/county/<fips:county_fips>/risk-overview/", risk.risk_details_by_county, name="county_risk_overview"),
    # State pages
    path("forecast/state/", state.index, name="state_index"),
    path("forecast/state/<statecode:state>/", state.state_alerts, name="state_overview"),
    path("forecast/state/<statecode:state>/alerts/", state.state_alerts, name="state_alerts"),
    path("forecast/state/<statecode:state>/risks/", state.state_risks, name="state_risks"),
    path(
        "forecast/state/<statecode:state_code>/risk-overview/",
        risk.risk_details_by_state,
        name="state_risk_overview"
    ),
    path("forecast/state/<statecode:state>/radar/", state.state_radar, name="state_radar"),
    path("forecast/state/<statecode:state>/analysis/", state.state_analysis, name="state_analysis"),
    path("forecast/risk-overview/", risk.ghwo_index, name="risk_index"),
    # WX routes are those that return partial HTML markup
    # that will be requested from the frontend (htmx style)
    path("wx/afd/<afdid:afd_id>/", partials.wx_afd_id, name="wx_afd_id"),
    path("wx/afd/locations/<wfocode:wfo>/", partials.wx_afd_versions, name="wx_afd_versions"),
    path("wx/select/ghwo/counties/", partials.wx_select_ghwo_counties, name="wx_select_ghwo_counties"),
    path("wx/ghwo/counties/<fips:county_fips>/", partials.wx_ghwo_counties, name="wx_ghwo_counties"),
    path("wx/ghwo/state/<str:state_code>/", partials.wx_ghwo_all_counties_for_state, name="wx_ghwo_state_all"),
    path("wx/state/<statecode:state>/", partials.wx_state_boundaries_pbf, name="wx_state_boundary"),
    path("wx/state/<statecode:state>/alerts", partials.wx_state_alerts_pbf, name="wx_state_boundary"),
    path("wx/county/<fips:countyfips>/", partials.wx_county_boundary_pbf, name="wx_county_boundary"),
    path("wx/county/<fips:countyfips>/alerts", partials.wx_county_alerts_pbf, name="wx_county_alerts"),
    path("wx/cwa/<wfocode:wfo>/", partials.wx_cwa_boundary_pbf, name="wx_cwa_boundary"),
    path("wx/coastal/zones/", partials.wx_coastal_zones_pbf, name="wx_coastal_zones"),
    # Wagtail
    path("cms/logout/", cms_logout),
    path("cms/", include(wagtailadmin_urls)),
    path("documents/", include(wagtaildocs_urls)),
    # Point forecast related, etc
    path("forecast/point/<float:lat>/<float:lon>/", point.point_location, name="point"),
    path("forecast/point/<float:lat>/<float:lon>/alerts/", point.point_location_alerts, name="point_forecast_alerts"),
    path("forecast/point/<float:lat>/<float:lon>/today/", point.point_location_today, name="point_forecast_today"),
    path(
        "forecast/point/<float:lat>/<float:lon>/7-day/",
        point.point_location_seven_day,
        name="point_forecast_seven_day"
    ),
    path("forecast/point/<float:lat>/<float:lon>/maps/", point.point_location_maps, name="point_forecast_maps"),
    path("forecast/point/<float:lat>/<float:lon>/analysis/",
         point.point_location_analysis, name="point_forecast_analysis"),
    # Metadata
    re_path(r"^healthz/?$", index.liveness, name="liveness"),
    re_path(r"^health/?$", index.readiness, name="readiness"),
    path("llms.txt", TemplateView.as_view(template_name="llms.txt", content_type="text/plain")),
    path("robots.txt", TemplateView.as_view(template_name="robots.txt", content_type="text/plain")),
    # Deprecated URLs with custom 404 pages
    path("offices/<wfocode:wfo>/", errors.deprecated_office, name="deprecated_office"),
    path("point/<float:lat>/<float:lon>/", errors.deprecated_path, name="deprecated_point"),
    path("county<path:rest>", errors.deprecated_path, name="deprecated_county_pages"),
    path("place/<statecode:state>/<placename:place>/", errors.deprecated_path, name="deprecated_place"),
    # Internal rerouting from location search
    path(
        "wx/location-search/county/<float:lat>/<float:lon>/",
        location_search.by_county,
        name="location_search_by_county"
    ),
]

if settings.DEBUG is True:
    urlpatterns += [
        path("about/offices/", offices.offices, name="offices"),
        # Because this is only used for debugging, go ahead and redirect to the new URL
        path("offices/", RedirectView.as_view(url="/about/offices/")),
    ]
