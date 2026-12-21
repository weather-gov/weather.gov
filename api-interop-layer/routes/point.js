import { getDataForPoint } from "../data/index.js";
import { Bundle } from "../data/bundles/BundleCache.js";
import { BUNDLE_NAME_PATTERN } from "./util.js";

export const method = "GET";

export const url = "/point/:latitude/:longitude";

export const schema = {
  params: {
    type: "object",
    properties: {
      latitude: {
        type: "number",
        minimum: -90,
        maximum: 90,
      },
      longitude: {
        type: "number",
        minimum: -180,
        maximum: 180,
      },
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
  const { latitude, longitude } = request.params;

  let bundle = null;
  if (request.query && request.query.bundle) {
    bundle = new Bundle(request.query.bundle);
    bundle.shouldRecord = request.query.recording || false;
  }

  try {
    const data = await getDataForPoint(latitude, longitude, bundle);

    if (bundle) {
      data["@bundle"] = {
        name: bundle.name,
        endpoints: bundle.retrievedEndpoints,
        notFound: bundle.emptyEndpoints,
        allReferences: await bundle.getAllReferenceKeys(),
        recorded: bundle.recordedEndpoints,
      };
    }

    if (data.error) {
      return { data, status: data.status, error: data.error };
    }
    return { data };
  } catch (e) {
    // Handle rate limiting (403) and gateway timeout (504) errors
    if (e.cause?.statusCode === 403) {
      return { status: 429, error: e };
    }
    if (e.cause?.statusCode === 504) {
      return { status: 504, error: e };
    }
    throw e;
  }
};
