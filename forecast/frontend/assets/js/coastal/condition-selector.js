// Keep the displayed condition in sync with listbox selections.
export function setupConditionSelector() {
  const listbox = document.querySelector("#condition-select--list");
  const selector = document.querySelector("#condition-selector");
  const selectedCondition = document.querySelector("#selected-condition");

  if (!listbox || !selector) return;

  selector.querySelector('[slot="clear-button"]')?.addEventListener(
    "click",
    () => {
      listbox.selectItem(null);
      selector.querySelector('input[name="condition"]').value = "";
    },
    { capture: true },
  );

  listbox.dispatchEvent(
    new Event("change", {
      bubbles: true,
      cancelable: true,
    }),
  );

  listbox.addEventListener("change", () => {
    if (selectedCondition) {
      selectedCondition.textContent = listbox.selection?.textContent ?? "";
    }
  });
}

setupConditionSelector();
