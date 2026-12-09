import { expect } from "chai";
import { before, beforeEach } from "mocha";

const baseMarkup = `
  <body>
    <wx-toast id="1">
      <h1 slot="heading">First Toast Heading</h1>
      <p slot="body">First Toast Body</p>
      <button slot="close-button">X</button>
    </wx-toast>

    <wx-toast id="2">
      <h1 slot="heading">Second Toast Heading</h1>
      <p slot="body">Second Toast Body</p>
      <button slot="close-button">X</button>
    </wx-toast>
`;

describe("Toast component tests (wx-toast)", () => {
  before(async () => {
    await import("../../assets/js/components/toast/wx-toast.js");
  });

  after(() => {
    document.body.innerHTML = "";
  });

  beforeEach(() => {
    document.body.innerHTML = baseMarkup;
  });

  it("clicking the close button removes the toast from the DOM", () => {
    const firstToast = document.getElementById("1");
    expect(firstToast).to.exist;

    firstToast.querySelector("button").click();

    const foundToast = document.getElementById("1");
    expect(foundToast).to.not.exist;
  });

  it("clicking the close button does not remove any other toasts from the DOM", () => {
    const firstToast = document.getElementById("1");
    const secondToast = document.getElementById("2");
    expect(firstToast).to.exist;
    expect(secondToast).to.exist;

    firstToast.querySelector("button").click();

    const foundFirstToast = document.getElementById("1");
    expect(foundFirstToast).to.not.exist;

    const foundSecondToast = document.getElementById("2");
    expect(foundSecondToast).to.exist;
  });
});
