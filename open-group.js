/* פתיחת קבוצה חדשה. המפתח הפרטי נוצר בדפדפן, מוצג למנהל, ואינו נשמר ואינו נשלח. */
(function initOpenGroup() {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const NT = window.NostrTools;
  const ENDPOINT = './__sos-test-group';
  let secretText = '';
  let adminPubkey = '';
  let testServer = false;

  const cleanName = () => $('groupName').value.replace(/[<>"'`\\]/g, '').trim();
  const randomTag = () =>
    'sos-' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

  function refresh() {
    $('create').disabled = !(cleanName() && adminPubkey && $('keySaved').checked);
  }

  function download(filename, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  $('makeKey').addEventListener('click', () => {
    const sk = NT.generateSecretKey();
    adminPubkey = NT.getPublicKey(sk);
    secretText = NT.nip19.nsecEncode(sk);
    sk.fill(0);
    $('keyText').value = secretText;
    $('keyBox').hidden = false;
    $('keySaved').checked = false;
    refresh();
  });
  $('copyKey').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(secretText);
      $('status').textContent = 'המפתח הועתק';
    } catch (_e) {
      $('keyText').select();
      $('status').textContent = 'ההעתקה נחסמה. סמנו את המפתח והעתיקו ידנית';
    }
  });
  $('saveKey').addEventListener('click', () => download('SOS-group-admin-key.txt', secretText + '\n'));
  $('groupName').addEventListener('input', refresh);
  $('keySaved').addEventListener('change', refresh);

  $('create').addEventListener('click', async () => {
    const config = { name: cleanName(), networkTag: randomTag(), adminPubkey, admissionUrl: '' };
    $('create').disabled = true;
    $('status').textContent = '';
    if (testServer) {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      }).catch(() => null);
      if (!res || !res.ok) {
        $('status').textContent = 'יצירת הקבוצה נכשלה. ודאו שחלון השרת פתוח ונסו שוב';
        refresh();
        return;
      }
      $('done').innerHTML =
        '<p>הקבוצה נוצרה. עכשיו: כנסו לקבוצה, לחצו "הירשם", בחרו "יש לי כבר קוד אישי", הדביקו את מפתח המנהל ולחצו "הפעלת ניהול הקבוצה".</p>' +
        '<a class="btn primary" href="./videos.html">כניסה לקבוצה</a>';
    } else {
      download('group-config.js', 'globalThis.SOS_GROUP = ' + JSON.stringify(config, null, 2) + ';\n');
      $('done').textContent =
        'הקובץ group-config.js ירד. העתיקו את כל קבצי הממשק למאגר GitHub חדש, החליפו בו את group-config.js בקובץ שירד, ' +
        'ומחקו או עדכנו את הקובץ CNAME לדומיין של הקבוצה.';
    }
    $('done').hidden = false;
  });

  fetch(ENDPOINT, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (!info || info.test !== true) return;
      testServer = true;
      if (info.name) {
        $('existingName').textContent = info.name;
        $('existing').hidden = false;
      }
    })
    .catch(() => {});
})();
