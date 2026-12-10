import getDBClient from "../db.js";
import RelativeDate from "./RelativeDate.js";
import SerializableMap from "./SerializableMap.js";
import { replaceTimestamps } from "./timestamp-utils.js";

const setRelativeDates = (obj) => {
  if (!obj.entries) {
    return obj;
  }

  for (const [key, value] of obj.entries()) {
    const realKey = /^date:\S+/.test(key)
      ? new RelativeDate(key).toJSON()
      : key;
    if (realKey !== key) {
      obj.set(realKey, value);
      obj.delete(key);
    }

    if (Array.isArray(value)) {
      value.forEach(setRelativeDates);
    } else if (typeof value === "object" && value !== null) {
      setRelativeDates(value);
    } else if (/^date:\S+/.test(value)) {
      obj.set(realKey, new RelativeDate(value).toJSON());
    }
  }

  return obj;
};

/**
 * The keys for bundle urls in the database exclude starting
 * and trailing slashes. This helper normalizes the urls as they
 * come in.
 */
const normalizeBundleURL = (url) => {
  let path = url;
  if (url.startsWith("http")) {
    const cleanUrl = new URL(url);
    path = cleanUrl.pathname;
  }

  if (path.startsWith("/")) {
    path = path.slice(1);
  }
  if (path.endsWith("/")) {
    path = path.substring(0, path.length - 1);
  }

  return path;
};

const GET_REFERENCE_SQL = `
SELECT bundle.name, source.url, source.type, source.data
FROM weathergov_bundles AS bundle
JOIN weathergov_bundle_sources AS source
ON bundle.id=source.bundle_id
WHERE bundle.name = $1 AND source.url = $2;
`;

const GET_ALL_REFERENCE_KEYS_SQL = `
SELECT bundle.name, source.url, source.type
FROM weathergov_bundles AS bundle
JOIN weathergov_bundle_sources AS source
on bundle.id=source.bundle_id
WHERE bundle.name = $1;
`;

const GET_BUNDLE_ID_SQL = `
SELECT id FROM weathergov_bundles
WHERE name = $1;
`;

const CREATE_BUNDLE_SQL = `
INSERT INTO weathergov_bundles
(name, description)
VALUES ($1, $2)
ON CONFLICT DO NOTHING;
`;

// This query will overwrite on "conflict" for the uniqueness
// constraint. The constraint is a combo of the url and bundle_id.
// We assume that repeat recording requests for the same bundle and
// endpoint are updates, which this implements
const INSERT_BUNDLE_SOURCE_SQL = `
INSERT INTO
weathergov_bundle_sources
(url, type, data, bundle_id)
VALUES($1, $2, $3, $4)
ON CONFLICT ON CONSTRAINT unique_url_and_bundle
DO UPDATE SET
(url, type, data) = (EXCLUDED.url, EXCLUDED.type, EXCLUDED.data);
`;

const processTimestamps = (data) => {
  const map = SerializableMap.fromObj(data);
  const interimData = setRelativeDates(map);
  return JSON.parse(JSON.stringify(interimData));
};

export class Bundle {
  constructor(name) {
    this.name = name;
    this.retrievedEndpoints = [];
    this.emptyEndpoints = [];
    this.recordedEndpoints = [];
    this.shouldRecord = false;
  }

  async getReference(url) {
    const cleanUrl = normalizeBundleURL(url);
    const conn = await getDBClient();
    const result = await conn.query(GET_REFERENCE_SQL, [this.name, cleanUrl]);

    if (!result.rows.length) {
      const err = new Error(
        `Could not fetch bundle reference for ${this.name}: ${url}`,
      );
      err.error = true;
      this.emptyEndpoints.push(cleanUrl);
      return err;
    }

    // If we successfully got data, we append the URL of this
    // reference to the bundles list, so we can log it later
    this.retrievedEndpoints.push(cleanUrl);

    // The actual data should be in the first row.
    const data = result.rows[0].data;
    return processTimestamps(data);
  }

  async getAllReferenceKeys() {
    const conn = await getDBClient();
    const result = await conn.query(GET_ALL_REFERENCE_KEYS_SQL, [this.name]);
    return result.rows;
  }

  async createBundle(name, description = "this is a description placeholder") {
    const conn = await getDBClient();
    const result = await conn.query(CREATE_BUNDLE_SQL, [name, description]);
    return result;
  }

  async getBundleId() {
    const conn = await getDBClient();
    const result = await conn.query(GET_BUNDLE_ID_SQL, [this.name]);
    if (!result.rows.length) {
      return null;
    }
    return result.rows[0].id;
  }

  async recordBundleSource(url, type, data) {
    // First, we need to get the ID of the overall bundle
    let bundleId = await this.getBundleId();
    if (bundleId === null) {
      await this.createBundle(this.name);
      bundleId = await this.getBundleId();
    }

    // If the bundleId is still null, bail
    if (bundleId === null) {
      throw new Error(
        `Could not record bundle: bundle [${this.name}] does not exist and could not be created`,
      );
    }

    // Create a copy of the incoming data, then
    // replace all absolute timestamps with the relative
    // timestamp format
    let modifiedData = JSON.parse(JSON.stringify(data));
    modifiedData = replaceTimestamps(modifiedData);

    // Get a normalized url
    const normalizedUrl = normalizeBundleURL(url);

    // Otherwise, record the source entry into the weathergov_bundle_sources
    // and link it to the bundle_id
    const conn = await getDBClient();
    const result = await conn.query(INSERT_BUNDLE_SOURCE_SQL, [
      normalizedUrl,
      type,
      modifiedData,
      bundleId,
    ]);

    // Add the url to the recorded endpoints list
    this.recordedEndpoints.push(url);
    return result;
  }

  get shouldPlayback() {
    return !this.shouldRecord;
  }
}
