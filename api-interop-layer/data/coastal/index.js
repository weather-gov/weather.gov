import { logger } from "../../util/monitoring/index.js";
import connectionPool from "../connectionPool.js";
import { getFromRedis, saveToRedis } from "../../redis.js";
import { parseTTLFromHeaders } from "../../util/caching.js";
import { requestJSONWithHeaders } from "../../util/request.js";

const coastalLogger = logger.child({ subsystem: "coastal-forecast" });

// 1 hour
export const DEFAULT_COASTAL_FORECAST_CACHE_TTL = 3600;

export const getCoastalForecast = async (zoneId, bundle = null) => {
  const url = `/zones/forecast/${zoneId.toUpperCase()}/forecast`;
  try {
    if (bundle && bundle.shouldPlayback) {
      const bundledData = await bundle.getReference(url);
      return bundledData?.properties || {};
    }

    if (!bundle) {
      const cachedData = await getFromRedis(url);
      if (cachedData) return cachedData;
    }

    const [data, headers] = await requestJSONWithHeaders(connectionPool, url);

    // Example response object:
    // {
    //     "@context": {
    //         "@version": "1.1"
    //     },
    //     "type": "Feature",
    //     "geometry": {
    //         "type": "Polygon",
    //         "coordinates": []
    //     },
    //     "properties": {
    //         "zone": "https://api.weather.gov/zones/forecast/ANZ331",
    //         "updated": "2026-12-04T13:31:00-05:00",
    //         "periods": [
    //             {
    //                 "number": 1,
    //                 "name": "Today",
    //                 "detailedForecast": "N winds 5 to 10 kt. Seas 1 ft or less."
    //             }
    //         ]
    //     }
    // }

    const result = data?.properties || {};

    if (data && data.properties) {
      const ttl = parseTTLFromHeaders(
        headers,
        DEFAULT_COASTAL_FORECAST_CACHE_TTL,
      );
      await saveToRedis(url, result, ttl);

      // If the bundler is set to record, do so
      if (bundle && bundle.shouldRecord) {
        await bundle.recordBundleSource(url, "api", data);
      }
    }
    return result;
  } catch (err) {
    coastalLogger.trace(
      { err, zone_id: zoneId },
      "Could not fetch zone forecast",
    );
    if (err.cause?.statusCode === 403 || err.cause?.statusCode === 504) {
      throw err;
    }
    err.error = true;
    return err;
  }
};
