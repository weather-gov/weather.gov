import { makeListFromResult } from "./combobox/location-listbox.js";
import { PIN_ICON, addLocationMarker } from "./map.js";

// Point and county URLs end in /{lat}/{lon}
const URL_LAT_LON = /\/(-?[\d.]+)\/(-?[\d.]+)\/?$/;

const ZONE_CODE = /^[A-Z]{2,3}\d{0,3}$/;
const ZONE_URL = /\/coastal\/(\w+)\/overview\/$/;
const MAX_ZONE_RESULTS = 8;

/** Wire the coastal map search bar to place a pin and select zones */
export const setupCoastalMapSearch = (map, trans) => {
  const searchForm = document.getElementById("coastal-map-search");
  const combobox = searchForm.querySelector("wx-combobox");
  const listbox = searchForm.querySelector("wx-location-listbox");
  const clearButton = combobox.querySelector('[slot="clear-button"]');

  let pin = null;
  const removePin = () => {
    pin?.remove();
    pin = null;
  };
  // Set by addZoneSearch, the locate button works before the zones load
  let clearZoneSelection = () => {};
  const showLocation = (lat, lon) => {
    removePin();
    clearZoneSelection();
    // Zones east of 180 sit west of -180 on this map
    const latlng = [lat, lon > 0 ? lon - 360 : lon];
    pin = addLocationMarker(map, latlng, PIN_ICON);
    map.setView(latlng, 7);
  };

  listbox.addEventListener("change", () => {
    const option = listbox.selection;
    if (!option) {
      return;
    }

    // Keyboard Enter selects the "Use my location" option instead of clicking it
    if (option.classList.contains("weathergov-use-browser-location")) {
      listbox.selectItem(null, false);
      combobox.input.value = "";
      clearButton.classList.add("empty");
      option.click();
      return;
    }

    const { lat, lon } = option.dataset;
    const [, urlLat, urlLon] = option.dataset.url?.match(URL_LAT_LON) ?? [];
    if (lat && lon) {
      showLocation(Number(lat), Number(lon));
    } else if (urlLat && urlLon) {
      showLocation(Number(urlLat), Number(urlLon));
    }
  });

  // Clicking the magnifying glass blurs the input, which drops the pseudo-focus
  searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const option =
      listbox.pseudoFocus ??
      listbox.selection ??
      listbox.querySelector('ul [role="option"]');
    if (option) {
      listbox.selectItem(option);
    }
  });

  window.addEventListener("wx-map-location", (e) => {
    combobox.hidePopup();
    listbox.selectItem(null, false);
    combobox.input.value = trans.map_your_location;
    clearButton.classList.remove("empty");
    showLocation(e.detail.lat, e.detail.lon);
  });

  // Combobox empties the input, the view stays put
  clearButton.addEventListener("click", removePin);

  /** Add zone code matches to the results, selecting the zone on pick */
  const addZoneSearch = (zonesById, selectZone, clearSelection) => {
    clearZoneSelection = clearSelection;
    const zoneHeading = listbox.querySelector('[role="heading"].coastal-zones');
    const zoneGroup = listbox.querySelector('[role="group"].coastal-zones');
    const showZoneResults = (text) => {
      const code = text.trim().toUpperCase();
      const matches = ZONE_CODE.test(code)
        ? [...zonesById.values()]
            .filter((feature) => feature.properties.id.startsWith(code))
            .slice(0, MAX_ZONE_RESULTS)
        : [];
      makeListFromResult(
        zoneGroup,
        zoneHeading,
        matches.map(({ properties: { id, name } }) => ({
          text: `${id}: ${name}`,
          url: `/forecast/marine/coastal/${id}/overview/`,
        })),
      );
      zoneHeading.classList.toggle("hidden", !matches.length);
      zoneGroup.classList.toggle("hidden", !matches.length);
    };
    combobox.input.addEventListener("input", () =>
      showZoneResults(combobox.input.value),
    );
    clearButton.addEventListener("click", () => showZoneResults(""));

    listbox.addEventListener("change", () => {
      const [, zoneId] = listbox.selection?.dataset.url?.match(ZONE_URL) ?? [];
      const feature = zonesById.get(zoneId);
      if (feature) {
        removePin();
        selectZone(feature);
      }
    });
  };

  return { searchForm, addZoneSearch };
};
