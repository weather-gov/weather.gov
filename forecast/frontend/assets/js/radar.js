const toggleMapExpand = (() => {
  let expanded = false;

  const sprites = {
    false: "/public/images/uswds/sprite.svg#zoom_out_map",
    true: "/public/images/spritesheet.svg#wx_zoom-in-map",
  };

  return (event) => {
    const container = event.target.closest(".wx-radar-container");
    const wrapper = event.target.closest(".wx-radar-wrapper");
    const svgUse = container.querySelector("button.wx-radar-expand svg use");
    const isLargeMap = container.classList.contains("wx-large-map");

    expanded = !expanded;

    if (expanded) {
      container.classList.add("wx-radar-container__expanded");
    } else {
      container.classList.remove("wx-radar-container__expanded");
    }

    // on small maps, the expand button widens the map; on large maps,
    // (like state) the expand button changes the aspect ratio (via CSS)
    if (!isLargeMap) {
      if (expanded) {
        wrapper.classList.remove("desktop:grid-col-6");
        wrapper.classList.add("desktop:grid-col-12");
      } else {
        wrapper.classList.add("desktop:grid-col-6");
        wrapper.classList.remove("desktop:grid-col-12");
      }
    }

    const descriptors = Array.from(
      container.querySelectorAll(".wx-radar-expand__description"),
    );
    for (const descriptor of descriptors) {
      if (descriptor.classList.contains("display-none")) {
        descriptor.classList.remove("display-none");
      } else {
        descriptor.classList.add("display-none");
      }
    }

    svgUse.setAttribute("xlink:href", sprites[expanded]);

    // If an element changes size due toggling a CSS class, that does not
    // trigger a resize event. CMI is listening to resize events on the window,
    // so let's fire a resize event so the map will grow/shrink correctly.
    window.dispatchEvent(new Event("resize"));
  };
})();

const updateRadarTimestamps = async (container) => {
  const timezone = container.getAttribute("data-timezone") || "UTC";

  try {
    const response = await fetch(
      "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows?service=wms&version=1.1.1&request=GetCapabilities",
    );
    const text = await response.text();

    // It's XML. Yay. Anyway, all of the times are listed as a single long
    // string, separated by commas. The most recent is at the end. CMI only
    // uses 20 frames, so we extract the last 20 timestamps.
    const match = text.match(/<Extent name="time".*>(.+)<\/Extent>/);

    if (match) {
      const [, times] = match;
      const range = times.split(",").slice(-20);
      const start = new Date(range[0]);
      const end = new Date(range.pop());

      const formatOptions = {
        hour: "numeric",
        minute: "2-digit",
        timeZone: timezone,
        timeZoneName: "short",
      };

      const startFormatter = new Intl.DateTimeFormat("en-US", {
        ...formatOptions,
        weekday: "long",
      });
      const endFormatter = new Intl.DateTimeFormat("en-US", formatOptions);

      const label = container
        .closest("[wx-outer-radar-container]")
        ?.querySelector("#wx-radar-timestamp-label");
      if (label) {
        label.innerText = `${startFormatter.format(start)} – ${endFormatter.format(end)}`;
      }
    }
  } catch (e) {
    // Fail silently
  }
};

