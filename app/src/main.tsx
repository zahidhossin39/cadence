import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { Overlay } from "./overlay/Overlay";
import "./styles/base.css";

const isOverlay = window.location.search.includes("overlay=1");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isOverlay ? <Overlay /> : <App />}
  </React.StrictMode>
);
