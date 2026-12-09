/**
 * Toast Alert Component
 * ---------------------------------------------
 * WCAG compliant alert component that is non-modal
 * and can be dismissed if a close button is present.
 */

const toastTemplate = `
<style>
:host {
  display: flex;
}

#wx-toast-content-wrapper {
  flex: 1;
}
</style>
<div id="wx-toast-content-wrapper">
<slot name="heading"></slot>
<slot name="body"></slot>
</div>
<slot name="close-button">
`;

class WxToast extends HTMLElement {
  constructor() {
    super();

    this.template = document.createElement("template");
    this.template.innerHTML = toastTemplate;
    this.attachShadow({ mode: "open" });
    this.shadowRoot.append(this.template.content.cloneNode(true));

    this.handleClick = this.handleClick.bind(this);
  }

  connectedCallback() {
    this.querySelector([`[slot="close-button"]`])?.addEventListener(
      "click",
      this.handleClick,
    );
    this.setAttribute("role", "alert");
  }

  disconnectedCallback() {
    this.querySelector([`[slot="close-button"]`])?.removeEventListener(
      "click",
      this.handleClick,
    );
  }

  handleClick(event) {
    this.remove();
  }
}

window.customElements.define("wx-toast", WxToast);
