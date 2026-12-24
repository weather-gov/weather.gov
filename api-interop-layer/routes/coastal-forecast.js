import { getCoastalForecast } from "../data/coastal/index.js";
import { Bundle } from "../data/bundles/BundleCache.js";
import { BUNDLE_NAME_PATTERN } from "./util.js";

export const method = "GET";
export const url = "/coastal/:zoneId/forecast";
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
    const forecast = await getCoastalForecast(request.params.zoneId, bundle);
    if (!forecast || forecast.error) {
      const error = forecast?.message ?? "Could not fetch coastal forecast";
      return {
        status: forecast?.cause?.statusCode ?? forecast?.status ?? 502,
        data: { error },
        error,
      };
    }

    if (bundle) {
      forecast["@bundle"] = {
        name: bundle.name,
        endpoints: bundle.retrievedEndpoints,
        notFound: bundle.emptyEndpoints,
        allReferences: await bundle.getAllReferenceKeys(),
        recorded: bundle.recordedEndpoints,
      };
    }

    return { data: forecast };
  } catch (err) {
    if (err.cause?.statusCode === 403) return { status: 429, error: err };
    if (err.cause?.statusCode === 504) return { status: 504, error: err };
    throw err;
  }
};
