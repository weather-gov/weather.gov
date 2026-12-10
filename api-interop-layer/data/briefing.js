import { logger } from "../util/monitoring/index.js";
import { parseTTLFromHeaders } from "../util/caching.js";
import { requestJSONWithHeaders } from "../util/request.js";
import { getFromRedis, saveToRedis } from "../redis.js";
import connectionPool from "./connectionPool.js";

const briefingsLogger = logger.child({ subsystem: "briefings" });
// 1 hr
const DEFAULT_BRIEFING_CACHE_TTL = 3600;

const unwrapBriefing = (briefingResult) => {
  return briefingResult && briefingResult.briefing
    ? { briefing: briefingResult.briefing }
    : { briefing: null };
};

export const getBriefing = async (wfo, bundle = null) => {
  const url = `/offices/${wfo}/briefing`;

  if (bundle && bundle.shouldPlayback) {
    const bundleData = await bundle.getReference(url);
    return unwrapBriefing(bundleData);
  }

  try {
    // Attempt to pull from the cache
    const foundInCache = await getFromRedis(url);

    const shouldFetchData = !foundInCache || (bundle && bundle.shouldRecord);

    if (shouldFetchData) {
      const [result, headers] = await requestJSONWithHeaders(
        connectionPool,
        url,
      );

      // Example return object:
      // {
      //   "@context": {
      //       "@version": "1.1"
      //   },
      //   "briefing": {
      //       "id": "7ccab810-706b-401c-8757-71f656e56270",
      //       "startTime": "2026-01-01T12:00:00+00:00",
      //       "endTime": "2027-01-01T12:00:00+00:00",
      //       "updateTime": "2026-01-10T12:00:00+00:00",
      //       "title": "A short tab title",
      //       "description": "A longer description of the briefing packet contents.",
      //       "priority": false,
      //       "officeId": "MPX",
      //       "download": "http://localhost:8000/offices/MPX/briefing/download/7ccab810-706b-401c-8757-71f656e56270"
      //   }
      // }

      // Because we use 'throw', we know if we reach this line, the request succeeded.
      const briefing = unwrapBriefing(result);

      const ttl = parseTTLFromHeaders(headers, DEFAULT_BRIEFING_CACHE_TTL);
      await saveToRedis(url, briefing, ttl);

      // If there is a bundle set to record, record the bundle
      // source.
      // Note that we record the _unwrapped_ version
      // of the data.
      if (bundle && bundle.shouldRecord) {
        await bundle.recordBundleSource(url, "api", result);
      }

      return briefing;
    }

    return foundInCache;
  } catch (e) {
    // Handle the specific 404 case as a non-error state
    if (e.cause?.statusCode === 404 || e.statusCode === 404) {
      briefingsLogger.trace({ wfo }, "No briefing found (404)");
      return { briefing: null };
    }

    // Log actual failures (500s, Network errors, etc.)
    briefingsLogger.error({ err: e, wfo }, "Error getting briefing packet");

    // And the route needs to report a status error as well.
    let apiStatus = e.cause?.statusCode || 502;

    // special case: if we get a 403 then the API is under load. report a 429 in that case.
    if (apiStatus == 403) {
      apiStatus = 429;
    }

    return { error: true, status: apiStatus, reason: e.message };
  }
};

/**
 * Given a list of WFO codes, asynchronously fetch
 * the briefing for each WFO.
 * For briefings with a null briefing value or
 * that have an error property, add the officeId
 * property and return.
 * @param {string[]} wfos - An array of WFO codes
 * @returns {object} briefing data
 */
export const getBriefingsForWFOs = async (wfos, bundle = null) => {
  return Promise.all(
    wfos.map((wfo) => {
      return getBriefing(wfo, bundle).then((briefing) => {
        briefing.officeId = wfo.toUpperCase();
        return briefing;
      });
    }),
  );
};

export default getBriefing;
