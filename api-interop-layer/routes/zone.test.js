import { expect } from "chai";
import quibble from "quibble";
import sinon from "sinon";

describe("route: zone", () => {
  let route, getZoneInfo;

  before(async () => {
    getZoneInfo = sinon.stub();
    await quibble.esm("../data/zones/index.js", { getZoneInfo });
    route = await import("./zone.js");
  });

  beforeEach(() => getZoneInfo.reset());
  after(async () => quibble.reset());

  it("returns the zone resource and passes through the zone ID", async () => {
    const data = { observationStations: [], cwa: ["ABC"] };
    getZoneInfo.resolves(data);
    expect(await route.handler({ params: { zoneId: "anz531" } })).to.deep.equal(
      {
        data,
      },
    );
    expect(getZoneInfo.calledOnceWithExactly("anz531")).to.be.true;
  });

  it("returns 502 when the zone is unavailable", async () => {
    const error = new Error("unavailable");
    error.error = true;
    getZoneInfo.resolves(error);
    expect(await route.handler({ params: { zoneId: "ANZ531" } })).to.deep.equal(
      {
        status: 502,
        data: { error: "unavailable" },
        error: "unavailable",
      },
    );
  });

  it("preserves the upstream status when the zone is not found", async () => {
    const error = new Error("Request failed: 404");
    error.cause = { statusCode: 404 };
    error.error = true;
    getZoneInfo.resolves(error);
    expect(await route.handler({ params: { zoneId: "ANZ531" } })).to.deep.equal(
      {
        status: 404,
        data: { error: "Request failed: 404" },
        error: "Request failed: 404",
      },
    );
  });

  it("maps upstream 403 and 504 errors and rethrows unexpected errors", async () => {
    for (const [upstream, status] of [
      [403, 429],
      [504, 504],
    ]) {
      const error = new Error("upstream failure");
      error.cause = { statusCode: upstream };
      getZoneInfo.rejects(error);
      expect(
        await route.handler({ params: { zoneId: "ANZ531" } }),
      ).to.deep.equal({ status, error });
    }
    const error = new Error("unexpected");
    getZoneInfo.rejects(error);
    try {
      await route.handler({ params: { zoneId: "ANZ531" } });
      expect.fail("expected unexpected error");
    } catch (err) {
      expect(err).to.equal(error);
    }
  });
});
