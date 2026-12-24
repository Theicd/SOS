/** מסכי האישור והחסימה ב-SO CALL: כרטיס בקשה, שורת המתנה, חסימה בתפריט ורשימת החסומים. */
(function initChatConsentUi(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const doc = window.document;
  const C = () => App.ChatConsent;
  const $ = (id) => doc.getElementById(id);
  const panel = () => doc.querySelector('.chat-panel');
  const active = () => (typeof App.getActiveChatPeer === 'function' && App.getActiveChatPeer()) || '';

  function el(tag, props, children) {
    const n = Object.assign(doc.createElement(tag), props || {});
    (children || []).forEach((c) => c && n.append(c));
    return n;
  }

  function nameOf(peer) {
    const c = App.chatState && App.chatState.contacts && App.chatState.contacts.get(peer);
    const p = App.profileCache instanceof Map ? App.profileCache.get(peer) : null;
    const name = (c && c.name) || (p && p.name) || '';
    return name && !/^משתמש$/.test(name) ? name : 'משתמש ' + String(peer).slice(0, 8);
  }

  function groupOf(peer) {
    const g = App.GroupDirectory && App.GroupDirectory.otherGroupOf(peer);
    return g ? g.name : '';
  }

  // ---------------------------------------------------------------- חלון קצר

  let closeOpen = null;
  function dialog(o) {
    if (closeOpen) closeOpen(false);
    return new Promise((resolve) => {
      const host = panel() && !panel().hidden && panel().offsetParent !== null ? panel() : doc.body;
      const wrap = el('div', { className: 'chat-dialog sos-consent-dialog' + (host === doc.body ? ' sos-consent-dialog--page' : '') + (o.danger ? ' sos-consent-dialog--danger' : '') });
      const done = (v) => {
        wrap.remove();
        doc.removeEventListener('keydown', onKey, true);
        closeOpen = null;
        resolve(v);
      };
      const onKey = (e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        done(false);
      };
      const ok = el('button', { type: 'button', className: 'chat-dialog__btn ' + (o.danger ? 'chat-dialog__btn--confirm' : 'sos-consent-btn--main'), textContent: o.ok || 'אישור' });
      const cancel = o.cancel ? el('button', { type: 'button', className: 'chat-dialog__btn chat-dialog__btn--cancel', textContent: o.cancel }) : null;
      ok.dataset.sosDialog = 'ok';
      if (cancel) cancel.dataset.sosDialog = 'cancel';
      const box = el('div', { className: 'chat-dialog__content' }, [
        el('h3', { className: 'chat-dialog__title', textContent: o.title }),
        o.file ? el('p', { className: 'sos-consent-file', textContent: o.file, dir: 'auto' }) : null,
        el('p', { className: 'chat-dialog__message', textContent: o.text }),
        el('div', { className: 'chat-dialog__actions' }, [cancel, ok]),
      ]);
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', o.title);
      wrap.append(el('div', { className: 'chat-dialog__backdrop' }), box);
      wrap.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.target === ok) done(true);
        else if (e.target === cancel || e.target.classList.contains('chat-dialog__backdrop')) done(false);
      });
      doc.addEventListener('keydown', onKey, true);
      closeOpen = done;
      host.append(wrap);
      (cancel || ok).focus();
    });
  }
  App.chatDialog = dialog;

  /** Before approval there is nothing to connect to. Returns true when the action was stopped. */
  function stopUntilApproved(peer, what) {
    if (!C() || !peer || C().allows(peer)) return false;
    const s = C().status(peer);
    const name = nameOf(peer);
    dialog({
      title: s === 'blocked' ? 'המשתמש חסום' : s === 'view' ? 'צריך לענות קודם' : 'מחכים לתשובה של ' + name,
      text: s === 'blocked'
        ? 'בטלו את החסימה כדי ליצור קשר עם ' + name + '.'
        : what + (s === 'view' ? ' ייפתחו אחרי תשובה שלך בהודעה.' : ' ייפתחו אחרי תשובה של ' + name + '.' + (s === 'sent' ? '' : ' אפשר להתחיל בהודעת טקסט.')),
      ok: 'הבנתי',
    });
    return true;
  }
  App.chatNeedsApproval = stopUntilApproved;

  /** A stranger gets three messages, not a flood. */
  App.chatMustWait = (peer) => {
    if (!C() || !peer || !C().mustWait(peer)) return false;
    dialog({ title: 'מחכים לתשובה של ' + nameOf(peer), text: 'שלחת 3 הודעות. אפשר להמשיך לכתוב כשתגיע תשובה.', ok: 'הבנתי' });
    return true;
  };

  // ---------------------------------------------------------------- בתוך השיחה

  async function askBlock(peer, leave) {
    const name = nameOf(peer);
    const yes = await dialog({
      title: 'לחסום את ' + name + '?',
      text: 'אנשים חסומים לא יכולים לשלוח לך הודעות או קבצים, להתקשר אליך או לראות אם נכנסת. הם לא יקבלו על זה הודעה.',
      ok: 'חסימה', cancel: 'ביטול', danger: true,
    });
    if (!yes) return;
    if (leave) backToList();
    C().block(peer);
  }

  function backToList() {
    if (active() && typeof App.openChatList === 'function') App.openChatList();
  }

  function pictureOf(peer) {
    const c = App.chatState && App.chatState.contacts && App.chatState.contacts.get(peer);
    return (c && c.picture && C().safePicture(peer, c.picture)) || '';
  }

  /** The picture, or the first letters of the name when there is none. */
  function avatarOf(peer, initials) {
    const box = el('span', { className: 'sos-consent-avatar', textContent: initials });
    const src = pictureOf(peer);
    if (!src) return box;
    const img = el('img', { alt: '', decoding: 'async', referrerPolicy: 'no-referrer' });
    img.addEventListener('error', () => { box.textContent = initials; }, { once: true });
    img.src = src;
    box.replaceChildren(img);
    return box;
  }

  function openProfile(peer) {
    if (!peer || peer === String(App.publicKey || '').toLowerCase() || typeof App.openProfileByPubkey !== 'function') return;
    App.openProfileByPubkey(peer);
  }

  function requestCard(peer) {
    const name = nameOf(peer);
    const group = groupOf(peer);
    const initials = typeof App.getInitials === 'function' ? App.getInitials(name) : name.slice(0, 2);
    const btn = (id, cls, text, run) => {
      const b = el('button', { type: 'button', id, className: 'sos-consent-btn ' + cls, textContent: text });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        run();
      });
      return b;
    };
    return el('div', { className: 'sos-consent-card', id: 'sosConsentCard' }, [
      (() => {
        const b = el('button', { type: 'button', id: 'sosConsentProfile', className: 'sos-consent-who' }, [avatarOf(peer, initials), el('h3', { textContent: name, dir: 'auto' })]);
        b.setAttribute('aria-label', 'הפרופיל של ' + name);
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          openProfile(peer);
        });
        return b;
      })(),
      group ? el('span', { className: 'sos-group-chip', textContent: group, dir: 'auto' }) : null,
      el('p', { textContent: 'רוצה לשלוח לך הודעה' }),
      el('p', { className: 'sos-consent-note', textContent: 'אפשר לקרוא בלי שהצד השני יידע. שיחות, קבצים וחיבור ישיר ביניכם ייפתחו רק אם תבחרו לענות.' }),
      el('div', { className: 'sos-consent-actions' }, [
        btn('sosConsentAccept', 'sos-consent-btn--main', 'הצגת ההודעה', () => C().accept(peer)),
        btn('sosConsentDecline', '', 'מחיקה', () => { backToList(); C().decline(peer); }),
        btn('sosConsentBlock', 'sos-consent-btn--danger', 'חסימה', () => askBlock(peer, true)),
      ]),
    ]);
  }

  function bar(peer, s) {
    const name = nameOf(peer);
    if (s === 'view') {
      const act = (id, cls, text, run) => {
        const b = el('button', { type: 'button', id, className: 'sos-consent-btn ' + cls, textContent: text });
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          run();
        });
        return b;
      };
      return el('div', { className: 'sos-consent-bar', id: 'sosConsentBar' }, [
        el('span', { textContent: 'הצד השני לא יודע שקראת. תשובה שלך תפתח ביניכם חיבור מלא.' }),
        el('div', { className: 'sos-consent-actions' }, [
          act('sosConsentDecline', '', 'מחיקה', () => { backToList(); C().decline(peer); }),
          act('sosConsentBlock', 'sos-consent-btn--danger', 'חסימה', () => askBlock(peer, true)),
        ]),
      ]);
    }
    if (s === 'blocked') {
      const b = el('button', { type: 'button', id: 'sosConsentUnblock', className: 'sos-consent-btn', textContent: 'ביטול חסימה' });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        C().unblock(peer);
      });
      return el('div', { className: 'sos-consent-bar', id: 'sosConsentBar' }, [el('span', { textContent: 'חסמת את ' + name }), b]);
    }
    return el('div', { className: 'sos-consent-bar', id: 'sosConsentBar' }, [
      el('span', { textContent: s === 'sent' ? 'שיחות, קבצים וחיבור ישיר ייפתחו אחרי תשובה של ' + name + '.' : 'זו פנייה ראשונה. אפשר לשלוח עד 3 הודעות טקסט, ואחרי תשובה הכול נפתח.' }),
    ]);
  }

  function render() {
    const p = panel();
    if (!p || !C()) return;
    const peer = active();
    const s = peer ? C().status(peer) : 'ok';
    p.dataset.consent = s;
    ['sosConsentCard', 'sosConsentBar'].forEach((id) => { if ($(id)) $(id).remove(); });
    const item = $('chatMenuBlockBtn');
    if (item) {
      item.hidden = !peer || peer === App.publicKey;
      item.querySelector('span').textContent = s === 'blocked' ? 'ביטול חסימה' : 'חסימת משתמש';
    }
    if (!peer || s === 'ok') return;
    const composer = $('chatComposer');
    if (!composer) return;
    composer.parentNode.insertBefore(s === 'in' ? requestCard(peer) : bar(peer, s), composer);
  }

  // ---------------------------------------------------------------- רשימת החסומים

  function openBlockedList() {
    const old = $('sosBlockedDialog');
    if (old) old.remove();
    const wrap = el('div', { className: 'chat-dialog sos-consent-dialog', id: 'sosBlockedDialog' });
    const list = el('div', { className: 'sos-blocked-list' });
    const fill = () => {
      const all = C().blockedList();
      list.replaceChildren(...(all.length ? all.map((pk) => {
        const b = el('button', { type: 'button', className: 'sos-consent-btn', textContent: 'ביטול חסימה' });
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          C().unblock(pk);
          fill();
        });
        const label = el('span', { className: 'sos-blocked-name', textContent: nameOf(pk), dir: 'auto' });
        if (App.fetchProfile && /^משתמש /.test(label.textContent)) {
          Promise.resolve(App.fetchProfile(pk)).then((p) => { if (p && p.name) label.textContent = p.name; }).catch(() => {});
        }
        return el('div', { className: 'sos-blocked-row' }, [label, b]);
      }) : [el('p', { className: 'chat-dialog__message', textContent: 'אין משתמשים חסומים.' })]));
    };
    fill();
    const close = el('button', { type: 'button', className: 'chat-dialog__btn chat-dialog__btn--cancel', textContent: 'סגירה' });
    wrap.append(el('div', { className: 'chat-dialog__backdrop' }), el('div', { className: 'chat-dialog__content' }, [
      el('h3', { className: 'chat-dialog__title', textContent: 'משתמשים חסומים' }), list, el('div', { className: 'chat-dialog__actions' }, [close]),
    ]));
    wrap.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === close || e.target.classList.contains('chat-dialog__backdrop')) wrap.remove();
    });
    panel().append(wrap);
    close.focus();
  }

  function renderBlockedRow() {
    const row = $('chatBlockedRow');
    if (!row || !C()) return;
    const n = C().blockedList().length;
    row.hidden = !n;
    row.querySelector('.sos-blocked-count').textContent = String(n);
  }

  // ---------------------------------------------------------------- חיבור לממשק

  function boot() {
    const archive = $('chatArchiveRow');
    if (archive && !$('chatBlockedRow')) {
      const row = el('button', { type: 'button', id: 'chatBlockedRow', className: 'sos-blocked-open', hidden: true }, [
        el('i', { className: 'fa-solid fa-ban' }), el('span', { textContent: 'חסומים' }), el('span', { className: 'sos-blocked-count' }),
      ]);
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        openBlockedList();
      });
      archive.after(row);
    }
    const archiveItem = $('chatMenuUnarchiveBtn');
    if (archiveItem && !$('chatMenuBlockBtn')) {
      const item = el('button', { type: 'button', id: 'chatMenuBlockBtn', className: 'chat-conversation__menu-item', hidden: true }, [el('i', { className: 'fa-solid fa-ban' }), el('span')]);
      item.dataset.action = 'block-user';
      item.setAttribute('role', 'menuitem');
      archiveItem.parentNode.append(item);
      item.addEventListener('click', () => {
        const peer = active();
        if (!peer) return;
        if (C().status(peer) === 'blocked') C().unblock(peer);
        else askBlock(peer);
      });
    }
    // לחיצה על התמונה או השם בראש השיחה פותחת את הפרופיל, כמו בוואטסאפ
    const who = [$('chatConversationAvatar'), $('chatConversationName')].filter(Boolean);
    who.forEach((n, i) => {
      n.classList.add('sos-chat-who');
      n.addEventListener('click', (e) => {
        e.stopPropagation();
        openProfile(active());
      });
      if (i) return;
      n.tabIndex = 0;
      n.setAttribute('role', 'button');
      n.setAttribute('aria-label', 'פתיחת הפרופיל');
      n.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        openProfile(active());
      });
    });
    const list = $('chatMessages');
    if (list) list.addEventListener('click', (e) => {
      if (e.target.closest('.chat-message--incoming .chat-message__avatar')) openProfile(active());
    });
    // כפתורי השיחה: לפני אישור אין למי לחייג.
    doc.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.chat-conversation__icon--voice,.chat-conversation__icon--video');
      if (!b || !panel() || !panel().contains(b) || !active()) return;
      if (stopUntilApproved(active(), 'שיחות')) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
    window.addEventListener('sos-chat-consent', (e) => {
      const peer = e.detail.peer;
      renderBlockedRow();
      if (typeof App.renderChatContacts === 'function') App.renderChatContacts();
      if (active() !== peer) return;
      render();
      if (e.detail.status === 'view' && typeof App.renderMessages === 'function') App.renderMessages(peer, { force: true });
      if (e.detail.status === 'ok') {
        if (typeof App.renderMessages === 'function') App.renderMessages(peer, { force: true });
        if (App.dataChannel && App.dataChannel.connect) App.dataChannel.connect(peer);
      }
    });
    renderBlockedRow();
    setTimeout(renderBlockedRow, 6000);
  }

  App.renderChatConsent = render;
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
