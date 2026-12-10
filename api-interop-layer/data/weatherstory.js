import { parseTTLFromHeaders } from "../util/caching.js";
import { logger } from "../util/monitoring/index.js";
import connectionPool from "./connectionPool.js";
import { requestJSONWithHeaders } from "../util/request.js";
import { getFromRedis, saveToRedis } from "../redis.js";

const weatherStoriesLogger = logger.child({ subsystem: "weatherstories" });
// 1 hr
const DEFAULT_STORIES_CACHE_TTL = 3600;

export default async (wfo, bundle = null) => {
  try {
    // Try to pull from the cache first
    const url = `/offices/${wfo}/weatherstories`;

    if (bundle && bundle.shouldPlayback) {
      const bundleData = await bundle.getReference(url);
      return bundleData?.stories || [];
    }

    const foundInCache = await getFromRedis(url);
    const shouldFetchData = !foundInCache || (bundle && bundle.shouldRecord);

    if (shouldFetchData) {
      // Request, throws error, if error
      const [result, headers] = await requestJSONWithHeaders(
        connectionPool,
        url,
      );

      // Example return object:
      // {
      //   "@context": {
      //       "@version": "1.1"
      //   },
      //   "stories": [
      //       {
      //           "id": "7ccab810-706b-401c-8757-71f656e56270",
      //           "officeId": "MPX",
      //           "startTime": "2026-01-01T12:00:00+00:00",
      //           "endTime": "2027-01-01T12:00:00+00:00",
      //           "updateTime": "2026-01-10T12:00:00+00:00",
      //           "title": "Testing the test",
      //           "description": "This is a triumph. I'm making a note here: huge success",
      //           "altText": "Alternative to text? Pictures!",
      //           "priority": false,
      //           "order": 1,
      //           "download": "http://localhost:8000/offices/MPX/weatherstories/7ccab810-706b-401c-8757-71f656e56270/image"
      //       },
      //     ...
      //   ]
      // }
      const stories = result?.stories;
      if (stories) {
        // Attempt to cache the value
        const ttl = parseTTLFromHeaders(headers, DEFAULT_STORIES_CACHE_TTL);
        await saveToRedis(url, stories, ttl);

        // If there is a bundle that is set to record,
        // then record the bundle source.
        // Note that we record the unwrapped version of the
        // stories result
        if (bundle && bundle.shouldRecord) {
          await bundle.recordBundleSource(url, "api", result);
        }
        return stories;
      }
      weatherStoriesLogger.error(
        { err: true, wfo },
        "Error getting weather stories: invalid structure",
      );
      return { error: true, message: "Invalid weather story structure" };
    }

    return foundInCache;
  } catch (e) {
    // We interpret 404s as "no stories" per the ticket/temporary measure
    if (e.cause?.statusCode === 404 || e.statusCode === 404) {
      return [];
    }

    weatherStoriesLogger.error(
      { err: e, wfo },
      "Error getting weather stories",
    );
  }

  return { error: true };
};
