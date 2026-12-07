import {
  addZoomControls,
  createBaseMap,
  fitToLayer,
  shiftAleutians,
  showMapError,
} from "./map.js";
import { checkForLeaflet } from "./util.js";

const MAP_ID = "wx_coastal_alert_map";

const { trans } = JSON.parse(
  document.getElementById("coastal-alerts-metadata").textContent,
);

const setupCoastalMap = () => {
  try {
    const zoneShape = JSON.parse(
      document.getElementById("coastal-zone-shape").textContent,
    );
    shiftAleutians(zoneShape);

    const map = createBaseMap(MAP_ID, { zoomControl: false });
    addZoomControls(map, {
      zoomInTitle: trans.map_zoom_in_title,
      zoomOutTitle: trans.map_zoom_out_title,
    });

    const boundary = window.L.geoJSON(zoneShape, {
      style: {
        color: "#11181D",
        weight: 3,
        opacity: 1,
        fillColor: "#FFFFFF",
        fillOpacity: 0.3,
      },
    });
    if (boundary.getBounds().isValid()) {
      fitToLayer(map, boundary);
    }
    boundary.addTo(map);
  } catch {
    showMapError(MAP_ID);
  }
};

checkForLeaflet(setupCoastalMap);
