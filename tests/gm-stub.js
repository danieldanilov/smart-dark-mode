// Minimal stand-ins for the Tampermonkey GM_* API, backed by localStorage.
window.GM_getValue = (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : JSON.parse(v); };
window.GM_setValue = (k, v) => localStorage.setItem('gm:' + k, JSON.stringify(v));
window.GM_registerMenuCommand = (label) => { (window.__menu ||= []).push(label); return label; };
window.GM_unregisterMenuCommand = (id) => { window.__menu = (window.__menu || []).filter(x => x !== id); };
