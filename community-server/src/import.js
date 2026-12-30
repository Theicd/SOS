/** Asks a public server one question and returns the whole answer. What comes back is checked like anything else. */
export async function readFrom(url, filter, ms) {
  let ws;
  try {
    const res = await fetch(url.replace(/^ws/, 'http'), { headers: { Upgrade: 'websocket' }, signal: AbortSignal.timeout(ms) });
    ws = res.webSocket;
    if (!ws) return { ok: false, events: [] };
    ws.accept();
  } catch (_e) {
    return { ok: false, events: [] };
  }
  return new Promise((resolve) => {
    const events = [];
    let timer = 0;
    const finish = (ok) => {
      clearTimeout(timer);
      try { ws.close(1000); } catch (_e) {}
      resolve({ ok, events });
    };
    timer = setTimeout(() => finish(false), ms);
    ws.addEventListener('message', (e) => {
      let m;
      try { m = JSON.parse(typeof e.data === 'string' ? e.data : ''); } catch (_e) { return; }
      if (!Array.isArray(m) || m[1] !== 'h') return;
      if (m[0] === 'EVENT' && m[2] && events.length < 1000) events.push(m[2]);
      else if (m[0] === 'EOSE') finish(true);
      else if (m[0] === 'CLOSED') finish(false);
    });
    ws.addEventListener('close', () => finish(false));
    ws.addEventListener('error', () => finish(false));
    ws.send(JSON.stringify(['REQ', 'h', filter]));
  });
}
