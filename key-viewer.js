(function initKeyViewer(window) {
  const reg = window.SOSIdentityStorageGeneration || (window.SOSIdentityStorageGeneration = {});
  reg['key-viewer.js'] = 'browser-secure-cutover-v1';
  window.SOS_IDENTITY_STORAGE_CODE_VERSION = 'browser-secure-cutover-v1';
  const App = window.NostrApp || (window.NostrApp = {});

  const modal = document.getElementById('keyModal');
  if (!modal) return;

  const textarea = document.getElementById('keyViewerTextarea');
  const statusLabel = document.getElementById('keyViewerStatus');

  function setStatus(message = '', tone = 'info') {
    if (!statusLabel) return;
    statusLabel.textContent = message;
    statusLabel.style.color = tone === 'error' ? '#ff6b6b' : '';
  }

  function ensureKeys() {
    if (typeof App.ensureKeys === 'function') {
      try {
        return App.ensureKeys();
      } catch (err) {
        console.error('ensureKeys failed', err);
        return { ok: false, state: App.IDENTITY_RECOVERY_REQUIRED || 'IDENTITY_RECOVERY_REQUIRED' };
      }
    }
    return { ok: false, state: App.IDENTITY_NEW_USER || 'IDENTITY_NEW_USER' };
  }

  function getDisplayKey() {
    const identity = ensureKeys();
    if (!identity || identity.ok !== true) {
      return null;
    }
    // F5A: normal key-viewer must NOT read App.privateKey / raw K.
    // Raw K never leaves the Worker; recovery is only via the isolated signer (F5B6-W handoff, then F5B5 reveal).
    if (
      App.SosCryptoSigner &&
      typeof App.SosCryptoSigner.isWorkerAuthoritative === 'function' &&
      App.SosCryptoSigner.isWorkerAuthoritative()
    ) {
      return null;
    }
    if (!App.privateKey) {
      return null;
    }
    const privateKey = App.privateKey;
    if (typeof App.encodePrivateKey === 'function') {
      try {
        return App.encodePrivateKey(privateKey);
      } catch (err) {
        console.warn('encodePrivateKey failed', err);
      }
    }
    return privateKey;
  }

  function openKeyViewer() {
    // F5A normal view: public metadata only when Worker authoritative
    if (
      App.SosCryptoSigner &&
      typeof App.SosCryptoSigner.isWorkerAuthoritative === 'function' &&
      App.SosCryptoSigner.isWorkerAuthoritative()
    ) {
      const pub = App.publicKey || '';
      const fp = pub ? pub.slice(0, 8) + '…' + pub.slice(-8) : '';
      const RB = App.RecoveryBackup;
      const backedUp = !!(RB && RB.isBackupConfirmed(pub));
      textarea.value = pub
        ? 'PUBLIC_KEY=' + pub + (fp ? '\nFINGERPRINT=' + fp : '') +
          '\n\nהמפתח הפרטי נשמר במנגנון האבטחה של SOS ואינו מוצג במסך הרגיל.' +
          '\nהמפתח האישי: ' + (backedUp ? 'נשמר כקובץ' : 'עדיין לא נשמר כקובץ')
        : '';
      setStatus(pub ? (backedUp ? 'המפתח האישי נשמר.' : 'מומלץ לקבל את המפתח האישי ולשמור אותו כקובץ.') : 'אין זהות פעילה.', pub ? 'info' : 'error');
      const backupBtn = document.getElementById('keyViewerBackupBtn');
      if (backupBtn) backupBtn.hidden = !pub || backedUp || !RB;
      modal.style.display = 'flex';
      modal.setAttribute('aria-hidden', 'false');
      return;
    }
    const key = getDisplayKey();
    if (!key) {
      textarea.value = '';
      setStatus('לא נמצא מפתח לשחזור.', 'error');
    } else {
      textarea.value = key;
      setStatus('שמור את המפתח במקום בטוח.');
      textarea.focus();
      textarea.select();
    }
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeKeyViewer() {
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
  }

  function clearCredentials() {
    // Deprecated thin clear — prefer App.logoutIdentity for atomic Web+Native logout
    try {
      if (window.SOSKeyStorage && typeof window.SOSKeyStorage.clearPrivateKey === 'function') {
        window.SOSKeyStorage.clearPrivateKey();
      }
      window.localStorage.removeItem('nostr_profile');
    } catch (err) {
      console.error('Failed clearing local credentials', err);
    }
    App.privateKey = null;
    App.publicKey = null;
  }

  async function copyKeyViewer() {
    if (!textarea.value) {
      setStatus('אין מפתח להעתקה.', 'error');
      return;
    }
    if (!navigator.clipboard) {
      setStatus('הדפדפן לא תומך בהעתקה אוטומטית.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(textarea.value);
      setStatus('המפתח הועתק ללוח.');
    } catch (err) {
      console.error('Copy key failed', err);
      setStatus('נכשלה ההעתקה ללוח.', 'error');
    }
  }

  const LOGOUT_ID = 'sosLogoutDialog';

  function closeLogoutDialog() {
    const el = document.getElementById(LOGOUT_ID);
    if (el) el.remove();
  }

  /** Saves the key of the connected account to a file. The key itself is never shown on the screen. */
  function saveKeyFile(note) {
    const key = getDisplayKey();
    if (!key) return;
    const url = URL.createObjectURL(new Blob([key], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SOS-personal-key.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    note.textContent = 'הקובץ נשמר בתיקיית ההורדות. שמרו אותו במקום פרטי.';
  }

  function doLogout(note) {
    if (typeof App.logoutIdentity !== 'function') {
      clearCredentials();
      window.location.replace('videos.html');
      return;
    }
    const result = App.logoutIdentity({ redirect: true, redirectUrl: 'videos.html' });
    if (result && result.blocked === true) closeLogoutDialog();
    else if (!result || result.ok !== true) note.textContent = 'ההתנתקות נכשלה. נסו שוב.';
  }

  /** The only logout screen: confirms, says which account it is, and never shows a private key. */
  function logoutAndSwitchUser() {
    const authority = App.SessionAuthority || window.SosSessionAuthority;
    if (authority && typeof authority.isDetached === 'function' && authority.isDetached()) {
      // Another tab already switched account: show that account instead of logging it out from here.
      window.location.reload();
      return;
    }
    closeKeyViewer();
    closeLogoutDialog();
    if (!document.getElementById(LOGOUT_ID + 'Css')) {
      const css = document.createElement('style');
      css.id = LOGOUT_ID + 'Css';
      css.textContent =
        '#sosLogoutDialog{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.72);direction:rtl;font-family:inherit}' +
        '#sosLogoutDialog .sld-card{width:100%;max-width:360px;box-sizing:border-box;background:#14161d;color:#fff;border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:0 22px 20px;text-align:center;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.6)}' +
        '#sosLogoutDialog .sld-bar{height:4px;margin:0 -22px 22px;background:linear-gradient(90deg,#2d88ff,#22c55e,#ff2d55)}' +
        '#sosLogoutDialog h2{margin:0 0 6px;font-size:20px;line-height:1.3;font-weight:700;color:#fff}' +
        '#sosLogoutDialog p{margin:0 0 18px;font-size:15px;line-height:1.55;color:#c6cad3}' +
        '#sosLogoutDialog .sld-name{margin:0 0 12px;color:#fff;font-weight:600;overflow-wrap:anywhere}' +
        '#sosLogoutDialog .sld-note{margin:12px 0 0;font-size:14px;color:#8fd3a8}' +
        '#sosLogoutDialog .sld-note:empty{display:none}' +
        '#sosLogoutDialog button{display:block;width:100%;min-height:46px;margin:0 0 10px;border:0;border-radius:12px;font:inherit;font-size:16px;font-weight:700;cursor:pointer;color:#fff;background:#2a2e3a}' +
        '#sosLogoutDialog button[data-sld="out"]{background:#c92a3f}' +
        '#sosLogoutDialog button[data-sld="save"]{margin:0;min-height:44px;background:none;color:#7db8ff;font-size:15px;font-weight:600}' +
        '#sosLogoutDialog button:focus-visible{outline:2px solid #fff;outline-offset:2px}';
      document.head.appendChild(css);
    }
    const el = document.createElement('div');
    el.id = LOGOUT_ID;
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'sldTitle');
    el.innerHTML =
      '<div class="sld-card"><div class="sld-bar"></div><h2 id="sldTitle">להתנתק מהחשבון?</h2><p class="sld-name"></p>' +
      '<p>כדי להיכנס שוב צריך את המפתח האישי שקיבלת בהרשמה. בלי המפתח אי אפשר לחזור לחשבון הזה.</p>' +
      '<button type="button" data-sld="out">התנתק</button><button type="button" data-sld="cancel">ביטול</button>' +
      '<button type="button" data-sld="save">שמירת המפתח כקובץ</button><p class="sld-note" role="status"></p></div>';
    const name = String((App.profile && App.profile.name) || '').trim();
    const nameEl = el.querySelector('.sld-name');
    if (name) nameEl.textContent = name;
    else nameEl.remove();
    if (!getDisplayKey()) el.querySelector('[data-sld="save"]').remove();
    const note = el.querySelector('.sld-note');
    el.addEventListener('click', (event) => {
      event.stopPropagation();
      const act = event.target === el ? 'cancel' : event.target.getAttribute('data-sld');
      if (act === 'cancel') closeLogoutDialog();
      if (act === 'save') saveKeyFile(note);
      if (act === 'out') doLogout(note);
    });
    el.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') closeLogoutDialog();
    });
    document.body.appendChild(el);
    el.querySelector('[data-sld="cancel"]').focus();
  }

  modal.addEventListener('click', (event) => {
    if (event.target === modal) {
      closeKeyViewer();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && modal.style.display === 'flex') {
      closeKeyViewer();
    }
  });

  Object.assign(App, {
    openKeyViewer,
    closeKeyViewer,
    copyKeyViewer,
    logoutAndSwitchUser,
  });

  window.openKeyViewer = openKeyViewer;
  window.closeKeyViewer = closeKeyViewer;
  window.copyKeyViewer = copyKeyViewer;
  window.logoutAndSwitchUser = logoutAndSwitchUser;
})(window);
