// Keep the displayed observation source in sync with listbox selections.
export function setupObservationSourcesSelector() {
  const listbox = document.querySelector("#observation-sources-select--list");
  const selector = document.querySelector("#observation-sources-selector");
  const selectedObservationSource = document.querySelector(
    "#selected-observation-source",
  );

  if (!listbox || !selector) return;

  selector.querySelector('[slot="clear-button"]')?.addEventListener(
    "click",
    () => {
      listbox.selectItem(null);
      selector.querySelector('input[name="observation_source"]').value = "";
    },
    { capture: true },
  );

  listbox.addEventListener("change", () => {
    if (listbox.selection && selectedObservationSource) {
      selectedObservationSource.textContent = listbox.selection.textContent;
    }
  });
}

setupObservationSourcesSelector();
