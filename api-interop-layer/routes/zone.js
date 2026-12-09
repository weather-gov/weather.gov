import { getZoneInfo } from "../data/zones/index.js";

export const method = "GET";
export const url = "/zone/:zoneId";
export const schema = {
  params: {
    type: "object",
    required: ["zoneId"],
    properties: {
      zoneId: { type: "string", pattern: "^[A-Za-z]{2}[CcZz][0-9]{3}$" },
    },
  },
};

export const handler = async (request) => {
  try {
    const zone = await getZoneInfo(request.params.zoneId);
    if (!zone || zone.error) {
      const error = zone?.message ?? "Could not fetch forecast zone";
      return {
        status: zone?.cause?.statusCode ?? zone?.status ?? 502,
        data: { error },
        error,
      };
    }
    return { data: zone };
  } catch (err) {
    if (err.cause?.statusCode === 403) return { status: 429, error: err };
    if (err.cause?.statusCode === 504) return { status: 504, error: err };
    throw err;
  }
};
