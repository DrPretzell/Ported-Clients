// Pretzel Client - in-game Storage (Right Shift).
//
// The old hub's friends/emotes/theme screens are gone; this panel answers one
// question: what is in this account's mod storage, and how do I add or get it
// out? Files are per-account (PretzelModStorage) and are listed exactly as the
// launchpad lists them. A Java jar cannot run in the browser tab, so the panel
// says so and points at the Java pack export, which is where the jars run.
(function () {
	'use strict';

	var SESSION = 'pretzel.session.v1';
	var ACCOUNTS = 'pretzel.accounts.v1';
	var HUB_KEY = 'pretzel.hub.v1';
	var API = 'https://api.modrinth.com/v2';
	var GAME_VERSION = '1.21.11';
	var LOADERS = ['any', 'fabric', 'neoforge', 'forge', 'quilt'];

	var state = { modError: '', modStatus: '' };

	function ico(name, size, color) {
		return window.PretzelPixels ? window.PretzelPixels.svg(name, size || 14, color) : '';
	}

	function esc(value) {
		return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
		});
	}

	function read(key, fallback) {
		try {
			var raw = localStorage.getItem(key);
			return raw ? JSON.parse(raw) : fallback;
		} catch (e) { return fallback; }
	}

	function write(key, value) {
		try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full */ }
	}

	function accountName() {
		var session = read(SESSION, null);
		if (session && session.username) return String(session.username);
		if (typeof session === 'string' && session) return session;
		return '';
	}

	function account() {
		var name = accountName().toLowerCase();
		if (!name) return null;
		var list = read(ACCOUNTS, []);
		return (Array.isArray(list) ? list : []).find(function (a) {
			return String(a.username || '').toLowerCase() === name;
		}) || null;
	}

	function prefs() {
		var all = read(HUB_KEY, {}) || {};
		var key = (accountName() || 'local').toLowerCase();
		if (!all[key]) all[key] = {};
		return { all: all, key: key, mine: all[key] };
	}

	function themeObject() {
		var list = window.PretzelThemes && Array.isArray(window.PretzelThemes.list) && window.PretzelThemes.list.length
			? window.PretzelThemes.list
			: [{ id: 'gold', name: 'Pretzel' }];
		var id = prefs().mine.theme;
		return list.filter(function (t) { return t.id === id; })[0] || list[0];
	}

	function loaderPref() {
		return prefs().mine.loader || 'any';
	}

	function setLoader(id) {
		var p = prefs();
		p.mine.loader = id;
		write(HUB_KEY, p.all);
		render();
	}

	// The panel reads its colours from custom properties, so the shared theme
	// table stays the only place they are written down.
	function paintTheme(root) {
		var theme = themeObject();
		root.setAttribute('data-theme', theme.id);
		if (theme.color) root.style.setProperty('--acc', theme.color);
		if (theme.ink) root.style.setProperty('--ink', theme.ink);
		if (theme.panel) root.style.setProperty('--panel', theme.panel);
		if (theme.box) root.style.setProperty('--box', theme.box);
	}

	function modStorage() {
		return window.PretzelModStorage || null;
	}

	function installedMods() {
		var storage = modStorage();
		return storage ? storage.list() : [];
	}

	function human(bytes) {
		var value = Number(bytes) || 0;
		if (value >= 1048576) return (value / 1048576).toFixed(1) + ' MB';
		if (value >= 1024) return Math.round(value / 1024) + ' KB';
		return value + ' B';
	}

	// ------------------------------------------------------------------ style

	function style() {
		if (document.getElementById('pzh-style')) return;
		var css =
			'#pzh-root{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;' +
				'background:rgba(4,4,6,.82);padding:3vmin;box-sizing:border-box;font-family:"PretzelPixel",ui-monospace,monospace;' +
				'--acc:#f2b84b;--ink:#120d02;--bg:#0b0b0d;--panel:#0f0f13;--box:#15151a;--line:#26262c;--line2:#33333d;--text:#e9e9f0;' +
				'--muted:#8d8d99;--dim:#6a6a78;--good:#4fdc82;--bad:#ff6b6b}' +
			'#pzh-root.on{display:flex}' +
			'#pzh-root.on .pzh-panel{animation:pzh-in .16s steps(3,end) both}' +
			'@keyframes pzh-in{from{transform:translateY(10px) scale(.985);opacity:.4}to{transform:none;opacity:1}}' +
			'#pzh-root *{box-sizing:border-box}' +
			'.pzh-panel{width:min(940px,96vw);max-height:92vh;display:flex;flex-direction:column;background:var(--bg);' +
				'border:2px solid var(--acc);box-shadow:0 0 0 2px #000,0 18px 60px rgba(0,0,0,.8);color:var(--text);' +
				'image-rendering:pixelated;overflow:hidden}' +
			'.pzh-head{display:flex;align-items:center;gap:9px;padding:9px 11px;background:var(--acc);color:var(--ink);' +
				'border-bottom:2px solid #000;font-size:11px;letter-spacing:.08em;text-transform:uppercase;flex:0 0 auto}' +
			'.pzh-head .sp{flex:1}' +
			'.pzh-head b{font-weight:400}' +
			'.pzh-head em{font-style:normal;font-size:8.5px;opacity:.72;letter-spacing:.1em}' +
			'.pzh-key{border:2px solid var(--ink);padding:2px 5px;font-size:8px;background:var(--ink);color:var(--acc)}' +
			'.pzh-x{border:2px solid var(--ink);background:transparent;color:var(--ink);width:21px;height:21px;line-height:1;' +
				'font:inherit;font-size:10px;cursor:pointer;display:grid;place-items:center}' +
			'.pzh-x:hover{background:var(--ink);color:var(--acc)}' +
			'.pzh-body{padding:11px;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:9px}' +
			'.pzh-h1{display:flex;align-items:center;gap:7px;font-size:9px;letter-spacing:.12em;text-transform:uppercase;color:var(--acc)}' +
			'.pzh-h1 .sp{flex:1}' +
			'.pzh-h1 em{font-style:normal;color:var(--dim);font-size:8px;letter-spacing:.08em}' +
			'.pzh-me{border:2px solid var(--line);background:linear-gradient(160deg,#161620,#0e0e13);padding:10px;' +
				'display:flex;align-items:center;gap:10px}' +
			'.pzh-me img{width:42px;height:42px;image-rendering:pixelated;background:#08080b;border:2px solid var(--line2)}' +
			'.pzh-me .who{flex:1;min-width:0}' +
			'.pzh-me .who b{display:block;font-weight:400;font-size:12px;color:#fff;letter-spacing:.03em;overflow:hidden;' +
				'text-overflow:ellipsis;white-space:nowrap}' +
			'.pzh-me .who span{display:block;font-size:8px;color:var(--good);letter-spacing:.08em;margin-top:3px}' +
			'.pzh-me .who .meta{display:block;font-size:7.5px;color:var(--dim);margin-top:4px;letter-spacing:.04em}' +
			'.pzh-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}' +
			'.pzh-stat{border:2px solid var(--line);background:var(--box);padding:9px 7px;display:flex;flex-direction:column;gap:3px}' +
			'.pzh-stat b{font-weight:400;font-size:15px;color:var(--acc);line-height:1}' +
			'.pzh-stat span{font-size:7.5px;letter-spacing:.1em;color:var(--dim);text-transform:uppercase}' +
			'.pzh-card{border:2px solid var(--line);background:var(--panel)}' +
			'.pzh-card-h{display:flex;align-items:center;gap:7px;padding:7px 9px;border-bottom:2px solid var(--line);' +
				'background:var(--box);font-size:8.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--acc)}' +
			'.pzh-card-h .sp{flex:1}' +
			'.pzh-card-h em{font-style:normal;color:var(--dim);font-size:7.5px}' +
			'.pzh-card-b{padding:8px;display:flex;flex-direction:column;gap:6px}' +
			'.pzh-row{display:flex;align-items:center;gap:8px;padding:6px 7px;border:2px solid var(--line);background:var(--box);' +
				'font-size:9px;color:#d8d8e2}' +
			'.pzh-row .n{flex:1;line-height:1.45;min-width:0}' +
			'.pzh-row .n small{display:block;color:var(--dim);font-size:8px;letter-spacing:.03em;white-space:nowrap;' +
				'overflow:hidden;text-overflow:ellipsis}' +
			'.pzh-empty{border:2px dashed var(--line2);padding:10px;color:var(--muted);font-size:8.5px;line-height:1.75;letter-spacing:.03em}' +
			'.pzh-actions{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}' +
			'.pzh-actions.three{grid-template-columns:repeat(3,1fr)}' +
			'.pzh-go{border:2px solid var(--acc);background:transparent;color:var(--acc);font:inherit;font-size:8.5px;' +
				'letter-spacing:.09em;padding:8px 6px;cursor:pointer;text-transform:uppercase;display:flex;align-items:center;' +
				'justify-content:center;gap:6px}' +
			'.pzh-go:hover{background:var(--acc);color:var(--ink)}' +
			'.pzh-go.ghost{border-color:var(--line2);color:#c9c9d6}' +
			'.pzh-go.ghost:hover{background:var(--box);color:#fff}' +
			'.pzh-go.tiny{padding:5px 8px;font-size:7.5px;border-width:2px}' +
			'.pzh-go.danger{border-color:#5a2a2a;color:#ff9a9a}' +
			'.pzh-go.danger:hover{background:#2a1414;color:#ffb4b4}' +
			'.pzh-add{display:flex;gap:5px}' +
			'.pzh-add input{flex:1;min-width:0;background:#0a0a0e;border:2px solid var(--line2);color:#eef2f7;' +
				'font-family:inherit;font-size:9px;padding:7px 8px;outline:none}' +
			'.pzh-add input:focus{border-color:var(--acc)}' +
			'.pzh-add button{border:2px solid var(--acc);background:var(--acc);color:var(--ink);font-family:inherit;' +
				'font-size:8px;letter-spacing:.08em;padding:0 10px;cursor:pointer}' +
			'.pzh-err{font-size:8px;color:var(--bad);letter-spacing:.04em;margin:0}' +
			'.pzh-note{font-size:7.5px;color:var(--dim);line-height:1.65;letter-spacing:.03em;margin:0}' +
			'.pzh-set-row{display:flex;align-items:center;gap:8px;padding:3px 0}' +
			'.pzh-set-row .lbl{flex:1;font-size:9px;color:#d3d3de;line-height:1.45}' +
			'.pzh-set-row .lbl small{display:block;font-size:7.5px;color:var(--dim);margin-top:2px;letter-spacing:.03em}' +
			'.pzh-seg{display:flex;gap:3px;flex-wrap:wrap}' +
			'.pzh-seg button{background:var(--box);border:2px solid var(--line2);color:var(--muted);font-family:inherit;' +
				'font-size:7.5px;letter-spacing:.06em;padding:5px 8px;cursor:pointer;text-transform:uppercase}' +
			'.pzh-seg button.on{border-color:var(--acc);background:var(--acc);color:var(--ink)}' +
			'.pzh-foot{display:flex;align-items:center;gap:8px;padding:7px 10px;border-top:2px solid var(--line);' +
				'background:#0c0c10;font-size:7.5px;letter-spacing:.08em;color:var(--dim);text-transform:uppercase;flex:0 0 auto}' +
			'.pzh-foot .sp{flex:1}' +
			'#pzh-bar{position:fixed;top:10px;right:10px;z-index:45;display:none;align-items:center;gap:4px}' +
			'body.playing #pzh-bar{display:flex}' +
			'#pzh-account{display:inline-flex;align-items:center;gap:5px;border:2px solid var(--acc,#f2b84b);background:#0b0b0dcc;' +
				'color:var(--acc,#f2b84b);font:inherit;font-size:8px;letter-spacing:.06em;padding:3px 6px 3px 3px;cursor:pointer;' +
				'font-family:"PretzelPixel",ui-monospace,monospace}' +
			'#pzh-account:hover{background:var(--acc,#f2b84b);color:var(--ink,#120d02)}' +
			'#pzh-pill{position:fixed;right:12px;bottom:12px;z-index:40;display:none;gap:5px;align-items:center;' +
				'border:2px solid var(--acc,#f2b84b);background:#0b0b0dcc;color:var(--acc,#f2b84b);font:inherit;font-size:9px;' +
				'letter-spacing:.1em;padding:7px 10px;cursor:pointer;font-family:"PretzelPixel",ui-monospace,monospace}' +
			'body.playing #pzh-pill{display:inline-flex}' +
			'#pzh-pill:hover{background:var(--acc,#f2b84b);color:var(--ink,#120d02)}' +
			'#pzh-toast{position:fixed;left:50%;bottom:64px;transform:translateX(-50%);z-index:70;padding:8px 13px;' +
				'border:2px solid var(--acc,#f2b84b);background:#0b0b0dee;color:var(--acc,#f2b84b);font:inherit;font-size:9px;' +
				'letter-spacing:.1em;opacity:0;transition:opacity .18s;pointer-events:none;' +
				'font-family:"PretzelPixel",ui-monospace,monospace}' +
			'#pzh-toast.on{opacity:1}';
		var tag = document.createElement('style');
		tag.id = 'pzh-style';
		tag.textContent = css;
		document.head.appendChild(tag);

		if (!document.getElementById('pzh-font')) {
			var font = document.createElement('style');
			font.id = 'pzh-font';
			font.textContent = '@font-face{font-family:"PretzelPixel";src:url("launcher/assets/fonts/press-start-2p.woff2") format("woff2");font-display:swap}';
			document.head.appendChild(font);
		}
	}

	// ------------------------------------------------------------------- view

	function modRow(item) {
		var off = item.enabled === false;
		return '<div class="pzh-row">' + ico('cube', 10, off ? '#666c76' : 'var(--acc)') +
			'<span class="n">' + esc(item.title) + '<small>' + esc(item.version) + ' · ' + human(item.size) +
			(item.loaders && item.loaders.length ? ' · ' + esc(item.loaders.join('/')) : '') +
			(off ? ' · disabled' : '') + ' · stored</small></span>' +
			'<button class="pzh-go tiny' + (off ? ' ghost' : '') + '" data-pzh="mod-toggle" data-id="' + esc(item.id) + '">' +
				(off ? 'OFF' : 'ON') + '</button>' +
			'<button class="pzh-go tiny danger" data-pzh="mod-remove" data-id="' + esc(item.id) + '" title="Remove">' +
				ico('trash', 9) + '</button>' +
			'</div>';
	}

	function viewHTML() {
		var mods = installedMods();
		var total = mods.reduce(function (sum, item) { return sum + (Number(item.size) || 0); }, 0);
		var enabled = mods.filter(function (item) { return item.enabled !== false; }).length;
		var name = accountName() || 'local profile';
		var acc = account();

		return '' +
			'<div class="pzh-h1">' + ico('cube', 12) + '<b>Storage</b><span class="sp"></span><em>' +
				(acc ? 'SIGNED IN' : 'LOCAL PROFILE') + '</em></div>' +
			'<div class="pzh-me">' +
				'<img src="https://mc-heads.net/avatar/' + encodeURIComponent(name) + '/42" alt="" onerror="this.remove()">' +
				'<div class="who"><b>' + esc(name) + '</b><span>' + (acc ? 'LAUNCHER ACCOUNT' : 'NOT SIGNED IN') + '</span>' +
					'<small class="meta">Everything below is stored for this account only.</small></div>' +
				'<button class="pzh-go tiny" data-pzh="launchpad">LAUNCHPAD</button>' +
			'</div>' +
			'<div class="pzh-stats">' +
				'<div class="pzh-stat"><b>' + mods.length + '</b><span>Files</span></div>' +
				'<div class="pzh-stat"><b>' + human(total) + '</b><span>Storage</span></div>' +
				'<div class="pzh-stat"><b>' + enabled + '</b><span>Enabled</span></div>' +
				'<div class="pzh-stat"><b>' + (modStorage() ? 'READY' : 'OFF') + '</b><span>Storage API</span></div>' +
			'</div>' +

			'<div class="pzh-card"><div class="pzh-card-h">' + ico('cart', 11) + '<b>Add from Modrinth</b></div>' +
				'<div class="pzh-card-b">' +
					'<form class="pzh-add" data-mod-add>' +
						'<input name="mod" placeholder="Slug or modrinth.com link" autocomplete="off" spellcheck="false">' +
						'<button type="submit">ADD</button></form>' +
					'<div class="pzh-set-row"><span class="lbl">Loader<small>Which jar to take when a project ships more than one</small></span>' +
						'<span class="pzh-seg">' + LOADERS.map(function (id) {
							return '<button data-pzh="loader" data-id="' + id + '" class="' + (loaderPref() === id ? 'on' : '') + '">' +
								id.toUpperCase() + '</button>';
						}).join('') + '</span></div>' +
					(state.modError ? '<p class="pzh-err">' + esc(state.modError) + '</p>' : '') +
					(state.modStatus ? '<p class="pzh-note" id="pzh-mod-status">' + esc(state.modStatus) + '</p>' : '') +
				'</div></div>' +

			'<div class="pzh-card"><div class="pzh-card-h">' + ico('cube', 11) + '<b>Your files</b><span class="sp"></span>' +
				'<em>' + mods.length + ' FILES</em></div>' +
				'<div class="pzh-card-b">' + (mods.length
					? mods.map(modRow).join('')
					: '<div class="pzh-empty">No files stored for this account yet. Paste a Modrinth slug above; the jar ' +
						'downloads to this browser and the launchpad lists the same files.</div>') + '</div></div>' +

			'<div class="pzh-actions three">' +
				'<button class="pzh-go" data-pzh="pack">' + ico('bolt', 10) + ' Java pack</button>' +
				'<button class="pzh-go ghost" data-pzh="export">' + ico('star', 10) + ' Export manifest</button>' +
				'<button class="pzh-go ghost" data-pzh="import">' + ico('cart', 10) + ' Import manifest</button>' +
			'</div>' +
			'<p class="pzh-note">Downloads come from api.modrinth.com, are checked against the SHA-1 Modrinth publishes and ' +
				'kept in this account storage. A Java jar cannot run in a browser tab: DOWNLOAD JAVA PACK writes the stored jars ' +
				'into .mrpack files for Modrinth App, Prism or MultiMC, and that is where they run. Dependencies such as Fabric API ' +
				'are not fetched automatically - add them the same way. Entries imported from a manifest keep their metadata only, so the Java pack includes the jars downloaded in this browser. Only mods compiled into this build run in the game.</p>' +
			'<input id="pzh-import-file" type="file" accept="application/json,.json" hidden>';
	}

	function render() {
		var root = document.getElementById('pzh-root');
		if (!root) return;
		paintTheme(root);
		var name = accountName() || 'local profile';
		root.innerHTML = '<div class="pzh-panel" role="dialog" aria-label="Storage">' +
			'<div class="pzh-head">' + ico('cube', 13) + '<b>Storage</b><em>1.21.11</em><span class="sp"></span>' +
				'<span class="pzh-key">RIGHT SHIFT</span><button class="pzh-x" data-pzh="close" aria-label="Close">&times;</button></div>' +
			'<div class="pzh-body">' + viewHTML() + '</div>' +
			'<div class="pzh-foot">' + ico('person', 9) + '<span>' + esc(name) + '</span>' +
				'<span class="sp"></span><span>ESC closes · RIGHT SHIFT toggles</span></div>' +
			'</div>';
	}

	function renderBar() {
		var name = accountName() || 'Guest';
		return '<button id="pzh-account" type="button" title="Storage">' + esc(name) + '</button>';
	}

	// ------------------------------------------------------------------ mods

	function modrinthSlug(input) {
		var text = String(input || '').trim();
		if (!text) return '';
		var match = /modrinth\.com\/(?:mod|project)\/([A-Za-z0-9_-]+)/i.exec(text);
		if (match) return match[1];
		return /^[A-Za-z0-9_-]{2,64}$/.test(text) ? text : '';
	}

	/** Newest 1.21.11 build for the chosen loader; never falls back to another MC version. */
	function pickVersion(versions, want) {
		var list = Array.isArray(versions) ? versions : [];
		var matching = list.filter(function (version) {
			return want === 'any' || (version.loaders || []).indexOf(want) >= 0;
		});
		var preferred = matching.filter(function (version) {
			return (version.game_versions || []).indexOf(GAME_VERSION) >= 0;
		});
		return preferred[0] || null;
	}

	/**
	 * Byte progress repaints one line. A full render() per chunk rebuilt the
	 * whole panel, which also dropped keyboard focus mid-download.
	 */
	function setModStatus(text) {
		state.modStatus = text;
		var line = document.getElementById('pzh-mod-status');
		if (line) { line.textContent = text; return; }
		if (document.getElementById('pzh-root') && document.getElementById('pzh-root').classList.contains('on')) render();
	}

	function installMod(input) {
		var storage = modStorage();
		var slug = modrinthSlug(input);
		state.modError = '';
		if (!slug) { state.modError = 'Use a Modrinth slug or link, for example sodium.'; render(); return; }
		if (!storage) { state.modError = 'Mod storage did not load on this page.'; render(); return; }
		state.modStatus = 'Looking up ' + slug + ' on Modrinth…';
		render();

		fetch(API + '/project/' + encodeURIComponent(slug))
			.then(function (response) {
				if (!response.ok) throw new Error('Modrinth has no project called "' + slug + '".');
				return response.json();
			})
			.then(function (project) {
				return fetch(API + '/project/' + encodeURIComponent(project.id) + '/version')
					.then(function (response) {
						if (!response.ok) throw new Error('Modrinth would not list versions for that project.');
						return response.json();
					})
					.then(function (versions) {
						var want = loaderPref();
						var version = pickVersion(versions, want);
						if (!version) {
							throw new Error('That project has no ' + GAME_VERSION + ' build' +
								(want === 'any' ? '' : ' for ' + want) + '.');
						}
						var file = (version.files || []).filter(function (f) { return f.primary; })[0] || (version.files || [])[0];
						if (!file) throw new Error('That version has no downloadable file.');
						return storage.install(project, version, file, function (done, size) {
							var text = 'Downloading ' + (size ? Math.round((done / size) * 100) + '%' : human(done)) + '…';
							if (text !== state.modStatus) setModStatus(text);
						});
					});
			})
			.then(function (entry) {
				state.modStatus = 'Stored ' + entry.title + ' ' + entry.version + ' - jar saved, not running in this tab.';
				state.modError = '';
				render();
				flashToast('STORED ' + String(entry.title).toUpperCase());
			})
			.catch(function (error) {
				state.modStatus = '';
				state.modError = (error && error.message) || 'Install failed.';
				render();
			});
	}

	function buildJavaPack() {
		var storage = modStorage();
		if (!storage) { state.modError = 'Mod storage did not load on this page.'; render(); return; }
		if (!window.PretzelJavaPack) {
			state.modError = 'The Java pack writer is not loaded here - use the launchpad mods page.';
			render();
			return;
		}
		state.modError = '';
		state.modStatus = 'Writing the Java pack…';
		render();
		window.PretzelJavaPack.build(storage).then(function (result) {
			state.modStatus = 'Java pack: ' + result.total + ' jar(s) in ' + result.packs.length + ' file(s) - import it in a Java launcher.';
			render();
			flashToast('JAVA PACK READY');
		}).catch(function (error) {
			state.modStatus = '';
			state.modError = (error && error.message) || 'Could not build the Java pack.';
			render();
		});
	}

	function importManifest() {
		if (!modStorage()) { state.modError = 'Mod storage did not load on this page.'; render(); return; }
		var input = document.getElementById('pzh-import-file');
		if (!input) return;
		input.value = '';
		input.onchange = function () {
			var file = input.files && input.files[0];
			if (!file) return;
			var reader = new FileReader();
			reader.onload = function () {
				try {
					var added = modStorage().importManifest(String(reader.result || ''));
					state.modError = '';
					state.modStatus = 'Imported ' + added + ' manifest entr' + (added === 1 ? 'y' : 'ies') + '.';
					render();
				} catch (error) {
					state.modError = (error && error.message) || 'That file is not a Pretzel mod manifest.';
					render();
				}
			};
			reader.readAsText(file);
		};
		input.click();
	}

	// --------------------------------------------------------------- behaviour

	function isPlaying() {
		return document.body.classList.contains('playing');
	}

	var lastFocus = null;

	function focusables() {
		var root = document.getElementById('pzh-root');
		if (!root) return [];
		return Array.prototype.slice.call(root.querySelectorAll('button, input'))
			.filter(function (el) { return !el.disabled && el.offsetParent !== null; });
	}

	function open() {
		var root = document.getElementById('pzh-root');
		if (!root) return;
		lastFocus = document.activeElement;
		applyChrome();
		render();
		root.classList.add('on');
		if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
		var first = focusables()[0];
		if (first) first.focus();
	}

	function close() {
		var root = document.getElementById('pzh-root');
		if (root) root.classList.remove('on');
		if (lastFocus && lastFocus.focus) {
			try { lastFocus.focus(); } catch (e) { /* element gone */ }
		}
		lastFocus = null;
		var canvas = document.getElementById('gameCanvas');
		if (canvas && isPlaying() && canvas.requestPointerLock) {
			try { canvas.requestPointerLock(); } catch (e) { /* not allowed here */ }
		}
	}

	var lastToggle = 0;

	function toggle() {
		var root = document.getElementById('pzh-root');
		if (!root) return;
		var now = Date.now();
		if (now - lastToggle < 300) return;
		lastToggle = now;
		if (root.classList.contains('on')) close();
		else open();
	}

	var toastTimer = null;
	function flashToast(text) {
		var el = document.getElementById('pzh-toast');
		if (!el) return;
		el.textContent = text;
		el.classList.add('on');
		clearTimeout(toastTimer);
		toastTimer = setTimeout(function () { el.classList.remove('on'); }, 1600);
	}

	function applyChrome() {
		var theme = themeObject();
		var root = document.getElementById('pzh-root');
		if (root) paintTheme(root);
		if (theme.color) document.body.style.setProperty('--acc', theme.color);
		if (theme.ink) document.body.style.setProperty('--ink', theme.ink);
	}

	function wire() {
		if (window.__pzhWired) return;
		window.__pzhWired = true;
		style();

		var root = document.createElement('div');
		root.id = 'pzh-root';
		paintTheme(root);
		document.body.appendChild(root);

		var pill = document.createElement('button');
		pill.id = 'pzh-pill';
		pill.type = 'button';
		pill.innerHTML = ico('cube', 10) + ' STORAGE';
		pill.addEventListener('click', toggle);
		document.body.appendChild(pill);

		var bar = document.createElement('div');
		bar.id = 'pzh-bar';
		bar.innerHTML = renderBar();
		bar.addEventListener('click', function (event) {
			if (event.target.closest('#pzh-account')) toggle();
		});
		document.body.appendChild(bar);

		var toast = document.createElement('div');
		toast.id = 'pzh-toast';
		document.body.appendChild(toast);

		applyChrome();

		root.addEventListener('submit', function (event) {
			event.preventDefault();
			if (event.target.closest('[data-mod-add]')) {
				var mod = event.target.querySelector('input[name="mod"]');
				installMod(mod ? mod.value : '');
			}
		});

		root.addEventListener('click', function (event) {
			if (event.target.closest('[data-pzh="close"]') || event.target === root) { close(); return; }
			var button = event.target.closest('[data-pzh]');
			if (!button) return;
			var action = button.getAttribute('data-pzh');
			var id = button.getAttribute('data-id');

			if (action === 'loader') { setLoader(id); flashToast('LOADER ' + String(id).toUpperCase()); return; }
			if (action === 'mod-toggle') {
				if (modStorage()) modStorage().toggle(id);
				render();
				return;
			}
			if (action === 'mod-remove') {
				if (modStorage()) modStorage().remove(id).then(render);
				return;
			}
			if (action === 'pack') { buildJavaPack(); return; }
			if (action === 'export') {
				if (modStorage()) modStorage().exportManifest();
				flashToast('MANIFEST SAVED');
				return;
			}
			if (action === 'import') { importManifest(); return; }
			if (action === 'launchpad') { window.location.href = '../'; }
		});

		function moveFocus(step) {
			var list = focusables();
			if (!list.length) return;
			var index = list.indexOf(document.activeElement);
			if (index < 0) index = step > 0 ? -1 : 0;
			var next = (index + step + list.length) % list.length;
			list[next].focus();
		}

		function typing() {
			var el = document.activeElement;
			return Boolean(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
		}

		// Right Shift is the panel key while a world or server is loaded, and the
		// event is consumed so the game does not read it as sneak. While the panel
		// is open the game gets no keys, so the player never walks off.
		window.addEventListener('keydown', function (event) {
			var openPanel = root.classList.contains('on');
			if (event.code === 'ShiftRight' && (isPlaying() || openPanel)) {
				event.preventDefault();
				event.stopPropagation();
				if (!event.repeat) toggle();
				return;
			}
			if (!openPanel) return;
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				close();
				return;
			}
			if (typing()) {
				// Let the caret, editing keys and Enter-to-submit work in a field.
				event.stopPropagation();
				return;
			}
			if (event.key === 'Tab') {
				event.preventDefault();
				event.stopPropagation();
				moveFocus(event.shiftKey ? -1 : 1);
				return;
			}
			if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
				event.preventDefault();
				event.stopPropagation();
				moveFocus(1);
				return;
			}
			if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
				event.preventDefault();
				event.stopPropagation();
				moveFocus(-1);
				return;
			}
			event.stopPropagation();
		}, true);

		window.addEventListener('keyup', function (event) {
			if (event.code === 'ShiftRight' && (isPlaying() || root.classList.contains('on'))) {
				event.preventDefault();
				event.stopPropagation();
				return;
			}
			if (root.classList.contains('on')) event.stopPropagation();
		}, true);

		function api() {
			return {
				open: open,
				close: close,
				toggle: toggle,
				installMod: installMod,
				mods: installedMods
			};
		}

		// Older callers use PretzelHub; keep it as an alias of the new panel.
		window.PretzelStorage = api();
		window.PretzelHub = window.PretzelStorage;
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
	else wire();
})();
