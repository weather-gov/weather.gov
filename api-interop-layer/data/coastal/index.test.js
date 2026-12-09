import { expect } from "chai";
import quibble from "quibble";
import sinon from "sinon";

describe("coastal zone forecast", () => {
  let sandbox, getFromRedis, saveToRedis, request, getCoastalForecast;
  const forecastUrl = "/zones/forecast/ANZ531/forecast";
  const periods = [{ name: "Tonight", detailedForecast: "North winds." }];
  const forecast = {
    properties: { updated: "2026-12-04T13:31:00-05:00", periods },
  };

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
    ({ getCoastalForecast } = await import("./index.js"));
  });

  beforeEach(() => {
    sandbox.reset();
    request.withArgs(sinon.match.any, forecastUrl).resolves([forecast]);
  });

  after(async () => {
    sandbox.restore();
    await quibble.reset();
  });

  it("fetches only the forecast and caches it with the default TTL", async () => {
    const result = await getCoastalForecast("anz531");
    expect(result).to.deep.equal(forecast.properties);
    expect(getFromRedis.calledOnceWithExactly(forecastUrl)).to.be.true;
    expect(request.calledOnceWithExactly(sinon.match.any, forecastUrl)).to.be
      .true;
    expect(
      saveToRedis.calledOnceWithExactly(forecastUrl, forecast.properties, 3600),
    ).to.be.true;
  });

  it("uses the upstream s-maxage for the forecast cache TTL", async () => {
    request
      .withArgs(sinon.match.any, forecastUrl)
      .resolves([forecast, { "cache-control": "public, s-maxage=900" }]);

    await getCoastalForecast("ANZ531");

    expect(saveToRedis.calledWith(forecastUrl, forecast.properties, 900)).to.be
      .true;
  });

  it("uses the cached forecast without requesting or caching it again", async () => {
    getFromRedis.withArgs(forecastUrl).resolves(forecast.properties);
    const result = await getCoastalForecast("ANZ531");
    expect(result).to.deep.equal(forecast.properties);
    expect(getFromRedis.calledOnceWithExactly(forecastUrl)).to.be.true;
    expect(request.called).to.be.false;
    expect(saveToRedis.called).to.be.false;
  });

  it("returns the error when the forecast request fails", async () => {
    const error = new Error("unavailable");
    request.withArgs(sinon.match.any, forecastUrl).rejects(error);
    const result = await getCoastalForecast("ANZ531");
    expect(result).to.equal(error);
    expect(result.error).to.be.true;
    expect(saveToRedis.called).to.be.false;
  });

  it("handles empty forecast responses and missing periods", async () => {
    for (const data of [null, {}, { properties: {} }]) {
      request.withArgs(sinon.match.any, forecastUrl).resolves([data]);
      const result = await getCoastalForecast("ANZ531");
      expect(result).to.deep.equal({});
    }
  });

  it("returns an empty object when cached forecast periods are missing", async () => {
    getFromRedis.withArgs(forecastUrl).resolves({ properties: {} });
    expect(await getCoastalForecast("ANZ531")).to.deep.equal({
      properties: {},
    });
    expect(request.called).to.be.false;
  });

  it("propagates upstream 403 and 504 errors for the route to handle", async () => {
    for (const statusCode of [403, 504]) {
      const error = new Error("upstream failure");
      error.cause = { statusCode };
      request.withArgs(sinon.match.any, forecastUrl).rejects(error);
      try {
        await getCoastalForecast("ANZ531");
        expect.fail("expected an upstream error");
      } catch (err) {
        expect(err).to.equal(error);
      }
    }
  });
});
