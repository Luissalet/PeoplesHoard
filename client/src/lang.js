// Spanish or English, as the page's lang says.
export const english = () => document.documentElement.lang.toLowerCase().startsWith("en");
export const L = (es, en) => (english() ? en : es);
export const locale = () => (english() ? "en-GB" : "es-ES");
