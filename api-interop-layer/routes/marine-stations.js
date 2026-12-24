import { fetchMarineStations } from "../data/obs/marine.js";
import { Bundle } from "../data/bundles/BundleCache.js";
import { BUNDLE_NAME_PATTERN } from "./util.js";

export const method = "GET";
export const url = "/marine/stations/:zoneId";
export const schema = {
  params: {
    type: "object",
    required: ["zoneId"],
    properties: {
      zoneId: { type: "string", pattern: "^[A-Za-z]{2}[CcZz][0-9]{3}$" },
    },
  },
  query: {
    type: "object",
    properties: {
      bundle: {
        type: "string",
        pattern: BUNDLE_NAME_PATTERN,
      },
      recording: {
        type: "boolean",
        default: false,
      },
    },
  },
};

export const handler = async (request) => {
  let bundle = null;
  if (request.query?.bundle) {
    bundle = new Bundle(request.query.bundle);
    bundle.shouldRecord = request.query.recording || false;
  }
  try {
    const stations = await fetchMarineStations(request.params.zoneId, bundle);
    if (!stations || stations.error) {
      const error =
        stations?.message ??
        stations?.reason ??
        "Could not fetch marine stations";
      return {
        status: stations?.cause?.statusCode ?? stations?.status ?? 502,
        data: { error },
        error,
      };
    }

    if (bundle) {
      stations["@bundle"] = {
        name: bundle.name,
        endpoints: bundle.retrievedEndpoints,
        notFound: bundle.emptyEndpoints,
        allReferences: await bundle.getAllReferenceKeys(),
        recorded: bundle.recordedEndpoints,
      };
    }
    return { data: stations };
  } catch (err) {
    if (err.cause?.statusCode === 403) return { status: 429, error: err };
    if (err.cause?.statusCode === 504) return { status: 504, error: err };
    throw err;
  }
};
