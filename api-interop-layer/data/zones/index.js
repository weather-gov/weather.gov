import connectionPool from "../connectionPool.js";
import { getFromRedis, saveToRedis } from "../../redis.js";
import { getTTLFromResponse, parseTTLFromHeaders } from "../../util/caching.js";
import { logger } from "../../util/monitoring/index.js";
import { requestJSONWithHeaders } from "../../util/request.js";

const zoneLogger = logger.child({ subsystem: "zone" });

// 1 day / 24 hours
export const DEFAULT_ZONE_INFO_CACHE_TTL = 86400;

export const getZoneInfo = async (zoneId) => {
  const url = `/zones/forecast/${zoneId.toUpperCase()}`;
  try {
    // Attempt to pull from the cache
    const foundInCache = await getFromRedis(url);
    if (foundInCache) {
      return foundInCache;
    }

    const [data, headers] = await requestJSONWithHeaders(connectionPool, url);

    // Example response object:
    // {
    //     "@context": {
    //         "@version": "1.1"
    //     },
    //     "id": "https://api.weather.gov/zones/forecast/ANZ331",
    //     "type": "Feature",
    //     "geometry": {
    //         "type": "Polygon",
    //         "coordinates": []
    //     },
    //     "properties": {
    //         "@id": "https://api.weather.gov/zones/forecast/ANZ331",
    //         "@type": "wx:Zone",
    //         "id": "ANZ331",
    //         "type": "coastal",
    //         "name": "Long Island Sound East of New Haven CT/Port Jefferson NY to the Mouth of the Connecticut River",
    //         "effectiveDate": "2026-04-16T18:00:00+00:00",
    //         "expirationDate": "2200-01-01T00:00:00+00:00",
    //         "state": null,
    //         "forecastOffice": "https://api.weather.gov/offices/OKX",
    //         "gridIdentifier": "OKX",
    //         "awipsLocationIdentifier": "OKX",
    //         "cwa": [
    //             "OKX"
    //         ],
    //         "forecastOffices": [
    //             "https://api.weather.gov/offices/OKX"
    //         ],
    //         "timeZone": [
    //             "America/New_York"
    //         ],
    //         "observationStations": [],
    //         "radarStation": null
    //     }
    // }

    // Because we use 'throw', we know if we reach this line, the request succeeded.
    const result = data.properties;

    const ttl = parseTTLFromHeaders(headers, DEFAULT_ZONE_INFO_CACHE_TTL);
    await saveToRedis(url, result, ttl);
    return result;
  } catch (err) {
    zoneLogger.trace({ err, zone_id: zoneId }, "Could not fetch zone data");
    if (err.cause?.statusCode === 403 || err.cause?.statusCode === 504) {
      throw err;
    }
    err.error = true;
    return err;
  }
};
