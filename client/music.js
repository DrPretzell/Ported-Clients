// Pretzel Client - the Music panel.
//
// YouTube has no plain audio URL, so this is the official embedded player. The
// player lives in a closed (transparent) panel and starts on the first click or
// key press; opening Music only reveals the controls, it never pops up by itself
// over another screen. Minecraft's built-in soundtrack is muted by the client.
(function () {
	'use strict';

	var LIST = 'PLKaYZpRTqkNiA5vLz3s7mWDAOEjF8TCCW';
	var PLAYLIST_URL = 'https://www.youtube.com/playlist?list=' + LIST;
	var STORAGE_KEY = 'pretzel.music.v1';

	var button = null;
	var card = null;
	var player = null;
	var apiReady = false;
	var playerReady = false;
	var apiTimer = null;
	var panelOpen = false;
	var started = false;
	var pendingPlay = false;
	var gestureHandler = null;
	var saveTimer = null;
	var volume = 60;
	var muted = false;
	var playerState = -1;

	function style() {
		if (document.getElementById('music-style')) return;
		var css = '' +
			'.music-card{position:fixed;right:16px;bottom:58px;z-index:140;width:min(360px,calc(100vw - 32px));max-height:calc(100vh - 82px);' +
				'overflow:auto;opacity:0;transform:translateY(10px);pointer-events:none;transition:opacity .16s ease,transform .16s ease;' +
				'background:linear-gradient(180deg,rgba(13,16,22,.93),rgba(13,16,22,.97)),url("assets/art/christmas-bg.webp") center/cover;' +
				'border:1px solid rgba(var(--gold-rgb),.38);border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,.7);overflow-x:hidden}' +
			'.music-card.on{opacity:1;transform:none;pointer-events:auto}' +
			'.music-head{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid #1e232e;' +
				'font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--gold-soft)}' +
			'.music-head span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
			'.music-head button{background:none;border:0;color:#8b93a0;font-size:17px;line-height:1;padding:0 2px;cursor:pointer}' +
			'.music-head button:hover{color:#fff}' +
			'.music-frame{position:relative;aspect-ratio:16/9;background:#000}' +
			'.music-frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0}' +
			'.music-now{display:flex;flex-direction:column;gap:2px;padding:8px 11px 0;min-height:31px}' +
			'.music-now strong{color:#f1f1f1;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
			'.music-now span{color:#9aa0a9;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
			'.music-controls{display:flex;align-items:center;gap:6px;padding:6px 10px 9px}' +
			'.music-controls button{width:27px;height:27px;padding:0;border-radius:6px;border:1px solid #2b2f37;background:#11151c;' +
				'color:#d7dde4;font:12px/1 "Cascadia Mono",ui-monospace,monospace;cursor:pointer}' +
			'.music-controls button:hover{border-color:rgba(var(--gold-rgb),.55);color:var(--gold-soft)}' +
			'#music-volume{flex:1;min-width:40px;accent-color:#f2b84b}' +
			'#music-volume-label{width:34px;text-align:right;color:#8b93a0;font-size:10px;font-variant-numeric:tabular-nums}' +
			'.music-note{margin:0;padding:0 11px 10px;color:#6d7683;font-size:9.5px;line-height:1.5}' +
			'.music-error{margin:0;padding:0 11px 10px;color:#ffb4b4;font-size:10px;line-height:1.5}' +
			'.music-error[hidden]{display:none}' +
			'.music-error a{color:#ffe08a}' +
			'@media (max-width:620px){.music-card{right:10px;bottom:56px;width:min(330px,calc(100vw - 20px))}}';
		var tag = document.createElement('style');
		tag.id = 'music-style';
		tag.textContent = css;
		document.head.appendChild(tag);
	}

	function ensureCard() {
		if (card) return;
		style();
		card = document.createElement('div');
		card.className = 'music-card';
		card.id = 'music-card';
		card.setAttribute('aria-hidden', 'true');
		card.innerHTML =
			'<div class="music-head">' +
				'<span>Pretzel Music</span>' +
				'<button type="button" data-music="close" aria-label="Close music">&times;</button>' +
			'</div>' +
			'<div class="music-frame"><div id="music-player"></div></div>' +
			'<div class="music-now"><strong id="music-track">minecraft pvp music</strong><span id="music-author">YouTube playlist</span></div>' +
			'<div class="music-controls">' +
				'<button type="button" data-music="prev" aria-label="Previous track">&#9198;</button>' +
				'<button type="button" data-music="toggle" id="music-toggle" aria-label="Play">&#9654;</button>' +
				'<button type="button" data-music="next" aria-label="Next track">&#9197;</button>' +
				'<button type="button" data-music="mute" id="music-mute" aria-label="Mute">&#128266;</button>' +
				'<input id="music-volume" type="range" min="0" max="100" step="1" value="60" aria-label="Music volume">' +
				'<span id="music-volume-label">60%</span>' +
			'</div>' +
			'<p class="music-note">Minecraft\'s built-in music is off. This playlist is the client soundtrack.</p>' +
			'<p class="music-error" id="music-error" hidden>Could not load the YouTube player. ' +
				'<a href="' + PLAYLIST_URL + '" target="_blank" rel="noopener">Open the playlist</a>.</p>';
		document.body.appendChild(card);
		card.addEventListener('click', function (event) {
			var action = event.target.closest('[data-music]');
			if (!action) return;
			switch (action.getAttribute('data-music')) {
				case 'close': closePanel(); break;
				case 'toggle': togglePlayback(); break;
				case 'prev': previousTrack(); break;
				case 'next': nextTrack(); break;
				case 'mute': toggleMute(); break;
			}
		});
		var range = card.querySelector('#music-volume');
		if (range) range.addEventListener('input', function () { setVolume(Number(range.value)); });
	}

	function loadApi() {
		if (window.YT && window.YT.Player) {
			apiReady = true;
			ensurePlayer();
			return;
		}
		var previous = window.onYouTubeIframeAPIReady;
		window.onYouTubeIframeAPIReady = function () {
			if (typeof previous === 'function') {
				try { previous(); } catch (e) { /* keep our player alive */ }
			}
			apiReady = true;
			if (apiTimer) { clearTimeout(apiTimer); apiTimer = null; }
			ensurePlayer();
			if (pendingPlay) {
				pendingPlay = false;
				if (player) player.playVideo();
			}
		};
		var tag = document.createElement('script');
		tag.src = 'https://www.youtube.com/iframe_api';
		tag.onerror = function () { showError(); };
		document.head.appendChild(tag);
		apiTimer = setTimeout(function () {
			if (!apiReady) showError();
		}, 12000);
	}

	function ensurePlayer() {
		if (player || !apiReady) return;
		var host = document.getElementById('music-player');
		if (!host) return;
		hideError();
		try {
			player = new YT.Player(host, {
				height: '100%',
				width: '100%',
				playerVars: {
					listType: 'playlist',
					list: LIST,
					index: 1,
					autoplay: 0,
					controls: 0,
					disablekb: 1,
					modestbranding: 1,
					playsinline: 1,
					rel: 0,
					loop: 1,
					origin: location.origin
				},
				events: {
					onReady: function () {
						playerReady = true;
						hideError();
						try {
							player.setVolume(volume);
							if (muted) player.mute();
							if (typeof player.setLoop === 'function') player.setLoop(true);
						} catch (e) { /* the player can still start */ }
						updateTrack();
						updatePlayButton();
						if (pendingPlay) {
							pendingPlay = false;
							player.playVideo();
						}
					},
					onStateChange: function (event) {
						playerState = event.data;
						if (event.data === 1 || event.data === 3) started = true;
						updatePlayButton();
						if (event.data === 1 || event.data === 3 || event.data === 5) updateTrack();
						// A playlist should loop itself, but if the player ever ends,
						// restart it instead of leaving the client silent.
						if (event.data === 0 && started) {
							try { player.playVideo(); } catch (e) { /* ignore */ }
						}
					},
					onError: function () { showError(); }
				}
			});
		} catch (e) {
			showError();
		}
	}

	function isPlaying() {
		return playerState === 1 || playerState === 3;
	}

	function updatePlayButton() {
		var on = isPlaying() || pendingPlay;
		if (button) {
			button.classList.toggle('on', on);
			button.setAttribute('aria-pressed', on ? 'true' : 'false');
			button.title = on ? 'Music - playing' : 'Music';
		}
		var toggle = document.getElementById('music-toggle');
		if (!toggle) return;
		toggle.innerHTML = isPlaying() ? '&#10074;&#10074;' : '&#9654;';
		toggle.setAttribute('aria-label', isPlaying() ? 'Pause' : 'Play');
	}

	function updateTrack() {
		if (!player || !player.getVideoData) return;
		var data;
		try { data = player.getVideoData(); } catch (e) { return; }
		if (!data) return;
		var title = document.getElementById('music-track');
		var author = document.getElementById('music-author');
		if (title && data.title) title.textContent = data.title;
		if (author && data.author) author.textContent = data.author;
	}

	function updateVolumeUI() {
		var range = document.getElementById('music-volume');
		if (range && Number(range.value) !== volume) range.value = String(volume);
		var label = document.getElementById('music-volume-label');
		if (label) label.textContent = volume + '%';
		var mute = document.getElementById('music-mute');
		if (mute) {
			mute.innerHTML = muted ? '&#128263;' : '&#128266;';
			mute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
		}
	}

	function play() {
		started = true;
		disarmGesture();
		if (!apiReady) {
			pendingPlay = true;
			return;
		}
		if (!player || !playerReady) {
			pendingPlay = true;
			ensurePlayer();
			return;
		}
		hideError();
		try {
			player.playVideo();
			savePreference();
		} catch (e) {
			showError();
		}
	}

	function pause() {
		if (!player) return;
		try { player.pauseVideo(); } catch (e) { /* ignore */ }
		savePreference();
	}

	function togglePlayback() {
		if (isPlaying()) pause();
		else play();
	}

	function nextTrack() {
		if (!player) return;
		try { player.nextVideo(); } catch (e) { /* ignore */ }
	}

	function previousTrack() {
		if (!player) return;
		try { player.previousVideo(); } catch (e) { /* ignore */ }
	}

	function setVolume(next) {
		volume = Math.max(0, Math.min(100, Math.round(next)));
		if (player) {
			try {
				player.setVolume(volume);
				if (muted && volume > 0) {
					player.unMute();
					muted = false;
				}
			} catch (e) { /* ignore */ }
		}
		updateVolumeUI();
		savePreference();
	}

	function toggleMute() {
		if (!player) return;
		muted = !muted;
		try {
			if (muted) player.mute();
			else {
				player.unMute();
				if (player.getVolume() === 0) player.setVolume(volume);
			}
		} catch (e) { /* ignore */ }
		updateVolumeUI();
		savePreference();
	}

	function openPanel() {
		panelOpen = true;
		if (card) {
			card.classList.add('on');
			card.setAttribute('aria-hidden', 'false');
		}
		if (!started) play();
		updateTrack();
		updatePlayButton();
	}

	function closePanel() {
		panelOpen = false;
		if (card) {
			card.classList.remove('on');
			card.setAttribute('aria-hidden', 'true');
		}
	}

	function showError() {
		pendingPlay = false;
		var error = document.getElementById('music-error');
		if (error) error.hidden = false;
		updatePlayButton();
	}

	function hideError() {
		var error = document.getElementById('music-error');
		if (error) error.hidden = true;
	}

	// A first click anywhere starts the audio without opening the panel, so the
	// radio never pops up over the options screen. Controls are only revealed by
	// the Music button.
	function armGesture() {
		if (gestureHandler) return;
		gestureHandler = function (event) {
			if (started) {
				disarmGesture();
				return;
			}
			var target = event.target;
			if (target && target.closest && target.closest('#musicBtn, #music-card, #retry')) return;
			disarmGesture();
			play();
		};
		document.addEventListener('pointerdown', gestureHandler, true);
		document.addEventListener('keydown', gestureHandler, true);
	}

	function disarmGesture() {
		if (!gestureHandler) return;
		document.removeEventListener('pointerdown', gestureHandler, true);
		document.removeEventListener('keydown', gestureHandler, true);
		gestureHandler = null;
	}

	function savePreference() {
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(function () {
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify({ volume: volume, muted: muted }));
			} catch (e) { /* storage is optional */ }
		}, 120);
	}

	function loadPreference() {
		try {
			var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
			if (!saved) return;
			if (typeof saved.volume === 'number' && isFinite(saved.volume)) {
				volume = Math.max(0, Math.min(100, Math.round(saved.volume)));
			}
			muted = saved.muted === true;
		} catch (e) { /* keep defaults */ }
	}

	function wire() {
		button = document.getElementById('musicBtn');
		if (!button) return;
		button.innerHTML = '&#9834;<span class="music-label">Music</span>';
		ensureCard();
		loadPreference();
		updateVolumeUI();
		loadApi();
		armGesture();
		updatePlayButton();
		button.addEventListener('click', function () {
			if (panelOpen) closePanel();
			else openPanel();
		});
	}

	window.PretzelMusic = {
		play: play,
		pause: pause,
		toggle: togglePlayback,
		next: nextTrack,
		previous: previousTrack,
		setVolume: setVolume,
		open: openPanel,
		close: closePanel,
		state: function () { return playerState; },
		volume: function () { return volume; },
		muted: function () { return muted; },
		ready: function () { return playerReady; }
	};

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
	else wire();
})();
