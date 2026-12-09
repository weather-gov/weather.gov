import { expect } from "chai";
import quibble from "quibble";
import sinon from "sinon";

describe("route: coastal forecast", () => {
  let route, getCoastalForecast;

  before(async () => {
    getCoastalForecast = sinon.stub();
    await quibble.esm("../data/coastal/index.js", {
      getCoastalForecast,
    });
    route = await import("./coastal-forecast.js");
  });

  beforeEach(() => getCoastalForecast.reset());
  after(async () => quibble.reset());

  it("accepts zone IDs but not path fragments", () => {
    const pattern = new RegExp(route.schema.params.properties.zoneId.pattern);
    expect(pattern.test("ANZ531")).to.be.true;
    expect(pattern.test("anz531")).to.be.true;
    expect(pattern.test("ANZ531/forecast")).to.be.false;
  });

  it("passes the zone ID to the data fetcher", async () => {
    const data = {
      properties: {
        updated: "2026-12-04T13:31:00-05:00",
        periods: [{ name: "Tonight", detailedForecast: "North winds." }],
      },
    };
    getCoastalForecast.resolves(data);
    expect(await route.handler({ params: { zoneId: "ANZ531" } })).to.deep.equal(
      { data },
    );
    expect(getCoastalForecast.calledOnceWithExactly("ANZ531")).to.be.true;
  });

  it("returns 502 when the forecast is unavailable", async () => {
    const error = new Error("unavailable");
    error.error = true;
    getCoastalForecast.resolves(error);
    expect(await route.handler({ params: { zoneId: "ANZ531" } })).to.deep.equal(
      {
        status: 502,
        data: { error: "unavailable" },
        error: "unavailable",
      },
    );
  });

  it("preserves the upstream status when the forecast zone is not found", async () => {
    const error = new Error("Request failed: 404");
    error.cause = { statusCode: 404 };
    error.error = true;
    getCoastalForecast.resolves(error);
    expect(await route.handler({ params: { zoneId: "ANZ531" } })).to.deep.equal(
      {
        status: 404,
        data: { error: "Request failed: 404" },
        error: "Request failed: 404",
      },
    );
  });

  it("maps upstream 403 and 504 errors", async () => {
    for (const [upstream, status] of [
      [403, 429],
      [504, 504],
    ]) {
      const error = new Error("upstream failure");
      error.cause = { statusCode: upstream };
      getCoastalForecast.rejects(error);
      expect(
        await route.handler({ params: { zoneId: "ANZ531" } }),
      ).to.deep.equal({ status, error });
    }
  });
});
