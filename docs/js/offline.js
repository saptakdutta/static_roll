// Offline support: registers the service worker and shows an "Offline" note.

export function setupOffline() {
  const note = document.getElementById("offline-note");
  const showStatus = () => { note.hidden = navigator.onLine; };
  window.addEventListener("online", showStatus);
  window.addEventListener("offline", showStatus);
  showStatus();

  // Service workers need https:// or localhost.
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      if (navigator.onLine) registration.active.postMessage("refresh");
    })
    .catch((err) => console.warn("Offline support unavailable:", err));
}
