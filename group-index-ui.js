/**
 * אינדקס הקבוצות בלוח הבקרה של SOS010: כל הקבוצות הפתוחות לפי קטגוריות, ומתג שמוציא קבוצה מהאינדקס או מחזיר אותה.
 * הרשימה עצמה והחתימה עליה ב-group-directory.js.
 */
(function initGroupIndexUi(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const N = window.SosGroupNames;
  const PAGE = 60;
  const view = { q: '', category: '', state: 'on', limit: PAGE };
  let tools = null;
  let root = null;
  let loadedOnce = false;

  const STATES = [
    ['on', 'באינדקס', (g) => g.on],
    ['off', 'הוסרו', (g) => !g.on],
    ['all', 'הכול', () => true],
  ];

  const host = (url) => url.replace(/^https:\/\//, '').replace(/\/$/, '');
  const matches = (g) => {
    const q = view.q.toLowerCase();
    return !q || g.name.toLowerCase().includes(q) || N.key(g.name).includes(N.key(q) || '\u0000') || g.url.includes(q);
  };

  function rowHtml(g) {
    const e = tools.escapeHtml;
    return (
      '<div class="gap-item gap-group' + (g.on ? '' : ' off') + '" data-group="' + e(g.id) + '">' +
      '<span class="gap-avatar" aria-hidden="true">' + e(Array.from(g.name)[0].toUpperCase()) + '</span>' +
      '<div class="gap-user-main"><div class="gap-user-name" dir="auto">' + e(g.name) + '</div>' +
      '<a class="gap-sub" dir="ltr" href="' + e(g.url) + '" target="_blank" rel="noopener">' + e(host(g.url)) + '</a></div>' +
      '<select data-role="category" aria-label="קטגוריה של ' + e(g.name) + '">' +
      N.CATEGORIES.map((c) => '<option value="' + c.id + '"' + (c.id === g.category ? ' selected' : '') + '>' + e(c.label) + '</option>').join('') +
      '</select>' +
      '<button type="button" class="gap-switch" role="switch" data-role="toggle" aria-checked="' + g.on + '" aria-label="' + e(g.name) + ' באינדקס"><i></i></button></div>'
    );
  }

  function draw() {
    const e = tools.escapeHtml;
    const all = App.GroupDirectory.all();
    const found = all.filter(matches);
    const state = STATES.find((x) => x[0] === view.state);
    const inState = found.filter(state[2]);
    const shown = inState.filter((g) => !view.category || g.category === view.category).sort((a, b) => a.name.localeCompare(b.name, 'he'));

    root.querySelector('[data-role="states"]').innerHTML = STATES.map(
      ([id, label, test]) => '<button type="button" class="gap-filter' + (id === view.state ? ' on' : '') + '" data-state="' + id + '" aria-pressed="' + (id === view.state) + '">' + label + ' <b>' + found.filter(test).length + '</b></button>'
    ).join('');
    const pick = root.querySelector('[data-role="pick"]');
    pick.innerHTML = '<option value="">כל הקטגוריות (' + inState.length + ')</option>' +
      N.CATEGORIES.map((c) => [c, inState.filter((g) => g.category === c.id).length]).filter(([c, n]) => n || c.id === view.category)
        .map(([c, n]) => '<option value="' + c.id + '">' + e(c.label) + ' (' + n + ')</option>').join('');
    pick.value = view.category;

    let left = view.limit;
    let html = '';
    N.CATEGORIES.forEach((c) => {
      const mine = shown.filter((g) => g.category === c.id);
      if (!mine.length || left <= 0) return;
      html += '<h3 class="gap-cat">' + e(c.label) + ' <span>' + mine.length + '</span></h3><div class="gap-list">' + mine.slice(0, left).map(rowHtml).join('') + '</div>';
      left -= mine.length;
    });
    if (left < 0) html += '<button type="button" class="gap-btn gap-more-btn" data-role="more">הצגת עוד קבוצות</button>';
    root.querySelector('[data-role="list"]').innerHTML = html || '<p class="gap-empty">' + (loadedOnce ? 'אין קבוצות להצגה' : 'טוען…') + '</p>';
  }

  function onClick(ev) {
    const state = ev.target.closest('[data-state]');
    if (state) {
      view.state = state.dataset.state;
      view.limit = PAGE;
      return draw();
    }
    if (ev.target.closest('[data-role="more"]')) {
      view.limit += PAGE;
      return draw();
    }
    const toggle = ev.target.closest('[data-role="toggle"]');
    if (!toggle) return undefined;
    const g = App.GroupDirectory.all().find((x) => x.id === toggle.closest('[data-group]').dataset.group);
    if (!g) return undefined;
    return tools.run(
      g.on ? 'הסרה מהאינדקס' : 'החזרה לאינדקס',
      () => App.GroupDirectory.update(g.id, { on: !g.on }),
      g.on ? 'להסיר את "' + g.name + '" מהאינדקס? משתמשים בקבוצות אחרות לא יראו את הקבוצה הזו.' : null
    );
  }

  async function onChange(ev) {
    const t = ev.target;
    if (t.dataset.role === 'pick') {
      view.category = t.value;
      view.limit = PAGE;
      return draw();
    }
    if (t.dataset.role !== 'category') return undefined;
    return tools.run('שינוי קטגוריה', () => App.GroupDirectory.update(t.closest('[data-group]').dataset.group, { category: t.value }));
  }

  function render(body, helpers) {
    tools = helpers;
    body.innerHTML =
      '<div id="sosGapIndex"><div class="gap-toolbar"><div class="gap-search">' + tools.iconSvg('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4') +
      '<input type="search" data-role="search" autocomplete="off" maxlength="60" placeholder="חיפוש קבוצה" aria-label="חיפוש קבוצה"></div>' +
      '<select data-role="pick" aria-label="קטגוריה"></select></div>' +
      '<div class="gap-filters" data-role="states" role="group" aria-label="סינון קבוצות"></div>' +
      '<div data-role="list"></div></div>';
    root = body.firstElementChild;
    const search = root.querySelector('[data-role="search"]');
    search.value = view.q;
    search.addEventListener('input', () => {
      view.q = search.value.trim();
      view.limit = PAGE;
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

  App.GroupIndexUi = Object.freeze({ render });
  window.addEventListener('sos-group-index-changed', () => { if (root && root.isConnected) draw(); });
})(window);
