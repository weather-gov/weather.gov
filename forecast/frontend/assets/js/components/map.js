/** True when a geometry has points on both sides of the antimeridian. */
const crossesAntimeridian = ({ coordinates }) => {
  let east = false;
  let west = false;

  const walk = (coords) => {
    if (typeof coords[0] === "number") {
      east ||= coords[0] > 150;
      west ||= coords[0] < -150;
      return;
    }
    coords.forEach(walk);
  };
  walk(coordinates);

  return east && west;
};

/** Move points east of the antimeridian west of -180 so the shape draws as one piece. */
export const shiftAntimeridian = (geometry) => {
  const wrapPoint = (coord) => {
    let lng = coord[0];
    if (lng > 0) lng -= 360; // Shift Aleutians to -180...-190 range
    return [lng, coord[1]];
  };

  // Define the recursion to handle Polygon vs MultiPolygon coordinates
  const transformCoords = (coords) => {
    if (typeof coords[0] === "number") {
      return wrapPoint(coords);
    }
    return coords.map(transformCoords);
  };

  if (geometry.coordinates) {
    geometry.coordinates = transformCoords(geometry.coordinates);
  }
};

/** Move the Aleutians west of -180 so Alaska draws as one piece. */
export const shiftAleutians = (boundary, alerts = []) => {
  // Only a boundary straddling the antimeridian needs it, and its alerts ride along
  if (!boundary?.coordinates || !crossesAntimeridian(boundary)) {
    return;
  }

  // Process Boundary (it's a Geometry object)
  shiftAntimeridian(boundary);

  // Process Alerts
  alerts.forEach((alert) => {
    if (alert.geometry) {
      shiftAntimeridian(alert.geometry);
    }
  });
};

/** Move every feature west of -180 when any of them straddles the antimeridian */
export const shiftAleutiansFeatures = (collection) => {
  const geometries = collection.features
    .map((feature) => feature.geometry)
    .filter((geometry) => geometry?.coordinates);
  if (!geometries.some(crossesAntimeridian)) {
    return;
  }

  // Shift all of them so zones fully east of 180 stay next to their neighbors
  geometries.forEach(shiftAntimeridian);
};

const ESRI_API_KEY =
  "AAPK1dd93729edc54e84ade1ea5dc0f4f9d3EPexfd5qirlO3QtHGBj5JQL7iUYHQOb4yLjfKEYFLcyN9PlMd87lMjjv8D3DxDsQ";

/** Hide the alert map and show the non-critical map error in its place. */
export const showMapError = (elementId) => {
  document
    .getElementById("wx-alert-map-error")
    .classList.remove("display-none");
  document.getElementById(elementId).closest("[data-wx-map]").style.display =
    "none";
};

/** Fade out the map loading overlay once the shapes are drawn */
export const hideMapLoader = () => {
  const loader = document.getElementById("wx_map_loader");
  if (loader) {
    loader.classList.add("hidden");
    setTimeout(() => {
      loader.style.display = "none";
    }, 400);
  }
};

/** Put a Leaflet map on the Esri streets basemap. */
export const createBaseMap = (elementId, options) => {
  const L = window.L;
  const map = L.map(elementId, options).setView([0, 0], 0);

  // Leaflet is managed by a Ukrainian team. The default attribution they put on
  // maps includes a Ukrainian flag to show their national pride. But as an
  // official website of the US Government, that might not be appropriate for
  // us, so we remove the flag.
  map.attributionControl.setPrefix(
    "<a href='https://leafletjs.com' title='A JavaScript library for interactive maps'>Leaflet</a>",
  );

  // Add Esri Basemap
  L.esri.Vector.vectorBasemapLayer("arcgis/streets", {
    apiKey: ESRI_API_KEY,
  }).addTo(map);

  return map;
};

/** Attach custom zoom control to the map. Should have the map initiated with zoomControl: false in options */
export const addZoomControls = (map, { zoomOutTitle, zoomInTitle }) => {
  const L = window.L;
  L.control
    .zoom({
      zoomInTitle: zoomInTitle ?? "Zoom in",
      zoomOutTitle: zoomOutTitle ?? "Zoom out",
    })
    .addTo(map);
};

/** Zoom the map to a layer's shapes with the standard edge padding */
export const fitToLayer = (map, layer, options = {}) => {
  map.fitBounds(layer.getBounds(), { padding: [15, 15], ...options });
};

