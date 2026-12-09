import { getCoastalForecast } from "../data/coastal/index.js";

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
};

export const handler = async (request) => {
  try {
    const forecast = await getCoastalForecast(request.params.zoneId);
    if (!forecast || forecast.error) {
      const error = forecast?.message ?? "Could not fetch coastal forecast";
      return {
        status: forecast?.cause?.statusCode ?? forecast?.status ?? 502,
        data: { error },
        error,
      };
    }
    return { data: forecast };
  } catch (err) {
    if (err.cause?.statusCode === 403) return { status: 429, error: err };
    if (err.cause?.statusCode === 504) return { status: 504, error: err };
    throw err;
  }
};
