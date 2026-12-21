import { parseTTLFromHeaders } from "../../util/caching.js";
import { convertProperties } from "../../util/convert.js";
import { requestJSONWithHeaders } from "../../util/request.js";
import { getFromRedis, saveToRedis } from "../../redis.js";
import connectionPool from "../connectionPool.js";
import { parseAPIIcon } from "../../util/icon.js";
import { logger } from "../../util/monitoring/index.js";
import isObservationValid from "./valid.js";
import {
  PACIFIC_STATION_OBSERVATIONS,
  PACIFIC_STATION_WFOS,
  fetchNearestStations,
  newestValidObservation,
} from "./pacificStations.js";
import {
  updateStoreUrl,
  API_TIMINGS_METADATA,
} from "../../util/performance.js";

const observationsLogger = logger.child({ subsystem: "observations" });

// 1 day / 24 hours
export const DEFAULT_STATIONS_CACHE_TTL = 86400;
// 2 min
export const DEFAULT_OBSERVATIONS_CACHE_TTL = 120;

const fetchStations = async (wfo, x, y, bundle = null) => {
  const stationsUrl = `/gridpoints/${wfo}/${x},${y}/stations?limit=3`;

  if (bundle && bundle.shouldPlayback) {
    const data = await bundle.getReference(stationsUrl);
    if (data.error) {
      return data;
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

      if (!Array.isArray(data.features) || data.features.length === 0) {
        return { error: true, reason: "no stations found" };
      }

      // Attempt to cache the resulting data
      await saveToRedis(stationsUrl, data, DEFAULT_STATIONS_CACHE_TTL);

      // If there is a bundle that is set to record, then
      // record the bundle source
      // Note that we record the full result data and not the
      // sliced version
      if (bundle && bundle.shouldRecord) {
        await bundle.recordBundleSource(stationsUrl, "api", data);
      }
      return data.features;
    }
    return foundInCache.features;
  } catch (e) {
    observationsLogger.error(
      { err: e, wfo, x, y },
      "Error fetching stations from API",
    );

    // Throw errors with statusCode 403 or 504, so they can be handled
    // immediately in route handlers
    if (e.cause?.statusCode === 403 || e.cause?.statusCode === 504) {
      throw e;
    }

    return { error: true, reason: "api error" };
  }
};

const urlFromStation = (station, { limit = 1 } = {}) => {
  return `/stations/${station.properties.stationIdentifier}/observations?limit=${limit}`;
};

const fetchObservation = async (station, bundle = null, options = {}) => {
  const url = urlFromStation(station, options);

  if (!bundle) {
    const foundInCache = await getFromRedis(url);
    if (foundInCache) {
      return foundInCache;
    }
  }

  try {
    let data, headers;
    if (bundle && bundle.shouldPlayback) {
      data = await bundle.getReference(url);
    } else {
      [data, headers] = await requestJSONWithHeaders(connectionPool, url);
    }

    // Record a bundle source, if there is a bundle set
    // for recording
    if (bundle && bundle.shouldRecord) {
      await bundle.recordBundleSource(url, "api", data);
    }

    if (!Array.isArray(data.features) || data.features.length === 0) {
      observationsLogger.warn(
        { station: station.properties.stationIdentifier },
        "station has no data",
      );
      return { error: true, message: "No valid observations found." };
    }

    const observation = options.maxAge
      ? newestValidObservation(data.features, options.maxAge)
      : data.features[0].properties;

    if (!observation) {
      return { error: true, message: "No valid observations found." };
    }

    // Attempt to cache the result according to the
    // TTL given by the header.
    // Only attempt to save from cache if we are not reading
    // from bundled data.
    if (!bundle) {
      const ttl = parseTTLFromHeaders(headers, DEFAULT_OBSERVATIONS_CACHE_TTL);
      await saveToRedis(url, observation, ttl);
    }

    return observation;
  } catch (e) {
    observationsLogger.error(
      { err: e, station: station.properties.stationIdentifier },
      "Error fetching observation for station",
    );

    // Throw errors with statusCode 403 or 504, so they can be handled
    // immediately in route handlers
    if (e.cause?.statusCode === 403 || e.cause?.statusCode === 504) {
      throw e;
    }

    return { error: true };
  }
};

