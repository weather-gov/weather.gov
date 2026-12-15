import re
from datetime import UTC, datetime
from os import getenv
from zoneinfo import ZoneInfo

import requests
from django.conf import settings
from django.utils.translation import gettext_lazy as _
from requests.adapters import HTTPAdapter
from requests.exceptions import HTTPError, Timeout

from backend.context_processors import TIMING_CONTEXT
from backend.exceptions import Http429, Http504
from backend.util.alert import set_timing
from spatial.models import WeatherAlertsCache

_ID_REGEX = re.compile("[^A-Z0-9]", re.IGNORECASE)
_WPC_VARIABLES = ("rain", "snow", "freezingRain")
_WPC_ANCHOR_HOUR = 12
_HEALTH_TIMEOUT = 2
_requests_session = None


def _get_requests_session():
    """Get or create the requests session (lazy initialization, needed for open telemetry)."""
    global _requests_session  # noqa: PLW0603
    if _requests_session is None:
        _requests_session = requests.Session()
        adapter = HTTPAdapter(
            pool_connections=10,
            pool_maxsize=1000,
        )
        _requests_session.mount("http://", adapter)
        _requests_session.mount("https://", adapter)
    return _requests_session


def _get_hour(dt):
    """Get the hour from datetime."""
    return dt.strftime("%-I%p").lower()


def _get_liquid_title(has_frozen_precip):
    """Get the title for the liquid amounts, which is the water equivalent once anything is frozen."""
    if has_frozen_precip:
        return _("precip-table.table-header+legend.water.01")
    return _("precip-table.table-header+legend.rain.01")


def _fetch(url, query_params=None, timeout=None):
    """Fetch a dictionary from the interop layer."""
    base_url = getenv("INTEROP_URL")
    full_url = f"{base_url}{url}"
    # note that interop has a 60s body timeout and gunicorn has a 60s worker timeout
    try:
        response = _get_requests_session().get(
            full_url,
            timeout=timeout or settings.API_INTEROP_TIMEOUT,
            params=query_params,
        )
    except Timeout:
        raise Http504 from None
    except HTTPError:
        raise Http504 from None

    if response.status_code == 504:  # noqa: PLR2004
        raise Http504
    if response.status_code == 429:  # noqa: PLR2004
        raise Http429

    json = response.json()

    if "@metadata" in json:
        timings = json["@metadata"]
        TIMING_CONTEXT.set(timings)

    return json


def _set_high_low_pops(day, is_marine):
    # The following are lists of readings needed for basic daily
    # forecast templates
    if is_marine:
        day["temps"] = [hour["temperature"]["degF"] for hour in day["hours"] if "temperature" in hour]

        # The forecast may not have any temperature data for some days, in which
        # case we can't very well know the high or low.
        day["low"] = min(day["temps"]) if day["temps"] else None
        day["high"] = max(day["temps"]) if day["temps"] else None
        day["pop"] = day.get("maxPop", 0)
    else:
        periods = day["periods"]
        day["temps"] = [period["data"]["temperature"]["degF"] for period in periods]
        valid_temps = [temp for temp in day["temps"] if temp is not None]
        # If there's only one period, set correctly if daytime
        # If only one period and is non-daytime hour, set the low. Otherwise there is not a low supplied
        if len(periods) > 1 or not periods[0]["isDaytime"]:
            day["low"] = min(valid_temps)
        if len(periods) > 1 or periods[0]["isDaytime"]:
            day["high"] = max(valid_temps)
        day["pop"] = day.get("maxPop", 0)

    if day["pop"] is None:
        day["pop"] = 0


def _set_day_period_info(day, tz):
    periods = day["periods"]
    # Days can have 1 - 3 periods, depending
    # on what time they are viewed. Examples:
    # 1 period: Usually means it's night time, but before midnight
    # 2 periods: Can mean a day period and a night period
    # 3 periods: Day and night periods, but preceded by an
    #                 'overnight' period that corresponds to between
    #                 midnight and 6am local time
    # In our case, we need to know if we are displaying a single period
    # that is just the (6pm-Midnight) "night" period, so we know
    # not to display a high temperature
    is_first_period = len(periods) == 1
    not_overnight = not periods[0]["isOvernight"]
    not_daytime = not periods[0]["isDaytime"]
    day["isNightPeriod"] = is_first_period and not_overnight and not_daytime

    # The templates construct element ids in several ways,
    # but this is usually the base when dealing with daily forecast data
    day["id"] = _ID_REGEX.sub("", day["periods"][0]["start"])
    day["itemId"] = day["id"]
    day["dayId"] = day["id"]

    # Convenience variable for the number
    # of periods in the day
    day["numPeriods"] = len(periods)

    for period in periods:
        period["start"] = datetime.fromisoformat(period["start"]).astimezone(tz=tz)
        period["end"] = datetime.fromisoformat(period["end"]).astimezone(tz=tz)


