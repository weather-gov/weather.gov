import { getCountyData } from "../data/county/index.js";
import { Bundle } from "../data/bundles/BundleCache.js";
import { BUNDLE_NAME_PATTERN } from "./util.js";

export const method = "GET";
export const url = "/county/:fips";
export const schema = {
  params: {
    type: "object",
    properties: {
      fips: {
        type: "string",
        pattern: "^[0-9]{5}$",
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
  const { fips } = request.params;
  let bundle = null;

  if (request.query && request.query.bundle) {
    bundle = new Bundle(request.query.bundle);
    if (request.query.recording) {
      bundle.shouldRecord = true;
    }
  }

  const county = await getCountyData(fips, bundle);

  if (bundle) {
    county["@bundle"] = {
      name: bundle.name,
      endpoints: bundle.retrievedEndpoints,
      notFound: bundle.emptyEndpoints,
      allReferences: await bundle.getAllReferenceKeys(),
      recorded: bundle.recordedEndpoints,
    };
  }

  if (county.error) {
    return {
      status: county.status ?? 500,
      data: { error: county.error },
      error: county.error,
    };
  }

  return { data: county };
};
