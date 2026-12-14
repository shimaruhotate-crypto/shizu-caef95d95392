/* しづリンクから数字を読む(LIVE Studio用 2026-12-15)
 * 1. まず PC の しづリンク(http://127.0.0.1:8787)を直接読む
 * 2. LIVE Studio がそれを通さないときは、しづリンクが ntfy で知らせた「ネットの口」(trycloudflare)を読む
 * 合言葉はアドレスの #k= の後ろ(ファイルには書かない)
 */
window.ShizuLink = (function () {
  const LOCAL = 'http://127.0.0.1:8787';
  const K = new URLSearchParams(location.hash.slice(1)).get('k');
  const DEBUG = new URLSearchParams(location.search).get('debug');
  let base = null, lastResolve = 0, resolving = null;
  function show(msg) {
    if (!DEBUG) return;
    let el = document.getElementById('shizulink-debug');
    if (!el) { el = document.createElement('div'); el.id = 'shizulink-debug';
      el.style.cssText = 'position:fixed;left:0;bottom:0;background:#000c;color:#fff;font:14px sans-serif;padding:4px 8px;z-index:99';
      document.body.appendChild(el); }
    el.textContent = msg;
  }
  async function ok(b) {
    try {
      const c = new AbortController(); const t = setTimeout(() => c.abort(), 2500);
      const r = await fetch(b + '/api/likes', { cache: 'no-store', signal: c.signal });
      clearTimeout(t); return r.ok;
    } catch (e) { return false; }
  }
  async function resolve() {
    if (await ok(LOCAL)) { base = LOCAL; show('PCに直接つながりました'); return; }
    if (!K) { show('しづリンクが見つかりません'); return; }
    try {
      const r = await fetch('https://ntfy.sh/' + K + '/json?poll=1&since=12h&title=tunnel', { cache: 'no-store' });
      const lines = (await r.text()).trim().split('\n').filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        let u = ''; try { u = JSON.parse(JSON.parse(lines[i]).message).url || ''; } catch (e) {}
        if (/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(u) && await ok(u)) { base = u; show('ネット経由でつながりました'); return; }
      }
    } catch (e) {}
    show('しづリンクが見つかりません');
  }
  async function get(path) {
    if (!base) {
      // つながらない間は15秒に1回だけ探す(ntfyに送りすぎないように)
      if (!resolving && Date.now() - lastResolve > 15000) { lastResolve = Date.now(); resolving = resolve().finally(() => { resolving = null; }); }
      if (resolving) await resolving;
      if (!base) throw new Error('no shizulink');
    }
    try {
      const r = await fetch(base + path, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) { base = null; lastResolve = 0; throw e; }
  }
  return { get };
})();
