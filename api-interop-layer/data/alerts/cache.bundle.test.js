import sinon from "sinon";
import quibble from "quibble";
import { expect } from "chai";
import { Bundle } from "../bundles/BundleCache.js";

describe("AlertsCache with bundle tests", () => {
  let alertsCache, processTimestamps, getDB, sandbox, AlertsCache;
  before(async () => {
    sandbox = sinon.createSandbox();
    getDB = () => global.test.database;

    processTimestamps = sinon.stub();

    await quibble.esm("../db.js", {}, getDB);
    await quibble.esm("../bundles/timestamp-utils.js", { processTimestamps });

    const mod = await import("./cache.js");
    AlertsCache = mod.AlertsCache;
  });

  beforeEach(() => {
    // Throw if there are any un-mocked database calls. We want to catch
    // those because they aren't being controlled for or tested.
    global.test.database.query.rejects(new Error("Unexpected query"));

    // Init the alerts cache
    alertsCache = new AlertsCache();
    alertsCache.db = global.test.database;

    // Reset the sandbox
    sandbox.resetBehavior();
    sandbox.resetHistory();
  });

  after(async () => {
    sandbox.restore();
    await quibble.reset();
  });

  describe("#getAlertsForCountyFIPS", () => {
    let testFips = 55555;
    let testBundleId = 55;
    it("when a bundle is set to play, queries the alerts with the given bundleId", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.resolves(testBundleId);
      global.test.database.query.resolves({ rows: [] });

      await alertsCache.getAlertsForCountyFIPS(testFips, bundle);

      expect(
        global.test.database.query.calledWith(
          sinon.match.string,
          sinon.match.array.deepEquals([testFips, testBundleId]),
        ),
      ).to.be.true;
    });

    it("returns an error object if there is a bundle and it cannot get its id", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.resolves(null);
      global.test.database.query.resolves({ rows: [] });

      const expected = [{ error: true }];

      const actual = await alertsCache.getAlertsForCountyFIPS(testFips, bundle);

      expect(actual).to.eql(expected);
    });

    it("attempts to record the resulting alert ids, if the bundle is set to record", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.resolves(testBundleId);
      sandbox.stub(bundle, "recordAlerts");
      global.test.database.query.resolves({
        rows: [
          { alertjson: { a: "hello" }, id: 1 },
          { alertjson: { a: "hello2" }, id: 2 },
          { alertjson: { a: "hello3" }, id: 3 },
        ],
      });

      const result = await alertsCache.getAlertsForCountyFIPS(testFips, bundle);

      // We expect that the bundle attempted to record the ids that resulted
      // from the cache db query
      const expectedIds = [1, 2, 3];
      expect(bundle.recordAlerts.calledWith(expectedIds)).to.be.true;

      // We expect that the result of this call is an array of alertjson values
      const expectedResult = [{ a: "hello" }, { a: "hello2" }, { a: "hello3" }];
      expect(result).to.eql(expectedResult);
    });
  });

  describe("#getIntersectingAlertsForPoint", () => {
    let [lat, lon] = [3, 4];
    it("if a bundle is set for playback, it queries with the bundle information instead of live information", async () => {
      const bundle = new Bundle("test");
      global.test.database.query.resolves({ rows: [] });

      await alertsCache.getIntersectingAlertsForPoint(lat, lon, bundle);

      expect(
        global.test.database.query.calledWith(
          sinon.match(/weathergov_bundle_alert_sources/),
          sinon.match.array.deepEquals(["test", lat, lon]),
        ),
      ).to.be.true;
    });

    it("processes the timestamps when returning bundled query data", async () => {
      const bundle = new Bundle("test");
      global.test.database.query.resolves({
        rows: [{ alertjson: true }, { alertjson: true }],
      });

      await alertsCache.getIntersectingAlertsForPoint(lat, lon, bundle);

      expect(processTimestamps.callCount).to.equal(2);
    });

    it("if the bundle is set to record, we attempt to record the resulting ids", async () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;
      sandbox.stub(bundle, "recordAlerts");
      global.test.database.query.resolves({
        rows: [
          { alertjson: true, id: 5 },
          { alertjson: true, id: 6 },
        ],
      });

      await alertsCache.getIntersectingAlertsForPoint(lat, lon, bundle);

      expect(bundle.recordAlerts.calledWith([5, 6])).to.be.true;
    });
  });
});
