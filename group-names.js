/**
 * שמות וקטגוריות של קבוצות. שם של קבוצה הוא יחיד: רווחים, ניקוד, סימנים, אותיות סופיות ואותיות גדולות לא יוצרים שם אחר.
 * נטען גם ב-videos.html וגם ב-open-group.html.
 */
(function initGroupNames(root) {
  'use strict';

  const TAKEN_KEY = 'sos_group_names_v1';
  const FINAL = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };

  const CATEGORIES = Object.freeze([
    ['community', 'קהילה ושכונה'],
    ['market', 'לוחות וקנייה ומכירה'],
    ['business', 'עסקים'],
    ['news', 'חדשות ואקטואליה'],
    ['family', 'משפחה והורים'],
    ['education', 'לימודים'],
    ['tech', 'טכנולוגיה'],
    ['games', 'משחקים'],
    ['sport', 'ספורט'],
    ['music', 'מוזיקה'],
    ['culture', 'תרבות ואמנות'],
    ['food', 'אוכל'],
    ['travel', 'טיולים וטבע'],
    ['health', 'בריאות'],
    ['tradition', 'דת ומסורת'],
    ['help', 'עזרה והתנדבות'],
    ['other', 'אחר'],
  ].map(([id, label]) => Object.freeze({ id, label })));

  /** What makes two names the same. */
  function key(name) {
    return String(name == null ? '' : name)
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '')
      .replace(/[ךםןףץ]/g, (c) => FINAL[c]);
  }

  const category = (id) => (CATEGORIES.some((c) => c.id === id) ? id : 'other');
  const categoryLabel = (id) => CATEGORIES.find((c) => c.id === category(id)).label;

  /** The names in use, kept in the browser so that open-group.html (which has no relay connection) can check too. */
  function remember(names) {
    try {
      root.localStorage.setItem(TAKEN_KEY, JSON.stringify(Array.from(new Set(names.map(key).filter(Boolean)))));
    } catch (_e) {}
  }

  function rememberedAsTaken(name) {
    try {
      return JSON.parse(root.localStorage.getItem(TAKEN_KEY) || '[]').indexOf(key(name)) !== -1;
    } catch (_e) {
      return false;
    }
  }

  root.SosGroupNames = Object.freeze({ CATEGORIES, key, category, categoryLabel, remember, rememberedAsTaken });
})(globalThis);
