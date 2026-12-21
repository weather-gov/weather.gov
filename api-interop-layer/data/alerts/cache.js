import {
  SIMPLIFICATION_METERS,
  SPATIAL_PROJECTION,
} from "../../util/constants.js";
import { logger } from "../../util/monitoring/logger.js";
import { processTimestamps } from "../bundles/timestamp-utils.js";

const log = logger.child({ subsystem: "alert cache" });

// Reads come from here, and the Go alerts task owns the writes
export const LIVE_TABLE = "weathergov_geo_alerts_cache";
export const BUNDLE_TABLE = "weathergov_bundle_alert_sources";

const GET_BUNDLE_ALERTS_POINT_SQL = `
SELECT source.alertjson FROM ${BUNDLE_TABLE} AS source
JOIN weathergov_bundles AS bundle ON bundle.id=source.bundle_id
WHERE
    bundle.name = $1
AND
    ST_DWithin(
        ST_SetSRID(ST_Point($3, $2), 4326)::geography,
        shape_simplified::geography,
        400,
        false
    )
`;

/**
 * AlertsCache
 * -----------------------------------
 * Serves as the interface into the alerts cache database table,
 * where active alerts and their geometries are stored.
 * To avoid potential memory conflicts in the threaded environment,
 * actual alert data is not stored on this object and methods are
 * mostly immutable.
 * Consumers can use multiple instances of this object to read vs write
 * to the cache table.
 */
export class AlertsCache {
  constructor(tableName = LIVE_TABLE) {
    this.tableName = tableName;
  }

  /**
   * @function getIntersectingAlertsForPoint
   *
   * Given a latitude and longitude, retrieve all alerts that include it.
   * Optionally include a buffer around the point.
   */
  async getIntersectingAlertsForPoint(lat, lon, bundle = null) {
    const sql = `SELECT id, alertjson
    FROM ${this.tableName}
    WHERE ST_DWithin(
        ST_SetSRID(ST_Point($2, $1), 4326)::geography,
        shape_simplified::geography,
        400,
        false
    )`;

    // If we passed in a bundle for playback, query
    // and return the bundled version
    if (bundle && bundle.shouldPlayback) {
      const bundleResponse = await this.db.query(GET_BUNDLE_ALERTS_POINT_SQL, [
        bundle.name,
        lat,
        lon,
      ]);
      return bundleResponse.rows.map(({ alertjson }) =>
        processTimestamps(alertjson),
      );
    }

    // Otherwise fetch the real alert from the database
    const response = await this.db.query(sql, [lat, lon]);

    // If we passed in a bundle for recording, be sure to
    // save it
    if (bundle && bundle.shouldRecord) {
      await bundle.recordAlerts(response.rows.map(({ id }) => id));
    }

    return response.rows.map(({ alertjson }) => alertjson);
  }

  async getAlertsForCountyFIPS(fips, bundle = null) {
    let sql = `SELECT id, alertjson FROM ${this.tableName} WHERE counties::jsonb ? $1`;
    if (bundle && bundle.shouldPlayback) {
      const bundleId = await bundle.getBundleId();
      if (!bundleId) {
        return [{ error: true }];
      }
      sql = `SELECT id, alertjson FROM ${BUNDLE_TABLE} WHERE counties::jsonb ? $1 AND bundle_id = $2`;
      const response = await this.db.query(sql, [fips, bundleId]);
      return response.rows.map(({ alertjson }) => processTimestamps(alertjson));
    }

    const response = await this.db.query(sql, [fips]);
    if (bundle && bundle.shouldRecord && response.rows.length) {
      const alertIds = response.rows.map(({ id }) => id);
      await bundle.recordAlerts(alertIds);
    }
    return response.rows.map(({ alertjson }) => alertjson);
  }
}
