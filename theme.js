// The light and dark themes. index.html loads this file before the stylesheets, as a classic script, so the
// page never shows the wrong colours first. It sets <html data-theme>, which style.css reads, and app.js
// wires the switch in the header to window.__theme.
(() => {
  const kStorageKey = "learntttTheme";
  const kChoices = ["light", "auto", "dark"];  // auto follows the browser or system setting
  const kDefaultChoice = "auto";
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

  let choice = null;
  try { choice = window.localStorage.getItem(kStorageKey); } catch (e) { /* unavailable */ }
  if (!kChoices.includes(choice)) choice = kDefaultChoice;

  const apply = () => {
    const theme = choice === "auto" ? (systemDark.matches ? "dark" : "light") : choice;
    if (document.documentElement.dataset.theme === theme) return;
    document.documentElement.dataset.theme = theme;
    window.dispatchEvent(new Event("themechange"));
  };
  systemDark.addEventListener("change", apply);
  apply();

  window.__theme = {
    get choice() { return choice; },
    set(next) {
      choice = next;
      try { window.localStorage.setItem(kStorageKey, choice); } catch (e) { /* unavailable */ }
      apply();
    },
  };
})();
