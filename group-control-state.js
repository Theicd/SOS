/**
 * AC2 — Signed group control state (foundation).
 * Kind 39001. Strict verify. Epoch-ordered. Relays are not authority.
 * SOS_ACCESS_CONTROL_V2 default OFF — no invite/moderation/membership cutover.
 * Future GROUP_AUDIT_EVENT is separate (not embedded here).
 */
(function initGroupControlState(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});

  const GROUP_CONTROL_EVENT_KIND = 39001;
  /** NIP-01 parameterized replaceable (30000–39999). Intentional: one live tip per group via d=groupId. */
  const GROUP_CONTROL_KIND_CLASS = 'parameterized-replaceable';
  const PARAMETERIZED_REPLACEABLE_INTENTIONAL = true;
  /** Canonical d-tag = groupId:controlEpoch so relays retain every epoch; legacy d === groupId still accepted. */
  const GROUP_CONTROL_D_TAG_VALUE_RULE = 'd === groupId + ":" + controlEpoch (legacy: d === groupId)';
  /** Authority/history: verified store + local revalidated cache + future GROUP_AUDIT_EVENT — not relay retention. */
  const CONTROL_HISTORY_DEPENDS_ON_RELAY_RETENTION = false;
  const SCHEMA_NAME = 'sos-group-control';
  const SCHEMA_VERSION = 1;
  const CACHE_PREFIX = 'sos_group_control_v1_';
  const MAX_CREATED_AT_SKEW_SEC = 172800;
  const INITIAL_INVITE_POLICY = 'EVERYONE';

  const INVITE_POLICIES = Object.freeze(['EVERYONE', 'AUTHORIZED_USERS_ONLY', 'ADMINS_ONLY']);

  const DESCRIPTION_MAX = 280;
  const LOGO_REF_MAX = 24576;
  const LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const LOGO_HTTPS_RE = /^https:\/\/[^\s"'<>()\\`]{1,500}$/;

  /** First (canonical) group: its epoch-1 root must be a configured root pubkey (config.js adminSourceKeys). */
  const FIRST_GROUP_NETWORK_TAG = ((globalThis.SOS_GROUP && globalThis.SOS_GROUP.networkTag) || 'israel-network');

  /** Capabilities that may appear in the capabilities map (never ROOT_ADMIN). */
  const MAP_CAPABILITIES = Object.freeze([
    'MANAGE_ADMINS',
    'MANAGE_PERMISSIONS',
    'MANAGE_GROUP_SETTINGS',
    'MODERATE_CONTENT',
    'INVITE_USERS',
    'MANAGE_INVITES',
    'MANAGE_MEMBERS',
    'MANAGE_BLOCKLIST',
    'VIEW_AUDIT_LOG',
    'FINALIZE_MEMBERSHIP_ADMISSION',
    'FINALIZE_MEMBERSHIP_ADMISSION_RETIRED',
  ]);
  const MAP_CAP_SET = new Set(MAP_CAPABILITIES);

  /**
   * First-group admission service delegation (ROOT-only; not in DELEGABLE_BY_PERMISSION_MANAGER).
   * ACTIVE: the delegate may sign invite-bound GRANT_ACTIVE membership proofs and nothing else.
   * RETIRED: no new proofs; proofs issued at a control epoch where it was ACTIVE stay valid (planned rotation).
   * Removing both caps revokes every proof the delegate signed (compromise).
   */
  const ADMISSION_CAP = 'FINALIZE_MEMBERSHIP_ADMISSION';
  const ADMISSION_RETIRED_CAP = 'FINALIZE_MEMBERSHIP_ADMISSION_RETIRED';
  const ADMISSION_DELEGATE_CAPABILITIES = Object.freeze([ADMISSION_CAP, ADMISSION_RETIRED_CAP]);

  /**
   * Conservative delegation:
   * MANAGE_PERMISSIONS / MANAGE_ADMINS may grant/revoke only these (not admin-management itself).
   */
  const DELEGABLE_BY_PERMISSION_MANAGER = Object.freeze([
    'MANAGE_GROUP_SETTINGS',
    'MODERATE_CONTENT',
    'INVITE_USERS',
    'MANAGE_INVITES',
    'MANAGE_MEMBERS',
    'MANAGE_BLOCKLIST',
    'VIEW_AUDIT_LOG',
  ]);
  const DELEGABLE_SET = new Set(DELEGABLE_BY_PERMISSION_MANAGER);

  const CAPABILITY_DELEGATION_MODEL =
    'ROOT may issue any control update except changing rootAdminPubkey. ' +
    'MANAGE_PERMISSIONS/MANAGE_ADMINS may only mutate capabilities map and only grant/revoke ' +
    'DELEGABLE_BY_PERMISSION_MANAGER (cannot grant MANAGE_ADMINS/MANAGE_PERMISSIONS/ROOT_ADMIN). ' +
    'MANAGE_GROUP_SETTINGS→groupSettings only; MANAGE_INVITES→invitePolicy only; ' +
    'MANAGE_BLOCKLIST|MANAGE_MEMBERS→blockedPubkeys/membershipEpoch only. ' +
    'Issuer authority always from PREVIOUS verified state. Relays are not authority.';

  const MEMBERSHIP_CONTROL_MODEL_PROPOSAL =
    'AC2 stores membershipEpoch (+ optional future membershipRoot reference). ' +
    'Full member roster lives in separate signed membership records (AC5/AC7), not embedded in GROUP_CONTROL_STATE.';

  /** @type {{ event: object, record: object, status: string } | null} */
  let verified = null;
  /** @type {string} */
  let storeStatus = 'MISSING'; // MISSING | VERIFIED | INVALID | STALE | CONFLICT | CONTROL_CONFLICT | WRONG_GROUP | BAD_ISSUER

  /** All strict-valid control events for this group (authority via reconstruct, not first-seen). */
  let controlEvents = new Map();
  /** @type {object[]} */
  let conflictCandidates = [];

  /** C0: per-networkTag isolated stores. Active vars mirror the bound scope. */
  const controlStores = new Map();
  let boundKey = null;

  function emptyControlStore() {
    return {
      verified: null,
      storeStatus: 'MISSING',
      controlEvents: new Map(),
      conflictCandidates: [],
    };
  }

  function syncOut() {
    if (!boundKey) return;
    controlStores.set(boundKey, {
      verified: verified,
      storeStatus: storeStatus,
      controlEvents: controlEvents,
      conflictCandidates: conflictCandidates,
    });
  }

  function bindStore(networkTag) {
    const key = String(networkTag || '').trim() || resolveGroupId();
    if (boundKey === key) return key;
    if (boundKey) syncOut();
    if (!controlStores.has(key)) controlStores.set(key, emptyControlStore());
    const st = controlStores.get(key);
    verified = st.verified;
    storeStatus = st.storeStatus;
    controlEvents = st.controlEvents;
    conflictCandidates = st.conflictCandidates;
    boundKey = key;
    return key;
  }

  function clearAllStores() {
    controlStores.clear();
    boundKey = null;
    verified = null;
    storeStatus = 'MISSING';
    controlEvents = new Map();
    conflictCandidates = [];
  }

  const CONTROL_CONFLICT_FAILS_CLOSED = true;
  const CONTROL_CONFLICT_CANDIDATES_RETAINED = true;
  const CONTROL_CONFLICT_RESOLUTION_DETERMINISTIC = true;
  const CONTROL_RECONSTRUCTION_ORDER_INDEPENDENT = true;
  const ROOT_CAN_RESOLVE_CONTROL_CONFLICT = true;
  const DELEGATED_ADMIN_CAN_RESOLVE_CONTROL_CONFLICT = false;
  const CURRENT_CONTROL_CONFLICT_RECOVERY_MODEL =
    'Event-set + deterministic reconstruct: unique exact_+1 chain from epoch 1; ' +
    '≥2 distinct valid states at same epoch → CONTROL_CONFLICT (tip frozen at prior epoch); ' +
    'ROOT_ADMIN issues RESOLVE_CONTROL_CONFLICT at conflictEpoch+1 referencing candidate event ids; ' +
    'no first-seen / created_at / arrival-order winner.';

  function isHex64(s) {
    return typeof s === 'string' && /^[0-9a-f]{64}$/i.test(s.trim());
  }

  function normalizePubkey(value) {
    if (typeof value !== 'string') return '';
    const t = value.trim().toLowerCase().replace(/^0x/, '');
    return isHex64(t) ? t : '';
  }

  function resolveGroupId(explicit) {
    if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
    const CC = App.CommunityContext || (typeof window !== 'undefined' ? window.SosCommunityContext : null);
    if (CC && typeof CC.resolveActiveNetworkTag === 'function') {
      return CC.resolveActiveNetworkTag();
    }
    if (typeof App.NETWORK_TAG === 'string' && App.NETWORK_TAG.trim()) return App.NETWORK_TAG.trim();
    return 'israel-network';
  }

  function resolveExpectedGroup(options) {
    const opts = options || {};
    if (typeof opts.groupId === 'string' && opts.groupId.trim()) return opts.groupId.trim();
    if (typeof opts.networkTag === 'string' && opts.networkTag.trim()) return opts.networkTag.trim();
    return resolveGroupId();
  }

  function legacyRootPubkey() {
    if (App.AccessControl && App.AccessControl.LegacyRootAuthorityProvider) {
      const roots = App.AccessControl.LegacyRootAuthorityProvider.listRootAdminPubkeys();
      return roots[0] || '';
    }
    if (Array.isArray(App.adminSourceKeys) && App.adminSourceKeys[0]) {
      return normalizePubkey(App.adminSourceKeys[0]);
    }
    if (App.adminPublicKeys instanceof Set) {
      const first = App.adminPublicKeys.values().next();
      return first && first.value ? normalizePubkey(first.value) : '';
    }
    return '';
  }

  /** Snapshot of config.js adminSourceKeys taken once; later runtime additions to admin sets are ignored. */
  let configuredRootsSnapshot = null;
  function configuredRootPubkeys() {
    if (configuredRootsSnapshot) return configuredRootsSnapshot.slice();
    const src = Array.isArray(App.adminSourceKeys) ? App.adminSourceKeys : [];
    const list = src.map(normalizePubkey).filter(Boolean);
    if (list.length) configuredRootsSnapshot = Object.freeze(list.slice());
    return list;
  }

  function initialDisplayName() {
    // Distinct from groupId. Bootstrap from COMMUNITY_CONTEXT product label only.
    if (typeof App.COMMUNITY_CONTEXT === 'string' && App.COMMUNITY_CONTEXT.trim()) {
      return App.COMMUNITY_CONTEXT.trim();
    }
    return 'SOS';
  }

  function deepFreeze(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    Object.freeze(obj);
    Object.keys(obj).forEach((k) => {
      const v = obj[k];
      if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v);
    });
    return obj;
  }

  function canonicalizeCapabilities(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw Object.assign(new Error('BAD_CAPABILITIES'), { code: 'BAD_CAPABILITIES' });
    }
    const out = Object.create(null);
    const keys = Object.keys(raw).map(normalizePubkey).filter(Boolean).sort();
    const seenPk = new Set();
    keys.forEach((pk) => {
      if (seenPk.has(pk)) return;
      seenPk.add(pk);
      // find original key value
      let list = null;
      Object.keys(raw).forEach((k) => {
        if (normalizePubkey(k) === pk) list = raw[k];
      });
      if (!Array.isArray(list)) {
        throw Object.assign(new Error('BAD_CAPABILITIES'), { code: 'BAD_CAPABILITIES' });
      }
      const caps = [];
      const seenC = new Set();
      list.forEach((c) => {
        if (typeof c !== 'string' || c !== c.trim()) {
          throw Object.assign(new Error('UNKNOWN_CAPABILITY'), { code: 'UNKNOWN_CAPABILITY', capability: c });
        }
        if (c === 'ROOT_ADMIN') {
          throw Object.assign(new Error('ROOT_ADMIN_IN_MAP'), { code: 'ROOT_ADMIN_IN_MAP' });
        }
        if (!MAP_CAP_SET.has(c)) {
          throw Object.assign(new Error('UNKNOWN_CAPABILITY'), { code: 'UNKNOWN_CAPABILITY', capability: c });
        }
        if (!seenC.has(c)) {
          seenC.add(c);
          caps.push(c);
        }
      });
      caps.sort();
      if (caps.length) out[pk] = caps;
    });
    return out;
  }

  function canonicalizeBlocked(list) {
    if (list == null) return [];
    if (!Array.isArray(list)) {
      throw Object.assign(new Error('BAD_BLOCKLIST'), { code: 'BAD_BLOCKLIST' });
    }
    const out = [];
    const seen = new Set();
    list.forEach((p) => {
      const pk = normalizePubkey(p);
      if (!pk) {
        throw Object.assign(new Error('INVALID_PUBKEY'), { code: 'INVALID_PUBKEY' });
      }
      if (!seen.has(pk)) {
        seen.add(pk);
        out.push(pk);
      }
    });
    out.sort();
    return out;
  }

  function parseAndValidateRecord(contentStr) {
    let raw;
    try {
      raw = JSON.parse(contentStr);
    } catch (_e) {
      throw Object.assign(new Error('BAD_JSON'), { code: 'BAD_JSON' });
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw Object.assign(new Error('BAD_SCHEMA'), { code: 'BAD_SCHEMA' });
    }
    if (raw.schema !== SCHEMA_NAME) {
      throw Object.assign(new Error('BAD_SCHEMA'), { code: 'BAD_SCHEMA' });
    }
    if (raw.version !== SCHEMA_VERSION) {
      throw Object.assign(new Error('UNSUPPORTED_VERSION'), { code: 'UNSUPPORTED_VERSION' });
    }
    if (typeof raw.groupId !== 'string' || !raw.groupId.trim()) {
      throw Object.assign(new Error('BAD_GROUP'), { code: 'BAD_GROUP' });
    }
    if (typeof raw.controlEpoch !== 'number' || !Number.isInteger(raw.controlEpoch) || raw.controlEpoch < 1) {
      throw Object.assign(new Error('BAD_EPOCH'), { code: 'BAD_EPOCH' });
    }
    const root = normalizePubkey(raw.rootAdminPubkey);
    if (!root) {
      throw Object.assign(new Error('BAD_ROOT'), { code: 'BAD_ROOT' });
    }
    if (INVITE_POLICIES.indexOf(raw.invitePolicy) === -1) {
      throw Object.assign(new Error('BAD_INVITE_POLICY'), { code: 'BAD_INVITE_POLICY' });
    }
    if (
      typeof raw.membershipEpoch !== 'number' ||
      !Number.isInteger(raw.membershipEpoch) ||
      raw.membershipEpoch < 0
    ) {
      throw Object.assign(new Error('BAD_MEMBERSHIP_EPOCH'), { code: 'BAD_MEMBERSHIP_EPOCH' });
    }
    if (typeof raw.createdAt !== 'number' || !Number.isInteger(raw.createdAt)) {
      throw Object.assign(new Error('BAD_CREATED_AT'), { code: 'BAD_CREATED_AT' });
    }
    const gs = raw.groupSettings;
    if (!gs || typeof gs !== 'object' || Array.isArray(gs)) {
      throw Object.assign(new Error('BAD_GROUP_SETTINGS'), { code: 'BAD_GROUP_SETTINGS' });
    }
    if (typeof gs.displayName !== 'string' || !gs.displayName.trim()) {
      throw Object.assign(new Error('BAD_DISPLAY_NAME'), { code: 'BAD_DISPLAY_NAME' });
    }
    if (typeof gs.networkTag !== 'string' || gs.networkTag !== raw.groupId) {
      throw Object.assign(new Error('BAD_NETWORK_TAG'), { code: 'BAD_NETWORK_TAG' });
    }
    if (gs.displayName.trim() === raw.groupId) {
      // allowed to equal by coincidence but we still treat as distinct fields — OK
    }
    let description = '';
    if (gs.description != null) {
      if (typeof gs.description !== 'string' || gs.description.length > DESCRIPTION_MAX || /[<>]/.test(gs.description)) {
        throw Object.assign(new Error('BAD_DESCRIPTION'), { code: 'BAD_DESCRIPTION' });
      }
      description = gs.description.trim();
    }
    let logoRef = '';
    if (gs.logoRef != null) {
      const lr = typeof gs.logoRef === 'string' ? gs.logoRef.trim() : null;
      if (lr == null || lr.length > LOGO_REF_MAX || (lr && !LOGO_DATA_URL_RE.test(lr) && !LOGO_HTTPS_RE.test(lr))) {
        throw Object.assign(new Error('BAD_LOGO_REF'), { code: 'BAD_LOGO_REF' });
      }
      logoRef = lr;
    }

    const capabilities = canonicalizeCapabilities(raw.capabilities || {});
    if (Object.prototype.hasOwnProperty.call(capabilities, root) === false) {
      // root must not rely on map for ROOT_ADMIN; map must not list ROOT_ADMIN
    }
    Object.keys(capabilities).forEach((pk) => {
      if ((capabilities[pk] || []).indexOf('ROOT_ADMIN') !== -1) {
        throw Object.assign(new Error('ROOT_ADMIN_IN_MAP'), { code: 'ROOT_ADMIN_IN_MAP' });
      }
    });

    const blockedPubkeys = canonicalizeBlocked(raw.blockedPubkeys || []);
    if (blockedPubkeys.indexOf(root) !== -1) {
      throw Object.assign(new Error('ROOT_BLOCKED'), { code: 'ROOT_BLOCKED' });
    }

    // Reject private-looking fields if ever present
    const forbidden = ['privateKey', 'nsec', 'password', 'token', 'emailSecret', 'k'];
    forbidden.forEach((f) => {
      if (Object.prototype.hasOwnProperty.call(raw, f)) {
        throw Object.assign(new Error('FORBIDDEN_FIELD'), { code: 'FORBIDDEN_FIELD' });
      }
    });

    let resolution = null;
    if (raw.resolution != null) {
      if (typeof raw.resolution !== 'object') {
        throw Object.assign(new Error('BAD_RESOLUTION'), { code: 'BAD_RESOLUTION' });
      }
      if (raw.resolution.type !== 'RESOLVE_CONTROL_CONFLICT') {
        throw Object.assign(new Error('BAD_RESOLUTION_TYPE'), { code: 'BAD_RESOLUTION_TYPE' });
      }
      const conflictEpoch = Number(raw.resolution.conflictEpoch);
      if (!Number.isInteger(conflictEpoch) || conflictEpoch < 1) {
        throw Object.assign(new Error('BAD_RESOLUTION_EPOCH'), { code: 'BAD_RESOLUTION_EPOCH' });
      }
      const ids = Array.isArray(raw.resolution.conflictingEventIds)
        ? raw.resolution.conflictingEventIds.map((x) => String(x || '').toLowerCase()).filter(Boolean)
        : [];
      resolution = Object.freeze({
        type: 'RESOLVE_CONTROL_CONFLICT',
        conflictEpoch,
        conflictingEventIds: Object.freeze(ids.slice().sort()),
      });
    }

    // Admin 2FA signer pinned by the chain (canonical lowercase 64-hex x-only public key).
    let admin2faSignerPubkey = null;
    if (raw.admin2faSignerPubkey != null) {
      if (typeof raw.admin2faSignerPubkey !== 'string' || !/^[0-9a-f]{64}$/.test(raw.admin2faSignerPubkey)) {
        throw Object.assign(new Error('BAD_ADMIN_2FA_SIGNER'), { code: 'BAD_ADMIN_2FA_SIGNER' });
      }
      admin2faSignerPubkey = raw.admin2faSignerPubkey;
    }

    return deepFreeze({
      schema: SCHEMA_NAME,
      version: SCHEMA_VERSION,
      groupId: raw.groupId.trim(),
      controlEpoch: raw.controlEpoch,
      rootAdminPubkey: root,
      admin2faSignerPubkey,
      capabilities: deepFreeze(capabilities),
      invitePolicy: raw.invitePolicy,
      blockedPubkeys: Object.freeze(blockedPubkeys.slice()),
      membershipEpoch: raw.membershipEpoch,
      groupSettings: Object.freeze(
        Object.assign(
          {
            displayName: gs.displayName.trim(),
            networkTag: gs.networkTag.trim(),
          },
          description ? { description } : {},
          logoRef ? { logoRef } : {}
        )
      ),
      createdAt: raw.createdAt,
      membershipRoot: typeof raw.membershipRoot === 'string' ? raw.membershipRoot : null,
      resolution,
    });
  }

  function serializeRecord(record) {
    // Deterministic JSON for content (sorted keys via manual build)
    const caps = {};
    Object.keys(record.capabilities)
      .sort()
      .forEach((pk) => {
        caps[pk] = record.capabilities[pk].slice().sort();
      });
    const obj = {
      schema: record.schema,
      version: record.version,
      groupId: record.groupId,
      controlEpoch: record.controlEpoch,
      rootAdminPubkey: record.rootAdminPubkey,
      capabilities: caps,
      invitePolicy: record.invitePolicy,
      blockedPubkeys: record.blockedPubkeys.slice().sort(),
      membershipEpoch: record.membershipEpoch,
      groupSettings: {
        displayName: record.groupSettings.displayName,
        networkTag: record.groupSettings.networkTag,
      },
      createdAt: record.createdAt,
    };
    if (record.groupSettings.description) obj.groupSettings.description = record.groupSettings.description;
    if (record.groupSettings.logoRef) obj.groupSettings.logoRef = record.groupSettings.logoRef;
    if (record.membershipRoot) obj.membershipRoot = record.membershipRoot;
    if (record.admin2faSignerPubkey) obj.admin2faSignerPubkey = record.admin2faSignerPubkey;
    if (record.resolution) {
      obj.resolution = {
        type: record.resolution.type,
        conflictEpoch: record.resolution.conflictEpoch,
        conflictingEventIds: (record.resolution.conflictingEventIds || []).slice().sort(),
      };
    }
    return JSON.stringify(obj);
  }

  function buildBootstrapRecord(opts) {
    const groupId = (opts && opts.groupId) || resolveGroupId();
    // Prefer explicit creator root; fall back to legacy root for sos010 bootstrap compatibility.
    const root = normalizePubkey(
      (opts && (opts.rootAdminPubkey || opts.creatorPubkey)) || legacyRootPubkey()
    );
    if (!root) throw Object.assign(new Error('NO_ROOT'), { code: 'NO_ROOT' });
    const createdAt = (opts && opts.createdAt) || Math.floor(Date.now() / 1000);
    const invitePolicy =
      opts && opts.invitePolicy && INVITE_POLICIES.indexOf(opts.invitePolicy) !== -1
        ? opts.invitePolicy
        : INITIAL_INVITE_POLICY;
    const groupSettings = {
      displayName: (opts && opts.displayName) || initialDisplayName(),
      networkTag: groupId,
    };
    if (opts && opts.description) groupSettings.description = String(opts.description);
    if (opts && opts.logoRef) groupSettings.logoRef = String(opts.logoRef);
    const rec = {
      schema: SCHEMA_NAME,
      version: SCHEMA_VERSION,
      groupId,
      controlEpoch: 1,
      rootAdminPubkey: root,
      capabilities: {},
      invitePolicy,
      blockedPubkeys: [],
      membershipEpoch: 1,
      groupSettings,
      createdAt,
    };
    if (opts && opts.admin2faSignerPubkey) rec.admin2faSignerPubkey = String(opts.admin2faSignerPubkey);
    return parseAndValidateRecord(JSON.stringify(rec));
  }

  function strictVerifyEvent(event) {
    if (typeof App.strictVerifyNostrEvent === 'function') {
      return App.strictVerifyNostrEvent(event) === true;
    }
    const NT = window.NostrTools;
    if (!NT || typeof NT.getEventHash !== 'function' || typeof NT.verifyEvent !== 'function') return false;
    try {
      const clean = {
        id: String(event.id).toLowerCase(),
        pubkey: String(event.pubkey).toLowerCase(),
        created_at: event.created_at,
        kind: event.kind,
        tags: JSON.parse(JSON.stringify(event.tags)),
        content: event.content,
        sig: String(event.sig).toLowerCase(),
      };
      if (NT.getEventHash(clean) !== clean.id) return false;
      return NT.verifyEvent(clean) === true;
    } catch (_e) {
      return false;
    }
  }

  function issuerCapsFromPrevious(prevRecord, issuerPk) {
    const pk = normalizePubkey(issuerPk);
    if (!pk || !prevRecord) return [];
    if (pk === prevRecord.rootAdminPubkey) {
      return ['ROOT_ADMIN'].concat(MAP_CAPABILITIES);
    }
    const list = prevRecord.capabilities[pk] || [];
    return list.slice();
  }

  function issuerHas(prev, issuerPk, cap) {
    return issuerCapsFromPrevious(prev, issuerPk).indexOf(cap) !== -1;
  }

  function jsonStable(v) {
    return JSON.stringify(v);
  }

  function authorizeTransition(prev, next, issuerPk) {
    const issuer = normalizePubkey(issuerPk);
    if (!issuer) {
      throw Object.assign(new Error('BAD_ISSUER'), { code: 'BAD_ISSUER' });
    }

    if (!prev) {
      // First tip for this groupId: creator becomes rootAdminPubkey (canonical multi-tenant bootstrap).
      // Still fail-closed: epoch 1, empty capabilities, issuer must equal next.rootAdminPubkey.
      if (issuer !== next.rootAdminPubkey) {
        throw Object.assign(new Error('BAD_ISSUER'), { code: 'BAD_ISSUER' });
      }
      if (next.groupId === FIRST_GROUP_NETWORK_TAG) {
        const configured = configuredRootPubkeys();
        if (configured.length && configured.indexOf(issuer) === -1) {
          throw Object.assign(new Error('FIRST_GROUP_ROOT_NOT_CONFIGURED'), {
            code: 'FIRST_GROUP_ROOT_NOT_CONFIGURED',
          });
        }
      }
      if (next.controlEpoch !== 1) {
        throw Object.assign(new Error('BAD_EPOCH'), { code: 'BAD_EPOCH' });
      }
      if (Object.keys(next.capabilities).length !== 0) {
        throw Object.assign(new Error('BOOTSTRAP_CAPS'), { code: 'BOOTSTRAP_CAPS' });
      }
      if (INVITE_POLICIES.indexOf(next.invitePolicy) === -1) {
        throw Object.assign(new Error('BOOTSTRAP_POLICY'), { code: 'BOOTSTRAP_POLICY' });
      }
      return true;
    }

    // Epoch: prefer exact +1; root conflict resolution may advance conflictEpoch+1 from frozen tip
    const isRootResolve =
      next.resolution &&
      next.resolution.type === 'RESOLVE_CONTROL_CONFLICT' &&
      issuer === (prev ? prev.rootAdminPubkey : next.rootAdminPubkey);

    if (isRootResolve && prev) {
      const cEpoch = Number(next.resolution.conflictEpoch);
      if (cEpoch !== prev.controlEpoch + 1) {
        throw Object.assign(new Error('BAD_RESOLUTION_EPOCH'), { code: 'BAD_RESOLUTION_EPOCH' });
      }
      if (next.controlEpoch !== cEpoch + 1) {
        throw Object.assign(new Error('BAD_EPOCH_STEP'), { code: 'BAD_EPOCH_STEP' });
      }
      if (issuer !== prev.rootAdminPubkey) {
        throw Object.assign(new Error('ROOT_RESOLVE_REQUIRED'), { code: 'ROOT_RESOLVE_REQUIRED' });
      }
    } else if (next.controlEpoch !== prev.controlEpoch + 1) {
      throw Object.assign(new Error('BAD_EPOCH_STEP'), { code: 'BAD_EPOCH_STEP' });
    }
    if (next.resolution && !isRootResolve) {
      throw Object.assign(new Error('ROOT_RESOLVE_REQUIRED'), { code: 'ROOT_RESOLVE_REQUIRED' });
    }
    if (next.groupId !== prev.groupId) {
      throw Object.assign(new Error('GROUP_CHANGED'), { code: 'GROUP_CHANGED' });
    }
    if (next.rootAdminPubkey !== prev.rootAdminPubkey) {
      throw Object.assign(new Error('ROOT_IMMUTABLE'), { code: 'ROOT_IMMUTABLE' });
    }

    const isRoot = issuer === prev.rootAdminPubkey;
    if (prev.admin2faSignerPubkey && next.admin2faSignerPubkey !== prev.admin2faSignerPubkey) {
      throw Object.assign(new Error('ADMIN_2FA_SIGNER_IMMUTABLE'), { code: 'ADMIN_2FA_SIGNER_IMMUTABLE' });
    }
    if (!prev.admin2faSignerPubkey && next.admin2faSignerPubkey && !isRoot) {
      throw Object.assign(new Error('ADMIN_2FA_SIGNER_ROOT_ONLY'), { code: 'ADMIN_2FA_SIGNER_ROOT_ONLY' });
    }
    if (!isRoot && issuerCapsFromPrevious(prev, issuer).length === 0) {
      throw Object.assign(new Error('BAD_ISSUER'), { code: 'BAD_ISSUER' });
    }
    if (!isRoot && Array.isArray(prev.blockedPubkeys) && prev.blockedPubkeys.indexOf(issuer) !== -1) {
      throw Object.assign(new Error('ISSUER_BLOCKED'), { code: 'ISSUER_BLOCKED' });
    }
    if (!isRoot && issuerCapsFromPrevious(prev, issuer).some((c) => ADMISSION_DELEGATE_CAPABILITIES.indexOf(c) !== -1)) {
      throw Object.assign(new Error('ADMISSION_DELEGATE_NOT_CONTROL_ISSUER'), { code: 'ADMISSION_DELEGATE_NOT_CONTROL_ISSUER' });
    }

    // Detect field changes
    const capsChanged = jsonStable(prev.capabilities) !== jsonStable(next.capabilities);
    const policyChanged = prev.invitePolicy !== next.invitePolicy;
    const blockChanged = jsonStable(prev.blockedPubkeys) !== jsonStable(next.blockedPubkeys);
    const memEpochChanged = prev.membershipEpoch !== next.membershipEpoch;
    const settingsChanged = jsonStable(prev.groupSettings) !== jsonStable(next.groupSettings);

    if (isRoot) return true;

    if (capsChanged) {
      if (!(issuerHas(prev, issuer, 'MANAGE_PERMISSIONS') || issuerHas(prev, issuer, 'MANAGE_ADMINS'))) {
        throw Object.assign(new Error('UNAUTHORIZED_CAPS'), { code: 'UNAUTHORIZED_CAPS' });
      }
      // Validate granted/revoked caps are within delegable set
      const allPk = new Set([...Object.keys(prev.capabilities), ...Object.keys(next.capabilities)]);
      allPk.forEach((pk) => {
        const before = new Set(prev.capabilities[pk] || []);
        const after = new Set(next.capabilities[pk] || []);
        after.forEach((c) => {
          if (!before.has(c) && !DELEGABLE_SET.has(c)) {
            throw Object.assign(new Error('DELEGATION_ESCALATION'), { code: 'DELEGATION_ESCALATION' });
          }
          if (!before.has(c) && pk === issuer) {
            throw Object.assign(new Error('SELF_GRANT_FORBIDDEN'), { code: 'SELF_GRANT_FORBIDDEN' });
          }
        });
        before.forEach((c) => {
          if (!after.has(c) && !DELEGABLE_SET.has(c)) {
            throw Object.assign(new Error('DELEGATION_ESCALATION'), { code: 'DELEGATION_ESCALATION' });
          }
        });
      });
    }
    if (policyChanged && !issuerHas(prev, issuer, 'MANAGE_INVITES') && !issuerHas(prev, issuer, 'MANAGE_PERMISSIONS')) {
      throw Object.assign(new Error('UNAUTHORIZED_POLICY'), { code: 'UNAUTHORIZED_POLICY' });
    }
    if (
      (blockChanged || memEpochChanged) &&
      !(issuerHas(prev, issuer, 'MANAGE_BLOCKLIST') || issuerHas(prev, issuer, 'MANAGE_MEMBERS'))
    ) {
      throw Object.assign(new Error('UNAUTHORIZED_MEMBERS'), { code: 'UNAUTHORIZED_MEMBERS' });
    }
    if (settingsChanged && !issuerHas(prev, issuer, 'MANAGE_GROUP_SETTINGS')) {
      throw Object.assign(new Error('UNAUTHORIZED_SETTINGS'), { code: 'UNAUTHORIZED_SETTINGS' });
    }
    return true;
  }

  /** Rejections by the Admin 2FA rule in the last reconstruct (eventId -> code). */
  let admin2faRejections = new Map();

  /** Chain step = signed authorization (authorizeTransition) + Admin 2FA attestation when enforced (first group). */
  function authorizeChainStep(prev, row) {
    authorizeTransition(prev, row.record, row.event.pubkey);
    const A = App.Admin2faProtocol;
    if (row.record.groupId === FIRST_GROUP_NETWORK_TAG && A && A.isEnforced()) {
      const v = A.requireForControlTransition(row.event, prev, row.record);
      if (!v.ok) {
        admin2faRejections.set(String(row.event.id), v.code);
        throw Object.assign(new Error(v.code), { code: v.code });
      }
    }
    return true;
  }

  function cacheKey(groupId) {
    return CACHE_PREFIX + String(groupId || resolveGroupId());
  }

  function loadCacheRaw() {
    try {
      const raw = window.localStorage.getItem(cacheKey(resolveGroupId()));
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_e) {
      return null;
    }
  }

  function setStatus(status) {
    storeStatus = status;
  }

  function contentFingerprint(record) {
    return serializeRecord(record);
  }

  function candidateMeta(event, record) {
    return Object.freeze({
      eventId: String(event.id || ''),
      issuerPubkey: normalizePubkey(event.pubkey),
      controlEpoch: record.controlEpoch,
      stateHash: contentFingerprint(record),
      createdAt: event.created_at,
      resolutionType: record.resolution ? record.resolution.type : null,
    });
  }

  function freezeEvent(event, issuer) {
    return Object.freeze({
      id: event.id,
      pubkey: issuer,
      created_at: event.created_at,
      kind: event.kind,
      tags: JSON.parse(JSON.stringify(event.tags)),
      content: event.content,
      sig: event.sig,
    });
  }

  function reconstructControlState() {
    conflictCandidates = [];
    admin2faRejections = new Map();
    const rows = [];
    controlEvents.forEach((row) => rows.push(row));
    if (!rows.length) {
      verified = null;
      setStatus('MISSING');
      return { ok: false, status: 'MISSING', code: 'NO_EVENTS' };
    }

    let tipRecord = null;
    let tipEvent = null;
    let epoch = 0;
    const chain = [];

    // Max epoch present
    let maxEpoch = 0;
    rows.forEach((r) => {
      if (r.record.controlEpoch > maxEpoch) maxEpoch = r.record.controlEpoch;
    });

    for (let e = 1; e <= maxEpoch; e++) {
      const atEpoch = rows.filter((r) => r.record.controlEpoch === e);
      if (atEpoch.length === 0) {
        // Gap — stop (fail closed). Higher events unapplied.
        break;
      }

      // Root resolve at this epoch supersedes forks at conflictEpoch = e-1 when tip is e-2
      const rootResolves = atEpoch.filter(
        (r) =>
          r.record.resolution &&
          r.record.resolution.type === 'RESOLVE_CONTROL_CONFLICT' &&
          normalizePubkey(r.event.pubkey) === normalizePubkey(r.record.rootAdminPubkey)
      );

      let chosen = null;
      if (rootResolves.length > 0) {
        const uniq = [];
        const seen = new Set();
        rootResolves.forEach((r) => {
          const fp = contentFingerprint(r.record);
          if (!seen.has(fp)) {
            seen.add(fp);
            uniq.push(r);
          }
        });
        if (uniq.length > 1) {
          conflictCandidates = Object.freeze(uniq.map((r) => candidateMeta(r.event, r.record)));
          // Keep prior tip
          if (tipRecord) {
            verified = { event: tipEvent, record: tipRecord, status: 'VERIFIED', chain: chain.slice() };
          }
          setStatus('CONTROL_CONFLICT');
          return {
            ok: false,
            status: 'CONTROL_CONFLICT',
            code: 'ROOT_RESOLVE_CONFLICT',
            conflictCandidates,
            record: tipRecord,
            event: tipEvent,
          };
        }
        // Validate resolve against tip
        try {
          authorizeChainStep(tipRecord, uniq[0]);
          chosen = uniq[0];
        } catch (err) {
          // invalid resolve — ignore for chain
          chosen = null;
        }
      }

      if (!chosen) {
        const valid = [];
        const seenFp = new Set();
        atEpoch.forEach((r) => {
          if (r.record.resolution) return; // non-chosen resolves already handled
          try {
            authorizeChainStep(tipRecord, r);
            const fp = contentFingerprint(r.record);
            if (seenFp.has(fp)) return;
            seenFp.add(fp);
            valid.push(r);
          } catch (_e) {
            /* unauthorized / illegal */
          }
        });
        if (valid.length === 0) break;
        if (valid.length > 1) {
          conflictCandidates = Object.freeze(valid.map((r) => candidateMeta(r.event, r.record)));
          // Look ahead: ROOT may resolve at conflictEpoch+1 referencing candidates.
          // Do not pick by arrival/created_at/event-id; only explicit RESOLVE_CONTROL_CONFLICT.
          const resolveEpoch = e + 1;
          const resolvesAtNext = rows.filter(
            (r) =>
              r.record.controlEpoch === resolveEpoch &&
              r.record.resolution &&
              r.record.resolution.type === 'RESOLVE_CONTROL_CONFLICT' &&
              Number(r.record.resolution.conflictEpoch) === e &&
              normalizePubkey(r.event.pubkey) === normalizePubkey(r.record.rootAdminPubkey)
          );
          const uniqResolves = [];
          const seenResolveFp = new Set();
          resolvesAtNext.forEach((r) => {
            const fp = contentFingerprint(r.record);
            if (!seenResolveFp.has(fp)) {
              seenResolveFp.add(fp);
              uniqResolves.push(r);
            }
          });
          if (uniqResolves.length === 1) {
            try {
              authorizeChainStep(tipRecord, uniqResolves[0]);
              tipRecord = uniqResolves[0].record;
              chain.push(uniqResolves[0]);
              tipEvent = uniqResolves[0].event;
              epoch = resolveEpoch;
              conflictCandidates = Object.freeze([]);
              // Skip the resolve epoch on next iteration (already applied).
              e = resolveEpoch;
              continue;
            } catch (_resolveErr) {
              /* invalid resolve — fall through to fail-closed conflict */
            }
          } else if (uniqResolves.length > 1) {
            conflictCandidates = Object.freeze(
              uniqResolves.map((r) => candidateMeta(r.event, r.record))
            );
            if (tipRecord) {
              verified = { event: tipEvent, record: tipRecord, status: 'VERIFIED', chain: chain.slice() };
            } else {
              verified = null;
            }
            setStatus('CONTROL_CONFLICT');
            return {
              ok: false,
              status: 'CONTROL_CONFLICT',
              code: 'ROOT_RESOLVE_CONFLICT',
              conflictCandidates,
              record: tipRecord,
              event: tipEvent,
            };
          }
          if (tipRecord) {
            verified = { event: tipEvent, record: tipRecord, status: 'VERIFIED', chain: chain.slice() };
          } else {
            verified = null;
          }
          setStatus('CONTROL_CONFLICT');
          return {
            ok: false,
            status: 'CONTROL_CONFLICT',
            code: 'SAME_EPOCH_CONFLICT',
            conflictCandidates,
            record: tipRecord,
            event: tipEvent,
          };
        }
        chosen = valid[0];
      }

      tipRecord = chosen.record;
      chain.push(chosen);
      tipEvent = chosen.event;
      epoch = e;
    }

    if (!tipRecord) {
      verified = null;
      setStatus('MISSING');
      return { ok: false, status: 'MISSING', code: 'NO_TIP' };
    }
    verified = { event: tipEvent, record: tipRecord, status: 'VERIFIED', chain: chain.slice() };
    setStatus('VERIFIED');
    conflictCandidates = Object.freeze([]);
    return { ok: true, status: 'VERIFIED', record: tipRecord, event: tipEvent, controlEpoch: epoch };
  }

  function persistEventSet() {
    try {
      const rows = [];
      controlEvents.forEach((row) => rows.push({ event: row.event }));
      const gid = boundKey || resolveGroupId();
      window.localStorage.setItem(
        cacheKey(gid),
        JSON.stringify({ v: 2, rows, updatedAt: Date.now() })
      );
      syncOut();
    } catch (_e) {}
  }

  /**
   * Accept a signed GROUP_CONTROL event. Fail closed. Order-independent via reconstruct.
   * @returns {{ ok: boolean, status: string, record?: object, event?: object, code?: string }}
   */
  function acceptControlEvent(event, options) {
    const opts = options || {};
    const scopeHint =
      (typeof opts.groupId === 'string' && opts.groupId.trim()) ||
      (typeof opts.networkTag === 'string' && opts.networkTag.trim()) ||
      '';
    if (scopeHint) bindStore(scopeHint);
    else bindStore(resolveGroupId());
    try {
      if (!event || typeof event !== 'object') {
        setStatus('INVALID');
        return { ok: false, status: 'INVALID', code: 'MALFORMED' };
      }
      if (event.kind !== GROUP_CONTROL_EVENT_KIND) {
        setStatus('INVALID');
        return { ok: false, status: 'INVALID', code: 'BAD_KIND' };
      }
      if (!strictVerifyEvent(event)) {
        setStatus('INVALID');
        return { ok: false, status: 'INVALID', code: 'STRICT_VERIFY_FAILED' };
      }

      const now = Math.floor(Date.now() / 1000);
      if (typeof event.created_at === 'number' && event.created_at > now + MAX_CREATED_AT_SKEW_SEC) {
        setStatus('INVALID');
        return { ok: false, status: 'INVALID', code: 'FUTURE_CREATED_AT' };
      }

      const record = parseAndValidateRecord(event.content);
      const expectedGroup = resolveExpectedGroup(opts);
      bindStore(expectedGroup);
      if (record.groupId !== expectedGroup) {
        // C0: never poison an existing Community store status on cross-group reject.
        return { ok: false, status: 'WRONG_GROUP', code: 'CROSS_GROUP' };
      }

      const dTags = Array.isArray(event.tags)
        ? event.tags.filter((t) => Array.isArray(t) && t[0] === 'd')
        : [];
      if (dTags.length === 0) {
        setStatus('INVALID');
        return { ok: false, status: 'INVALID', code: 'MISSING_D_TAG' };
      }
      if (dTags.length > 1) {
        const values = dTags.map((t) => String(t[1] || ''));
        const uniq = [...new Set(values)];
        if (uniq.length > 1) {
          setStatus('INVALID');
          return { ok: false, status: 'INVALID', code: 'CONFLICTING_D_TAG' };
        }
      }
      const dVal = String(dTags[0][1] || '');
      if (dVal !== record.groupId && dVal !== record.groupId + ':' + record.controlEpoch) {
        setStatus('INVALID');
        return { ok: false, status: 'INVALID', code: 'WRONG_D_TAG' };
      }
      if (record.groupId !== expectedGroup) {
        return { ok: false, status: 'WRONG_GROUP', code: 'CROSS_GROUP_D_TAG' };
      }

      const issuer = normalizePubkey(event.pubkey);
      const frozen = freezeEvent(event, issuer);
      const eventId = String(event.id);
      controlEvents.set(eventId, { event: frozen, record });

      const prevTipId = verified && verified.event ? String(verified.event.id) : '';
      const prevEpoch = verified && verified.record ? verified.record.controlEpoch : 0;
      const result = reconstructControlState();
      if (opts.persist !== false) persistEventSet();

      if (result.status === 'CONTROL_CONFLICT' || result.status === 'CONFLICT') {
        return {
          ok: false,
          status: 'CONTROL_CONFLICT',
          code: result.code || 'SAME_EPOCH_CONFLICT',
          conflictCandidates: result.conflictCandidates || getConflictCandidates(),
          record: result.record || null,
          event: result.event || null,
        };
      }
      if (admin2faRejections.has(eventId) && !(result.event && String(result.event.id) === eventId)) {
        return { ok: false, status: 'ADMIN_2FA_REQUIRED', code: admin2faRejections.get(eventId) };
      }
      if (!result.ok) {
        return { ok: false, status: result.status || storeStatus, code: result.code || 'REJECTED' };
      }

      const tipId = result.event ? String(result.event.id) : '';
      // Exact replay of current tip
      if (tipId === eventId && prevTipId === eventId) {
        return { ok: true, status: 'VERIFIED', record: result.record, event: result.event, code: 'REPLAY_IDEMPOTENT' };
      }
      // New tip advanced to this event
      if (tipId === eventId) {
        return { ok: true, status: 'VERIFIED', record: result.record, event: result.event };
      }
      // Event stored but not applied (unauthorized, skipped epoch, stale, etc.)
      const code =
        record.controlEpoch < prevEpoch
          ? 'STALE_EPOCH'
          : record.controlEpoch > prevEpoch + 1
            ? 'BAD_EPOCH_STEP'
            : 'NOT_APPLIED';
      if (code === 'STALE_EPOCH') setStatus('STALE');
      else if (code === 'BAD_EPOCH_STEP') setStatus(prevTipId ? 'VERIFIED' : storeStatus);
      return {
        ok: false,
        status: code === 'STALE_EPOCH' ? 'STALE' : 'INVALID',
        code,
        record: result.record,
        event: result.event,
      };
    } catch (e) {
      const code = (e && e.code) || 'REJECTED';
      if (code === 'BAD_ISSUER' || code === 'ROOT_MISMATCH') setStatus('BAD_ISSUER');
      else if (code === 'STALE_EPOCH') setStatus('STALE');
      else if (code === 'SAME_EPOCH_CONFLICT') setStatus('CONTROL_CONFLICT');
      else if (code === 'CROSS_GROUP' || code === 'GROUP_CHANGED') setStatus('WRONG_GROUP');
      else setStatus('INVALID');
      return { ok: false, status: storeStatus, code };
    } finally {
      syncOut();
    }
  }

  /**
   * Dry run of a new control event against the current verified tip: envelope + signed authorization only.
   * No attestation (the event is not attested yet), no store mutation. Used by the Admin 2FA issuer.
   */
  function previewControlTransition(event, options) {
    const expectedGroup = resolveExpectedGroup(options || {});
    bindStore(expectedGroup);
    try {
      if (!event || typeof event !== 'object' || event.kind !== GROUP_CONTROL_EVENT_KIND) return { ok: false, code: 'BAD_KIND' };
      if (!strictVerifyEvent(event)) return { ok: false, code: 'STRICT_VERIFY_FAILED' };
      if (typeof event.created_at === 'number' && event.created_at > Math.floor(Date.now() / 1000) + MAX_CREATED_AT_SKEW_SEC) {
        return { ok: false, code: 'FUTURE_CREATED_AT' };
      }
      const record = parseAndValidateRecord(event.content);
      if (record.groupId !== expectedGroup) return { ok: false, code: 'CROSS_GROUP' };
      const d = Array.isArray(event.tags) ? event.tags.filter((t) => Array.isArray(t) && t[0] === 'd').map((t) => String(t[1] || '')) : [];
      if (!d.length || d.some((v) => v !== d[0])) return { ok: false, code: 'BAD_D_TAG' };
      if (d[0] !== record.groupId && d[0] !== record.groupId + ':' + record.controlEpoch) return { ok: false, code: 'WRONG_D_TAG' };
      if (storeStatus === 'CONTROL_CONFLICT') return { ok: false, code: 'CONTROL_CONFLICT' };
      const prev = verified && verified.record ? verified.record : null;
      let occupied = false;
      controlEvents.forEach((row, id) => {
        // Records of an admin key that was replaced do not hold a place in the new chain.
        if (id !== String(event.id) && row.record.controlEpoch === record.controlEpoch && row.record.rootAdminPubkey === record.rootAdminPubkey) occupied = true;
      });
      if (occupied) return { ok: false, code: 'EPOCH_OCCUPIED' };
      authorizeTransition(prev, record, event.pubkey);
      return {
        ok: true,
        code: 'PREVIEW_OK',
        prev: prev ? JSON.parse(JSON.stringify(prev)) : null,
        next: JSON.parse(JSON.stringify(record)),
      };
    } catch (e) {
      return { ok: false, code: (e && e.code) || 'REJECTED' };
    }
  }

  function getAdmin2faRejections() {
    const out = {};
    admin2faRejections.forEach((code, id) => {
      out[id] = code;
    });
    return out;
  }

  function ingestControlEvents(eventList, options) {
    const list = Array.isArray(eventList) ? eventList : [];
    const outcomes = [];
    list.forEach((ev) => {
      const r = acceptControlEvent(ev, Object.assign({}, options || {}, { persist: false }));
      outcomes.push({ eventId: ev && ev.id, ok: r.ok, status: r.status, code: r.code });
    });
    if ((options || {}).persist !== false) persistEventSet();
    reconstructControlState();
    return outcomes;
  }

  /**
   * The control record of another group, read from that group's own signed events: the newest record of its main admin,
   * then what the admins he appointed changed since. Nothing is stored and this group's state is not touched.
   */
  function readOtherGroup(eventList, groupId, rootPubkey) {
    const root = normalizePubkey(rootPubkey);
    const latest = Math.floor(Date.now() / 1000) + MAX_CREATED_AT_SKEW_SEC;
    const rows = [];
    (Array.isArray(eventList) ? eventList : []).forEach((ev) => {
      try {
        if (!root || !ev || ev.kind !== GROUP_CONTROL_EVENT_KIND || ev.created_at > latest || !strictVerifyEvent(ev)) return;
        const record = parseAndValidateRecord(ev.content);
        if (record.groupId === groupId && record.rootAdminPubkey === root) rows.push({ event: ev, record });
      } catch (_e) {}
    });
    let tip = rows
      .filter((r) => normalizePubkey(r.event.pubkey) === root)
      .sort((a, b) => b.record.controlEpoch - a.record.controlEpoch || b.event.created_at - a.event.created_at)[0];
    if (!tip) return null;
    for (;;) {
      const next = new Map();
      rows.forEach((r) => {
        if (r.record.controlEpoch !== tip.record.controlEpoch + 1) return;
        try {
          authorizeTransition(tip.record, r.record, r.event.pubkey);
          next.set(contentFingerprint(r.record), r);
        } catch (_e) {}
      });
      if (next.size !== 1) return Object.freeze(Object.assign({}, tip.record, { verified: true }));
      tip = next.values().next().value;
    }
  }

  function getConflictCandidates() {
    return Object.freeze((conflictCandidates || []).slice());
  }

  function mutationsBlockedByConflict() {
    return storeStatus === 'CONTROL_CONFLICT' || storeStatus === 'CONFLICT';
  }

  function clearVerified(networkTag) {
    bindStore(resolveGroupId(networkTag));
    verified = null;
    controlEvents.clear();
    conflictCandidates = [];
    setStatus('MISSING');
    try {
      window.localStorage.removeItem(cacheKey(boundKey || resolveGroupId()));
    } catch (_e) {}
    syncOut();
  }

  function revalidateFromCache() {
    const cached = loadCacheRaw();
    if (!cached) {
      clearVerified();
      return { ok: false, status: 'MISSING', code: 'NO_CACHE' };
    }
    clearVerified();
    // v2 event-set cache
    if (cached && cached.v === 2 && Array.isArray(cached.rows)) {
      const events = cached.rows.map((r) => r && r.event).filter(Boolean);
      ingestControlEvents(events, { persist: false });
      if (storeStatus === 'VERIFIED') {
        persistEventSet();
        return { ok: true, status: 'VERIFIED', record: verified && verified.record, event: verified && verified.event };
      }
      if (storeStatus === 'CONTROL_CONFLICT') {
        return {
          ok: false,
          status: 'CONTROL_CONFLICT',
          code: 'SAME_EPOCH_CONFLICT',
          conflictCandidates: getConflictCandidates(),
        };
      }
      try {
        window.localStorage.removeItem(cacheKey(resolveGroupId()));
      } catch (_e) {}
      return { ok: false, status: storeStatus, code: 'CACHE_REJECTED' };
    }
    // legacy single-event cache
    const result = acceptControlEvent(cached, { persist: false });
    if (!result.ok && result.status !== 'CONTROL_CONFLICT') {
      try {
        window.localStorage.removeItem(cacheKey(resolveGroupId()));
      } catch (_e) {}
    } else if (result.ok) {
      persistEventSet();
    }
    return result;
  }

  const publicStates = new WeakMap();
  function getVerifiedControlState(networkTag) {
    bindStore(resolveGroupId(networkTag));
    if (!verified || !verified.record) return null;
    // Frozen all the way down, so the same signed state can be handed to every caller.
    if (publicStates.has(verified)) return publicStates.get(verified);
    const r = verified.record;
    const caps = Object.create(null);
    Object.keys(r.capabilities).forEach((pk) => {
      caps[pk] = r.capabilities[pk].slice();
    });
    const out = deepFreeze({
      schema: r.schema,
      version: r.version,
      groupId: r.groupId,
      controlEpoch: r.controlEpoch,
      rootAdminPubkey: r.rootAdminPubkey,
      admin2faSignerPubkey: r.admin2faSignerPubkey || null,
      capabilities: caps,
      invitePolicy: r.invitePolicy,
      blockedPubkeys: r.blockedPubkeys.slice(),
      membershipEpoch: r.membershipEpoch,
      groupSettings: {
        displayName: r.groupSettings.displayName,
        networkTag: r.groupSettings.networkTag,
        description: r.groupSettings.description || '',
        logoRef: r.groupSettings.logoRef || '',
      },
      createdAt: r.createdAt,
      membershipRoot: r.membershipRoot,
      eventId: verified.event && verified.event.id,
      issuerPubkey: verified.event && verified.event.pubkey,
      verified: true,
      source: 'signed-group-control',
    });
    publicStates.set(verified, out);
    return out;
  }

  /** AC9: return frozen signed tip event for typed admin signer base verification. */
  function getVerifiedControlEvent(networkTag) {
    bindStore(resolveGroupId(networkTag));
    if (!verified || !verified.event) return null;
    try {
      return JSON.parse(JSON.stringify(verified.event));
    } catch (_e) {
      return verified.event;
    }
  }

  function getControlEpoch() {
    return verified && verified.record ? verified.record.controlEpoch : 0;
  }

  function getInvitePolicy() {
    return verified && verified.record ? verified.record.invitePolicy : null;
  }

  function getCapabilities(pubkey) {
    const pk = normalizePubkey(pubkey);
    if (!pk || !verified || !verified.record) return Object.freeze([]);
    const r = verified.record;
    if (pk === r.rootAdminPubkey) {
      return Object.freeze(['ROOT_ADMIN'].concat(MAP_CAPABILITIES));
    }
    return Object.freeze((r.capabilities[pk] || []).slice());
  }

  function isBlocked(pubkey) {
    const pk = normalizePubkey(pubkey);
    if (!pk || !verified || !verified.record) return false;
    return verified.record.blockedPubkeys.indexOf(pk) !== -1;
  }

  function getGroupSettings(networkTag) {
    if (networkTag) bindStore(resolveGroupId(networkTag));
    if (!verified || !verified.record) return null;
    return Object.freeze({
      displayName: verified.record.groupSettings.displayName,
      networkTag: verified.record.groupSettings.networkTag,
      groupId: verified.record.groupId,
      description: verified.record.groupSettings.description || '',
      logoRef: verified.record.groupSettings.logoRef || '',
    });
  }

  /** Verified chain epoch 1..tip (signed events only) — the canonical admin activity record. */
  function getVerifiedControlChain(networkTag) {
    bindStore(resolveGroupId(networkTag));
    if (!verified || !Array.isArray(verified.chain)) return [];
    return verified.chain.map((row) =>
      deepFreeze({
        eventId: String(row.event.id || ''),
        issuerPubkey: normalizePubkey(row.event.pubkey),
        createdAt: row.event.created_at,
        controlEpoch: row.record.controlEpoch,
        record: JSON.parse(serializeRecord(row.record)),
      })
    );
  }

  /**
   * Additive merge of the shared (same-profile) event-set cache into this tab's store.
   * Every cached event is re-verified; nothing is dropped, so a missing cache never erases state.
   */
  function syncFromSharedCache(networkTag) {
    const scope = resolveGroupId(networkTag);
    bindStore(scope);
    let cached = null;
    try {
      const raw = window.localStorage.getItem(cacheKey(scope));
      cached = raw ? JSON.parse(raw) : null;
    } catch (_e) {
      cached = null;
    }
    const rows = cached && cached.v === 2 && Array.isArray(cached.rows) ? cached.rows : [];
    const fresh = rows
      .map((r) => r && r.event)
      .filter((ev) => ev && ev.id && !controlEvents.has(String(ev.id)));
    if (fresh.length) ingestControlEvents(fresh, { persist: false, groupId: scope });
    return { ok: storeStatus === 'VERIFIED', status: storeStatus, added: fresh.length };
  }

  /** Admission delegate status from the verified chain: active now, or retired at a known epoch. */
  function admissionDelegateInfo(pubkey, networkTag) {
    bindStore(resolveGroupId(networkTag));
    const pk = normalizePubkey(pubkey);
    const out = { pubkey: pk, active: false, retired: false, retiredAtEpoch: null, activeEpochs: [] };
    if (!pk || !verified || !verified.record) return Object.freeze(out);
    const now = verified.record.capabilities[pk] || [];
    out.active = now.indexOf(ADMISSION_CAP) !== -1;
    out.retired = !out.active && now.indexOf(ADMISSION_RETIRED_CAP) !== -1;
    let lastActive = 0;
    (verified.chain || []).forEach((row) => {
      const caps = row.record.capabilities[pk] || [];
      const e = row.record.controlEpoch;
      if (caps.indexOf(ADMISSION_CAP) !== -1) {
        out.activeEpochs.push(e);
        lastActive = e;
        out.retiredAtEpoch = null;
      } else if (lastActive && out.retiredAtEpoch == null && caps.indexOf(ADMISSION_RETIRED_CAP) !== -1) {
        out.retiredAtEpoch = e;
      }
    });
    if (!out.retired) out.retiredAtEpoch = null;
    out.activeEpochs = Object.freeze(out.activeEpochs);
    return Object.freeze(out);
  }

  function activeAdmissionDelegates(networkTag) {
    bindStore(resolveGroupId(networkTag));
    if (!verified || !verified.record) return [];
    const caps = verified.record.capabilities;
    return Object.keys(caps).filter((pk) => (caps[pk] || []).indexOf(ADMISSION_CAP) !== -1).sort();
  }

  function getStatus(networkTag) {
    if (networkTag) bindStore(resolveGroupId(networkTag));
    else if (!boundKey) bindStore(resolveGroupId());
    return storeStatus;
  }

  function buildSignDraft(record, pubkey) {
    const content = serializeRecord(record);
    return {
      kind: GROUP_CONTROL_EVENT_KIND,
      created_at: record.createdAt,
      pubkey: pubkey || record.rootAdminPubkey,
      tags: [
        ['d', record.groupId + ':' + record.controlEpoch],
        ['t', record.groupId],
        ['sos-control', 'v' + SCHEMA_VERSION],
      ],
      content,
    };
  }

  async function signControlRecord(record) {
    const S = App.SosCryptoSigner;
    if (!S || typeof S.signTypedAdminOperation !== 'function') {
      throw Object.assign(new Error('SIGNER_MISSING'), { code: 'SIGNER_MISSING' });
    }
    if (record && record.groupId) bindStore(record.groupId);
    // Bootstrap-only path when no verified tip exists
    if (!verified || !verified.event) {
      return Promise.resolve(
        S.signTypedAdminOperation({
          version: 1,
          operation: 'BOOTSTRAP_GROUP_CONTROL',
          displayName: record.groupSettings && record.groupSettings.displayName,
          description: (record.groupSettings && record.groupSettings.description) || undefined,
          logoRef: (record.groupSettings && record.groupSettings.logoRef) || undefined,
          invitePolicy: record.invitePolicy,
          groupId: record.groupId,
          admin2faSignerPubkey: record.admin2faSignerPubkey || undefined,
        })
      );
    }
    throw Object.assign(new Error('USE_TYPED_MUTATION'), {
      code: 'USE_TYPED_MUTATION',
      message: 'Use GroupControlMutations.applyControlMutation (AC9)',
    });
  }

  const api = {
    GROUP_CONTROL_EVENT_KIND,
    GROUP_CONTROL_KIND_CLASS,
    PARAMETERIZED_REPLACEABLE_INTENTIONAL,
    GROUP_CONTROL_D_TAG_VALUE_RULE,
    CONTROL_HISTORY_DEPENDS_ON_RELAY_RETENTION,
    SCHEMA_NAME,
    SCHEMA_VERSION,
    INITIAL_INVITE_POLICY,
    INVITE_POLICIES,
    MAP_CAPABILITIES,
    DELEGABLE_BY_PERMISSION_MANAGER,
    CAPABILITY_DELEGATION_MODEL,
    MEMBERSHIP_CONTROL_MODEL_PROPOSAL,
    CURRENT_CONTROL_CONFLICT_RECOVERY_MODEL,
    ROOT_CAN_RESOLVE_CONTROL_CONFLICT,
    DELEGATED_ADMIN_CAN_RESOLVE_CONTROL_CONFLICT,
    CONTROL_CONFLICT_FAILS_CLOSED,
    CONTROL_CONFLICT_CANDIDATES_RETAINED,
    CONTROL_CONFLICT_RESOLUTION_DETERMINISTIC,
    CONTROL_RECONSTRUCTION_ORDER_INDEPENDENT,
    CONTROL_ORDERING_SOURCE: 'controlEpoch',
    CONTROL_EPOCH_RULE: 'exact_+1 (root RESOLVE_CONTROL_CONFLICT may advance conflictEpoch+1 from frozen tip)',
    RELAY_IS_AUTHORITY: false,
    AUDIT_LOG_SEPARATE_FROM_CONTROL_STATE: true,
    CONTROL_STATE_SERVER_CONSUMABLE: true,
    INITIAL_GROUP_DISPLAY_NAME_SOURCE: 'App.COMMUNITY_CONTEXT (yalacommunity), distinct from NETWORK_TAG groupId',
    parseAndValidateRecord,
    serializeRecord,
    buildBootstrapRecord,
    buildSignDraft,
    signControlRecord,
    acceptControlEvent,
    ingestControlEvents,
    readOtherGroup,
    previewControlTransition,
    getAdmin2faRejections,
    ADMIN_2FA_CONTROL_CHAIN_ENFORCED_WHEN_ACTIVE: true,
    reconstructControlState,
    clearVerified,
    revalidateFromCache,
    getVerifiedControlState,
    getVerifiedControlEvent,
    getControlEpoch,
    getInvitePolicy,
    getCapabilities,
    isBlocked,
    getGroupSettings,
    getStatus,
    getConflictCandidates,
    mutationsBlockedByConflict,
    legacyRootPubkey,
    resolveGroupId,
    resolveExpectedGroup,
    bindStore,
    storeFor: (tag) => {
      bindStore(tag);
      syncOut();
      return controlStores.get(String(tag));
    },
    clearAllStores,
    getVerifiedControlChain,
    syncFromSharedCache,
    configuredRootPubkeys,
    ADMISSION_DELEGATE_CAPABILITIES,
    admissionDelegateInfo,
    activeAdmissionDelegates,
    FIRST_GROUP_NETWORK_TAG,
    DESCRIPTION_MAX,
    LOGO_REF_MAX,
    FIRST_GROUP_ROOT_MUST_BE_CONFIGURED: true,
    DELEGATED_SELF_GRANT_FORBIDDEN: true,
    CONTROL_STATE_A_CANNOT_REPLACE_B: true,
    GROUP_CONTROL_STORE_MULTI_COMMUNITY_READY: true,
    GROUP_CONTROL_CACHE_NAMESPACED: true,
    normalizePubkey,
  };

  Object.freeze(api);
  App.GroupControlState = api;
  window.SosGroupControlState = api;
})(typeof window !== 'undefined' ? window : globalThis);
