/**
 * The group's signed rules (who is approved, who may remove a post) are checked here by the very same files the site
 * uses, so the server and the site never disagree. These files expect a browser; this gives them the little they need.
 */
import { verifyEvent, getEventHash } from 'nostr-tools/pure';

const memory = new Map();
if (!globalThis.localStorage) {
  globalThis.localStorage = {
    getItem: (k) => (memory.has(String(k)) ? memory.get(String(k)) : null),
    setItem: (k, v) => void memory.set(String(k), String(v)),
    removeItem: (k) => void memory.delete(String(k)),
    clear: () => memory.clear(),
    key: (i) => Array.from(memory.keys())[i] || null,
    get length() { return memory.size; },
  };
}
globalThis.NostrTools = { verifyEvent, getEventHash };
globalThis.SOS_ACCESS_CONTROL_V2 = true;
const App = globalThis.NostrApp || (globalThis.NostrApp = {});
App.adminSourceKeys = [];
App.guestMode = false;
App.REQUIRE_ADMIN_APPROVAL = true;

export const signer = { pubkey: '' };
App.FeatureFlags = {
  isAdmin2faEnforced: () => !!signer.pubkey,
  admin2faSignerPubkey: () => signer.pubkey,
  accessControlV2Scope: () => 'CONTROL_PLANE',
};
