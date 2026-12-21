import { expect } from "chai";
import quibble from "quibble";
import sinon from "sinon";

describe("route: marine stations", () => {
  let route;
  let fetchMarineStations;

  before(async () => {
    fetchMarineStations = sinon.stub();

    await quibble.esm("../data/obs/marine.js", { fetchMarineStations });

    route = await import("./marine-stations.js");
  });

  beforeEach(() => fetchMarineStations.reset());

  after(async () => quibble.reset());

  it("accepts zone IDs but not path fragments", () => {
    const pattern = new RegExp(route.schema.params.properties.zoneId.pattern);

    expect(pattern.test("ANZ531")).to.be.true;
    expect(pattern.test("anz531")).to.be.true;
    expect(pattern.test("ANZ531/observations")).to.be.false;
  });

  it("returns marine stations and passes through the zone ID", async () => {
    const stations = [
      {
        properties: {
          stationIdentifier: "station1",
          name: "Station #1",
        },
      },
    ];
    fetchMarineStations.resolves(stations);

    expect(await route.handler({ params: { zoneId: "ANZ531" } })).to.deep.equal(
      { data: stations },
    );
    expect(fetchMarineStations.calledOnceWithExactly("ANZ531", null)).to.be
      .true;
  });

  it("returns an empty array when no stations are found", async () => {
    fetchMarineStations.resolves([]);

    expect(await route.handler({ params: { zoneId: "ANZ531" } })).to.deep.equal(
      { data: [] },
    );
  });

  it("returns 502 when marine stations are unavailable", async () => {
    const error = new Error("unavailable");
    error.error = true;
    fetchMarineStations.resolves(error);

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
    fetchMarineStations.resolves(error);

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
      fetchMarineStations.rejects(error);

      expect(
        await route.handler({ params: { zoneId: "ANZ531" } }),
      ).to.deep.equal({ status, error });

      fetchMarineStations.resetBehavior();
    }

    const error = new Error("unexpected");
    fetchMarineStations.rejects(error);

    try {
      await route.handler({ params: { zoneId: "ANZ531" } });
      expect.fail("expected unexpected error");
    } catch (err) {
      expect(err).to.equal(error);
    }
  });
});
