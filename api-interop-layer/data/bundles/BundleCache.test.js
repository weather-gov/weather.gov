import sinon from "sinon";
import { expect } from "chai";
import quibble from "quibble";

describe("Bundle class tests", () => {
  let sandbox, mockDBClient, mockGetDBClient, Bundle;

  before(async () => {
    sandbox = sinon.createSandbox();
    mockDBClient = {
      query: sandbox.stub(),
    };
    mockGetDBClient = async () => {
      return mockDBClient;
    };

    await quibble.esm("../db.js", {}, mockGetDBClient);

    const module = await import("./BundleCache.js");
    Bundle = module.Bundle;
  });

  beforeEach(() => {
    sandbox.resetBehavior();
    sandbox.resetHistory();
  });

  after(async () => {
    sandbox.restore();
    await quibble.reset();
  });

  describe("#getReference (for playback)", () => {
    it("responds with the appropriate error object if the query is empty", async () => {
      mockDBClient.query.resolves({
        rows: [],
      });

      const bundle = new Bundle("test");
      const result = await bundle.getReference("/some/url");

      const expected = new Error(
        `Could not fetch bundle reference for test: /some/url`,
      );
      expected.error = true;

      expect(result.constructor).to.eql(Error);
      expect(result.error).to.be.true;
    });

    it("responds with the first row of data, if there are valid rows of data found", async () => {
      mockDBClient.query.resolves({
        rows: [{ data: { number: 1 } }, { data: { number: 2 } }],
      });
      const bundle = new Bundle("test");

      const expected = { number: 1 };

      const actual = await bundle.getReference("/some/url");

      expect(actual).to.eql(expected);
    });

    it("tracks the retrieved endpoints (used for reporting purposes)", async () => {
      const bundle = new Bundle("test");
      mockDBClient.query.resolves({
        rows: [{ data: { number: 1 } }],
      });

      // Call three times with unique urls
      await bundle.getReference("number/1");
      await bundle.getReference("number/2");
      await bundle.getReference("number/3");

      // Because these calls did not error, we expect the retrievedEndpoitns
      // list to have them all
      const expected = ["number/1", "number/2", "number/3"];

      expect(bundle.retrievedEndpoints).to.eql(expected);
    });

    it("tracks empty endpoints as well as retrieved endpoints", async () => {
      mockDBClient.query.resolves({
        rows: [],
      });

      const bundle = new Bundle("test");

      await bundle.getReference("will/be/empty");

      mockDBClient.query.resolves({
        rows: [{ data: { number: 1 } }],
      });

      await bundle.getReference("will/not/be/empty");

      expect(bundle.retrievedEndpoints).to.eql(["will/not/be/empty"]);
      expect(bundle.emptyEndpoints).to.eql(["will/be/empty"]);
    });
  });
});
