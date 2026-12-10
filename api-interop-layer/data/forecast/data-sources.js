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
  if (bundle && bundle.shouldPlayback) {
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

    // If there is a bundle, and it's set to record, then
    // we record the data
    if (bundle && bundle.shouldRecord) {
      await bundle.recordBundleSource(url, "api", dataToProcess);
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
  if (bundle && bundle.shouldPlayback) {
    const bundleData = await bundle.getReference(url);
    return gridpoint(bundleData, hours, place);
  }
  const foundInCache = await getFromRedis(url);

  try {
    let dataToProcess = foundInCache;
    if (!dataToProcess) {
      // return gridpoint(foundInCache, hours, place);
      const [data, headers] = await requestJSONWithHeaders(connectionPool, url);

      // Let's immediately cache the raw data.
      // We cannot cache processed gridpoint data for two
      // important reasons:
      // (1) It modifies and uses the shared Map for hours
      // (2) It modifies the quantitative percipitation data
      // in the raw data object.
      const ttl = parseTTLFromHeaders(headers, DEFAULT_CACHE_TTL);
      await saveToRedis(url, data, ttl);

      dataToProcess = data;
    }

    // If the bundle is set to record, then record the source
    if (bundle && bundle.shouldRecord) {
      await bundle.recordBundleSource(url, "api", dataToProcess);
    }

    return gridpoint(dataToProcess, hours, place);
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
  if (bundle && bundle.shouldPlayback) {
    const bundleData = await bundle.getReference(url);
    return daily(bundleData, place);
  }

  const foundInCache = await getFromRedis(url);

  // We need to re-fetch the data in cases where _either_:
  // 1. The cache misses
  // 2. A bundle that is asking to record has been passed in
  const shouldFetchData = !foundInCache || (bundle && bundle.shouldRecord);

  try {
    if (shouldFetchData) {
      const [dataToProcess, headers] = await requestJSONWithHeaders(
        connectionPool,
        url,
      );

      // Unlike hourly and gridpoint, we end up caching the
      // _processed_ version of the retrieved data
      let dataToReturn = daily(dataToProcess, place);

      // If processing the data did not return an error,
      // we cache the result
      if (!dataToReturn.error) {
        const ttl = parseTTLFromHeaders(headers, DEFAULT_CACHE_TTL);
        await saveToRedis(url, dataToReturn, ttl);
      }

      // If the bundle asked for recording, let's record as
      // a source.
      // Note that we record the raw data response (unprocessed)
      // for the bundle.
      if (bundle && bundle.shouldRecord) {
        await bundle.recordBundleSource(url, "api", dataToProcess);
      }

      return dataToReturn;
    }

    return foundInCache;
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
