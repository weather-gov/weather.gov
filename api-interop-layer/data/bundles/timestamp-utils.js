import dayjs from "dayjs";
import SerializableMap from "./SerializableMap.js";
import RelativeDate from "./RelativeDate.js";

const ISO_REGEX = /T\d{2}:\d{2}:\d{2}([+-]\d{2}):\d{2}/;

const getRelativeTimestamp = (str) => {
  if (!str) {
    return str;
  }
  const now = dayjs();

  // Timestamps can be in ISO8601 duration format which Dayjs can't parse, so
  // preemptively split them up.
  const [timestamp, duration] = str.split("/");

  const time = dayjs(timestamp);
  if (time.isValid()) {
    const relativeStr = ["date:now"];

    // Get the number of seconds difference between the timestamp and now, and
    // tack that on to the magic timestamp we end up saving
    const secondsDiff = time.diff(now, "seconds");
    relativeStr.push(`${secondsDiff >= 0 ? "+" : ""}${secondsDiff} seconds`);

    // If we had a duration, put it back now.
    if (duration) {
      relativeStr.push(`/ ${duration}`);
    }

    return relativeStr.join(" ");
  }

  return str;
};

const getRelativeDayFixedHourTimestamp = (start, next, dayOffset) => {
  const match = next.match(ISO_REGEX);
  if (!match) {
    throw new Error(`Could not find offset for GHWO timestamp: ${next}`);
  }
  const offset = match[1];

  return `date:today 06:00:${offset} +${dayOffset} day`;
};

export const replaceTimestamps = (obj) => {
  const replaced = JSON.parse(JSON.stringify(obj ?? {}));
  if (typeof replaced !== "object") {
    return obj;
  }

  // These are the time properties that we want to update.
  const timeProperties = new Set([
    "effective",
    "ends",
    "endTime",
    "expires",
    "onset",
    "sent",
    "startTime",
    "timestamp",
    "generatedAt",
    "updated",
    "updateTime",
    "validTime",
    "validTimes",
  ]);

  Object.entries(replaced).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      replaced[key] = value.map((v) => replaceTimestamps(v));
    } else if (typeof value === "object" && value !== null) {
      replaced[key] = replaceTimestamps(value);
    } else if (timeProperties.has(key)) {
      replaced[key] = getRelativeTimestamp(value);
    }
  });

  return replaced;
};

export const replaceGHWOTimestamps = (ghwoData) => {
  const replaced = JSON.parse(JSON.stringify(ghwoData ?? {}));
  if (typeof replaced !== "object") {
    return ghwoData;
  }
  if (!replaced.counties) {
    return ghwoData;
  }

  // Timestamps in this dataobject are actually the
  // keys under the county
  const countyKeys = Object.keys(replaced.counties);
  countyKeys.forEach((countyFips) => {
    const countyData = replaced.counties[countyFips];
    const timestampKeys = Object.keys(countyData)
      .filter((key) => {
        // Filter to remove the countyName key, which is the only
        // non-timestamp based key in this object
        return key !== "countyName";
      })
      .map((timestampKey, idx, arr) => {
        // Map the timestamp keys to arrays which map to
        // a relative timestamp used by the proxy system.
        // The first day should be completely relative to <now>,
        // while subsequent days should all start at 6am that day
        let timeObject;
        if (idx === 0) {
          timeObject = getRelativeTimestamp(timestampKey);
        } else {
          timeObject = getRelativeDayFixedHourTimestamp(
            arr[0],
            timestampKey,
            idx,
          );
        }

        return [timestampKey, timeObject];
      })
      .forEach(([timestamp, relativeTimestamp]) => {
        // For each of these lookup lists that
        // map a timestamp key to a relative timestamp,
        // add the timestamp's data under the new relative
        // timestamp key. Then remove the older key (and its data)
        countyData[relativeTimestamp] = countyData[timestamp];
        delete countyData[timestamp];
      });
  });

  return replaced;
};

export const processTimestamps = (data) => {
  const map = SerializableMap.fromObj(data);
  const interimData = setRelativeDates(map);
  return JSON.parse(JSON.stringify(interimData));
};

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
