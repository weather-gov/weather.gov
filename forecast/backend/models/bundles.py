from django.contrib.postgres.indexes import GistIndex
from django.db import models
from modelcluster.fields import ParentalKey
from modelcluster.models import ClusterableModel
from wagtail.admin.panels import FieldPanel, InlinePanel

from risk_data.models import AbstractRiskData, AbstractRiskErrors
from spatial.models import AbstractWeatherAlertsCache


class Bundle(ClusterableModel):
    """Represents a collection of stored/mocked source data."""

    # The name of the bundle. Should be unique in the table.
    name = models.CharField(max_length=255, unique=True)

    # A short description of what the bundle is for (testing, etc)
    description = models.TextField()

    class Meta: # noqa: D106
        db_table = "weathergov_bundles"
        app_label = "backend"

    panels = [
        FieldPanel("name"),
        FieldPanel("description"),
        InlinePanel("source", label="Sources"),
    ]

    def __str__(self):
        return f"{self.name}"


class BundleSource(ClusterableModel):
    """
    Represents a single API (or other data fetch) as used in a bundle.

    Rows in this table use the underlying API (or other source) urls as
    the identifiers. Consumers can group by the bundle name.
    """

    # The URL used to access the resource, path only
    # Ex: /gridpoints/LWX/34/34/forecast
    url = models.CharField(max_length=255, db_index=True)

    # Provides a reference to the kind of source this data is from
    # Ex: "api", "ghwo", etc.
    # This allows us to handle playing back the data in different ways
    # as we see fit.
    type = models.CharField(
        max_length=255,
        choices={
            "API": "api",
            "WPC": "wpcprob",
            "GHWO": "ghwo",
            "ALERTS": "alerts"
        },
        default="api",
    )

    # The source data for the bundle, as JSON
    data = models.JSONField()

    # Relation to a parent bundle
    bundle = ParentalKey(Bundle, related_name="source", on_delete=models.CASCADE)

    class Meta: # noqa: D106
        db_table = "weathergov_bundle_sources"
        app_label = "backend"

        constraints = [
            models.UniqueConstraint(
                fields=["url", "bundle"],
                name="unique_url_and_bundle"
            )
        ]

    panels = [
        FieldPanel("url"),
        FieldPanel("data"),
        FieldPanel("bundle"),
    ]

    def __str__(self):
        return f"({self.type}) {self.url}"


class BundleAlertSource(AbstractWeatherAlertsCache):
    """Represented bundled alert data."""

    # Adds a field linking to a parent bundle
    bundle = ParentalKey(Bundle, related_name="alerts_source", on_delete=models.CASCADE)

    class Meta:  # noqa: D106
        db_table = "weathergov_bundle_alert_sources"
        indexes = [
            GistIndex(
                models.Func("shape_simplified", template="%(expressions)s::geography"),
                name="bundle_alerts_geog_idx",
            ),
        ]

        constraints = [
            models.UniqueConstraint(
                fields=["hash", "bundle"],
                name="unique_alert_hash_and_bundle"
            )
        ]


class BundleRiskData(AbstractRiskData):
    """
    Represents bundled Risk Data.

    Note that unlike the RiskData model, this version
    retains the abstract superclass definition of the id
    field, which is an auto-increment field.
    """

    # Adds a field linking to the parent bundle
    bundle = ParentalKey(Bundle, related_name="risk_data_source", on_delete=models.CASCADE)

    # Add a field for a code that represents _either_
    # the county FIPS code (as a string) or the two-letter
    # state code
    code = models.CharField(max_length=5, null=False)

    class Meta: # noqa: D106
        db_table = "weathergov_bundle_risk_sources"
        constraints = [
            models.UniqueConstraint(
                fields=["code", "bundle"],
                name="unique_risk_data_bundle"
            )
        ]

class BundleRiskErrors(AbstractRiskErrors):
    """
    Represents bundled Risk Error information.

    Note that unlike the RiskErrors model, this version
    retains the abstract superclass definition of the id
    field, which is an auto-increment field.
    """

    # Adds a field linking to the parent Bundle
    bundle = ParentalKey(Bundle, related_name="risk_errors_source", on_delete=models.CASCADE)

    # Add a field for the WFO.
    # Note that on the plain RiskData model, the id field,
    # which is the primary key, already corresponds to the WFO.
    # But here we use an auto-increment field as the pk, so we
    # need to explicitly add a WFO field
    wfo = models.CharField(max_length=3, null=False)

    class Meta: # noqa: D106
        db_table = "weathergov_bundle_risk_error_sources"
        constraints = [
            models.UniqueConstraint(
                fields=["wfo", "bundle"],
                name="unique_risk_error_bundle"
            )
        ]
