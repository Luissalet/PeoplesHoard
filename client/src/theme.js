// Dark or light, remembered in this browser; dark until someone chooses.
const KEY = "hoard-theme";
const root = document.documentElement;
export function applyTheme(value = localStorage.getItem(KEY)) {
  if (value === "light") root.dataset.theme = "light"; else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", value === "light" ? "#ececea" : "#212120");
}
export function toggleTheme() {
  const next = root.dataset.theme === "light" ? "dark" : "light";
  localStorage.setItem(KEY, next);
  applyTheme(next);
}
window.addEventListener("storage", (e) => { if (e.key === KEY) applyTheme(); });
// the light on a key's edge follows the pointer
window.addEventListener("pointermove", (e) => { const b = e.target.closest?.(".h-btn"); if (b) b.style.setProperty("--x", `${e.clientX - b.getBoundingClientRect().x}px`); }, { passive: true });
