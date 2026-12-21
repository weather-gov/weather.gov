import { Bundle } from "../data/bundles/BundleCache.js";

export const method = "GET";
export const url = "/bundle/:bundleName";
export const schema = {
  params: {
    type: "object",
    properties: {
      bundleName: {
        type: "string",
        pattern: "^[A-Za-z0-9]+$",
      },
    },
  },
};

export const handler = async (request) => {
  const { bundleName } = request.params;
  const bundle = new Bundle(bundleName);

  const bundleId = await bundle.getBundleId();
  if (!bundleId) {
    return {
      status: 404,
      data: { error: `Could not locate bundle named ${bundleName}` },
      error: { error: `Could not locate bundle named ${bundleName}` },
    };
  }

  const bundleReferences = await bundle.getAllReferenceKeys();
  const bundleAlerts = await bundle.getAlertMetadata();

  return {
    data: {
      name: bundleName,
      id: bundleId,
      references: bundleReferences.map((row) => {
        return { type: row.type, url: row.url };
      }),
      alerts: bundleAlerts,
    },
  };
};
