"use strict";
const logoWrap = document.querySelector(".basecamp-logo-wrap");
if (logoWrap) {
  logoWrap.addEventListener("pointerdown", () => logoWrap.classList.add("tooltip-dismissed"));
  logoWrap.addEventListener("pointerleave", () => logoWrap.classList.remove("tooltip-dismissed"));
  logoWrap.addEventListener("keydown", event => {
    if (event.key === "Tab") logoWrap.classList.remove("tooltip-dismissed");
    if (event.key === "Escape" || event.key === "Enter" || event.key === " ") logoWrap.classList.add("tooltip-dismissed");
  });
}