/** Attach an expand/collapse button that resizes the map's container */
export const addExpandControl = (
  map,
  { expandTitle, collapseTitle, onToggle },
) => {
  const L = window.L;

  /** A custom expand/shrink button for the map container. */
  const ExpandControl = L.Control.extend({
    options: {
      position: "topright",
    },

    onAdd: function (map) {
      this.map = map;
      this.container = map.getContainer().parentElement;
      this.button = document.createElement("button");
      this.button.classList.add("wx-radar-expand", "padding-0", "margin-1");
      this.buttonSetToExpand();
      this.button.addEventListener("click", this._resize.bind(this));
      return this.button;
    },

    buttonSetToExpand: function () {
      this.button.innerHTML = `<svg role="img" aria-hidden="true" class="width-full height-full"><use xlink:href="/public/images/uswds/sprite.svg#zoom_out_map"></use></svg>`;
      this.button.setAttribute("aria-label", `${expandTitle}`);
    },

    buttonSetToCollapse: function () {
      this.button.innerHTML = `<svg role="img" aria-hidden="true" class="width-full height-full"><use xlink:href="/public/images/spritesheet.svg#wx_zoom-in-map"></use></svg>`;
      this.button.setAttribute("aria-label", `${collapseTitle}`);
    },

    _resize: function () {
      onToggle(this.container);
      this.button.classList.toggle("wx-map-control__expanded");
      if (this.button.classList.contains("wx-map-control__expanded")) {
        this.buttonSetToCollapse();
      } else {
        this.buttonSetToExpand();
      }

      // Critical for Leaflet to recalculate the canvas size
      this.map.invalidateSize();
    },

    onRemove: function () {
      // noop
    },
  });
  new ExpandControl().addTo(map);
};

/** Polygon styles for alerts by level */
export const ALERT_STYLES = {
  warning: {
    fillColor: "#D83933",
    color: "#FB5A47",
    opacity: 0.85,
    fillOpacity: 0.3,
  },
  watch: {
    fillColor: "#D2B93B",
    color: "#947100",
    opacity: 0.85,
    fillOpacity: 0.3,
  },
  other: {
    fillColor: "#B4C1CD",
    color: "#585E63",
    opacity: 0.85,
    fillOpacity: 0.3,
  },
};

/** Drop a non-interactive location marker on the map */
export const addLocationMarker = (map, latlng, iconOptions = {}) => {
  const L = window.L;
  const locationIcon = L.divIcon({
    className: "wx-location-marker",
    ...iconOptions,
  });
  const marker = L.marker(latlng, {
    icon: locationIcon,
    interactive: false,
    keyboard: false,
  }).addTo(map);

  // Hide the location marker from screen readers and remove it from the tab
  // order. It's not interactive, so there's no reason it should be focusable.
  marker.getElement()?.setAttribute("aria-hidden", "true");
  return marker;
};

// Tip of the location_on glyph sits at y=22 of its 24 viewBox
export const PIN_ICON = {
  className: "wx-location-pin",
  html: `<svg class="wx-location-pin__icon display-block width-full height-full"><use xlink:href="/public/images/uswds/sprite.svg#location_on"></use></svg>`,
  iconSize: [36, 36],
  iconAnchor: [18, 33],
};

/** Add a template locate button to the map's top right controls */
export const addLocateControl = (map, element) => {
  const L = window.L;

  // Leaflet adopts the template button so locationSearch.js keeps its handler
  if (element.querySelector("button")) {
    L.DomEvent.disableClickPropagation(element);
    const LocateControl = L.Control.extend({
      options: { position: "topright" },
      onAdd: () => element,
    });
    new LocateControl().addTo(map);
  }
};

/** Draw a non-interactive selected zone outline, returns its layer group */
export const addSelectedZoneOutline = (map, feature) => {
  const L = window.L;

  // White casing keeps the outline readable on any basemap
  return L.featureGroup([
    L.geoJSON(feature, {
      interactive: false,
      style: { className: "wx-coastal-zone--selected-casing", fill: false },
    }),
    L.geoJSON(feature, {
      interactive: false,
      style: { className: "wx-coastal-zone--selected", fill: false },
    }),
  ]).addTo(map);
};
