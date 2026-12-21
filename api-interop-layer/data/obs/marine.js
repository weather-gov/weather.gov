import { requestJSONWithHeaders } from "../../util/request.js";
import { getFromRedis, saveToRedis } from "../../redis.js";
import connectionPool from "../connectionPool.js";
import { logger } from "../../util/monitoring/index.js";
const observationsLogger = logger.child({ subsystem: "observations" });

// 1 day / 24 hours
export const DEFAULT_STATIONS_CACHE_TTL = 86400;
// 2 min
export const DEFAULT_OBSERVATIONS_CACHE_TTL = 120;

export const fetchMarineStations = async (zoneId, bundle = null) => {
  const stationsUrl = `/zones/forecast/${zoneId}/stations/marine`;

  if (bundle && bundle.shouldPlayback) {
    const data = await bundle.getReference(stationsUrl);

    if (!Array.isArray(data.features) || data.features.length === 0) {
      return { error: true, reason: "no marine stations found" };
    }

    return data.features;
  }

  // Attempt to fetch any existing data from the cache
  const foundInCache = await getFromRedis(stationsUrl);
  const shouldFetchData = !foundInCache || (bundle && bundle.shouldRecord);

  // Otherwise, we fetch from the API
  try {
    if (shouldFetchData) {
      const [data, headers] = await requestJSONWithHeaders(
        connectionPool,
        stationsUrl,
      );

      // Example response object:
      // {
      //     "@context": [
      //         "https://geojson.org/geojson-ld/geojson-context.jsonld",
      //         {}
      //     ],
      //     "type": "FeatureCollection",
      //     "features": [
      //         {
      //             "id": "https://api.weather.gov/stations/BFTN7",
      //             "type": "Feature",
      //             "geometry": {
      //                 "type": "Point",
      //                 "coordinates": [
      //                     -76.67,
      //                     34.72
      //                 ]
      //             },
      //             "properties": {
      //                 "@id": "https://api.weather.gov/stations/BFTN7",
      //                 "@type": "wx:ObservationStation",
      //                 "elevation": {
      //                     "unitCode": "wmoUnit:m",
      //                     "value": 0.9144
      //                 },
      //                 "stationIdentifier": "BFTN7",
      //                 "name": "Beaufort",
      //                 "timeZone": "America/New_York",
      //                 "dataProviders": [
      //                     "MARITIME",
      //                     "NOS-NWLON",
      //                     "NOS-NWLON:NWLON"
      //                 ],
      //                 "provider": "MARITIME",
      //                 "subProvider": "",
      //                 "forecast": "https://api.weather.gov/zones/forecast/AMZ158"
      //             }
      //         }
      //     ],
      //     "observationStations": [
      //         "https://api.weather.gov/stations/BFTN7"
      //     ],
      //     "pagination": {
      //         "next": "https://api.weather.gov/stations?limit=500&cursor=eyJzIjo1MDB9"
      //     }
      // }

      const features = Array.isArray(data.features) ? data.features : [];

      // Attempt to cache the resulting data
      await saveToRedis(stationsUrl, data, DEFAULT_STATIONS_CACHE_TTL);

      // If there is a bundle that is set to record, then
      // record the bundle source
      // Note that we record the full result data and not the
      // sliced version
      if (bundle && bundle.shouldRecord) {
        await bundle.recordBundleSource(stationsUrl, "api", data);
      }
      return features;
    }
    return Array.isArray(foundInCache?.features) ? foundInCache.features : [];
  } catch (err) {
    observationsLogger.error(
      { err, zone_id: zoneId },
      "Error fetching marine stations from API",
    );

    // Throw errors with statusCode 403 or 504, so they can be handled
    // immediately in route handlers
    if (err.cause?.statusCode === 403 || err.cause?.statusCode === 504) {
      throw err;
    }
    err.error = true;
    return err;
  }
};

const urlFromStation = (station, latest = true) => {
  if (latest) {
    return `/stations/${station.properties.stationIdentifier}/observations/latest`;
  }
  return `/stations/${station.properties.stationIdentifier}/observations`;
};

// TODO: Get actual observations
