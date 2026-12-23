/*
 * SOS — בדיקת הגדרות הקבוצה. נטען מיד אחרי group-config.js ולפני כל קוד אחר.
 * הגדרה פגומה לא נופלת בשקט ל-SOS010: הקבוצה מקבלת תג חסום ומוצגת הודעה.
 */
(function initSosGroup(root) {
  'use strict';

  const raw = root.SOS_GROUP;
  if (!raw) {
    root.SOS_GROUP = null;
    return;
  }

  const tag = String(raw.networkTag || '').trim();
  const admin = String(raw.adminPubkey || '').trim().toLowerCase();
  const name = String(raw.name || '').replace(/[<>"'`\\]/g, '').trim().slice(0, 40);
  const url = String(raw.admissionUrl || '').trim();
  const logo = /^\.\/group-logo\.(png|webp)$/.test(String(raw.logo || '')) ? String(raw.logo) : '';
  const valid =
    /^sos-[a-z0-9-]{4,48}$/.test(tag) &&
    /^[0-9a-f]{64}$/.test(admin) &&
    !!name &&
    (url === '' || /^https:\/\/[a-z0-9.-]+(\/[\w./-]*)?$/i.test(url));

  root.SOS_GROUP = Object.freeze({
    valid,
    networkTag: valid ? tag : 'sos-invalid-group-config',
    name: valid ? name : 'הגדרת קבוצה שגויה',
    adminPubkey: valid ? admin : '0'.repeat(64),
    admissionUrl: valid ? url : '',
    logo: valid ? logo : '',
  });

  if (typeof root.document === 'undefined') return;
  root.document.addEventListener('DOMContentLoaded', () => {
    const doc = root.document;
    if (!valid) {
      const box = doc.createElement('div');
      box.textContent = 'קובץ הגדרות הקבוצה (group-config.js) שגוי. צרו אותו מחדש בעמוד open-group.html.';
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;background:#111;color:#fff;font:18px system-ui;text-align:center;direction:rtl';
      doc.body.appendChild(box);
      return;
    }
    if (logo) {
      doc.querySelectorAll('img[src*="icons/sos-logo"]').forEach((img) => {
        img.src = logo;
        img.alt = name;
      });
      doc.querySelectorAll('source[srcset*="icons/sos-logo"]').forEach((src) => {
        src.srcset = logo;
      });
    }
    const badge = doc.createElement('div');
    badge.id = 'sosGroupBadge';
    badge.textContent = 'קבוצה: ' + name;
    badge.style.cssText = 'position:fixed;bottom:calc(64px + env(safe-area-inset-bottom, 0px));left:8px;z-index:9000;padding:3px 10px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff;font:12px system-ui;direction:rtl;pointer-events:none';
    doc.body.appendChild(badge);
    doc.title = name + ' · SOS';
  });
})(globalThis);
