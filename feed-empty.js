/**
 * הפיד הריק: מה רואים כשבקבוצה עוד אין אף פוסט.
 * videos.js מחליט מתי הפיד באמת ריק; כאן רק מציגים, לפי מי שצופה: אורח, ממתין לאישור, חבר או מנהל.
 * המסך נעלם לבד ברגע שמופיע הפוסט הראשון.
 */
(function initFeedEmpty(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const ID = 'sosFeedEmpty';
  let offline = false;
  let watcher = null;

  function viewer() {
    if (App.guestMode === true || !App.publicKey) return 'guest';
    const root = App.FirstGroupAdmin;
    if (root && typeof root.isConfiguredRoot === 'function' && root.isConfiguredRoot(App.publicKey)) return 'admin';
    const gate = App.ApprovalGate;
    return !gate || gate.check('post_create').ok ? 'member' : 'pending';
  }

  const VIEW = {
    guest: {
      title: 'כאן עוד שקט',
      text: 'עדיין אין פוסטים בקהילה.',
      actions: [['signup', 'הרשמה לקהילה'], ['login', 'כבר יש לי חשבון']],
    },
    pending: {
      title: 'עוד רגע מתחילים',
      text: 'עדיין אין פוסטים בקהילה, והחשבון שלך מחכה לאישור מנהל. אחרי האישור אפשר לפרסם ראשון.',
      actions: [['approval', 'בדיקת האישור שלי']],
    },
    member: {
      title: 'הבמה פנויה',
      text: 'עדיין אין פוסטים בקהילה. סרטון קצר או תמונה, והפיד מתעורר.',
      actions: [['post', 'פרסום הפוסט הראשון']],
    },
    admin: {
      title: 'הקהילה שלך באוויר',
      text: 'חסר רק הפוסט הראשון. פרסמו סרטון או תמונה, ושתפו את הקישור כדי שחברים יצטרפו.',
      actions: [['post', 'פרסום הפוסט הראשון'], ['share', 'שיתוף הקישור לקהילה']],
    },
    offline: {
      title: 'אין חיבור לרשת כרגע',
      text: 'ממשיכים לנסות. ברגע שהחיבור יחזור, הפוסטים יופיעו כאן.',
      actions: [],
    },
  };

  const CSS =
    // Same area as the loading screen: above the bottom menu on a phone, beside the side menu on a computer.
    '#sosFeedEmpty{position:fixed;top:0;left:0;right:0;bottom:calc(56px + var(--safe-bottom,0px));z-index:40;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:72px 20px 24px;overflow:auto;direction:rtl;text-align:center;color:#fff;font-family:Assistant,Rubik,Heebo,system-ui,sans-serif;background:#070b19 url("./icons/chat-desktop-cyber-bg.png?v=20261206logo1") center/cover no-repeat}' +
    '#sosFeedEmpty::before{content:"";position:fixed;inset:inherit;background:radial-gradient(70% 55% at 50% 46%,rgba(5,9,20,.86),rgba(5,9,20,.35));pointer-events:none}' +
    '#sosFeedEmpty .sfe-in{position:relative;width:100%;max-width:400px;margin:auto}' +
    '#sosFeedEmpty .sfe-signal{position:relative;width:112px;height:112px;margin:28px auto 44px}' +
    '#sosFeedEmpty .sfe-signal img{position:absolute;inset:0;z-index:1;width:100%;height:100%;object-fit:contain;border-radius:26px}' +
    '#sosFeedEmpty .sfe-signal i{position:absolute;inset:0;border-radius:34px;border:2px solid #2d88ff;opacity:0;animation:sfePulse 3.6s cubic-bezier(.2,.6,.3,1) infinite}' +
    '#sosFeedEmpty .sfe-signal i:nth-of-type(2){border-color:#22c55e;animation-delay:1.2s}' +
    '#sosFeedEmpty .sfe-signal i:nth-of-type(3){border-color:#ff2d55;animation-delay:2.4s}' +
    '@keyframes sfePulse{0%{transform:scale(1);opacity:.85}100%{transform:scale(1.85);opacity:0}}' +
    '#sosFeedEmpty h2{margin:0 0 8px;font-size:clamp(1.7rem,7vw,2.2rem);line-height:1.15;font-weight:700;color:#fff;text-wrap:balance}' +
    '#sosFeedEmpty p{margin:0 auto 22px;max-width:34ch;font-size:1.05rem;line-height:1.55;color:#cfd8ea;text-wrap:pretty}' +
    '#sosFeedEmpty button{display:block;width:100%;max-width:300px;min-height:48px;margin:0 auto 10px;border:0;border-radius:14px;font:inherit;font-size:1.05rem;font-weight:700;color:#fff;background:#2d88ff;cursor:pointer}' +
    '#sosFeedEmpty button+button{background:rgba(255,255,255,.12)}' +
    '#sosFeedEmpty button:focus-visible{outline:2px solid #fff;outline-offset:2px}' +
    '#sosFeedEmpty .sfe-note{margin:14px auto 0;font-size:.92rem;color:#9fb0cc}' +
    'body:has(#sosFeedEmpty) .videos-nav-arrows{display:none!important}' +
    '@media (min-width:769px){#sosFeedEmpty{right:var(--videos-desktop-nav-width,260px);bottom:0}}' +
    '@media (prefers-reduced-motion:reduce){#sosFeedEmpty .sfe-signal i{animation:none;opacity:.35;transform:scale(1.25)}#sosFeedEmpty .sfe-signal i:nth-of-type(2){transform:scale(1.5)}#sosFeedEmpty .sfe-signal i:nth-of-type(3){transform:scale(1.75)}}';

  async function share(button) {
    // The main address of SOS010 is the home page; its community is one step further.
    const url = new URL(window.SOS_GROUP ? './' : './videos.html', window.location.href).href;
    const name = window.SosGroupBrand ? window.SosGroupBrand.name() : 'הכיכר';
    try {
      if (navigator.share) await navigator.share({ title: name, text: 'הצטרפו לקהילה ' + name, url });
      else {
        await navigator.clipboard.writeText(url);
        button.textContent = 'הקישור הועתק';
      }
    } catch (e) {
      if (!e || e.name !== 'AbortError') button.textContent = url;
    }
  }

  function act(name, button) {
    if (name === 'signup' && App.openAuthPrompt) App.openAuthPrompt('', { step: 'email' });
    if (name === 'login' && App.openAuthPrompt) App.openAuthPrompt('', { step: 'login' });
    if (name === 'post' && window.openCompose) window.openCompose({});
    if (name === 'approval' && App.ApprovalGate) App.ApprovalGate.require('post_create').then(render);
    if (name === 'share') share(button);
  }

  function hasPosts() {
    return !!document.querySelector('#videosStream .videos-feed__card[data-event-id]');
  }

  function render() {
    const el = document.getElementById(ID);
    if (!el) return;
    const key = offline ? 'offline' : viewer();
    if (el.dataset.view === key) return;
    el.dataset.view = key;
    const view = VIEW[key];
    el.querySelector('h2').textContent = view.title;
    el.querySelector('p').textContent = view.text;
    const box = el.querySelector('.sfe-actions');
    box.textContent = '';
    view.actions.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = a[1];
      b.addEventListener('click', () => act(a[0], b));
      box.appendChild(b);
    });
    el.querySelector('.sfe-note').hidden = offline;
  }

  function hide() {
    const el = document.getElementById(ID);
    if (el) el.remove();
    if (watcher) watcher.disconnect();
    watcher = null;
  }

  /** opts.offline: no relay answered, so we cannot say that the group is empty. */
  function show(opts) {
    offline = !!(opts && opts.offline);
    if (hasPosts()) return hide();
    if (!document.getElementById(ID)) {
      if (!document.getElementById(ID + 'Css')) {
        const css = document.createElement('style');
        css.id = ID + 'Css';
        css.textContent = CSS;
        document.head.appendChild(css);
      }
      const el = document.createElement('section');
      el.id = ID;
      el.setAttribute('aria-live', 'polite');
      el.innerHTML =
        '<div class="sfe-in"><div class="sfe-signal" aria-hidden="true"><i></i><i></i><i></i><img alt=""></div>' +
        '<h2></h2><p></p><div class="sfe-actions"></div><div class="sfe-note">פוסטים חדשים יופיעו כאן לבד</div></div>';
      const img = el.querySelector('img');
      if (window.SosGroupBrand) {
        img.src = window.SosGroupBrand.logo();
        img.dataset.sosBrand = 'logo';
      } else img.src = './icons/sos-logo-mobile.png?v=20261206logo1';
      (document.querySelector('main.videos-feed') || document.body).appendChild(el);
      const stream = document.getElementById('videosStream');
      if (stream && !watcher) {
        watcher = new MutationObserver(() => { if (hasPosts()) hide(); });
        watcher.observe(stream, { childList: true });
      }
    }
    render();
  }

  window.addEventListener('sos-first-group-state-changed', render);
  setInterval(render, 2000);

  App.FeedEmpty = Object.freeze({ show, hide, isShown: () => !!document.getElementById(ID) });
})(window);