def _process_astronomical_data(data, tz):
    """Process astronomical data."""
    astronomical_data = data.get("point", {}).get("astronomicalData", {})
    null_count = 0
    for key, value in astronomical_data.items():
        # under certain conditions the API will return null, e.g., parts of
        # Alaska will not have nautical twilight during summer months.
        if not value:
            null_count += 1
            continue

        astronomical_data[key] = datetime.fromisoformat(value).astimezone(tz=tz)

    # Check if all values (except "transit") are null/unset
    non_transit_keys = [k for k in astronomical_data if k != "transit"]
    if null_count == len(non_transit_keys):
        astronomical_data["isNull"] = True
        return

    if ("sunrise" in astronomical_data and astronomical_data["sunrise"]) and (
        "sunset" in astronomical_data and astronomical_data["sunset"]
    ):
        day_length = astronomical_data["sunset"] - astronomical_data["sunrise"]
        total_seconds = day_length.total_seconds()
        hours = int(total_seconds / 3600)
        total_seconds -= hours * 3600
        minutes = round(total_seconds / 60)
        astronomical_data["dayLength"] = f"{hours}h {minutes}m"

    if ("civilTwilightBegin" in astronomical_data and astronomical_data["civilTwilightBegin"]) and (
        "civilTwilightEnd" in astronomical_data and astronomical_data["civilTwilightEnd"]
    ):
        day_length = astronomical_data["civilTwilightEnd"] - astronomical_data["civilTwilightBegin"]
        total_seconds = day_length.total_seconds()
        hours = int(total_seconds / 3600)
        total_seconds -= hours * 3600
        minutes = round(total_seconds / 60)
        astronomical_data["dayLightLength"] = f"{hours}h {minutes}m"


def _process_interop_point_forecast(data):
    """
    Make structured lists like temperatures per day, high, low, and other lists for charts and tables.

    Args:
        data: a dictionary from the interop layer for point information

    Returns:
        The dictionary is modified IN PLACE, but is also returned.
    """
    is_marine = data.get("grid", {}).get("type") == "marine"

    tz = ZoneInfo(data["place"]["timezone"])

    # Pull full alert data from the database. The interop only returns alert
    # hashes, in order to save on bandwidth.
    if "alerts" in data and "items" in data["alerts"] and len(data["alerts"]["items"]):
        alerts = WeatherAlertsCache.objects.only("hash", "alertjson").filter(hash__in=data["alerts"]["items"])
        # Map the hash to the alert object, with timings applied
        alerts = {alert.hash: set_timing(alert.alertjson, tz) for alert in alerts}
        # Now replace the alert hashes with actual alerts. If there's no
        # alert corresponding to a hash, just drop it. There's a small but
        # non-zero chance that the alert was removed from the cache in the
        # time between when the interop sent us this and when we queried.
        data["alerts"]["items"] = [alerts[hash] for hash in data["alerts"]["items"] if hash in alerts]

    _process_wpc_prob(data, tz)
    wpc_prob = data["wpcProb"]

    wfo = data.get("grid", {}).get("wfo")

    if "days" in data["forecast"]:
        for index, day in enumerate(data["forecast"]["days"]):
            day["start"] = datetime.fromisoformat(day["start"]).astimezone(tz=tz)
            day["end"] = datetime.fromisoformat(day["end"]).astimezone(tz=tz)
            day["wfo"] = wfo

            if not is_marine:
                _set_day_period_info(day, tz)

            _set_high_low_pops(day, is_marine)

            # The following are lists of _hourly_ metrics needed for
            # hourly tables and charts
            _process_hourly_interop_data(day, tz)

            # We tell the templates that this day should have an
            # alert icon if there are any relevant alerts attached
            # to it
            day["hasAlertIcon"] = False
            if day["alerts"]["metadata"]["count"] > 0:
                day["hasAlertIcon"] = day["alerts"]["metadata"]["highest"] != ""

            _process_qpf(day, wpc_prob, index, tz)

    if "timestamp" in data["observed"]:
        data["observed"]["timestamp"] = datetime.fromisoformat(data["observed"]["timestamp"]).astimezone(tz=tz)

    _process_astronomical_data(data, tz)

    return data


