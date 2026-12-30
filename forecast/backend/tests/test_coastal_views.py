from unittest import mock

from django.contrib.gis.geos import GEOSGeometry
from django.db import DatabaseError
from django.test import TestCase
from django.urls import reverse
from freezegun import freeze_time

import spatial.models as spatial
from backend.models import WFO, Region
from backend.views.coastal import CONDITION_KEY_MAPPING, _get_coastal_alerts


class TestCoastalViews(TestCase):
    """Tests our Django marine coastal views."""

    def setUp(self):
        """Test setup."""
        zone_info_patcher = mock.patch("backend.views.coastal.interop.get_zone_info", return_value={})
        forecast_patcher = mock.patch("backend.views.coastal.interop.get_coastal_forecast", return_value={})
        self.mock_zone_info = zone_info_patcher.start()
        self.mock_forecast = forecast_patcher.start()
        self.addCleanup(zone_info_patcher.stop)
        self.addCleanup(forecast_patcher.stop)
        region = Region.objects.create(name="Test Region")
        self.wfo = WFO.objects.create(
            name="Yondertown",
            code="YND",
            region=region,
        )
        self.zone_ar = spatial.WeatherZone.objects.create(
            id="https://api.weather.gov/zones/forecast/AMZ999",
            zone_code="AMZ999",
            state=None,
            shape=GEOSGeometry("POLYGON((3 7, 7 7, 7 3, 3 3, 3 7))"),
            type="marine:coastal",
            wfo="YND",
            name="Alligator River Test",
        )
        self.zone_ar = spatial.WeatherZone.objects.create(
            id="https://api.weather.gov/zones/forecast/AKZ999",
            zone_code="AKZ999",
            state="AK",
            shape=GEOSGeometry("POLYGON((3 7, 7 7, 7 3, 3 3, 3 7))"),
            type="public",
            wfo="YND",
            name="Lake Iliamna / Nila Vena / Nanvarpak Test",
        )

    def test_index(self):
        """Test the index view."""
        response = self.client.get(reverse("coastal_index"))
        self.assertTemplateUsed(response, "weather/coastal/index.html")

    @mock.patch("backend.views.coastal._get_coastal_alerts")
    def test_overview_redirects_to_alerts_when_alerts_exist(self, mock_get_alerts):
        """Redirect to the alerts tab when the coastal zone has alerts."""
        mock_get_alerts.return_value = {"items": [{"event": "Gale Warning"}], "highestLevel": "warning"}

        response = self.client.get(reverse("coastal_overview", kwargs={"zone_id": "AMZ999"}))

        self.assertRedirects(
            response,
            reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"}),
            fetch_redirect_response=False,
        )
        mock_get_alerts.assert_called_once_with("AMZ999", {})

    @mock.patch("backend.views.coastal._get_coastal_alerts")
    def test_overview_redirects_to_forecast_when_no_alerts(self, mock_get_alerts):
        """Redirect to the forecast tab when the coastal zone has no alerts."""
        mock_get_alerts.return_value = {"items": [], "highestLevel": None}

        response = self.client.get(reverse("coastal_overview", kwargs={"zone_id": "AMZ999"}))

        self.assertRedirects(
            response,
            reverse("coastal_forecast", kwargs={"zone_id": "AMZ999"}),
            fetch_redirect_response=False,
        )
        mock_get_alerts.assert_called_once_with("AMZ999", {})

    def test_alerts(self):
        """Test the alerts page."""
        response = self.client.get(reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"}))
        self.assertTemplateUsed(response, "weather/coastal/alerts.html")
        self.assertEqual(response.context["zone_id"], "AMZ999")
        self.assertEqual(response.context["alerts"], [])
        self.assertEqual(response.context["data"]["alert_levels"], [])
        self.assertEqual(response.context["zone_shape"]["type"], "Polygon")
        self.assertEqual(response.status_code, 200)

    def test_surf_forecast_link_for_mapped_and_unmapped_offices(self):
        """Only mapped office codes produce a surf forecast link."""
        WFO.objects.filter(code__in=["MHX", "GYX", "GUM", "AFC"]).delete()
        zone = spatial.WeatherZone.objects.get(id__endswith="AMZ999")
        cases = (
            ("mhx", "site=MHX&issuedby=MHX"),
            ("GYX", "site=CAR&issuedby=GYX"),
            ("GUM", "site=GUM&issuedby=MY"),
            ("PQE", "site=GUM&issuedby=MY"),
            ("AFC", None),
            (None, None),
            ("", None),
        )
        for office_code, query in cases:
            with self.subTest(office_code=office_code):
                zone.wfo = office_code
                zone.save(update_fields=["wfo"])
                response = self.client.get(reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"}))
                self.assertEqual(response.status_code, 200)
                if query:
                    url = f"https://forecast.weather.gov/product.php?{query}&product=SRF"
                    self.assertEqual(response.context["surf_forecast_url"], url)
                    self.assertContains(response, f'href="{url.replace("&", "&amp;")}"')
                    self.assertContains(response, ">Surf Forecast</a>")
                else:
                    self.assertIsNone(response.context["surf_forecast_url"])
                    self.assertNotContains(response, ">Surf Forecast</a>")
                self.assertIsNone(response.context["wfo"])

    def test_area_resources_use_wfo_object(self):
        """Render office links from the WFO record, not the zone's string code."""
        response = self.client.get(reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"}))
        self.assertEqual(response.context["wfo"], self.wfo)
        self.assertContains(response, reverse("office", kwargs={"wfo": "YND"}))
        self.assertContains(response, reverse("afd_by_office", kwargs={"wfo": "YND"}))
        self.assertContains(response, self.wfo.name)

    @freeze_time("2024-09-01T13:00:00Z")
    @mock.patch("backend.views.coastal.interop.get_zone_info")
    def test_alert_timing(self, mock_zone_info):
        """Render current, future, ended, and open-ended alerts in one local-time list."""
        mock_zone_info.return_value = {"timeZone": ["America/Chicago"]}
        cases = [
            ("2024-09-01T11:00:00Z", "2024-09-01T15:00:00Z", "until 10:00 AM today"),
            ("2024-09-02T14:00:00Z", "2024-09-03T15:00:00Z", "tomorrow morning"),
            ("2024-08-31T11:00:00Z", None, "is in effect"),
            ("2024-09-01T10:00:00Z", "2024-09-01T12:00:00Z", "has concluded"),
            ("2024-09-01T13:00:00Z", "2024-09-02T15:00:00Z", "until Monday 09/02 10:00 AM"),
        ]
        expected_durations = {}
        for index, (onset, ends, duration) in enumerate(cases):
            cached_alert = spatial.WeatherAlertsCache.objects.create(
                hash=f"coastal-test-{index}",
                alertjson={
                    "event": "Gale Warning",
                    "onset": onset,
                    "effective": "2024-08-30T00:00:00Z",
                    "finish": None,
                    "ends": ends,
                    "metadata": {"level": {"text": "warning"}},
                    "description": [],
                },
                counties=[],
                states=[],
                zones=["AMZ999"],
            )
            expected_durations[cached_alert.pk] = duration

        response = self.client.get(reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"}))

        self.assertEqual(response.status_code, 200)
        alerts = response.context["alerts"]
        self.assertEqual(len(alerts), len(cases))
        self.assertEqual([alert["onset"] for alert in alerts], sorted(case[0] for case in cases))
        self.assertNotIn("alert_days_timeline", response.context)
        for alert in alerts:
            alert_id = int(alert["unique_id"].removeprefix("coastal_"))
            with self.subTest(alert=alert_id):
                self.assertEqual(alert["duration"], expected_durations[alert_id])
                self.assertEqual(str(alert["timing"]["start"].tzinfo), "America/Chicago")
                self.assertContains(response, f'id="alert_coastal_{alert_id}"', count=1)
                self.assertContains(response, f'href="#alert_coastal_{alert_id}"', count=1)
                cached_alert = spatial.WeatherAlertsCache.objects.get(pk=alert_id)
                self.assertNotIn("timing", cached_alert.alertjson)
        self.assertContains(response, "Sunday 09/01 6:00 AM CDT")
        self.assertContains(response, "Sunday 09/01 10:00 AM CDT")
        self.assertNotContains(response, "2024-09-01T11:00:00Z")
        forecast = self.client.get(reverse("coastal_forecast", kwargs={"zone_id": "AMZ999"}))
        for alert_id in expected_durations:
            self.assertContains(
                forecast,
                f'href="{reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"})}#alert_coastal_{alert_id}"',
                count=1,
            )

    @freeze_time("2024-09-01T13:00:00Z")
    @mock.patch("backend.views.coastal.interop.get_zone_info", return_value={})
    def test_alert_timing_without_zone_timezone(self, mock_zone_info):
        """Fall back to UTC when zone metadata does not include a timezone."""
        spatial.WeatherAlertsCache.objects.create(
            hash="coastal-utc",
            alertjson={
                "event": "Gale Warning",
                "onset": "2024-09-01T11:00:00Z",
                "finish": "2024-09-01T15:00:00Z",
                "metadata": {"level": {"text": "warning"}},
            },
            counties=[],
            states=[],
            zones=["AMZ999"],
        )

        response = self.client.get(reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"}))

        self.assertEqual(str(response.context["alerts"][0]["timing"]["start"].tzinfo), "UTC")
        self.assertContains(response, "Sunday 09/01 11:00 AM UTC")
        self.assertEqual(response.context["alerts"][0]["duration"], "until 3:00 PM today")
        mock_zone_info.assert_called_once_with("AMZ999")

    def test_forecast(self):
        """Test the forecast page."""
        periods = [{"number": 1, "name": "Today", "detailedForecast": "North winds."}]
        self.mock_forecast.return_value = {"periods": periods, "updated": "2026-12-04T13:31:00-05:00"}
        self.mock_zone_info.return_value = {"cwa": ["LWX"], "timeZone": ["UTC"]}
        response = self.client.get(reverse("coastal_forecast", kwargs={"zone_id": "AMZ999"}))
        self.assertEqual(response.context["periods"], periods)
        self.assertContains(response, "North winds.")
        self.assertFalse(response.context["forecast_error"])
        self.assertEqual(response.context["wfo"], self.wfo)
        self.assertFalse(response.context["zone_metadata_error"])

    def test_conditions(self):
        """Test the conditions page."""
        response = self.client.get(reverse("coastal_conditions", kwargs={"zone_id": "AMZ999"}))
        self.assertTemplateUsed(response, "weather/coastal/conditions.html")
        self.assertEqual(response.context["zone_id"], "AMZ999")
        self.assertEqual(response.context["wfo"], self.wfo)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context["selected_condition"], CONDITION_KEY_MAPPING[0])
        self.assertContains(response, 'name="condition" value="temperature"')
        self.assertContains(response, 'value="Air temperature (°F)"')
        self.assertIsNone(response.context["selected_source"])
        for source in response.context["sources"]:
            self.assertRegex(response.content.decode(),
            rf'data-value="{source["station_id"]}"\s+aria-selected="false"')

    @freeze_time("2024-09-01T13:00:00Z")
    def test_alerts_and_forecast_use_sorted_local_zone_alerts(self):
        """Alerts and forecast receive sorted alerts scoped to the zone and localized in time."""
        self.mock_zone_info.return_value = {"timeZone": ["America/Chicago"]}
        for index, (zone_id, onset) in enumerate(
            [
                ("AMZ999", "2024-09-01T12:00:00Z"),
                ("AMZ999", "2024-09-01T11:00:00Z"),
                ("AMZ998", "2024-09-01T10:00:00Z"),
            ]
        ):
            spatial.WeatherAlertsCache.objects.create(
                hash=f"coastal-shared-{index}",
                alertjson={
                    "event": "Gale Warning",
                    "onset": onset,
                    "finish": None,
                    "ends": "2024-09-01T15:00:00Z",
                    "metadata": {"level": {"text": "warning"}},
                    "description": [],
                },
                counties=[],
                states=[],
                zones=[zone_id],
            )

        for view_name in ("coastal_alerts", "coastal_forecast", "coastal_conditions"):
            with self.subTest(view=view_name):
                self.mock_zone_info.reset_mock()
                response = self.client.get(reverse(view_name, kwargs={"zone_id": "AMZ999"}))
                self.assertEqual(response.status_code, 200)
                self.mock_zone_info.assert_called_once_with("AMZ999")
                self.assertFalse(response.context["alerts_error"])
                alerts = response.context["alerts"]
                self.assertEqual(
                    [a["onset"] for a in alerts],
                    ["2024-09-01T11:00:00Z", "2024-09-01T12:00:00Z"],
                )
                for alert in alerts:
                    self.assertEqual(alert["finish"], "2024-09-01T15:00:00Z")
                    self.assertEqual(str(alert["timing"]["start"].tzinfo), "America/Chicago")
                    self.assertEqual(alert["duration"], "until 10:00 AM today")
                    alert_id = int(alert["unique_id"].removeprefix("coastal_"))
                    cached_alert = spatial.WeatherAlertsCache.objects.get(pk=alert_id)
                    self.assertNotIn("timing", cached_alert.alertjson)
                    self.assertIsNone(cached_alert.alertjson["finish"])

    @freeze_time("2024-09-01T13:00:00Z")
    def test_invalid_timezone_falls_back_to_utc(self):
        """Use UTC for alerts and forecast when the zone timezone is invalid."""
        self.mock_zone_info.return_value = {"timeZone": ["invalid/timezone"]}
        spatial.WeatherAlertsCache.objects.create(
            hash="coastal-invalid-timezone",
            alertjson={
                "event": "Gale Warning",
                "onset": "2024-09-01T11:00:00Z",
                "finish": "2024-09-01T15:00:00Z",
                "metadata": {"level": {"text": "warning"}},
                "description": [],
            },
            counties=[],
            states=[],
            zones=["AMZ999"],
        )
        for view_name in ("coastal_alerts", "coastal_forecast"):
            with self.subTest(view=view_name):
                response = self.client.get(reverse(view_name, kwargs={"zone_id": "AMZ999"}))
                self.assertEqual(str(response.context["alerts"][0]["timing"]["start"].tzinfo), "UTC")

    def test_forecast_and_zone_errors_are_independent(self):
        """Forecast and zone errors do not hide each other's successful data."""
        periods = [{"number": 1, "name": "Today", "detailedForecast": "North winds."}]
        cases = [
            ({"error": "forecast unavailable"}, {}, True, False, []),
            ({"periods": periods}, {"error": "zone unavailable"}, False, True, periods),
        ]
        for forecast, zone_info, forecast_error, zone_error, expected_periods in cases:
            with self.subTest(forecast_error=forecast_error, zone_error=zone_error):
                self.mock_forecast.return_value = forecast
                self.mock_zone_info.return_value = zone_info
                response = self.client.get(reverse("coastal_forecast", kwargs={"zone_id": "AMZ999"}))
                self.assertEqual(response.context["periods"], expected_periods)
                self.assertEqual(response.context["forecast_error"], forecast_error)
                self.assertEqual(response.context["zone_metadata_error"], zone_error)
                self.assertEqual(response.context["alerts"], [])

    def test_forecast_handles_null_periods_and_timezone(self):
        """Null optional fields fall back to empty periods and UTC without an alert error."""
        self.mock_forecast.return_value = {"periods": None}
        self.mock_zone_info.return_value = {"timeZone": None}
        response = self.client.get(reverse("coastal_forecast", kwargs={"zone_id": "AMZ999"}))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context["periods"], [])
        self.assertFalse(response.context["alerts_error"])

    def test_alerts_non_marine(self):
        """Test the alerts page 404 for non marine zone."""
        response = self.client.get(reverse("coastal_alerts", kwargs={"zone_id": "AKZ999"}))
        self.assertEqual(response.status_code, 404)

    def test_coastal_alert_result_shape_and_highest_level(self):
        """Return alert dictionaries and the highest severity in the shared result."""
        self.assertEqual(_get_coastal_alerts("AMZ999", {}), {"items": [], "highestLevel": None})
        for index, level in enumerate(("other", "warning", "watch")):
            spatial.WeatherAlertsCache.objects.create(
                hash=f"coastal-level-{index}",
                alertjson={
                    "event": "Gale Warning",
                    "onset": "2024-09-01T11:00:00Z",
                    "metadata": {"level": {"text": level}},
                },
                counties=[],
                states=[],
                zones=["AMZ999"],
            )
        result = _get_coastal_alerts("amz999", {})
        self.assertEqual(len(result["items"]), 3)
        self.assertEqual(result["highestLevel"], "warning")
        self.assertNotIn("metadata", result)
        self.assertTrue(all(isinstance(alert, dict) for alert in result["items"]))

    def test_alert_processing_failure_is_reported(self):
        """Report malformed alert processing failures on alerts and forecast."""
        spatial.WeatherAlertsCache.objects.create(
            hash="coastal-invalid-onset",
            alertjson={"event": "Gale Warning", "onset": "invalid", "metadata": {"level": {"text": "warning"}}},
            counties=[],
            states=[],
            zones=["AMZ999"],
        )
        with self.assertLogs("backend.views.coastal", level="ERROR"):
            self.assertEqual(
                _get_coastal_alerts("AMZ999", {}),
                {"items": [], "highestLevel": None, "metadata": {"error": True}},
            )
        for view_name in ("coastal_alerts", "coastal_forecast"):
            with self.subTest(view=view_name), self.assertLogs("backend.views.coastal", level="ERROR"):
                response = self.client.get(reverse(view_name, kwargs={"zone_id": "AMZ999"}))
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.context["alerts_error"])
                self.assertEqual(response.context["alerts"], [])

    @mock.patch("backend.views.coastal.WeatherAlertsCache.objects.filter")
    def test_alert_cache_failure_is_reported(self, mock_filter):
        """Report query failures on alerts and forecast."""
        mock_filter.return_value.only.return_value.__iter__.side_effect = DatabaseError("cache unavailable")
        for view_name in ("coastal_alerts", "coastal_forecast"):
            with self.subTest(view=view_name):
                with self.assertLogs("backend.views.coastal", level="ERROR"):
                    response = self.client.get(reverse(view_name, kwargs={"zone_id": "AMZ999"}))
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.context["alerts_error"])
                self.assertEqual(response.context["alerts"], [])
                if view_name == "coastal_alerts":
                    self.assertContains(response, "Alerts Data Not Available")
                    self.assertNotContains(response, "No active alerts for Alligator River Test")
        self.assertEqual(mock_filter.call_count, 2)
