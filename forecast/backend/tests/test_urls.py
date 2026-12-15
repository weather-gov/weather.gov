from django.test import TestCase
from django.urls import resolve, reverse

from backend.views import county, errors, index, offices, partials, point, state


class TestUrls(TestCase):
    """Test URL patterns."""

    # We don't test the Wagtail URLs because they end up being a whole group
    # of URLs and we don't want to wade into its implementation details. We
    # also don't test robots.txt because, bluntly, I wasn't sure how.
    #
    # An important note for these tests: our Django URLs are *ALL* terminated
    # with a trailing slash. Thus, when using the resolve() method and when
    # checking the URL path returned by the reverse() method, BE SURE TO INCLUDE
    # THE TRIALING SLASH. Doing otherwise could cost you some time because the
    # error message is not immediately obvious.

    def test_index(self):
        """Test index."""
        resolver = resolve("/")
        back = reverse("index")
        self.assertEqual(resolver.func, index.index)
        self.assertEqual(back, "/")

    def test_office_url(self):
        """Test WFO office."""
        resolver = resolve("/about/offices/WFO/")
        back = reverse("office", kwargs={"wfo": "HHH"})
        self.assertEqual(resolver.func, offices.offices_specific)
        self.assertEqual(resolver.kwargs, {"wfo": "WFO"})
        self.assertEqual(back, "/about/offices/HHH/")

    def test_afd_index(self):
        """Test AFD index."""
        resolver = resolve("/tools/afd/")
        back = reverse("afd_index")
        self.assertEqual(resolver.func, point.afd_index)
        self.assertEqual(back, "/tools/afd/")

    def test_afd_by_office(self):
        """Test AFD by office."""
        resolver = resolve("/tools/afd/WFO/")
        back = reverse("afd_by_office", kwargs={"wfo": "DDD"})
        self.assertEqual(resolver.func, point.afd_by_office)
        self.assertEqual(resolver.kwargs, {"wfo": "WFO"})
        self.assertEqual(back, "/tools/afd/DDD/")

    def test_afd_by_office_and_id(self):
        """Test AFD by office and ID."""
        resolver = resolve("/tools/afd/WFO/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeef/")
        back = reverse("afd_by_office_and_id", kwargs={"wfo": "TTT", "afd_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"})
        self.assertEqual(resolver.func, point.afd_by_office_and_id)
        self.assertEqual(resolver.kwargs, {"wfo": "WFO", "afd_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeef"})
        self.assertEqual(back, "/tools/afd/TTT/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/")

    def test_wx_afd_id(self):
        """Test AFD by ID fragment."""
        resolver = resolve("/wx/afd/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/")
        back = reverse("wx_afd_id", kwargs={"afd_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"})
        self.assertEqual(resolver.func, partials.wx_afd_id)
        self.assertEqual(resolver.kwargs, {"afd_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"})
        self.assertEqual(back, "/wx/afd/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/")

    def test_wx_afd_location_versions(self):
        """Test AFD location versions fragment."""
        resolver = resolve("/wx/afd/locations/ABC/")
        back = reverse("wx_afd_versions", kwargs={"wfo": "DEF"})
        self.assertEqual(resolver.func, partials.wx_afd_versions)
        self.assertEqual(resolver.kwargs, {"wfo": "ABC"})
        self.assertEqual(back, "/wx/afd/locations/DEF/")

    def test_point(self):
        """Test point forecast."""
        resolver = resolve("/forecast/point/-82.537/42.535/")
        back = reverse("point", kwargs={"lat": 40.235, "lon": 34.532})
        self.assertEqual(resolver.func, point.point_location)
        self.assertEqual(resolver.kwargs, {"lat": -82.537, "lon": 42.535})
        self.assertEqual(back, "/forecast/point/40.235/34.532/")

    def test_deprecated_point_url(self):
        """Test custom 404 page for bookmarked /point/lat/lon urls."""
        resolver = resolve("/point/-82.537/42.535/")
        back = reverse("deprecated_point", kwargs={"lat": 40.235, "lon": 34.532})
        self.assertEqual(resolver.func, errors.deprecated_path)
        self.assertEqual(resolver.kwargs, {"lat": -82.537, "lon": 42.535})
        self.assertEqual(back, "/point/40.235/34.532/")

    def test_deprecated_place(self):
        """Test deprecated place forecast."""
        resolver = resolve("/place/XX/Of_Mind/")
        back = reverse(
            "deprecated_place",
            kwargs={"state": "FF", "place": "Anywhere"},
        )
        self.assertEqual(resolver.func, errors.deprecated_path)
        self.assertEqual(resolver.kwargs, {"state": "XX", "place": "Of_Mind"})
        self.assertEqual(back, "/place/FF/Anywhere/")

    def test_health(self):
        """Test readiness endpoint (called by internal ALB)."""
        back = reverse("readiness")
        self.assertEqual(resolve("/health/").func, index.readiness)
        self.assertEqual(resolve("/health").func, index.readiness)
        self.assertEqual(back, "/health")

    def test_liveness(self):
        """Test liveness endpoint (called by NEC)."""
        back = reverse("liveness")
        self.assertEqual(resolve("/healthz/").func, index.liveness)
        self.assertEqual(resolve("/healthz").func, index.liveness)
        self.assertEqual(back, "/healthz")

    def test_robots(self):
        """Test for robots.txt."""
        # It can be sufficient to test that this resolver doesn't fail. If we
        # get a raised exception here, it's because the path doesn't exist
        # anymore.
        resolve("/robots.txt")

    def test_county_index(self):
        """Test county index."""
        resolver = resolve("/forecast/county/")
        back = reverse("county_index")
        self.assertEqual(resolver.func, county.index)
        self.assertEqual(back, "/forecast/county/")

    def test_deprecated_county_index_url(self):
        """Test custom 404 page for bookmarked /county/ urls."""
        resolver = resolve("/county/")
        back = reverse("deprecated_county_pages", kwargs={"rest": "/"})
        self.assertEqual(resolver.func, errors.deprecated_path)
        self.assertEqual(resolver.kwargs, {"rest": "/"})
        self.assertEqual(back, "/county/")

    def test_county_overview(self):
        """Test county overview page."""
        resolver = resolve("/forecast/county/12345/")
        back = reverse("county_overview", kwargs={"countyfips": "54321"})
        self.assertEqual(resolver.func, county.county_overview)
        self.assertEqual(resolver.kwargs, {"countyfips": "12345"})
        self.assertEqual(back, "/forecast/county/54321/")

    def test_county_state_overview(self):
        """Test county state overview page."""
        resolver = resolve("/forecast/county/test-county-st/")
        back = reverse("county_state_overview", kwargs={"county_slug": "county-place-tr"})
        self.assertEqual(resolver.func, county.county_overview)
        self.assertEqual(resolver.kwargs, {"county_slug": "test-county-st"})
        self.assertEqual(back, "/forecast/county/county-place-tr/")

    def test_deprecated_county_sub_urls(self):
        """Test custom 404 page for bookmarked /county/{fips} urls."""
        resolver = resolve("/county/12345/")
        # These URLs are irrelevant because we set them up with the <path:rest> pattern,
        # so they can really be anything at all
        # That also means we can't test the "countyfips" syntax here because they will be
        # whatever the user entered, (or technically, whatever they had bookmarked)
        back = reverse("deprecated_county_pages", kwargs={"rest": "/54321/"})
        self.assertEqual(resolver.func, errors.deprecated_path)
        self.assertEqual(resolver.kwargs, {"rest": "/12345/"})
        self.assertEqual(back, "/county/54321/")

    def test_state_index(self):
        """Test state index."""
        resolver = resolve("/forecast/state/")
        back = reverse("state_index")
        self.assertEqual(resolver.func, state.index)
        self.assertEqual(back, "/forecast/state/")

    def test_state_overview(self):
        """Test state overview page."""
        resolver = resolve("/forecast/state/AB/")
        back = reverse("state_overview", kwargs={"state": "ZY"})
        self.assertEqual(resolver.func, state.state_alerts)
        self.assertEqual(resolver.kwargs, {"state": "AB"})
        self.assertEqual(back, "/forecast/state/ZY/")
