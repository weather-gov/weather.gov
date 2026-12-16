import { createAlertMap } from "./alertMap.js";
import { setupCoastalMapSearch } from "./coastalMapSearch.js";
import { decodeGeobuf, fetchGeobuf } from "./geobuf.js";
import {
  addLocateControl,
  addSelectedZoneOutline,
  fitToLayer,
  hideMapLoader,
  shiftAleutiansFeatures,
  shiftAntimeridian,
  showMapError,
} from "./map.js";
import { checkForLeaflet } from "./util.js";

const MAP_ID = "wx_coastal_forecast_map";

const NEARBY_ZONE_STYLE = {
  className: "wx-coastal-zone wx-coastal-zone--nearby",
};

const meta = JSON.parse(
  document.getElementById("coastal-forecast-metadata").textContent,
);
const { trans } = meta;

// Kick off at module load so the fetch overlaps the Leaflet script load
const zonesRequest = fetchGeobuf("/wx/coastal/zones/");

/** Initialize the coastal forecast zone map after Leaflet has loaded */
const setupCoastalForecastMap = async () => {
  try {
    const L = window.L;

    const zoneShape = JSON.parse(
      document.getElementById("coastal-zone-shape").textContent,
    );
    // Zones layer sits west of -180, the page zone moves with it even when it doesn't straddle
    shiftAntimeridian(zoneShape);

    // Basemap and page zone load while the zones download
    const { map, outlineLayer } = createAlertMap({
      elementId: MAP_ID,
      name: "coastal",
      maxZoom: 18,
      outline: zoneShape,
      alerts: [],
      autoPan: false,
      zoomOutTitle: trans.map_zoom_out_title,
      zoomInTitle: trans.map_zoom_in_title,
      expandTitle: trans.map_expand_title,
      collapseTitle: trans.map_collapse_title,
      outlineStyle: NEARBY_ZONE_STYLE,
      onExpandToggle: (container) => {
        container.classList.toggle("wx-radar-container__expanded");
      },
    });

    const container = document.getElementById(MAP_ID).parentElement;
    addLocateControl(
      map,
      container.querySelector(".wx-coastal-index-map-locate"),
    );

    const { searchForm, addZoneSearch } = setupCoastalMapSearch(map, trans);

    const zones = decodeGeobuf(await zonesRequest);
    shiftAleutiansFeatures(zones);

    const card = container.querySelector(".wx-coastal-index-map-card");
    const cardName = card.querySelector(".wx-coastal-index-map-card__name");
    const cardLink = card.querySelector(".wx-coastal-index-map-card__link");
    cardLink.textContent = trans.map_card_link;

    let selection = null;
    const moveSelection = (feature) => {
      selection?.remove();
      selection = addSelectedZoneOutline(map, feature);
    };

    // Same padding as the index map so the search bar and card don't cover the zone
    const fitClearOfOverlays = (layer) => {
      const cardOverlap = card.classList.contains("display-none")
        ? 0
        : container.getBoundingClientRect().bottom -
          card.getBoundingClientRect().top;
      const searchOverlap =
        searchForm.getBoundingClientRect().bottom -
        container.getBoundingClientRect().top;
      fitToLayer(map, layer, {
        paddingTopLeft: [15, searchOverlap + 15],
        paddingBottomRight: [15, cardOverlap + 15],
      });
    };

    const resetSelection = () => {
      card.classList.add("display-none");
      moveSelection(zoneShape);
      fitClearOfOverlays(outlineLayer);
    };

    const selectZone = (feature) => {
      moveSelection(feature);

      cardName.textContent = feature.properties.name;
      cardLink.href = `/forecast/marine/coastal/${feature.properties.id}/overview/`;
      card.classList.remove("display-none");

      // Card height varies with name length, measure it after it opens
      fitClearOfOverlays(selection);
    };

    outlineLayer.on("click", resetSelection);
    L.geoJSON(zones, {
      style: NEARBY_ZONE_STYLE,
      filter: (feature) => feature.properties.id !== meta.zone_id,
      onEachFeature: (feature, layer) => {
        layer.on("click", () => selectZone(feature));
      },
    }).addTo(map);

    // Drawn after the zones so their edges don't cover it
    moveSelection(zoneShape);
    fitClearOfOverlays(outlineLayer);
    hideMapLoader();

    // Searching the page zone resets like clicking it
    addZoneSearch(
      new Map(
        zones.features.map((feature) => [feature.properties.id, feature]),
      ),
      (feature) =>
        feature.properties.id === meta.zone_id
          ? resetSelection()
          : selectZone(feature),
      // Pin keeps the view, resetSelection zooms back to the page zone
      () => {
        card.classList.add("display-none");
        selection?.remove();
        selection = null;
      },
    );

    card
      .querySelector(".wx-coastal-index-map-card__close")
      .addEventListener("click", resetSelection);
  } catch (error) {
    console.error("Error loading coastal forecast map:", error);
    showMapError(MAP_ID);
  }
};

checkForLeaflet(setupCoastalForecastMap);