def _process_wpc_prob(data, tz):
    """Localize each WPC period, keeping a slot for the ones with nothing to say."""
    wpc_prob = data.get("wpcProb")
    if not wpc_prob or wpc_prob.get("error"):
        data["wpcProb"] = None
        return

    periods = []
    for entry in wpc_prob.get("periods", []):
        if not any(entry[name] for name in _WPC_VARIABLES):
            periods.append(None)
            continue
        entry["period"]["start"] = datetime.fromisoformat(entry["period"]["start"]).astimezone(tz=tz)
        entry["period"]["end"] = datetime.fromisoformat(entry["period"]["end"]).astimezone(tz=tz)
        entry["liquidTitle"] = _get_liquid_title(entry["snow"] or entry["freezingRain"])
        periods.append(entry)

    data["wpcProb"] = periods if any(periods) else None


def _process_qpf(day, wpc_prob, day_index, tz):
    """Build the QPF lists and flags used by the precipitation section."""
    qpf = day["qpf"]

    qpf["times"] = []
    for period in qpf["periods"]:
        period["start"] = datetime.fromisoformat(period["start"]).astimezone(tz=tz)
        period["end"] = datetime.fromisoformat(period["end"]).astimezone(tz=tz)
        qpf["times"].append(f"{_get_hour(period['start'])}-{_get_hour(period['end'])}")

    qpf["liquid"] = [period["liquid"]["in"] for period in qpf["periods"]]
    qpf["snow"] = []
    qpf["ice"] = []
    if qpf["hasSnow"]:
        qpf["snow"] = [period["snow"]["in"] for period in qpf["periods"]]
    if qpf["hasIce"]:
        qpf["ice"] = [period["ice"]["in"] for period in qpf["periods"]]
    qpf["liquidTitle"] = _get_liquid_title(qpf["hasSnow"] or qpf["hasIce"])

    # precip.html only ever sees the qpf dict, so the block rides along there
    qpf["wpcProb"] = None
    if wpc_prob:
        # Each 12z window belongs to the local day it starts on, including the one underway from 12z to 18z
        qpf["wpcProb"] = next(
            (
                p
                for p in wpc_prob
                if p
                and p["period"]["start"].astimezone(UTC).hour == _WPC_ANCHOR_HOUR
                and p["period"]["start"].date() == day["start"].date()
            ),
            None,
        )
    if wpc_prob and day_index == 0 and qpf["wpcProb"] is None:
        period = wpc_prob[0]
        # Day 1's own 12z window drops off at 18z, so the one underway stands in unless it misses the day
        if period and period["period"]["start"] < day["end"] and period["period"]["end"] > day["start"]:
            qpf["wpcProb"] = period

    wpc = qpf["wpcProb"] or {}
    high_end = []
    for name in _WPC_VARIABLES:
        variable = wpc.get(name) or {}
        high_end.append(((variable.get("range") or {}).get("high") or {}).get("amount"))

    # A high end of zero is a day WPC has nothing to say about, so it gets the unavailable copy
    if not any(high_end):
        qpf["wpcProb"] = None

    # QPF runs out a few days ahead, and a day it never reached is unknown rather than dry
    qpf["noPrecipExpected"] = bool(qpf["periods"]) and not any(qpf["liquid"] + qpf["snow"] + qpf["ice"] + high_end)


