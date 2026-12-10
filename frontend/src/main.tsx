import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";

/** The classic (v1) UI stays reachable with ?ui=classic. Default is the friendly UI. */
const classic = new URLSearchParams(window.location.search).get("ui") === "classic";

void (async () => {
  if (classic) {
    await import("./theme/tokens.css");
  } else {
    await import("./theme/friendly.css");
  }

  const { default: App } = classic ? await import("./App") : await import("./AppFriendly");

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
})();
