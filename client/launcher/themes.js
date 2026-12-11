// Pretzel Client - the five themes, in one place.
//
// Both surfaces load this before they paint: the launchpad picker
// (launcher/theme.js) reads it for the --gold* variables, and the in-game hub
// (pretzel-client/hub.js) reads it for --acc/--ink plus its swatches. Change a
// colour here and both follow; neither keeps its own copy.
(function () {
	'use strict';

	var THEMES = [
		{ id: 'gold', name: 'Pretzel', color: '#f2b84b', soft: '#ffd06a', edge: '#e0a63c',
			rgb: '242, 184, 75', ink: '#120d02', panel: '#0f0f13', box: '#15151a', note: 'the house gold' },
		{ id: 'mint', name: 'Mint', color: '#4fdc82', soft: '#8bf0b0', edge: '#2f9a5c',
			rgb: '79, 220, 130', ink: '#04140a', panel: '#0f0f13', box: '#15151a', note: 'soft green' },
		{ id: 'ice', name: 'Ice', color: '#7fd6ff', soft: '#b5e9ff', edge: '#4aa8cc',
			rgb: '127, 214, 255', ink: '#03121a', panel: '#0f0f13', box: '#15151a', note: 'cool blue' },
		{ id: 'rose', name: 'Rose', color: '#ff6b8b', soft: '#ff9db4', edge: '#c94a68',
			rgb: '255, 107, 139', ink: '#1a0509', panel: '#0f0f13', box: '#15151a', note: 'warm pink' },
		{ id: 'mono', name: 'Mono', color: '#e8e8ee', soft: '#ffffff', edge: '#9a9aa6',
			rgb: '232, 232, 238', ink: '#0b0b0d', panel: '#121216', box: '#18181d', note: 'no colour' }
	];

	function get(id) {
		return THEMES.filter(function (theme) { return theme.id === id; })[0] || THEMES[0];
	}

	window.PretzelThemes = {
		list: THEMES,
		defaultId: THEMES[0].id,
		get: get
	};
})();
