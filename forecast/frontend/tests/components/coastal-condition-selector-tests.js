import { expect } from "chai";
import { setupConditionSelector } from "../../assets/js/coastal/condition-selector.js";

describe("coastal condition selector", () => {
  let listbox, input, selectedCondition;

  before(async () => {
    await import("../../assets/js/components/combobox/combobox.js");
    await import("../../assets/js/components/combobox/filterable-listbox.js");
  });

  beforeEach(async () => {
    document.body.innerHTML = `
      <wx-combobox id="condition-selector">
        <input id="condition-select" slot="input" data-value-for="condition" value="Air temperature (°F)">
        <input type="hidden" name="condition" value="air_temperature">
        <button slot="clear-button"></button>
        <button slot="toggle-button"></button>
        <wx-filterable-listbox slot="popup" id="condition-select--list">
          <div role="option" data-value="air_temperature" aria-selected="true">Air temperature (°F)</div>
          <div role="option" data-value="wave_height" aria-selected="false">Wave Height (ft)</div>
          <div role="option" data-value="wind_speed" aria-selected="false">Wind Speed (kts)</div>
        </wx-filterable-listbox>
      </wx-combobox>
      <span id="selected-condition">Air temperature (°F)</span>`;
    setupConditionSelector();
    listbox = document.querySelector("#condition-select--list");
    input = document.querySelector("#condition-select");
    selectedCondition = document.querySelector("#selected-condition");
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("starts with the first condition selected", () => {
    expect(listbox.selection.textContent).to.equal("Air temperature (°F)");
    expect(input.value).to.equal("Air temperature (°F)");
    expect(selectedCondition.textContent).to.equal("Air temperature (°F)");
  });

  it("updates the display and value when an option is clicked", () => {
    listbox.querySelector('[data-value="wave_height"]').click();
    expect(input.value).to.equal("Wave Height (ft)");
    expect(document.querySelector('input[name="condition"]').value).to.equal(
      "wave_height",
    );
    expect(selectedCondition.textContent).to.equal("Wave Height (ft)");
  });

  it("filters while typing and updates only when a filtered option is selected", () => {
    input.value = "wind";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(listbox.querySelectorAll('[role="option"]')).to.have.length(1);
    expect(selectedCondition.textContent).to.equal("Air temperature (°F)");
    listbox.querySelector('[data-value="wind_speed"]').click();
    expect(selectedCondition.textContent).to.equal("Wind Speed (kts)");
    expect(document.querySelector('input[name="condition"]').value).to.equal(
      "wind_speed",
    );
  });

  it("updates when an option is selected with the keyboard", () => {
    input.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "ArrowDown" }),
    );
    input.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "ArrowDown" }),
    );
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter" }));
    expect(selectedCondition.textContent).to.equal("Wave Height (ft)");
  });

  // Clearing a selected, filtered list.
  it("clears the selection and does not restore it after filtering or blur", () => {
    input.focus();
    input.value = "wind";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector('#condition-selector [slot="clear-button"]').click();

    expect(input.value).to.equal("");
    expect(document.querySelector('input[name="condition"]').value).to.equal(
      "",
    );
    expect(listbox.selection).to.be.null;
    expect(selectedCondition.textContent).to.equal("");
    expect(listbox.querySelectorAll('[role="option"]')).to.have.length(3);

    input.value = "air";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(listbox.selection).to.be.null;
    input.blur();
    expect(input.value).to.equal("air");

    listbox.querySelector('[data-value="air_temperature"]').click();
    expect(input.value).to.equal("Air temperature (°F)");
    expect(document.querySelector('input[name="condition"]').value).to.equal(
      "air_temperature",
    );
  });

  it("clears a newly selected condition", () => {
    listbox.querySelector('[data-value="wave_height"]').click();
    document.querySelector('#condition-selector [slot="clear-button"]').click();
    expect(input.value).to.equal("");
    expect(listbox.selection).to.be.null;
    expect(document.querySelector('input[name="condition"]').value).to.equal(
      "",
    );
    expect(selectedCondition.textContent).to.equal("");
  });
});
