import { makeListFromResult } from "./combobox/location-listbox.js";
import { decodeGeobuf, fetchGeobuf } from "./geobuf.js";
import {
  addExpandControl,
  addLocationMarker,
  addZoomControls,
  createBaseMap,
  fitToLayer,
  hideMapLoader,
  shiftAleutiansFeatures,
  showMapError,
} from "./map.js";
import { checkForLeaflet } from "./util.js";

const MAP_ID = "wx_coastal_index_map";

// Hawaii to Maine, with the Aleutians shifted west of -180
const US_BOUNDS = [
  [18, -190],
  [72, -66],
];

// Tip of the location_on glyph sits at y=22 of its 24 viewBox
const PIN_ICON = {
  className: "wx-location-pin",
  html: `<svg class="wx-location-pin__icon display-block width-full height-full"><use xlink:href="/public/images/uswds/sprite.svg#location_on"></use></svg>`,
  iconSize: [36, 36],
  iconAnchor: [18, 33],
};

// Point and county URLs end in /{lat}/{lon}
const URL_LAT_LON = /\/(-?[\d.]+)\/(-?[\d.]+)\/?$/;

const ZONE_CODE = /^[A-Z]{2,3}\d{0,3}$/;
const ZONE_URL = /\/coastal\/(\w+)\/overview\/$/;
const MAX_ZONE_RESULTS = 8;

const meta = JSON.parse(
  document.getElementById("coastal-index-metadata").textContent,
);
const { trans } = meta;

// Kick off at module load so the fetch overlaps the Leaflet script load
const zonesRequest = fetchGeobuf("/wx/coastal/zones/");

/** Initialize the coastal zone map after Leaflet has loaded */
const setupCoastalIndexMap = async () => {
  try {
    const L = window.L;

    // Basemap loads while the zones download
    const map = createBaseMap(MAP_ID, { zoomControl: false });
    addZoomControls(map, {
      zoomInTitle: trans.map_zoom_in_title,
      zoomOutTitle: trans.map_zoom_out_title,
    });
    addExpandControl(map, {
      expandTitle: trans.map_expand_title,
      collapseTitle: trans.map_collapse_title,
      onToggle: (container) => {
        container.classList.toggle("wx-coastal-index-map-container__expanded");
      },
    });
    // Leaflet drops a hash zoom that lands mid-animation
    map.fitBounds(US_BOUNDS, { animate: false });

    // Leaflet adopts the template button so locationSearch.js keeps its handler
    const locate = document.querySelector(".wx-coastal-index-map-locate");
    if (locate.querySelector("button")) {
      L.DomEvent.disableClickPropagation(locate);
      const LocateControl = L.Control.extend({
        options: { position: "topright" },
        onAdd: () => locate,
      });
      new LocateControl().addTo(map);
    }

    const searchForm = document.getElementById("coastal-map-search");
    const combobox = searchForm.querySelector("wx-combobox");
    const listbox = searchForm.querySelector("wx-location-listbox");
    const clearButton = combobox.querySelector('[slot="clear-button"]');

    let pin = null;
    const removePin = () => {
      pin?.remove();
      pin = null;
    };
    const showLocation = (lat, lon) => {
      removePin();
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

    const zones = decodeGeobuf(await zonesRequest);
    shiftAleutiansFeatures(zones);

    const container = document.getElementById(MAP_ID).parentElement;
    const card = container.querySelector(".wx-coastal-index-map-card");
    const cardName = card.querySelector(".wx-coastal-index-map-card__name");
    const cardLink = card.querySelector(".wx-coastal-index-map-card__link");
    cardLink.textContent = trans.map_card_link;

    let selection = null;
    const clearSelection = () => {
      selection?.remove();
      selection = null;
    };

    // White casing keeps the outline readable on any basemap
    const selectZone = (feature) => {
      clearSelection();
      selection = L.featureGroup([
        L.geoJSON(feature, {
          interactive: false,
          style: { className: "wx-coastal-zone--selected-casing", fill: false },
        }),
        L.geoJSON(feature, {
          interactive: false,
          style: { className: "wx-coastal-zone--selected", fill: false },
        }),
      ]).addTo(map);

      cardName.textContent = feature.properties.name;
      cardLink.href = `/forecast/marine/coastal/${feature.properties.id}/overview/`;
      card.classList.remove("display-none");

      // Card height varies with name length, measure it after it opens
      const cardOverlap =
        container.getBoundingClientRect().bottom -
        card.getBoundingClientRect().top;
      const searchOverlap =
        searchForm.getBoundingClientRect().bottom -
        container.getBoundingClientRect().top;
      fitToLayer(map, selection, {
        paddingTopLeft: [15, searchOverlap + 15],
        paddingBottomRight: [15, cardOverlap + 15],
      });

      // Shareable URL without a history entry per click
      window.history.replaceState(null, "", `#${feature.properties.id}`);
    };

    L.geoJSON(zones, {
      style: { className: "wx-coastal-zone" },
      onEachFeature: (feature, layer) => {
        layer.on("click", () => selectZone(feature));
      },
    }).addTo(map);

    hideMapLoader();

    // e.g. #PKZ813 selects that zone
    const zonesById = new Map(
      zones.features.map((feature) => [feature.properties.id, feature]),
    );
    const selectZoneFromHash = () => {
      const zoneId = window.location.hash.slice(1).toUpperCase();
      const feature = zonesById.get(zoneId);
      if (feature) {
        selectZone(feature);
      }
    };
    selectZoneFromHash();
    window.addEventListener("hashchange", selectZoneFromHash);

    const zoneHeading = listbox.querySelector('[role="heading"].coastal-zones');
    const zoneGroup = listbox.querySelector('[role="group"].coastal-zones');
    const showZoneResults = (text) => {
      const code = text.trim().toUpperCase();
      const matches = ZONE_CODE.test(code)
        ? zones.features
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

    card
      .querySelector(".wx-coastal-index-map-card__close")
      .addEventListener("click", () => {
        card.classList.add("display-none");
        clearSelection();
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
      });

    // Map has zero size while its tab panel is hidden
    window.addEventListener("wx-tab-focused", (e) => {
      if (e.detail.id === "coastal-toggle-map") {
        map.invalidateSize();
      }
    });
  } catch (error) {
    console.error("Error loading coastal zone map:", error);
    showMapError(MAP_ID);
  }
};

checkForLeaflet(setupCoastalIndexMap);
