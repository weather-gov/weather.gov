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

  describe("#getBundleId", () => {
    it("responds with null if there is no matching id", async () => {
      mockDBClient.query.resolves({ rows: [] });
      const bundle = new Bundle("test");

      const result = await bundle.getBundleId();

      expect(result).to.be.null;
    });

    it("responds with the id from the first query result row, if there are rows", async () => {
      mockDBClient.query.resolves({
        rows: [{ id: "the-id" }],
      });
      const bundle = new Bundle("test");

      const result = await bundle.getBundleId();

      expect(result).to.equal("the-id");
    });
  });

  describe("#recordBundleSource", () => {
    it("if the retrieved bundleId is null, attempts to create the bundle", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.onFirstCall().resolves(null);
      bundle.getBundleId.onSecondCall().resolves(1);
      sandbox.spy(bundle, "createBundle");

      await bundle.recordBundleSource("/test/url", "test-type", {
        data: "data",
      });

      expect(bundle.createBundle.callCount).to.equal(1);
    });

    it("if the retrieved bundle id is null, and the create operation fails, it throws an error", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.onFirstCall().resolves(null);
      bundle.getBundleId.onSecondCall().resolves(null);

      try {
        await bundle.recordBundleSource("/test/url", "test-type", {
          data: "data",
        });
        expect.fail("Expected an error to be thrown, but wasn't");
      } catch (e) {
        expect(e).to.be.an("error");
        expect(e.message).to.include("Could not record bundle");
        expect(e.message).to.include("test");
      }
    });

    it("replaces the timestamps in the data before saving", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.resolves(1);
      const exampleData = {
        timestamp: "2026-12-08T10:44:00-05:00",
      };
      mockDBClient.query.resolves(exampleData);

      await bundle.recordBundleSource("/test/url", "test-type", exampleData);

      const firstCallArgs = mockDBClient.query.firstCall.args;
      const dataWithModifiedTimestamp = firstCallArgs[1][2];

      // The timestamp should have been modified to the relative format
      expect(dataWithModifiedTimestamp.timestamp).to.include("date:now");
      expect(dataWithModifiedTimestamp.timestamp).to.not.include(
        exampleData.timestamp,
      );
    });

    it("Normalizes the url before recording the bundle", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.resolves(1);
      mockDBClient.query.resolves({});

      await bundle.recordBundleSource("/test/url", "test-url", {});

      const firstCallArgs = mockDBClient.query.firstCall.args;
      const passedUrl = firstCallArgs[1][0];

      expect(passedUrl).to.equal("test/url");
    });

    it("Adds recorded endpoint urls to the bundle object's list of recorded endpoints", async () => {
      const bundle = new Bundle("test");
      sandbox.stub(bundle, "getBundleId");
      bundle.getBundleId.resolves(1);
      mockDBClient.query.resolves(true);

      await bundle.recordBundleSource("/test/url", "test-type", {});

      expect(bundle.recordedEndpoints).to.include("/test/url");
    });
  });

  describe("#shouldPlayback", () => {
    it("is set to true if recording is set to false", () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = false;

      expect(bundle.shouldPlayback).to.be.true;
    });

    it("is set to false if recording is set to true", () => {
      const bundle = new Bundle("test");
      bundle.shouldRecord = true;

      expect(bundle.shouldPlayback).to.be.false;
    });
  });
});
