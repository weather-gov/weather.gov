"""Sizes and tolerances for the map shapes the views send to the browser."""

# Above this many bytes of inline geometry the map pulls shapes from the pbf endpoints
GEOMETRY_BINARY_THRESHOLD = 30000

# Same tolerance the interop simplifies county shapes with, so inline and pbf outlines match
SIMPLIFICATION_METERS = 200

# Unsimplified, the coastal offices run to 6MB of GeoJSON
CWA_SIMPLIFICATION_METERS = 1000
CWA_COORDINATE_PRECISION = 5
