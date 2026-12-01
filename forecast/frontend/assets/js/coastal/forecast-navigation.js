/** Set up sticky offsets and overflow indicators for coastal forecast links. */
export function initCoastalForecast(root = document) {
  const periods = root.querySelector("#coastal-forecast-periods");
  const tabs = root.querySelector(
    "#coastal-page-tabbed-nav > .position-sticky",
  );
  const jumpLinks = root.querySelector("#coastal-jump-links");
  const scrollArea = root.querySelector("#coastal-jump-links-scroll-area");
  const list = root.querySelector("#coastal-jump-links-list");

  if (!periods || !tabs || !jumpLinks || !scrollArea || !list) return;

  const updateScrollState = () => {
    const maxScroll = list.scrollWidth - list.clientWidth;
    scrollArea.toggleAttribute(
      "data-scroll-left",
      maxScroll > 0 && list.scrollLeft > 0,
    );
    // Account for fractional scroll positions at the right edge.
    scrollArea.toggleAttribute(
      "data-scroll-right",
      maxScroll > 0 && maxScroll - list.scrollLeft > 1,
    );
  };

  const updateLayout = () => {
    periods.style.setProperty(
      "--coastal-tabs-height",
      `${tabs.getBoundingClientRect().height}px`,
    );
    periods.style.setProperty(
      "--coastal-jump-links-height",
      `${jumpLinks.getBoundingClientRect().height}px`,
    );
    updateScrollState();
  };

  list.addEventListener("scroll", updateScrollState);
  const observer = new ResizeObserver(updateLayout);
  [
    tabs,
    jumpLinks,
    list,
    ...list.querySelectorAll(".coastal-jump-link"),
  ].forEach((element) => observer.observe(element));
  updateLayout();

  return () => {
    observer.disconnect();
    list.removeEventListener("scroll", updateScrollState);
    periods.style.removeProperty("--coastal-tabs-height");
    periods.style.removeProperty("--coastal-jump-links-height");
    scrollArea.removeAttribute("data-scroll-left");
    scrollArea.removeAttribute("data-scroll-right");
  };
}

initCoastalForecast();
