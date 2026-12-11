// Pretzel Client - launchpad theme picker.
//
// The in-game hub has five themes. This puts the same five on the launchpad and
// stores the choice in pretzel.hub.v1 under the same account key the hub reads,
// so the two surfaces open in the same colours. The launcher CSS already routes
// its gold through --gold / --gold-soft / --gold-edge / --gold-rgb; this swaps
// those values and the pixel layer's --gold-px.
(function () {
	'use strict';

	var KEY = 'pretzel.hub.v1';
	var SESSION = 'pretzel.session.v1';

	// One shared table, also read by the in-game hub: /launcher/themes.js.
	var THEMES = window.PretzelThemes ? window.PretzelThemes.list : [];

	var DEFAULTS = { theme: 'gold', compact: false, chip: true, pill: true };

	function ico(name, size, color) {
		return window.PretzelPixels ? window.PretzelPixels.svg(name, size || 15, color) : '';
	}

	function read(key, fallback) {
		try {
			var raw = localStorage.getItem(key);
			return raw ? JSON.parse(raw) : fallback;
		} catch (e) { return fallback; }
	}

	function write(key, value) {
		try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* quota */ }
	}

	function accountKey() {
		var session = read(SESSION, null);
		var name = '';
		if (session && session.username) name = String(session.username);
		else if (typeof session === 'string') name = session;
		return (name || 'local').toLowerCase();
	}

	function store() {
		var all = read(KEY, {}) || {};
		var key = accountKey();
		if (!all[key]) all[key] = Object.assign({}, DEFAULTS);
		return { all: all, key: key, mine: all[key] };
	}

	function theme(id) {
		return THEMES.filter(function (t) { return t.id === id; })[0] || THEMES[0];
	}

	function current() {
		return theme(store().mine.theme);
	}

	function apply() {
		var t = current();
		var root = document.documentElement;
		root.style.setProperty('--gold', t.color);
		root.style.setProperty('--gold-soft', t.soft);
		root.style.setProperty('--gold-edge', t.edge);
		root.style.setProperty('--gold-rgb', t.rgb);
		root.style.setProperty('--gold-px', t.color);
		root.style.setProperty('--px-ink', t.ink);
		root.setAttribute('data-px-theme', t.id);
	}

	function pick(id) {
		if (!THEMES.some(function (t) { return t.id === id; })) return;
		var s = store();
		s.mine.theme = id;
		write(KEY, s.all);
		apply();
		render();
	}

	function style() {
		if (document.getElementById('px-theme-style')) return;
		var css = '' +
			'.px-th-back{position:fixed;inset:0;z-index:84;display:grid;place-items:center;background:rgba(3,4,7,.76);padding:18px}' +
			'.px-th-card{width:min(620px,96vw);background:#12151a;border:2px solid #2b303a;box-shadow:6px 6px 0 #000;color:#e9edf3}' +
			'.px-th-head{display:flex;align-items:center;gap:9px;padding:11px 13px;border-bottom:2px solid #23272f}' +
			'.px-th-head h3{margin:0;font-family:var(--px);font-size:11px;letter-spacing:.02em;color:#f4f6fa}' +
			'.px-th-x{margin-left:auto;width:24px;height:24px;display:grid;place-items:center;background:none;' +
				'border:2px solid transparent;color:#98a1ad;cursor:pointer;font:inherit}' +
			'.px-th-x:hover{border-color:#2f3540;color:#fff}' +
			'.px-th-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;padding:12px}' +
			'@media (max-width:560px){.px-th-grid{grid-template-columns:1fr 1fr}}' +
			'.px-th-tile{background:#171a20;border:2px solid #24282f;padding:8px;display:flex;flex-direction:column;gap:7px;' +
				'cursor:pointer;text-align:left;font:inherit;color:#dfe5ee}' +
			'.px-th-tile:hover{border-color:#3a404b;background:#1b1f26}' +
			'.px-th-tile.on{border-color:var(--gold)}' +
			'.px-th-swatch{display:flex;height:26px;border:2px solid #000}' +
			'.px-th-swatch i{flex:1 1 0;min-width:0;display:block;height:100%}' +
			'.px-th-name{font-family:var(--px);font-size:9px;color:#fff}' +
			'.px-th-note{font-size:9.5px;color:#78828f}' +
			'.px-th-foot{padding:0 12px 12px;font-size:9.5px;color:#6d7683;line-height:1.6}' +
			'.px-th-done{width:100%;margin-top:8px;background:var(--gold);border:2px solid var(--gold-edge);' +
				'color:var(--ink,#120d02);font-family:var(--px);font-size:8px;padding:9px;cursor:pointer}';
		var node = document.createElement('style');
		node.id = 'px-theme-style';
		node.textContent = css;
		document.head.appendChild(node);
	}

	function body() {
		var active = store().mine.theme;
		return '<div class="px-th-back" data-th="close">' +
			'<div class="px-th-card" role="dialog" aria-modal="true" aria-label="Theme">' +
				'<div class="px-th-head">' + ico('bolt', 16, 'var(--gold)') + '<h3>Theme</h3>' +
					'<button class="px-th-x" data-th="close" aria-label="Close">' + ico('close', 14) + '</button></div>' +
				'<div class="px-th-grid">' + THEMES.map(function (t) {
					return '<button class="px-th-tile' + (t.id === active ? ' on' : '') + '" data-th="pick" data-id="' + t.id + '">' +
						'<span class="px-th-swatch"><i style="background:' + t.color + '"></i>' +
						'<i style="background:#171a20"></i><i style="background:' + t.edge + '"></i></span>' +
						'<span class="px-th-name">' + t.name + '</span><span class="px-th-note">' + t.note + '</span>' +
						'</button>';
				}).join('') + '</div>' +
				'<div class="px-th-foot">Saved to this account and shared with the in-game hub (Right Shift). ' +
					'<button class="px-th-done" data-th="close">DONE</button></div>' +
			'</div></div>';
	}

	function render() {
		var root = document.getElementById('px-theme-root');
		if (!root) return;
		if (!root.dataset.open) { root.innerHTML = ''; return; }
		root.innerHTML = body();
	}

	function open() {
		style();
		var root = document.getElementById('px-theme-root');
		if (!root) {
			root = document.createElement('div');
			root.id = 'px-theme-root';
			document.body.appendChild(root);
		}
		root.dataset.open = '1';
		render();
	}

	function close() {
		var root = document.getElementById('px-theme-root');
		if (!root) return;
		root.dataset.open = '';
		root.innerHTML = '';
	}

	function wire() {
		document.addEventListener('click', function (event) {
			var root = document.getElementById('px-theme-root');
			if (!root || !root.firstChild) return;
			var picker = event.target.closest('[data-th="pick"]');
			if (picker) { pick(picker.getAttribute('data-id')); return; }
			if (event.target.closest('[data-th="close"]')) close();
		});
		document.addEventListener('keydown', function (event) {
			if (event.key === 'Escape') close();
		});
		// The in-game hub writes the same key from another tab on this origin.
		window.addEventListener('storage', function (event) {
			if (event.key === KEY) apply();
		});
	}

	function addButton() {
		if (document.getElementById('px-theme-btn')) return;
		var actions = document.querySelector('.top-actions');
		if (!actions) return;
		var button = document.createElement('button');
		button.id = 'px-theme-btn';
		button.className = 'icon-btn';
		button.title = 'Theme';
		button.setAttribute('aria-label', 'Theme');
		button.innerHTML = window.PretzelPixels ? window.PretzelPixels.svg('bolt', 15) : 'T';
		button.addEventListener('click', open);
		var premium = document.getElementById('premiumBtn');
		actions.insertBefore(button, premium || null);
	}

	function boot() {
		if (!THEMES.length) return; // themes.js did not load; leave the bar alone
		style();
		apply();
		addButton();
		wire();
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
	else boot();

	window.PretzelTheme = { open: open, close: close, apply: apply, themes: THEMES, current: current };
})();
