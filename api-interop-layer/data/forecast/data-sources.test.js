import sinon from "sinon";
import { expect } from "chai";
import quibble from "quibble";

const place = {
  timezone: "America/Los_Angeles",
};

describe("Forecast data source tests", () => {
  let saveToRedis,
    getFromRedis,
    connectionPool,
    basicResponse,
    mockGetDBClient,
    mockDBClient,
    sandbox,
    fetchHourly,
    fetchDaily,
    fetchGridpoint,
    qpf,
    Bundle;

  before(async () => {
    sandbox = sinon.createSandbox();
    saveToRedis = sandbox.stub();
    getFromRedis = sandbox.stub();
    qpf = sandbox.stub();

    connectionPool = {
      request: sandbox.stub(),
    };

    basicResponse = {
      statusCode: 200,
      headers: { "content-type": "application/json" },
      body: {
        text: sandbox.stub(),
        dump: sandbox.stub().resolves(),
      },
    };

    mockDBClient = {
      query: sandbox.stub(),
    };

    mockGetDBClient = async () => {
      return mockDBClient;
    };

    await quibble.esm("./quantitativePrecipitation.js", {}, qpf);
    await quibble.esm("../connectionPool.js", {}, connectionPool);
    await quibble.esm("../../redis.js", { saveToRedis, getFromRedis }, {});
    await quibble.esm("../db.js", {}, mockGetDBClient);

    const bundleModule = await import("../bundles/BundleCache.js");
    Bundle = bundleModule.Bundle;
    const dataSourceModule = await import("./data-sources.js");
    const dataSources = dataSourceModule.default;
    fetchGridpoint = dataSources.gridpoint;
    fetchHourly = dataSources.hourly;
    fetchDaily = dataSources.daily;
  });

  beforeEach(() => {
    sandbox.resetBehavior();
    sandbox.resetHistory();
    connectionPool.request.resolves(basicResponse);
    basicResponse.statusCode = 200;
  });

  after(async () => {
    sandbox.restore();
    await quibble.reset();
  });

  describe("fetch hourly", () => {
    const bundleData = { properties: { periods: [] } };
    it("returns the bundle data if the bundle is present and set to play back", async () => {
      const bundle = new Bundle("test");
      const hours = new Map();
      sandbox.stub(bundle, "getReference");
      bundle.getReference.resolves(bundleData);

      await fetchHourly("/test/url", hours, bundle);

      // We expect to have never attempted to pull from redis
      expect(getFromRedis.callCount).to.equal(0);

      // We expect to never have made a network request for the data
      expect(connectionPool.request.callCount).to.equal(0);

      // We expect that getReference was called with the given url
      expect(bundle.getReference.calledWith("/test/url")).to.be.true;
    });

    it("attempts to call redis when the bundle is in record mode", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      const hours = new Map();
      sandbox.spy(bundle, "getReference");
      sandbox.stub(bundle, "recordBundleSource");

      await fetchHourly("/test/url", hours, bundle);

      // We should never have called getReference, since the
      // bundle is in record mode.
      expect(bundle.getReference.callCount).to.equal(0);

      // We should have attempted a cache retrieval
      // from redis
      expect(getFromRedis.calledWith("/test/url")).to.be.true;
    });

    it("records the fetched data when bundle is in record mode", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      const hours = new Map();
      basicResponse.body.text.resolves(JSON.stringify(bundleData));
      connectionPool.request.resolves(basicResponse);
      sandbox.spy(bundle, "recordBundleSource");

      await fetchHourly("/test/url", hours, bundle);

      const recordingArgs = bundle.recordBundleSource.firstCall.args;
      const resultData = recordingArgs[2];

      expect(resultData).to.eql(bundleData);
    });
  });

  describe("fetch daily", () => {
    const bundleData = { properties: { periods: [] } };
    it("returns the bundle data if the bundle is present and set to play back", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getReference");
      bundle.getReference.resolves(bundleData);

      await fetchDaily("/test/url", place, bundle);

      // We expect to have never attempted pulling from
      // the redis cache
      expect(getFromRedis.callCount).to.equal(0);

      // We expect to never have made any network request
      // for this data
      expect(connectionPool.request.callCount).to.equal(0);

      // getReference shoul dhave been called with the url
      expect(bundle.getReference.calledWith("/test/url")).to.be.true;
    });

    it("attempts to call redis when the bundle is in record mode", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      sandbox.spy(bundle, "getReference");
      sandbox.stub(bundle, "recordBundleSource");

      await fetchDaily("/test/url", place, bundle);

      // We should never have called getReference, since the
      // bundle is in record mode
      expect(bundle.getReference.callCount).to.equal(0);

      // We should have attempted a cache retrieval
      expect(getFromRedis.calledWith("/test/url")).to.be.true;
    });

    it("records the fetched data when bundle is in record mode", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      basicResponse.body.text.resolves(JSON.stringify(bundleData));
      connectionPool.request.resolves(basicResponse);
      sandbox.spy(bundle, "recordBundleSource");

      await fetchDaily("/test/url", place, bundle);

      const recordingArgs = bundle.recordBundleSource.firstCall.args;
      const resultData = recordingArgs[2];

      expect(resultData).to.eql(bundleData);
    });
  });

  describe("fetch gridpoint", () => {
    const bundleData = { properties: { periods: [] } };
    it("returns the bundle data if the bundle is present and set to play back", async () => {
      const bundle = new Bundle("test");
      const hours = new Map();
      sandbox.stub(bundle, "getReference");
      bundle.getReference.resolves(bundleData);

      await fetchGridpoint("/test/url", place, hours, bundle);

      // We expect to have never attempted to pull from redis
      expect(getFromRedis.callCount).to.equal(0);

      // We expect to never have made a network request
      // for the data
      expect(connectionPool.request.callCount).to.equal(0);

      // We expect that getReference was called with the given url
      expect(bundle.getReference.calledWith("/test/url")).to.be.true;
    });

    it("attempts to call redis when the bundle is in record mode", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      const hours = new Map();
      sandbox.spy(bundle, "getReference");
      sandbox.stub(bundle, "recordBundleSource");

      await fetchGridpoint("/test/url", place, hours, bundle);

      // We should never have called getReference, since the
      // bundle is recording
      expect(bundle.getReference.callCount).to.equal(0);

      // We should have attempted a cache retrieval
      expect(getFromRedis.calledWith("/test/url")).to.be.true;
    });

    it("records the fetched data when bundle is in record mode", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      const hours = new Map();
      basicResponse.body.text.resolves(JSON.stringify(bundleData));
      connectionPool.request.resolves(basicResponse);
      sandbox.spy(bundle, "recordBundleSource");

      await fetchGridpoint("/test/url", place, hours, bundle);

      const recordingArgs = bundle.recordBundleSource.firstCall.args;
      const resultData = recordingArgs[2];

      expect(resultData).to.eql(bundleData);
    });
  });
});
