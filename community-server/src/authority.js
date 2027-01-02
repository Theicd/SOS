import { signer } from './shim.js';
import '../../nostr-event-integrity.js';
import '../../group-control-state.js';
import '../../invite-policy.js';
import '../../moderation-policy.js';
import '../../membership-state.js';
import '../../admin-2fa-protocol.js';

const App = globalThis.NostrApp;
export const CONTROL = 39001;
export const MODERATION = 39002;
export const MEMBERSHIP = 39003;
export const ATTESTATION = 39004;

/** A signature that was checked once is not checked again while the program is awake. */
const known = new Set();
const slow = App.strictVerifyNostrEvent;
App.strictVerifyNostrEvent = (ev) => {
  const key = ev && ev.id + ev.sig + ev.pubkey + ev.kind + ev.created_at + JSON.stringify(ev.tags) + ev.content;
  if (known.has(key)) return true;
  const ok = slow(ev) === true;
  if (ok) {
    if (known.size > 20000) known.clear();
    known.add(key);
  }
  return ok;
};
export const verify = (ev) => {
  try { return App.strictVerifyNostrEvent(ev) === true; } catch (_e) { return false; }
};

export function configure(env) {
  App.NETWORK_TAG = String(env.GROUP_TAG);
  App.adminSourceKeys = [String(env.ADMIN)];
  signer.pubkey = /^[0-9a-f]{64}$/.test(String(env.SIGNER || '')) ? String(env.SIGNER) : '';
}

/** Who is approved right now, by the signed records alone. Synchronous: the files keep their state in memory. */
export function rebuild(env, events) {
  configure(env);
  const G = App.GroupControlState;
  const M = App.MembershipState;
  const A = App.Admin2faProtocol;
  const of = (k) => events.filter((e) => e.kind === k);
  G.clearAllStores();
  M.clearAllMembershipStores();
  if (A) {
    A.clearAttestations();
    A.ingestAttestations(of(ATTESTATION));
  }
  // Only the chain of this admin counts. Anybody can send a chain of his own, and after the admin key was replaced
  // the old one is here too; together they would look like two admins who disagree.
  const mine = (e) => {
    try { return JSON.parse(e.content).rootAdminPubkey === String(env.ADMIN); } catch (_e) { return false; }
  };
  G.ingestControlEvents(of(CONTROL).filter(mine), { groupId: App.NETWORK_TAG, persist: false });
  const state = G.getStatus(App.NETWORK_TAG) === 'VERIFIED' ? G.getVerifiedControlState(App.NETWORK_TAG) : null;
  const admins = new Set([String(env.ADMIN)]);
  const members = new Set(admins);
  const blocked = new Set();
  if (state) {
    Object.keys(state.capabilities || {}).forEach((pk) => (state.capabilities[pk] || []).length && admins.add(pk) && members.add(pk));
    M.rebuildFromEvents(of(MEMBERSHIP), state);
    M.getActiveMembers().forEach((pk) => members.add(pk));
    M.getBlockedMembers().forEach((pk) => { blocked.add(pk); members.delete(pk); });
  }
  return { verified: !!state, admins: [...admins], members: [...members], blocked: [...blocked] };
}

/** True when this record really removes that post, by the same rule as the site. Needs rebuild() first. */
export function removes(modEvent, target) {
  const G = App.GroupControlState;
  const state = G.getStatus(App.NETWORK_TAG) === 'VERIFIED' ? G.getVerifiedControlState(App.NETWORK_TAG) : null;
  return !!state && App.ModerationPolicy.validateModerationEvent(modEvent, target, state).ok === true;
}
