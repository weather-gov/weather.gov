import fs from "node:fs/promises";
import path from "node:path";
import { stub } from "sinon";
import { expect } from "chai";

const exampleHtmlPath = path.join(
  path.dirname(import.meta.filename),
  "data",
  "coastal-index-filter-example.html",
);

let exampleHtml;

describe("Coastal index filter tests", () => {
  before(async () => {
    exampleHtml = await fs.readFile(exampleHtmlPath);
    exampleHtml = exampleHtml.toString();

    await import("../../assets/js/components/combobox/filterable-listbox.js");
    await import("../../assets/js/components/combobox/combobox.js");
    await import("../../assets/js/components/coastalIndexListFilter.js");

    window.HTMLElement.prototype.scrollIntoView = stub();
  });

  beforeEach(() => {
    // Set the body innerHTML to the loaded example file
    document.body.innerHTML = exampleHtml;
  });

  it("Has component registered for the coastal index filter", () => {
    const component = window.customElements.get("wx-coastal-index-list-filter");

    expect(component).to.exist;
  });

  it("Shows all states without a selection", () => {
    const component = document.querySelector("wx-coastal-index-list-filter");
    expect(component.hasAttribute("selected-state")).to.be.false;
    expect(
      document.querySelectorAll(`[data-filter-by="state"]:not(.display-none)`)
        .length,
    ).to.equal(3);
    expect(
      document.querySelectorAll(`[data-filter-by="state"].display-none`).length,
    ).to.equal(0);
  });

  it("Selecting a state filters the view", () => {
    const component = document.querySelector("wx-coastal-index-list-filter");
    const listbox = document.getElementById("coastal-state-filter-listbox");
    const pennItem = listbox.querySelector("#PA");

    pennItem.click();

    const visibleElems = document.querySelectorAll(
      `[data-filter-by="state"]:not(.display-none)`,
    );
    const hiddenElems = document.querySelectorAll(
      `[data-filter-by="state"].display-none`,
    );

    expect(listbox.querySelector(`[aria-selected="true"]`).id).to.equal("PA");
    expect(component.getAttribute("selected-state")).to.equal("PA");
    expect(hiddenElems.length).to.equal(2);
    expect(visibleElems.length).to.equal(1);
    expect(visibleElems[0].dataset.stateAbbrev).to.equal("PA");
  });

  it("Clears filter on clicking clear button", () => {
    const component = document.querySelector("wx-coastal-index-list-filter");
    const listbox = document.getElementById("coastal-state-filter-listbox");
    const clearButton = document.querySelector(
      `#coastal-state-filter-combobox [slot="clear-button"]`,
    );
    const southCarolinaItem = listbox.querySelector("#SC");

    southCarolinaItem.click();

    expect(listbox.querySelector(`[aria-selected="true"]`).id).to.equal("SC");
    expect(component.getAttribute("selected-state")).to.equal("SC");

    clearButton.click();

    const visibleElems = document.querySelectorAll(
      `[data-filter-by="state"]:not(.display-none)`,
    );
    const hiddenElems = document.querySelectorAll(
      `[data-filter-by="state"].display-none`,
    );
    expect(component.hasAttribute("selected-state")).to.be.false;
    expect(visibleElems.length).to.equal(3);
    expect(hiddenElems.length).to.equal(0);
  });
});