const setupRadar = () => {
  // Point pages may contain a radar in both Today and Maps. Only initialize
  // the one in the visible tab; the other may not have arrived yet via HTMX.
  const activeTab = document.querySelector(
    "#point-page-tabbed-nav .wx-tab-container[data-selected]",
  );
  const scope = activeTab || document;

  // If radar has already been initialized on the container
  // element, return and do nothing else.
  const existingRadar = scope.querySelector(".cmi-radar-container");
  if (existingRadar) {
    return;
  }

  const container = scope.querySelector("wx-radar");
  if (!container) {
    return;
  }

  updateRadarTimestamps(container);

  const bookmark = {
    agenda: {
      id: "weather",
    },
    opacity: {
      alerts: 0,
    },
  };

  const bounds = container.getAttribute("bounds");
  if (bounds) {
    try {
      const boundingCoordinates = JSON.parse(bounds);
      bookmark.agenda = {
        custom: {
          id: "radar",
          layers: ["activearea", "national"],
          area: {
            fitMaxZoom: 20,
            fitPadding: [85, 85, 85, 85],
            polygon: boundingCoordinates,
            style: {
              stroke: { color: "transparent" },
              fill: { color: "transparent" },
            },
          },
        },
      };
      bookmark.menudis = false;
    } catch (e) {
      console.error(`Could not parse bounds for radar geometry`);
      return;
    }
  } else {
    const lat = Number.parseFloat(container.getAttribute("lat"));
    const lon = Number.parseFloat(container.getAttribute("lon"));

    const point = [lon, lat];
    bookmark.agenda = {
      id: "weather",
      zoom: 7,
      center: point,
      location: point,
    };
    bookmark.menudis = false;
  }

  const options = {
    settings: {
      bookmark: `v1_${btoa(JSON.stringify(bookmark))}`,
      quickset: null,
    },
    urls: {
      alerts: "https://alerts.weather.gov",
      api: "https://api.weather.gov",
      forecast: "https://forecast.weather.gov",
      gis: "https://opengeo.ncep.noaa.gov/geoserver",
    },
    // We'll explicitly set the ESRI key here, so it's easier to change if we
    // need to in the future. Rather than patching the CMI library, we can just
    // update this.
    esriKey:
      "AAPTaDm7qTu_WZHUV3i7NV9m78Q..KgfiNsvgA6Alz8BhDSjWEbsyEiwYx9a2tDXu5aPjOBYsM1N9pIZNWTUDf9zTXcFqEqvDYz_79bUJw4Uo0A4hBn8aWrSXItrHJVS3xszcLe5axVzJHoA6bKCPc-MmvqasPnBuJuHhM0szF66kTKsbD668nIeF-5xACeP0AXk5gclSe4LNA9TVMZtmaZO2f6GHU_XTn-tGJvUi8O8FZlsQSjrm5LBjniewWc6yN9nRr6VhNCEv-dshBQzJYDgn8woX8ga68yyXAT2_JWn0gzIT",
  };

  const target = activeTab
    ? `#${activeTab.id} #wx-radar-container`
    : "#wx-radar-container";
  window.app = window.cmiRadar.createApp(target, options);

  // update the radar external link.
  const link = scope.querySelector("#radar-point-link");
  if (link) {
    link.href = `https://radar.weather.gov/?settings=${options.settings.bookmark}`;
  }

  [".cmi-radar-container .menu", ".cmi-radar-menu-agendas"].forEach(
    (selector) => {
      const element = scope.querySelector(selector);
      if (element) {
        element.remove();
      }
    },
  );

  const expandButton = scope.querySelector("button.wx-radar-expand");
  if (expandButton) {
    expandButton.addEventListener("click", toggleMapExpand);

    // The sticky top of the expand button should be the bottom of the tab list,
    // so query that and set the button's top accordingly. Do it this way rather
    // than hard-coding it so things will behave well later if the tab list
    // height changes.
    const tabList = document.querySelector(`div.tab-buttons[role="tablist"]`);
    if (tabList) {
      const buttonContainer = expandButton.parentElement;
      buttonContainer.style.top = `${tabList.offsetHeight}px`;
    }
  }

  window.addEventListener("wx-auto-update", (e) => {
    if (e?.detail?.target === "radar") {
      updateRadarTimestamps(container);
    }
  });

  // When the radar auto-refreshes and gets new frames, we
  // need to update the timestamps. Hook into the cmi-radar's
  // events for when new frames come in, then call the timestamp
  // update function.
  window.app.$store.watch(
    () => window.app.$store.getters.animationFramesRaw,
    (newFrames) => {
      // If frames is an array, the frames have loaded even if invalid or empty
      if (Array.isArray(newFrames)) {
        if (newFrames.length > 0) {
          // Then we have received new radar frames
          // So let's update the timestamps
          updateRadarTimestamps(container);
        } else {
          console.warn("RADAR-FRAMES-LISTENER: Invalid frames received");
        }
      }
    },
    { immediate: true },
  );
};

const scriptEl = document.querySelector("[data-wx-radar-cmi]");
const currentTabSelected = document.querySelector(
  "#today[data-selected], #maps[data-selected]",
);
const radarEnabled = document.querySelector("#radar-enable");

const trySetupRadar = () => {
  if (window.cmiRadar) {
    setupRadar();
  }
};

if (currentTabSelected || radarEnabled) {
  trySetupRadar();
}

scriptEl?.addEventListener("load", trySetupRadar);
document.addEventListener("wx:tab-switched", (event) => {
  if (event.detail.tabId === "today" || event.detail.tabId === "maps") {
    trySetupRadar();
  }
});
document.addEventListener("wx:tab-content-loaded", (event) => {
  if (event.detail.tabId === "today" || event.detail.tabId === "maps") {
    trySetupRadar();
  }
});