export default async (
  { grid: { wfo, x, y }, point: { latitude, longitude } },
  db,
  bundle = null,
) => {
  const isPacific = PACIFIC_STATION_WFOS.includes(wfo);
  const obsOptions = isPacific ? PACIFIC_STATION_OBSERVATIONS : {};

  const stations = isPacific
    ? await fetchNearestStations({ latitude, longitude }, db)
    : await fetchStations(wfo, x, y, bundle);

  if (stations.error) {
    if (stations.reason !== "api error") {
      observationsLogger.warn(
        { wfo, x, y, reason: stations.reason ?? "no stations found" },
        "Failed to get a list of stations",
      );
    }
    return {
      error: true,
      message: "Failed to find an approved observation station",
    };
  }

  let station = stations.shift();

  const others = stations.map((station) =>
    fetchObservation(station, bundle, obsOptions),
  );

  let observation = await fetchObservation(station, bundle, obsOptions);

  if (!isObservationValid(observation)) {
    observationsLogger.warn(
      { station: station.properties.stationIdentifier, choice: "first" },
      "station observations are invalid",
    );

    if (API_TIMINGS_METADATA) {
      updateStoreUrl(urlFromStation(station, obsOptions), (entry) => {
        if (entry) {
          entry.awaited = true;
          entry.obsIndex = 0;
          entry.validObs = false;
        }
      });
    }

    const fallbackObs = await Promise.all(others);
    let validIndex = -1;
    if (isObservationValid(fallbackObs[0])) {
      station = stations[0];
      observation = fallbackObs[0];
      observationsLogger.info(
        { station: station.properties.stationIdentifier, choice: "second" },
        "station observations are valid",
      );
      validIndex = 1;
    } else if (isObservationValid(fallbackObs[1])) {
      station = stations[1];
      observation = fallbackObs[1];
      observationsLogger.info(
        { station: station.properties.stationIdentifier, choice: "third" },
        "station observations are valid",
      );
      validIndex = 2;
    } else {
      observationsLogger.warn(
        { stations, choice: "all" },
        "station observations are invalid",
      );

      if (API_TIMINGS_METADATA) {
        stations.map(urlFromStation).forEach((url, idx) => {
          updateStoreUrl(url, (entry) => {
            if (entry) {
              entry.awaited = true;
              entry.obsIndex = idx + 1;
              entry.validObs = idx + 1 === validIndex;
            }
          });
        });
      }

      station = null;
      observation = null;
    }
  } else {
    if (API_TIMINGS_METADATA) {
      updateStoreUrl(urlFromStation(station, obsOptions), (timingData) => {
        if (timingData) {
          timingData.awaited = true;
          ((timingData.obsIndex = 0), (timingData.validObs = true));
        }
      });

      // Add falsy data for the rest of the stations
      stations.map(urlFromStation).forEach((url, idx) => {
        updateStoreUrl(url, (entry) => {
          if (entry) {
            entry.awaited = false;
            entry.obsIndex = idx + 1;
            entry.validObs = false;
          }
        });
      });
    }
  }

  if (station && observation) {
    observationsLogger.trace(
      { station: station.properties.stationIdentifier },
      "using station observation",
    );

    const data = Object.keys(observation)
      .filter((key) => observation[key]?.unitCode)
      .reduce((o, key) => ({ ...o, [key]: observation[key] }), {});

    // Add a "feels like" property, which is coerced from the heat index and
    // wind chill, if provided.
    data.feelsLike = data.heatIndex;

    // Can't just check truthiness because 0 is valid.
    if (Number.isNaN(Number.parseInt(data.feelsLike?.value, 10))) {
      data.feelsLike = data.windChill;
    }
    if (Number.isNaN(Number.parseInt(data.feelsLike?.value, 10))) {
      data.feelsLike = data.temperature;
    }

    convertProperties(data);

    const distanceResult = await db.query(`
      SELECT ST_DISTANCESPHERE(
        ST_GEOMFROMGEOJSON('${JSON.stringify(station.geometry)}'),
        ST_GEOMFROMTEXT('POINT(${longitude} ${latitude})')
      ) as distance
    `);

    const [{ distance }] = distanceResult.rows;

    return {
      timestamp: new Date(observation.timestamp),
      icon: parseAPIIcon(observation.icon),
      description: observation.textDescription,
      station: convertProperties({
        id: station.properties.stationIdentifier,
        name: station.properties.name,
        elevation: station.properties.elevation,
        distance: {
          unitCode: "wmoUnit:m",
          value: distance,
        },
      }),
      data,
    };
  }

  observationsLogger.warn({ wfo, x, y }, "no valid observations");
  return { error: true, message: "No valid observations found" };
};
