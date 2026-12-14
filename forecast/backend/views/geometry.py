"""Sizes and tolerances for the map shapes the views send to the browser."""

from django.db.models import Func, TextField

# Above this many bytes of inline geometry the map pulls shapes from the pbf endpoints
GEOMETRY_BINARY_THRESHOLD = 30000

# Same tolerance the interop simplifies county shapes with, so inline and pbf outlines match
SIMPLIFICATION_METERS = 200

# Unsimplified, the coastal offices run to 6MB of GeoJSON
CWA_SIMPLIFICATION_METERS = 1000
CWA_COORDINATE_PRECISION = 5


def simplified_geojson(tolerance, precision=9, preserve_topology=True):
    """Annotation for a shape simplified in meters and serialized by PostGIS."""
    simplify = "ST_SimplifyPreserveTopology" if preserve_topology else "ST_Simplify"
    return Func(
        "shape",
        function="ST_AsGeoJSON",
        template=(
            f"%(function)s(ST_Transform({simplify}("
            f"ST_Transform(%(expressions)s, 3857), {tolerance}), 4326), "
            f"{precision})"
        ),
        output_field=TextField(),
    )
