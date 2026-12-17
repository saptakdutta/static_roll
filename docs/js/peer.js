// Peer identity module: stable per-browser ID + a display name.
// The peerId stamps token ownership (5c) and is the P2P identity (5d).

const PEER_KEY = "staticroll.peerId";
const NAME_KEY = "staticroll.displayName";

export function getPeerId() {
  let id = localStorage.getItem(PEER_KEY);
  if (!id) {
    id = "peer_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    localStorage.setItem(PEER_KEY, id);
  }
  return id;
}

export function getDisplayName() {
  return localStorage.getItem(NAME_KEY) || "";
}

export function setDisplayName(name) {
  localStorage.setItem(NAME_KEY, (name || "").trim());
}
