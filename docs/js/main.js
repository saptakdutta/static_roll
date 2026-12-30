// Entry point. Wires up navigation and renders the active view.
import { renderView } from "./views.js";
import { setupOffline } from "./offline.js";

const nav = document.querySelector(".app-nav");
const statusEl = document.getElementById("status");

function setStatus(msg) {
  statusEl.textContent = msg;
}

function activate(view) {
  nav.querySelectorAll("button").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === view);
  });
  renderView(view);
  setStatus(`Viewing: ${view}`);
  localStorage.setItem("lastView", view);
}

nav.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-view]");
  if (btn) activate(btn.dataset.view);
});

const start = localStorage.getItem("lastView") || "wiki";
activate(start);
setupOffline();
