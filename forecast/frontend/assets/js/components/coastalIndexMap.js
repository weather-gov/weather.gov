import { decodeGeobuf, fetchGeobuf } from "./geobuf.js";
import {
  addExpandControl,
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
      fitToLayer(map, selection, {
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
