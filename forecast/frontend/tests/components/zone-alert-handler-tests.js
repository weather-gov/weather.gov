import { expect } from "chai";
import { ZoneAlertHandler } from "../../assets/js/components/zone-alert-handler.js";

describe("ZoneAlertHandler", () => {
  let handler;
  let scrollIntoView;
  let scrolled;

  const alert = (id, event, details) => `
    <div id="alert_${id}" class="usa-accordion" data-alert>
      <h3><button class="usa-accordion__button" aria-expanded="false" aria-controls="a${id}">${event}</button></h3>
      <div id="a${id}" class="usa-accordion__content" hidden><p>${details}</p></div>
    </div>`;

  beforeEach(() => {
    window.history.replaceState(
      null,
      "",
      "/forecast/marine/coastal/TEST/alerts/",
    );
    scrolled = [];
    scrollIntoView = window.HTMLElement.prototype.scrollIntoView;
    window.HTMLElement.prototype.scrollIntoView = function () {
      scrolled.push(this.id);
    };
    document.body.innerHTML = `
      <wx-alert-links><a href="#alert_two">Alert</a></wx-alert-links>
      <div id="zone-alert-container"><wx-alerts>
        ${alert("one", "Gale Warning", "First details")}
        ${alert("other", "Storm Warning", "Other details")}
        ${alert("two", "Gale Warning", "Second details")}
      </wx-alerts></div>`;
  });

  afterEach(() => {
    handler?.destroy();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
  });

  it("keeps alerts of the same type in separate closed accordions", () => {
    handler = new ZoneAlertHandler();
    const accordions = document.querySelectorAll("wx-alerts > [data-alert]");
    expect(accordions).to.have.length(3);
    expect(accordions[0].textContent).to.contain("First details");
    expect(accordions[2].textContent).to.contain("Second details");
    accordions.forEach((accordion) => {
      expect(accordion.querySelector(".usa-accordion__content").hidden).to.be
        .true;
    });
  });

  it("opens only the matching alert from the initial URL hash", () => {
    window.history.replaceState(null, "", "#alert_two");
    handler = new ZoneAlertHandler();
    const accordion = document.getElementById("alert_two");
    expect(
      accordion.querySelector("button").getAttribute("aria-expanded"),
    ).to.equal("true");
    expect(accordion.querySelector(".usa-accordion__content").hidden).to.be
      .false;
    expect(document.querySelector("#alert_one .usa-accordion__content").hidden)
      .to.be.true;
    expect(scrolled).to.eql(["alert_two"]);
  });

  it("opens and focuses the matching alert when invoked by the map", () => {
    handler = new ZoneAlertHandler();
    expect(handler.openAlert("two", { focus: true })).to.be.true;
    expect(document.activeElement).to.equal(
      document.querySelector("#alert_two button"),
    );
    expect(scrolled).to.eql(["alert_two"]);
    expect(handler.openAlert("missing")).to.be.false;
  });

  it("opens a hash target after navigation and repeated summary clicks", () => {
    handler = new ZoneAlertHandler();
    window.history.replaceState(null, "", "#alert_two");
    window.dispatchEvent(new Event("hashchange"));
    expect(
      document.querySelector("#alert_two button").getAttribute("aria-expanded"),
    ).to.equal("true");
    document
      .querySelector("#alert_two button")
      .setAttribute("aria-expanded", "false");
    document.querySelector("#alert_two .usa-accordion__content").hidden = true;
    document.querySelector("wx-alert-links a").click();
    expect(
      document.querySelector("#alert_two button").getAttribute("aria-expanded"),
    ).to.equal("true");
  });

  it("ignores malformed hashes and missing containers", () => {
    window.history.replaceState(null, "", "#%E0%A4%A");
    expect(() => {
      handler = new ZoneAlertHandler();
    }).not.to.throw();
    expect(new ZoneAlertHandler(null).openAlert("two")).to.be.false;
  });
});
