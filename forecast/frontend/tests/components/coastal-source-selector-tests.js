import { expect } from "chai";

// AI-assisted: exercise the initially empty observation-source combobox.
describe("coastal observation source selector", () => {
  let input, listbox, hiddenInput;

  before(async () => {
    await import("../../assets/js/components/combobox/combobox.js");
    await import("../../assets/js/components/combobox/filterable-listbox.js");
  });

  beforeEach(async () => {
    document.body.innerHTML = `
      <wx-combobox id="observation-sources-selector">
        <input id="observation-sources-select" slot="input" data-value-for="observation_source" placeholder="- Select -" value="">
        <input type="hidden" name="observation_source" value="">
        <button type="button" hidden class="empty" slot="clear-button"></button>
        <button type="button" slot="toggle-button"></button>
        <wx-filterable-listbox slot="popup" id="observation-sources-select--list">
          <div role="option" data-value="SDHN4" aria-selected="false">Sandy Hook</div>
          <div role="option" data-value="ABC123" aria-selected="false">A Different Source</div>
        </wx-filterable-listbox>
      </wx-combobox>`;
    input = document.querySelector("#observation-sources-select");
    hiddenInput = document.querySelector('input[name="observation_source"]');
    listbox = document.querySelector("#observation-sources-select--list");
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("starts empty with a placeholder and no selected option", () => {
    expect(input.value).to.equal("");
    expect(input.placeholder).to.equal("- Select -");
    expect(hiddenInput.value).to.equal("");
    expect(listbox.selection).to.be.null;
  });

  it("selects a source after filtering", () => {
    input.value = "different";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(listbox.querySelectorAll('[role="option"]')).to.have.length(1);
    listbox.querySelector('[data-value="ABC123"]').click();
    expect(input.value).to.equal("A Different Source");
    expect(hiddenInput.value).to.equal("ABC123");
  });
});
