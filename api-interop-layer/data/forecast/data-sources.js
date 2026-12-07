import daily from "./daily.js";
import gridpoint from "./gridpoint.js";
import hourly from "./hourly.js";
import { parseTTLFromHeaders } from "../../util/caching.js";
import { saveToRedis, getFromRedis } from "../../redis.js";
import { requestJSONWithHeaders } from "../../util/request.js";
import { logger } from "../../util/monitoring/index.js";
import connectionPool from "../connectionPool.js";

// One hour
export const DEFAULT_CACHE_TTL = 3600;

const forecastLogger = logger.child({ subsystem: "point-forecast" });

const fetchHourlyPromise = async (url, hours, bundle = null) => {
  if (bundle) {
    const bundleData = await bundle.getReference(url);
    return hourly(bundleData, hours);
  }

  // NOTE: hourly data is different, in that the
  // hourly() function does not return anything.
  // Instead, it operates on the in-memory Map
  // instance that is passed into this promise
  // For that reason, we instead cache the
  // request return value.
  // Maps are not JSON serializable, and there is
  // time processing that occurs anyway that we
  // would _not_ want to cache.
  const foundInCache = await getFromRedis(url);

  try {
    let dataToProcess = foundInCache;
    if (!dataToProcess) {
      const [data, headers] = await requestJSONWithHeaders(connectionPool, url);

      // Here we are caching the data response from
      // the request (unprocessed), as mentioned above
      const ttl = parseTTLFromHeaders(headers, DEFAULT_CACHE_TTL);
      await saveToRedis(url, data, ttl);

      dataToProcess = data;
    }

    // Process the cached or fetched hourly data
    // into the hours Map
    // We return the result of the hourly() call anyway,
    // which will be undefined
    return hourly(dataToProcess, hours);
  } catch (e) {
    forecastLogger.error(
      { err: e, url },
      `Error fetching hourly forecast data`,
    );

    // Throw errors with statusCode 403 or 504,
    // so they can be handled immediately in
    // route handlers
    if (e.cause?.statusCode === 403 || e.cause?.statusCode === 504) {
      throw e;
    }

    e.error = true;
    return e;
  }
};

const fetchGridpointPromise = async (url, place, hours, bundle = null) => {
  if (bundle) {
    const bundleData = await bundle.getReference(url);
    return gridpoint(bundleData, hours, place);
  }
  const foundInCache = await getFromRedis(url);
  if (foundInCache) {
    return gridpoint(foundInCache, hours, place);
  }

  try {
    const [data, headers] = await requestJSONWithHeaders(connectionPool, url);

    // Let's immediately cache the raw data.
    // We cannot cache processed gridpoint data for two
    // important reasons:
    // (1) It modifies and uses the shared Map for hours
    // (2) It modifies the quantitative percipitation data
    // in the raw data object.
    const ttl = parseTTLFromHeaders(headers, DEFAULT_CACHE_TTL);
    await saveToRedis(url, data, ttl);

    return gridpoint(data, hours, place);
  } catch (e) {
    forecastLogger.error({ err: e, url }, `Error fetching gridpoint data`);
    e.error = true;

    // Throw errors with statusCode 403 or 504,
    // so they can be handled immediately in
    // route handlers
    if (e.cause?.statusCode === 403 || e.cause?.statusCode === 504) {
      throw e;
    }

    return e;
  }
};

const fetchDailyPromise = async (url, place, bundle = null) => {
  if (bundle) {
    const bundleData = await bundle.getReference(url);
    return daily(bundleData, place);
  }

  const foundInCache = await getFromRedis(url);
  if (foundInCache) {
    return foundInCache;
  }

  try {
    const [data, headers] = await requestJSONWithHeaders(connectionPool, url);

    const dailyData = daily(data, place);

    // If processing the data did not return an error,
    // let's cache the result
    if (!dailyData.error) {
      const ttl = parseTTLFromHeaders(headers, DEFAULT_CACHE_TTL);
      await saveToRedis(url, dailyData, ttl);
    }
    return dailyData;
  } catch (e) {
    forecastLogger.error({ err: e, url }, `Error fetching daily forecast data`);
    e.error = true;

    // Throw errors with statusCode 403 or 504,
    // so they can be handled immediately in
    // route handlers
    if (e.cause?.statusCode === 403 || e.cause?.statusCode === 504) {
      throw e;
    }

    return e;
  }
};

export default {
  gridpoint: fetchGridpointPromise,
  hourly: fetchHourlyPromise,
  daily: fetchDailyPromise,
};
