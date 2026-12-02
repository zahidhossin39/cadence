// Global styles first, so component CSS can override them at equal specificity.
import "./styles/base.css";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { Overlay } from "./overlay/Overlay";

const isOverlay = window.location.search.includes("overlay=1");

function render() {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      {isOverlay ? <Overlay /> : <App />}
    </React.StrictMode>
  );
}

// Dev only: ?mock fakes the backend so screens can be laid out in a browser.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has("mock")) {
  import("./devMock").then((m) => {
    m.installDevMock();
    render();
  });
} else {
  render();
}
