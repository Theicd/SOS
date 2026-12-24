/**
 * בטיחות קבצים ב-SO CALL. אין כאן סורק וירוסים: קובצי הפעלה נחסמים, קבצים שיכולים להזיק
 * נפתחים רק אחרי אזהרה, וקובץ שמתחזה לסוג אחר מזוהה לפי התוכן שלו.
 */
(function initChatFileSafety(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const set = (s) => new Set(s.split(' '));
  const BLOCKED = set('exe msi msix msixbundle appx appxbundle com scr pif bat cmd ps1 psm1 psd1 vbs vbe js jse mjs wsf wsh wsc hta cpl dll sys drv ocx lnk url scf reg inf jar jnlp msc msp mst gadget chm hlp sct shb shs ade adp mde application xll settingcontent-ms library-ms search-ms');
  const APPS = set('apk xapk apks apkm aab dmg pkg mpkg deb rpm appimage run sh bash command py pyw rb pl ipa crx xpi iso img vhd vhdx');
  const MACROS = set('docm dotm xlsm xltm xlam xlsb pptm potm ppam ppsm sldm');
  const ARCHIVES = set('zip rar 7z tar gz tgz bz2 xz zst cab arj lzh ace');
  const PAGES = set('html htm xhtml shtml mht mhtml svg svgz xml swf');
  const KNOWN = set('jpg jpeg png gif webp heic heif bmp avif tif tiff ico mp4 m4v mov webm mkv avi 3gp ogv wmv flv mp3 m4a aac ogg oga opus wav flac amr aiff caf wma txt log md csv tsv json pdf doc docx dot dotx xls xlsx xlt xltx ppt pptx pps ppsx odt ods odp rtf epub vcf ics srt vtt psd ai eps sketch fig ttf otf woff woff2 torrent');

  const TEXT = {
    blocked: 'קובץ הפעלה. קבצים כאלה יכולים להשתלט על המחשב, ולכן SO CALL לא מעביר ולא פותח אותם.',
    fake: 'הקובץ מתחזה: השם שלו לא מתאים למה שיש בתוכו. לא פותחים אותו.',
    app: 'זו התקנה של תוכנה או אפליקציה. קובץ כזה יכול לגנוב מידע או להזיק למכשיר.',
    macro: 'מסמך עם פקודות (מאקרו) שיכולות לפעול לבד כשפותחים אותו.',
    archive: 'קובץ דחוס. אי אפשר לדעת מה יש בתוכו לפני שפותחים, ויכולים להיות בו קבצים מזיקים.',
    page: 'דף אינטרנט. הוא יכול להתחזות לאתר אחר ולבקש סיסמאות.',
    unknown: 'סוג קובץ לא מוכר. הוא יכול להזיק למכשיר.',
  };

  const cleanName = (n) => String(n || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\s.]+$/, '');
  const extOf = (n) => (/\.([a-z0-9-]{1,20})$/i.exec(cleanName(n)) || ['', ''])[1].toLowerCase();

  /** level: ok | warn | blocked */
  function classify(name, mime) {
    const ext = extOf(name);
    const type = String(mime || '').toLowerCase();
    if (BLOCKED.has(ext) || /x-msdownload|x-msdos-program|x-ms-shortcut|x-dosexec|java-archive/.test(type)) return { level: 'blocked', why: 'blocked' };
    if (APPS.has(ext) || /android\.package-archive|x-sh\b|x-iso9660/.test(type)) return { level: 'warn', why: 'app' };
    if (MACROS.has(ext)) return { level: 'warn', why: 'macro' };
    if (ARCHIVES.has(ext)) return { level: 'warn', why: 'archive' };
    if (PAGES.has(ext) || type === 'text/html' || type === 'image/svg+xml') return { level: 'warn', why: 'page' };
    if (KNOWN.has(ext)) return { level: 'ok', why: '' };
    if (!ext && /^(image|audio|video)\//.test(type)) return { level: 'ok', why: '' };
    return { level: 'warn', why: 'unknown' };
  }

  /** Looks at the first bytes: a program stays a program whatever it is called. */
  async function inspect(blob, name) {
    if (!blob || typeof blob.slice !== 'function') return null;
    const b = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
    const head = Array.from(b.slice(0, 4), (x) => x.toString(16).padStart(2, '0')).join('');
    const ext = extOf(name);
    const program = head.startsWith('4d5a') || head === '7f454c46' || /^(cffaedfe|cefaedfe|feedface|feedfacf|cafebabe)$/.test(head) || head === '4c000000';
    if (program && !APPS.has(ext)) return { level: 'blocked', why: KNOWN.has(ext) ? 'fake' : 'blocked' };
    if (KNOWN.has(ext) && !/^(txt|log|md|csv|tsv|json|srt|vtt|ics|vcf)$/.test(ext)) {
      const text = new TextDecoder('latin1').decode(b).trimStart().toLowerCase();
      if (/^(<!doctype html|<html|<script|<svg|#!)/.test(text)) return { level: 'blocked', why: 'fake' };
    }
    return null;
  }

  const approved = new Map(); // name -> until, so one download asks once

  /** Resolves true when the user may get the file. */
  async function confirmDownload(name, mime, blob) {
    const found = (await inspect(blob, name).catch(() => null)) || classify(name, mime);
    if (found.level === 'ok') return true;
    const key = cleanName(name);
    if (found.level === 'blocked') {
      await App.chatDialog({ title: 'הקובץ נחסם', file: name, text: TEXT[found.why], ok: 'הבנתי' });
      return false;
    }
    if ((approved.get(key) || 0) > Date.now()) return true;
    const yes = await App.chatDialog({
      title: 'הקובץ הזה עלול להזיק', file: name, text: TEXT[found.why] + ' הורידו אותו רק אם אתם מכירים את השולח וציפיתם לקובץ.', ok: 'הורדה בכל זאת', cancel: 'ביטול', danger: true,
    });
    if (yes) approved.set(key, Date.now() + 10 * 60 * 1000);
    return yes;
  }

  /** Sender side. Resolves true when the file may be sent. */
  async function checkSend(file) {
    if (!file) return false;
    const found = (await inspect(file, file.name).catch(() => null)) || classify(file.name, file.type);
    if (found.level !== 'blocked') return true;
    await App.chatDialog({ title: 'אי אפשר לשלוח את הקובץ', file: file.name, text: TEXT[found.why], ok: 'הבנתי' });
    return false;
  }

  function badge(name, mime) {
    const c = classify(name, mime);
    if (c.level === 'ok') return '';
    return '<span class="sos-file-risk sos-file-risk--' + c.level + '">' + (c.level === 'blocked' ? 'קובץ חסום' : 'קובץ שעלול להזיק') + '</span>';
  }

  App.FileSafety = Object.freeze({ classify, inspect, confirmDownload, checkSend, badge });
})(window);
