// Sets the theme before the first paint (same storage key as useTheme).
(function () {
  var t = null;
  try {
    t = localStorage.getItem("theme");
  } catch (e) {
    /* blocked storage reads as nothing stored */
  }
  if (t !== "light" && t !== "dark") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
})();
