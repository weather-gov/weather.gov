import { expect } from "chai";
import sinon from "sinon";
import quibble from "quibble";

const stationSample = {
  features: [
    {
      id: "https://api.weather.gov/stations/station1",
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [-76.67, 34.72],
      },
      properties: {
        "@id": "https://api.weather.gov/stations/station1",
        "@type": "wx:ObservationStation",
        elevation: { unitCode: "wmoUnit:m", value: 0.9144 },
        stationIdentifier: "station1",
        name: "Station #1",
        timeZone: "America/New_York",
        dataProviders: ["MARITIME"],
        provider: "MARITIME",
        subProvider: "",
        forecast: "https://api.weather.gov/zones/forecast/TEST",
      },
    },
  ],
  observationStations: ["https://api.weather.gov/stations/station1"],
  pagination: {},
};

describe("marine observations module", () => {
  let connectionPool;
  let saveToRedis;
  let getFromRedis;
  let stationsResponse;
  let fetchMarineStations;
  let defaultStationsCacheTtl;
  let sandbox;

  before(async () => {
    sandbox = sinon.createSandbox();
    connectionPool = {
      request: sandbox.stub(),
    };

    saveToRedis = sandbox.stub();
    getFromRedis = sandbox.stub();

    stationsResponse = {
      statusCode: 200,
      headers: {
        "cache-control": "s-maxage=86400",
        "content-type": "application/json",
      },
      body: {
        text: sandbox.stub(),
        dump: sandbox.stub().resolves(),
      },
    };

    await quibble.esm("../connectionPool.js", {}, connectionPool);
    await quibble.esm("../../redis.js", { saveToRedis, getFromRedis }, {});

    const module = await import("./marine.js");
    fetchMarineStations = module.fetchMarineStations;
    defaultStationsCacheTtl = module.DEFAULT_STATIONS_CACHE_TTL;
  });

  beforeEach(() => {
    sandbox.resetHistory();
    sandbox.resetBehavior();

    stationsResponse.statusCode = 200;
    stationsResponse.headers = {
      "cache-control": "s-maxage=86400",
      "content-type": "application/json",
    };
    stationsResponse.body.text.resolves(JSON.stringify(stationSample));

    connectionPool.request
      .withArgs(sinon.match({ path: `/zones/forecast/TEST/stations/marine` }))
      .resolves(stationsResponse);

    getFromRedis.resolves(undefined);
  });

  after(async () => {
    sandbox.restore();
    await quibble.reset();
  });

  describe("handles the stations response", () => {
    it("returns the marine station features", async () => {
      const stations = await fetchMarineStations("TEST");

      expect(stations).to.eql(stationSample.features);
      expect(
        connectionPool.request.calledWith(
          sinon.match({ path: `/zones/forecast/TEST/stations/marine` }),
        ),
      ).to.equal(true);
    });

    it("caches the complete stations response with the default TTL", async () => {
      await fetchMarineStations("TEST");

      expect(
        saveToRedis.calledWith(
          `/zones/forecast/TEST/stations/marine`,
          sinon.match(stationSample),
          defaultStationsCacheTtl,
        ),
      ).to.equal(true);
    });

    it("returns a cached stations response without making an API request", async () => {
      getFromRedis
        .withArgs(`/zones/forecast/TEST/stations/marine`)
        .resolves(stationSample);

      const stations = await fetchMarineStations("TEST");

      expect(stations).to.eql(stationSample.features);
      expect(
        connectionPool.request.calledWith(
          sinon.match({ path: `/zones/forecast/TEST/stations/marine` }),
        ),
      ).to.equal(false);
      expect(saveToRedis.callCount).to.equal(0);
    });

    it("uses bundle playback data instead of cache or API data", async () => {
      const bundle = {
        shouldPlayback: true,
        getReference: sandbox.stub().resolves(stationSample),
      };

      const stations = await fetchMarineStations("TEST", bundle);

      expect(stations).to.eql(stationSample.features);
      expect(
        bundle.getReference.calledWith(`/zones/forecast/TEST/stations/marine`),
      ).to.equal(true);
      expect(getFromRedis.callCount).to.equal(0);
      expect(connectionPool.request.callCount).to.equal(0);
    });

    it("records the API response when bundle recording is enabled", async () => {
      const bundle = {
        shouldRecord: true,
        recordBundleSource: sandbox.stub().resolves(),
      };

      const stations = await fetchMarineStations("TEST", bundle);

      expect(stations).to.eql(stationSample.features);
      expect(
        bundle.recordBundleSource.calledWith(
          `/zones/forecast/TEST/stations/marine`,
          "api",
          sinon.match(stationSample),
        ),
      ).to.equal(true);
    });

    it("returns an empty array when no stations are found", async () => {
      stationsResponse.body.text.resolves(JSON.stringify({ features: [] }));

      const result = await fetchMarineStations("TEST");

      expect(result).to.eql([]);
      expect(saveToRedis.callCount).to.equal(1);
    });
  });

  describe("handles errors", () => {
    it("throws 403 responses", async () => {
      const badResponse = {
        statusCode: 403,
        headers: { "content-type": "application/json" },
        body: {
          text: sandbox.stub().resolves(""),
          dump: sandbox.stub().resolves(),
        },
      };

      connectionPool.request
        .withArgs(sinon.match({ path: `/zones/forecast/TEST/stations/marine` }))
        .resolves(badResponse);

      let thrownStatusCode;
      try {
        await fetchMarineStations("TEST");
      } catch (error) {
        thrownStatusCode = error.cause?.statusCode;
      }

      expect(thrownStatusCode).to.equal(403);
    });

    it("throws 504 responses", async () => {
      const badResponse = {
        statusCode: 504,
        headers: { "content-type": "application/json" },
        body: {
          text: sandbox.stub().resolves(""),
          dump: sandbox.stub().resolves(),
        },
      };

      connectionPool.request
        .withArgs(sinon.match({ path: `/zones/forecast/TEST/stations/marine` }))
        .resolves(badResponse);

      let thrownStatusCode;
      try {
        await fetchMarineStations("TEST");
      } catch (error) {
        thrownStatusCode = error.cause?.statusCode;
      }

      expect(thrownStatusCode).to.equal(504);
    });

    it("returns an API error for ordinary request failures", async () => {
      connectionPool.request
        .withArgs(sinon.match({ path: `/zones/forecast/TEST/stations/marine` }))
        .rejects(new Error("request failed"));

      const result = await fetchMarineStations("TEST");

      expect(result).to.be.instanceOf(Error);
      expect(result.message).to.equal("request failed");
      expect(result.error).to.be.true;
    });

    it("preserves 404 responses", async () => {
      const badResponse = {
        statusCode: 404,
        headers: { "content-type": "application/json" },
        body: {
          text: sandbox.stub().resolves(""),
          dump: sandbox.stub().resolves(),
        },
      };

      connectionPool.request
        .withArgs(sinon.match({ path: `/zones/forecast/TEST/stations/marine` }))
        .resolves(badResponse);

      const result = await fetchMarineStations("TEST");

      expect(result).to.be.instanceOf(Error);
      expect(result.message).to.equal("Request failed: 404");
      expect(result.cause.statusCode).to.equal(404);
      expect(result.error).to.equal(true);
    });
  });
});
