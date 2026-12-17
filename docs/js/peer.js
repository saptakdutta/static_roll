// Peer identity module: generates and persists a stable per-browser ID.
// In 5c-1 this stamps ownership on tokens created in this browser. In 5d
// (P2P), this same ID becomes the peer's network identity, and the move
// rule "a token is draggable only if token.owner === myPeerId" uses it.

const PEER_KEY = "staticroll.peerId";

export function getPeerId() {
  let id = localStorage.getItem(PEER_KEY);
  if (!id) {
    id = "peer_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    localStorage.setItem(PEER_KEY, id);
  }
  return id;
}