def _process_hourly_interop_data(day_data, tz):  # noqa: C901
    """Process hourly list information for the hourly metrics for each day."""
    hours = day_data["hours"]
    day_data["hourly"] = {
        "feelsLike": [],
        "times": [],
        "temps": [],
        "pops": [],
        "dewpoints": [],
        "relativeHumidity": [],
        "windSpeeds": [],
        "windGusts": [],
        "windDirections": [],
    }
    for hour in hours:
        # apparentTemperature
        hour["time"] = datetime.fromisoformat(hour["time"]).astimezone(tz)

        if "apparentTemperature" in hour:
            day_data["hourly"]["feelsLike"].append(hour["apparentTemperature"]["degF"])

        # times
        if "time" in hour:
            day_data["hourly"]["times"].append(hour["time"].strftime("%-I %p"))
        else:
            day_data["hourly"]["times"].append(None)

        # temps
        if "temperature" in hour:
            day_data["hourly"]["temps"].append(hour["temperature"]["degF"])

        # probability of precipitation
        if "probabilityOfPrecipitation" in hour:
            day_data["hourly"]["pops"].append(hour["probabilityOfPrecipitation"]["percent"])

        # dewpoints
        if "dewpoint" in hour:
            day_data["hourly"]["dewpoints"].append(hour["dewpoint"]["degF"])

        # relative humidity
        if "relativeHumidity" in hour:
            day_data["hourly"]["relativeHumidity"].append(hour["relativeHumidity"]["percent"])

        # wind speeds
        if "windSpeed" in hour:
            day_data["hourly"]["windSpeeds"].append(hour["windSpeed"]["mph"])

        # wind gusts
        if "windGust" in hour:
            day_data["hourly"]["windGusts"].append(hour["windGust"]["mph"])

        # wind direction
        if "windDirection" in hour:
            day_data["hourly"]["windDirections"].append(hour["windDirection"])

    return day_data


def get_point_forecast(lat, lon):
    """
    Fetch the forecast for a given lat/lon, w/ post-processing.

    To see an example, run:

        docker compose exec -it web bash
        ./manage.py shell
        from backend.interop import get_point_forecast
        get_point_forecast(44.92,-92.937)
    """
    url = f"/point/{lat}/{lon}"
    data = _fetch(url)

    # If the interop response says there's an error, just pass it straight back
    # rather than trying to process it.
    if "error" in data and data["error"]:
        return data

    return _process_interop_point_forecast(data)

def get_zone_info(zone_id):
    """Fetch zone information for a weather zone."""
    return _fetch(f"/zone/{zone_id.upper()}")

def get_coastal_forecast(zone_id):
    """Fetch forecast periods and metadata for a coastal zone."""
    return _fetch(f"/coastal/{zone_id.upper()}/forecast")


def get_county_data(countyfips):
    """Get county data. Consolidated risk overview and alerts per county.

    To see an example, run:

        docker compose exec -it web bash
        ./manage.py shell
        from backend.interop import get_county_data
        get_point_forecast("27123")
    """
    return _fetch(f"/county/{countyfips}")


def get_health():
    """Fetch the interop health status."""
    try:
        return _fetch("/", timeout=_HEALTH_TIMEOUT)
    except Exception as e:
        return {"ok": False, "error": e.__class__.__name__}


def get_briefing(wfo):
    """
    Fetch the current briefing for the given WFO, if any.

    Will return several options based on the scenario:
    - Response was OK: returns the briefing
    - Response was OK, but no briefing: returns None
    - Response has error in it: return custom error dict
    - Other exception: return custom error dict
    """
    url = f"/offices/{wfo.upper()}/briefing"
    try:
        briefing = _fetch(url)
        if "briefing" in briefing and briefing["briefing"]:
            return briefing["briefing"]
        if "error" in briefing:
            return {"error": briefing["error"], "officeId": wfo.upper()}
    except Exception as e:
        return {"error": repr(e), "officeId": wfo.upper()}
    return None


def get_wx_afd_by_id(afd_id):
    """
    Fetch an Area Forecast Discussion by ID.

    To see an example, run:

        docker compose exec -it web bash
        ./manage.py shell
        from backend.interop import get_wx_afd_versions_by_wfo, get_wx_afd_by_id
        get_wx_afd_by_id(get_wx_afd_versions_by_wfo("arx")["@graph"][0]["id"])
    """
    url = f"/products/{afd_id}"
    return _fetch(url)


def get_wx_afd_versions_by_wfo(wfo):
    """
    Fetch version information for a WFO's Area Forecast Discussions.

    To see an example, go to: https://api.weather.gov/products/types/AFD/locations/arx
    """
    url = f"/products/afd/versions/{wfo}"
    return _fetch(url)


def get_wx_afd_versions():
    """
    Fetch the list of all Area Forecast Discussion versions.

    To see an example, go to https://api.weather.gov/products/types/AFD
    """
    url = "/products/afd/versions"
    return _fetch(url)
