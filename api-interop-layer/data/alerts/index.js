import { modifyTimestampsForAlert } from "./utils.js";
import { logger } from "../../util/monitoring/index.js";
import { parseDuration } from "./parse/index.js";
import sort from "./sort.js";
import { AlertsCache } from "./cache.js";
import openDatabase from "../db.js";

const alertsLogger = logger.child({ subsystem: "alerts" });
const alertsCache = new AlertsCache();

export const postProcessAlerts = (alerts, { timezone }) => {
  alerts.forEach((alert) => {
    // We need to turn all of the relevant timestamp
    // fields back into dayjs objects, in order to sort
    // and perform expiry checks
    modifyTimestampsForAlert(alert);

    // Parse out the correct duration object structure
    alert.duration = parseDuration(alert, timezone);
    alert.timing = {
      start: alert.onset.tz(timezone).format("dddd MM/DD h:mm A z"),
      end: alert.finish?.tz(timezone).format("dddd MM/DD h:mm A z"),
    };

    alertsLogger.trace({ event: alert.event });
  });

  const highest = alerts
    .map(({ metadata: { level } }) => level)
    .sort((a, b) => {
      const priorityA = a.priority;
      const priorityB = b.priority;

      return priorityB - priorityA;
    })
    .pop();

  alertsLogger.trace(
    { length: alerts.length, highest: highest?.text },
    "processed alerts",
  );

  return {
    items: [...alerts].sort(sort),
    highestLevel: highest?.text,
  };
};

export const getAlertsForCountyFIPS = async (
  fips,
  { timezone },
  bundle = null,
) => {
  try {
    const db = await openDatabase();
    alertsCache.db = db;

    const alerts = await alertsCache.getAlertsForCountyFIPS(fips, bundle);

    // For local error testing uncomment this line to simulate an error in the alerts retrieval process.
    // throw new Error("Simulated error for testing");

    return postProcessAlerts(alerts, { timezone });
  } catch (e) {
    alertsLogger.error({ err: e }, "error retrieving alerts for county FIPS");
    return {
      items: [],
      highestLevel: null,
      metadata: { error: true },
    };
  }
};

export const getAlertsForPoint = async (
  { point: { latitude, longitude }, place: { timezone } },
  bundle,
) => {
  try {
    // Open a new database connection
    // (or existing pool instance -- see import)
    const db = await openDatabase();
    alertsCache.db = db;

    const alerts = await alertsCache.getIntersectingAlertsForPoint(
      latitude,
      longitude,
      bundle,
    );

    // For local error testing uncomment this line to simulate an error in the alerts retrieval process.
    // throw new Error("Simulated error for testing");

    return postProcessAlerts(alerts, { timezone });
  } catch (e) {
    alertsLogger.error({ err: e }, "error retrieving alerts for point");
    return {
      items: [],
      highestLevel: null,
      metadata: { error: true },
    };
  }
};

export default getAlertsForPoint;
