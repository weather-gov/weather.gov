from unittest import mock

from django.contrib.gis.geos import GEOSGeometry
from django.test import TestCase
from django.urls import reverse

import spatial.models as spatial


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
        self.zone_ar = spatial.WeatherZone.objects.create(
            id="https://api.weather.gov/zones/forecast/AMZ999",
            zone_code="AMZ999",
            state=None,
            shape=GEOSGeometry("POLYGON((3 7, 7 7, 7 3, 3 3, 3 7))"),
            type="marine:coastal",
            wfo="MHX",
            name="Alligator River Test",
        )
        self.zone_ar = spatial.WeatherZone.objects.create(
            id="https://api.weather.gov/zones/forecast/AKZ999",
            zone_code="AKZ999",
            state="AK",
            shape=GEOSGeometry("POLYGON((3 7, 7 7, 7 3, 3 3, 3 7))"),
            type="public",
            wfo="AFC",
            name="Lake Iliamna / Nila Vena / Nanvarpak Test",
        )

    def test_index(self):
        """Test the index view."""
        response = self.client.get(reverse("coastal_index"))
        self.assertTemplateUsed(response, "weather/coastal/index.html")

    def test_alerts(self):
        """Test the alerts page."""
        response = self.client.get(reverse("coastal_alerts", kwargs={"zone_id": "AMZ999"}))
        self.assertTemplateUsed(response, "weather/coastal/alerts.html")
        self.assertEqual(response.context["zone_id"], "AMZ999")
        self.assertEqual(response.context["alerts"], [])
        self.assertEqual(response.context["data"]["alert_levels"], [])
        self.assertEqual(response.context["zone_shape"]["type"], "Polygon")
        self.assertEqual(response.status_code, 200)

    def test_forecast(self):
        """Test the forecast page."""
        periods = [{"number": 1, "name": "Today", "detailedForecast": "North winds."}]
        self.mock_forecast.return_value = {"periods": periods, "updated": "2026-12-04T13:31:00-05:00"}
        self.mock_zone_info.return_value = {"cwa": ["LWX"], "timeZone": ["UTC"]}
        response = self.client.get(reverse("coastal_forecast", kwargs={"zone_id": "AMZ999"}))
        self.assertEqual(response.context["periods"], periods)
        self.assertContains(response, "North winds.")
        self.assertFalse(response.context["forecast_error"])
        self.assertEqual(response.context["wfo"], ["LWX"])
        self.assertFalse(response.context["zone_metadata_error"])

    def test_conditions(self):
        """Test the conditions page."""
        response = self.client.get(reverse("coastal_conditions", kwargs={"zone_id": "AMZ999"}))
        self.assertTemplateUsed(response, "weather/coastal/conditions.html")
        self.assertEqual(response.context["zone_id"], "AMZ999")
        self.assertEqual(response.status_code, 200)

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
