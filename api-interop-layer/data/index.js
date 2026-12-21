import path from "node:path";
import { Worker } from "node:worker_threads";
import { enableBackgroundProcessing } from "../util/background.js";
import { logger } from "../util/monitoring/index.js";
import getAlerts from "./alerts/index.js";
import { alignAlertsToDaily } from "./alerts/utils.js";
import getDbConnection from "./db.js";
import { ForecastGridCache } from "./forecast/cache.js";
import getForecast from "./forecast/index.js";
import getPfmForecast from "./forecast/pfm.js";
import getObservations from "./obs/index.js";
import { getPointData } from "./points.js";
import getProductById from "./products/index.js";
import getWeatherStory from "./weatherstory.js";
import { getWpcProbPrecip } from "./wpcProbPrecip.js";

const forecastLogger = logger.child({ subsystem: "forecast" });
const ALLOW_COASTAL = process.env.MARINE_COASTAL_EXPERIMENTAL === "true";
const BLOCKED_MARINE = ALLOW_COASTAL ? ["offshore"] : ["offshore", "coastal"];

let gridCache = null;
let backgroundWorker;

if (enableBackgroundProcessing()) {
  const workerPath = path.join(
    import.meta.dirname,
    "forecast",
    "backgroundTasks.js",
  );

  forecastLogger.info({
    message: "initializing forecast background worker",
    workerPath: workerPath,
  });
  backgroundWorker = new Worker(workerPath);
  backgroundWorker.on("error", async (err) => {
    forecastLogger.error({
      err,
      message: "GridCache background worker CRASHED",
    });
  });
  process.on("SHUTDOWN", () => {
    backgroundWorker.postMessage({ action: "SHUTDOWN" });
  });

  gridCache = new ForecastGridCache(backgroundWorker);
  backgroundWorker.postMessage({ action: "start" });
}

const getDataForPoint = async (lat, lon, bundle = null) => {
  forecastLogger.trace({ lat, lon }, "fetching forecast");
  const { point, place, grid } = await getPointData(lat, lon);
  const blockMarine =
    grid.type === "marine" && BLOCKED_MARINE.includes(grid?.marineType);

  forecastLogger.trace("satellite promise");
  let satellitePromise = Promise.resolve({ error: true });

  // Set default values. We use these in cases
  // where the gridpoint request fails or errors,
  // in which case we can't make requests that
  // rely on grid data
  const message = "Could not fetch due to failed grid data request";
  let forecast = { daily: { error: true, message } };
  let observed = { error: true, message };
  let weatherstory = { error: true, message };
  let wpcProb = { error: true, message };

  // If we don't have a grid, we can't fetch satellite metadata, forecast, or
  // observations – all of these are based around WFO and WFO grid.
  // additionally, if we have an unsupported marine location then bail out early.
  if (!grid.error && !blockMarine) {
    // Cache grid point information
    // This is a synchronous push to an array. Fire and Forget
    if (gridCache) {
      gridCache.logGridHit(grid);
    }

    const dbConnection = await getDbConnection();

    const {
      forecast: fct,
      observed: obs,
      weatherstory: ws,
      wpcProb: wpc,
    } = await Promise.all([
      // Zone-resolved grids have no gridpoint, so forecast from PFM and skip WPC
      grid.zone
        ? getPfmForecast({ grid, place }, bundle)
        : getForecast({ grid, place }, bundle),
      getObservations({ grid, point }, dbConnection, bundle),
      getWeatherStory(grid.wfo, bundle),
      grid.zone ? { error: true } : getWpcProbPrecip(grid),
    ]).then(([forecastData, obsData, weatherStoryData, wpcProbData]) => {
      // The forecast endpoint returns extra information about the grid. Why? I
      // dunno. But anyway, let's put it with the other grid info and remove it
      // from the forecast data.
      Object.assign(grid, forecastData.gridData);
      delete forecastData.gridData;

      // The daily forecast endpoint includes elevation information, but that
      // really belongs with the grid, so let's move that, too.
      if (!forecastData.daily.error && forecastData.daily.elevation) {
        grid.elevation = forecastData.daily.elevation;
        delete forecastData.daily.elevation;
      }

      return {
        forecast: forecastData,
        observed: obsData,
        weatherstory: weatherStoryData,
        wpcProb: wpcProbData,
      };
    });

    forecast = fct;
    observed = obs;
    weatherstory = ws;
    wpcProb = wpc;
  }

  // Get alerts regardless. If there's no grid, we can fallback to using the
  // requested point lat/lon.
  //
  // Why do we use the grid at all, you ask? Because a grid cell is geographically
  // larger, so any error between the requested location and the actual lat/lon
  // we're using is smoothed over because instead of looking for alerts that
  // intersect a single point, we're looking for alerts that intersect a 1.5km
  // by 1.5km square.
  const alerts = await getAlerts({ grid, point, place }, bundle);

  // If we have a daily forecast, we can go ahead and populate it with related
  // data.
  if (!forecast.daily.error) {
    // Now map alerts into the daily forecast. Only do the days that have hours in
    // them. This shouldn't be an issue, but better safe than sorry.
    alignAlertsToDaily(alerts, forecast.daily.days);
  }

  // If the grid response is that the requested point is out-of-bounds, then it
  // outside of NWS's area of responsibility entirely. We don't need to pass
  // along anything else.
  if (grid.outOfBounds) {
    return {
      point,
      error: true,
      status: 404,
      reason: "out-of-bounds",
    };
  }

  // Only return the hashes.
  alerts.items = alerts.items.map(({ hash }) => hash);

  // If the grid response is that the point is unavailable, then it is within
  // NWS's responsibility but the data isn't in the API. We see this mainly
  // with American Samoa. However, there may still be alerts, so let's put those
  // in here.
  if (grid.notSupported) {
    return {
      alerts,
      point,
      place,
      error: true,
      status: 200,
      reason: "not-supported",
    };
  }

  return {
    alerts,
    observed,
    point,
    place,
    grid,
    forecast: forecast.daily,
    weatherstory,
    wpcProb,
  };
};

export { getDataForPoint, getProductById, backgroundWorker };
