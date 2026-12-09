import { expect } from "chai";
import quibble from "quibble";
import sinon from "sinon";

describe("forecast zone", () => {
  let sandbox, getFromRedis, saveToRedis, request, getZoneInfo;
  const url = "/zones/forecast/ANZ531";
  const zone = { properties: { observationStations: [], cwa: ["LWX"] } };

  before(async () => {
    sandbox = sinon.createSandbox();
    getFromRedis = sandbox.stub();
    saveToRedis = sandbox.stub();
    request = sandbox.stub();
    await quibble.esm("../../redis.js", { getFromRedis, saveToRedis });
    await quibble.esm("../connectionPool.js", {}, {});
    await quibble.esm("../../util/request.js", {
      requestJSONWithHeaders: request,
    });
    ({ getZoneInfo } = await import("./index.js"));
  });

  beforeEach(() => {
    sandbox.reset();
    request.resolves([zone, { "cache-control": "s-maxage=300" }]);
  });

  after(async () => {
    sandbox.restore();
    await quibble.reset();
  });

  it("normalizes the ID and caches the upstream resource with its TTL", async () => {
    expect(await getZoneInfo("anz531")).to.deep.equal(zone.properties);
    expect(request.calledOnceWithExactly(sinon.match.any, url)).to.be.true;
    expect(saveToRedis.calledOnceWithExactly(url, zone.properties, 300)).to.be
      .true;
  });

  it("returns valid cached data without another request", async () => {
    getFromRedis.withArgs(url).resolves(zone.properties);
    expect(await getZoneInfo("ANZ531")).to.deep.equal(zone.properties);
    expect(request.called).to.be.false;
  });

  it("returns an error object for ordinary upstream failures", async () => {
    request.rejects(new Error("unavailable"));
    const result = await getZoneInfo("ANZ531");

    expect(result).to.be.instanceOf(Error);
    expect(result.message).to.equal("unavailable");
    expect(result.error).to.be.true;
  });

  it("propagates upstream 403 and 504 errors", async () => {
    for (const statusCode of [403, 504]) {
      const error = new Error("upstream failure");
      error.cause = { statusCode };
      request.rejects(error);

      let actualError;
      try {
        await getZoneInfo("ANZ531");
      } catch (err) {
        actualError = err;
      }

      expect(actualError).to.exist;
      expect(actualError.cause.statusCode).to.equal(statusCode);
    }
  });
});
