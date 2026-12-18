class CoastalIndexListFilter extends HTMLElement {
  constructor() {
    super();
    this.handleChangeListbox = this.handleChangeListbox.bind(this);
    this.handleClickClearButton = this.handleClickClearButton.bind(this);
    this.filter = this.filter.bind(this);
  }

  connectedCallback() {
    const combobox = document.getElementById("coastal-state-filter-combobox");
    const listbox = combobox.querySelector("wx-filterable-listbox");
    const clearButton = combobox.querySelector(`[slot="clear-button"]`);

    this.stateListElements = this.querySelectorAll(`[data-filter-by="state"]`);

    combobox.handleInput();

    clearButton.addEventListener("click", this.handleClickClearButton);
    listbox.addEventListener("change", this.handleChangeListbox);
  }

  handleChangeListbox(event) {
    if (event.target.selection) {
      this.setAttribute("selected-state", event.target.selection.id);
    } else {
      this.removeAttribute("selected-state");
    }

    this.filter();
  }

  handleClickClearButton() {
    this.removeAttribute("selected-state");
    this.filter();
  }

  filter() {
    if (!this.stateListElements) return;
    const selectedState = this.getAttribute("selected-state");

    if (selectedState) {
      this.stateListElements.forEach((element) => {
        if (element.dataset.stateAbbrev === selectedState) {
          element.classList.remove("display-none");
        } else {
          element.classList.add("display-none");
        }
      });
    } else {
      this.stateListElements.forEach((element) => {
        element.classList.remove("display-none");
      });
    }
  }
}

if (!window.customElements.get("wx-coastal-index-list-filter")) {
  window.customElements.define(
    "wx-coastal-index-list-filter",
    CoastalIndexListFilter,
  );
}
