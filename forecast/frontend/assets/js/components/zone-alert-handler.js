/** Navigation for selected zone and nearby zone alert accordions. */
export class ZoneAlertHandler {
  constructor(container = document.getElementById("zone-alert-container")) {
    this.container = container;
    if (!container) return;

    this.handleHashChange = this.handleHashChange.bind(this);
    this.handleSummaryClick = this.handleSummaryClick.bind(this);
    window.addEventListener("hashchange", this.handleHashChange);
    document.addEventListener("click", this.handleSummaryClick);
    this.handleHashChange();
  }

  destroy() {
    window.removeEventListener("hashchange", this.handleHashChange);
    document.removeEventListener("click", this.handleSummaryClick);
  }

  /** Open a selected-zone alert by ID; map popups can call this when available. */
  openAlert(id, { focus = false } = {}) {
    if (typeof id !== "string" || !id) return false;
    const alertId = id.startsWith("alert_") ? id : `alert_${id}`;
    const accordion = document.getElementById(alertId);
    if (
      !accordion?.matches("[data-alert]") ||
      !this.container?.contains(accordion)
    ) {
      return false;
    }
    const button = accordion.querySelector(".usa-accordion__button");
    const content = accordion.querySelector(".usa-accordion__content");
    if (!button || !content) return false;

    button.setAttribute("aria-expanded", "true");
    content.hidden = false;
    if (focus) button.focus({ preventScroll: true });
    accordion.scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  }

  handleHashChange() {
    try {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id.startsWith("alert_")) this.openAlert(id);
    } catch {
      // Ignore malformed URL hashes.
    }
  }

  handleSummaryClick(event) {
    const link = event.target.closest("wx-alert-links a[href^='#']");
    if (!link || link.hash !== window.location.hash) return;
    try {
      if (this.openAlert(decodeURIComponent(link.hash.slice(1)))) {
        event.preventDefault();
      }
    } catch {
      // Ignore malformed URL hashes.
    }
  }
}

// TODO: Group nearby-zone alerts by event type when that list is available.
export const zoneAlertHandler = new ZoneAlertHandler();
