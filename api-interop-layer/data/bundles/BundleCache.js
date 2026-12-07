import { normalize } from "path";
import getDBClient from "../db.js";
import RelativeDate from "./RelativeDate.js";
import SerializableMap from "./SerializableMap.js";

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
}
