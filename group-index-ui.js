/**
 * אינדקס הקהילות בלוח הבקרה של SOS010: כל הקהילות לפי קטגוריות, ומתג שמחבר קהילה לשאר הקהילות או מנתק אותה.
 * קהילה חדשה מופיעה כאן מעצמה, מנותקת ועם הסימון "חדשה".
 * הרשימה עצמה והחתימה עליה ב-group-directory.js.
 */
(function initGroupIndexUi(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const N = window.SosGroupNames;
  const view = { q: '', category: '', state: 'on' };
  let tools = null;
  let root = null;
  let loadedOnce = false;
  let drawPage = null;
  const order = new Map(N.CATEGORIES.map((c, i) => [c.id, i]));

  const SEEN_KEY = 'sos_index_seen_v1';
  const STATES = [
    ['on', 'מחוברות', (g) => g.on],
    ['off', 'מנותקות', (g) => !g.on],
    ['all', 'הכול', () => true],
  ];

  const host = (url) => url.replace(/^https:\/\//, '').replace(/\/$/, '');
  const matches = (g) => {
    const q = view.q.toLowerCase();
    return !q || g.name.toLowerCase().includes(q) || N.key(g.name).includes(N.key(q) || '\u0000') || g.url.includes(q);
  };

  // The number in the menu: new communities that this device did not show yet.
  const seen = () => {
    try {
      return JSON.parse(window.localStorage.getItem(SEEN_KEY) || '[]');
    } catch (_e) {
      return [];
    }
  };
  const isUnseen = (ids) => (g) => g.isNew && ids.indexOf(g.id) === -1;
  const unseen = () => App.GroupDirectory.all().filter(isUnseen(seen())).length;
  function markSeen(list) {
    const ids = seen();
    const add = list.filter(isUnseen(ids)).map((g) => g.id);
    if (!add.length) return;
    try {
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(ids.concat(add).slice(-500)));
    } catch (_e) {}
    tools.refreshChrome();
  }

  function rowHtml(g) {
    const e = tools.escapeHtml;
    const taken = !g.on && App.GroupDirectory.nameConflict(g);
    return (
      '<div class="gap-item gap-group' + (g.on || g.isNew ? '' : ' off') + '" data-group="' + e(g.id) + '">' +
      '<span class="gap-avatar" aria-hidden="true">' + e(Array.from(g.name)[0].toUpperCase()) + '</span>' +
      '<div class="gap-user-main"><div class="gap-user-name" dir="auto">' + e(g.name) + (g.isNew ? ' <span class="gap-chip" data-status="ACTIVE">חדשה</span>' : '') + (taken ? ' <span class="gap-chip warn">השם תפוס</span>' : '') + '</div>' +
      '<a class="gap-sub" dir="ltr" href="' + e(g.url) + '" target="_blank" rel="noopener">' + e(host(g.url)) + '</a></div>' +
      '<select data-role="category" aria-label="קטגוריה של ' + e(g.name) + '">' +
      N.CATEGORIES.map((c) => '<option value="' + c.id + '"' + (c.id === g.category ? ' selected' : '') + '>' + e(c.label) + '</option>').join('') +
      '</select>' +
      '<button type="button" class="gap-switch" role="switch" data-role="toggle" aria-checked="' + g.on + '"' + (taken ? ' disabled' : '') + ' aria-label="חיבור של ' + e(g.name) + '"><i></i></button></div>'
    );
  }

  function draw() {
    const e = tools.escapeHtml;
    const all = App.GroupDirectory.all();
    const found = all.filter(matches);
    const state = STATES.find((x) => x[0] === view.state);
    const inState = found.filter(state[2]);
    const shown = inState.filter((g) => !view.category || g.category === view.category).sort((a, b) => b.isNew - a.isNew || order.get(a.category) - order.get(b.category) || a.name.localeCompare(b.name, 'he'));

    root.querySelector('[data-role="states"]').innerHTML = STATES.map(
      ([id, label, test]) => '<button type="button" class="gap-filter' + (id === view.state ? ' on' : '') + '" data-state="' + id + '" aria-pressed="' + (id === view.state) + '">' + label + ' <b>' + found.filter(test).length + '</b></button>'
    ).join('');
    const pick = root.querySelector('[data-role="pick"]');
    pick.innerHTML = '<option value="">כל הקטגוריות (' + inState.length + ')</option>' +
      N.CATEGORIES.map((c) => [c, inState.filter((g) => g.category === c.id).length]).filter(([c, n]) => n || c.id === view.category)
        .map(([c, n]) => '<option value="' + c.id + '">' + e(c.label) + ' (' + n + ')</option>').join('');
    pick.value = view.category;

    if (view.state !== 'on') markSeen(inState);
    drawPage(shown, '<p class="gap-empty">' + (loadedOnce ? 'אין קהילות להצגה' : 'טוען…') + '</p>');
  }

  function onClick(ev) {
    const state = ev.target.closest('[data-state]');
    if (state) {
      view.state = state.dataset.state;
      tools.toFirstPage('index');
      return draw();
    }
    const toggle = ev.target.closest('[data-role="toggle"]');
    if (!toggle) return undefined;
    const g = App.GroupDirectory.all().find((x) => x.id === toggle.closest('[data-group]').dataset.group);
    if (!g) return undefined;
    return tools.run(
      g.on ? 'ניתוק הקהילה' : 'חיבור הקהילה',
      () => App.GroupDirectory.update(g.id, { on: !g.on }),
      g.on
        ? 'לנתק את "' + g.name + '"? הפוסטים, השידורים והלייקים שלה יישארו רק בתוכה.'
        : 'לחבר את "' + g.name + '"? הפוסטים, השידורים והלייקים שלה יופיעו בכל הקהילות.'
    );
  }

  async function onChange(ev) {
    const t = ev.target;
    if (t.dataset.role === 'pick') {
      view.category = t.value;
      tools.toFirstPage('index');
      return draw();
    }
    if (t.dataset.role !== 'category') return undefined;
    return tools.run('שינוי קטגוריה', () => App.GroupDirectory.update(t.closest('[data-group]').dataset.group, { category: t.value }));
  }

  function render(body, helpers) {
    tools = helpers;
    if (unseen()) view.state = 'off';
    body.innerHTML =
      '<div id="sosGapIndex"><div class="gap-toolbar"><div class="gap-search">' + tools.iconSvg('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4') +
      '<input type="search" data-role="search" autocomplete="off" maxlength="60" placeholder="חיפוש קהילה" aria-label="חיפוש קהילה"></div>' +
      '<select data-role="pick" aria-label="קטגוריה"></select></div>' +
      '<div class="gap-filters" data-role="states" role="group" aria-label="סינון קהילות"></div>' +
      tools.pagedHtml('') + '</div>';
    root = body.firstElementChild;
    // On a phone the category stands under the name, so a row is higher.
    drawPage = tools.makePager({ root, key: 'index', row: rowHtml, rowMin: () => (window.innerWidth <= 600 ? 96 : 48) });
    const search = root.querySelector('[data-role="search"]');
    search.value = view.q;
    search.addEventListener('input', () => {
      view.q = search.value.trim();
      tools.toFirstPage('index');
      draw();
    });
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    draw();
    App.GroupDirectory.load(!loadedOnce).then(() => {
      loadedOnce = true;
      if (root && root.isConnected) draw();
    });
  }

  App.GroupIndexUi = Object.freeze({ render, unseen });
  window.addEventListener('sos-group-index-changed', () => { if (root && root.isConnected) draw(); });
})(window);
