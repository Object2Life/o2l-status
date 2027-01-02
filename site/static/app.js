// Re-renders the page's own text in the visitor's locale. Without JavaScript the page stays in
// English, as built. Incident text (lang="en") is never touched.
import { LOCALES, STORAGE_KEY, pickLocale, t } from "./i18n.mjs";

function storedLocale() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function apply(locale) {
  document.documentElement.lang = locale;
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const params = el.dataset.p ? JSON.parse(el.dataset.p) : {};
    const text = t(locale, el.dataset.i18n, params);
    if (el.dataset.i18nAttr) {
      for (const name of el.dataset.i18nAttr.split(",")) el.setAttribute(name, text);
    } else {
      el.textContent = text;
    }
    if (el.dataset.i18n === "english_only") el.hidden = !text;
  }
  for (const day of document.querySelectorAll("li[data-d]")) {
    const label = t(locale, "day", { date: day.dataset.d, state: day.dataset.s });
    day.title = label;
    day.firstElementChild.textContent = label;
  }
  for (const button of document.querySelectorAll("[data-locale]")) {
    button.setAttribute("aria-pressed", String(button.dataset.locale === locale));
  }
}

const switcher = document.querySelector(".lang");
switcher.hidden = false;
switcher.addEventListener("click", (event) => {
  const button = event.target.closest("[data-locale]");
  if (!button || !LOCALES.includes(button.dataset.locale)) return;
  try {
    localStorage.setItem(STORAGE_KEY, button.dataset.locale);
  } catch {
    // Private mode: the choice lasts for this page view only.
  }
  apply(button.dataset.locale);
});

apply(pickLocale(navigator.languages ?? [navigator.language], storedLocale()));
