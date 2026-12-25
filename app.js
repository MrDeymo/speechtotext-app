'use strict';

// ---------- Stockage ----------

const PERSON_COUNT = 4;
const MERGE_WINDOW_MS = 6000;

const DEFAULT_SETTINGS = {
  apiKey: '',
  fontSize: 26,
  names: ['Personne 1', 'Personne 2', 'Personne 3', 'Personne 4'],
  voiceURI: '',
  rate: 1,
  quick: [
    'Pouvez-vous répéter ?',
    'Parlez plus lentement, s\'il vous plaît.',
    'Je suis malentendante, je lis ce que vous dites sur mon téléphone.',
    'Merci !',
    'Oui',
    'Non',
  ],
  autoPause: 5,
  model: 'nova-3',
  showComposer: false,
};

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

const settings = { ...DEFAULT_SETTINGS, ...load('settings', {}) };

// Configuration par lien : ?key=CLE_DEEPGRAM
// Sur iOS, l'app ajoutée à l'écran d'accueil a son propre stockage, séparé de Safari :
// on garde donc la clé dans l'adresse tant qu'on est dans Safari, pour qu'elle soit
// reprise par « Sur l'écran d'accueil ». Une fois dans l'app installée, on nettoie l'adresse.
(function applyUrlConfig() {
  const params = new URLSearchParams(location.search);
  const key = (params.get('key') || '').trim();
  if (!key) return;
  settings.apiKey = key;
  save('settings', settings);
  const standalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
  if (standalone) {
    params.delete('key');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }
})();

function configLink() {
  const url = new URL(location.pathname, location.origin);
  if (settings.apiKey) url.searchParams.set('key', settings.apiKey);
  return url.toString();
}
let conv = load('conversation', null) || newConversation();
let history = load('history', []);
let speakerMap = load('speakerMap', {});

function newConversation() {
  return { id: Date.now(), startedAt: Date.now(), messages: [] };
}

let saveTimer = null;
function saveConversation() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    save('conversation', conv);
    save('speakerMap', speakerMap);
  }, 300);
}

function saveSettings() {
  save('settings', settings);
}

// ---------- Éléments ----------

const $ = (id) => document.getElementById(id);
const els = {
  statusDot: $('statusDot'),
  statusText: $('statusText'),
  level: $('level'),
  levelWrap: $('levelWrap'),
  conversation: $('conversation'),
  messages: $('messages'),
  interim: $('interim'),
  emptyState: $('emptyState'),
  micBtn: $('micBtn'),
  sayForm: $('sayForm'),
  sayInput: $('sayInput'),
  quickPhrases: $('quickPhrases'),
  settingsDialog: $('settingsDialog'),
  speakerDialog: $('speakerDialog'),
  historyDialog: $('historyDialog'),
};

// ---------- Affichage ----------

const bubbleEls = new Map();

function personName(i) {
  return settings.names[i] || `Personne ${i + 1}`;
}

function formatTime(t) {
  return new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function isNearBottom() {
  const c = els.conversation;
  return c.scrollHeight - c.scrollTop - c.clientHeight < 120;
}

function scrollToBottom() {
  els.conversation.scrollTop = els.conversation.scrollHeight;
}

function renderMessage(msg) {
  let el = bubbleEls.get(msg.id);
  if (!el) {
    el = document.createElement('div');
    el.addEventListener('click', () => onBubbleTap(msg.id));
    bubbleEls.set(msg.id, el);
    els.messages.appendChild(el);
  }
  el.className = msg.kind === 'me' ? 'bubble me' : `bubble other p${msg.person}`;
  el.replaceChildren();

  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = msg.kind === 'me' ? 'Moi (lu à voix haute)' : personName(msg.person);

  const text = document.createElement('span');
  text.textContent = msg.text;

  const when = document.createElement('span');
  when.className = 'when';
  when.textContent = formatTime(msg.t);

  el.append(who, text, when);
}

function renderAll() {
  els.messages.replaceChildren();
  bubbleEls.clear();
  conv.messages.forEach(renderMessage);
  updateEmptyState();
  scrollToBottom();
}

function updateEmptyState() {
  els.emptyState.classList.toggle('hidden', conv.messages.length > 0);
}

function showInterim(text, person) {
  if (!text) {
    els.interim.classList.add('hidden');
    return;
  }
  const stick = isNearBottom();
  els.interim.className = `bubble other interim p${person}`;
  els.interim.textContent = text + ' …';
  if (stick) scrollToBottom();
}

function setStatus(text, state) {
  els.statusText.textContent = text;
  els.statusDot.className = 'dot' + (state ? ' ' + state : '');
}

function applyFontSize() {
  document.documentElement.style.setProperty('--fs', settings.fontSize + 'px');
}

function applyComposerVisibility() {
  els.quickPhrases.classList.toggle('hidden', !settings.showComposer);
  els.sayForm.classList.toggle('hidden', !settings.showComposer);
  $('composerSettings').classList.toggle('hidden', !settings.showComposer);
}

function renderQuickPhrases() {
  els.quickPhrases.replaceChildren();
  settings.quick.forEach((phrase) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = phrase;
    b.addEventListener('click', () => sayAloud(phrase));
    els.quickPhrases.appendChild(b);
  });
}

// ---------- Messages ----------

function personForSpeaker(dg) {
  if (speakerMap[dg] !== undefined) return speakerMap[dg];
  return dg % PERSON_COUNT;
}

function addSpokenSegment(dg, text) {
  if (!text) return;
  const stick = isNearBottom();
  const now = Date.now();
  const person = personForSpeaker(dg);
  const last = conv.messages[conv.messages.length - 1];

  if (last && last.kind === 'other' && last.dg === dg && last.person === person && now - last.updated < MERGE_WINDOW_MS) {
    last.text += ' ' + text;
    last.updated = now;
    renderMessage(last);
  } else {
    const msg = { id: now + Math.random(), kind: 'other', dg, person, text, t: now, updated: now };
    conv.messages.push(msg);
    renderMessage(msg);
  }
  updateEmptyState();
  saveConversation();
  if (stick) scrollToBottom();
}

function addMyMessage(text) {
  const now = Date.now();
  const msg = { id: now + Math.random(), kind: 'me', text, t: now, updated: now };
  conv.messages.push(msg);
  renderMessage(msg);
  updateEmptyState();
  saveConversation();
  scrollToBottom();
}

// ---------- Synthèse vocale ----------

let frenchVoices = [];

function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  frenchVoices = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('fr'));
  const select = $('voiceSelect');
  select.replaceChildren();
  const def = document.createElement('option');
  def.value = '';
  def.textContent = 'Voix par défaut';
  select.appendChild(def);
  frenchVoices.forEach((v) => {
    const o = document.createElement('option');
    o.value = v.voiceURI;
    o.textContent = `${v.name} (${v.lang})`;
    select.appendChild(o);
  });
  select.value = settings.voiceURI;
}

let unmuteTimer = null;

function sayAloud(text) {
  text = text.trim();
  if (!text) return;
  addMyMessage(text);
  if (!('speechSynthesis' in window)) return;

  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR';
  u.rate = settings.rate;
  const voice = frenchVoices.find((v) => v.voiceURI === settings.voiceURI);
  if (voice) u.voice = voice;

  // Coupe le micro pendant que le téléphone parle, pour ne pas transcrire sa propre voix.
  setMicMuted(true);
  const release = () => {
    clearTimeout(unmuteTimer);
    unmuteTimer = setTimeout(() => setMicMuted(false), 400);
  };
  u.onend = release;
  u.onerror = release;
  clearTimeout(unmuteTimer);
  unmuteTimer = setTimeout(() => setMicMuted(false), 1500 + text.length * 120);

  speechSynthesis.speak(u);
}

function unlockSpeech() {
  // iOS n'autorise la synthèse vocale qu'après un geste de l'utilisateur.
  if (!('speechSynthesis' in window) || unlockSpeech.done) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  speechSynthesis.speak(u);
  unlockSpeech.done = true;
}

// ---------- Micro + Deepgram ----------

let listening = false;
let stream = null;
let audioCtx = null;
let workletNode = null;
let ws = null;
let wsOpened = false;
let reconnectAttempts = 0;
let reconnectTimer = null;
let wakeLock = null;
let lastSpeechAt = 0;
let triedFallbackModel = false;

// Petite barre à côté du statut : montre que le micro capte bien du son.
function showLevel(peak) {
  const pct = Math.min(100, Math.round(Math.sqrt(peak) * 140));
  els.level.style.width = pct + '%';
}

function setMicMuted(muted) {
  if (workletNode) workletNode.port.postMessage({ type: 'mute', value: muted });
}

async function startListening() {
  if (!settings.apiKey) {
    alert('Ajoutez d\'abord votre clé Deepgram dans les réglages (⚙️).');
    openSettings();
    return;
  }
  unlockSpeech();
  setStatus('Démarrage…', 'wait');

  // iOS : le contexte audio doit être créé et relancé PENDANT le toucher du bouton,
  // avant tout `await`, sinon il reste en veille et n'envoie que du silence.
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  audioCtx.resume().catch(() => {});

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
    setStatus('Micro refusé', 'error');
    alert('Le micro est nécessaire. Autorisez-le dans Réglages > Safari > Microphone.');
    return;
  }

  try {
    await audioCtx.audioWorklet.addModule('pcm-worklet.js?v=2');
    const source = audioCtx.createMediaStreamSource(stream);
    workletNode = new AudioWorkletNode(audioCtx, 'pcm-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const silent = audioCtx.createGain();
    silent.gain.value = 0;
    source.connect(workletNode).connect(silent).connect(audioCtx.destination);
    workletNode.port.onmessage = (e) => {
      showLevel(e.data.peak);
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(e.data.pcm);
    };
    if (audioCtx.state !== 'running') await audioCtx.resume();
  } catch (err) {
    console.error(err);
    stopListening();
    setStatus('Erreur audio', 'error');
    return;
  }

  stream.getAudioTracks().forEach((track) => {
    track.onended = () => {
      if (listening) {
        stopListening();
        setStatus('Micro coupé – touchez Écouter', 'error');
      }
    };
  });

  listening = true;
  lastSpeechAt = Date.now();
  reconnectAttempts = 0;
  triedFallbackModel = false;
  els.micBtn.textContent = '⏸ Pause';
  els.micBtn.classList.add('on');
  els.levelWrap.classList.remove('hidden');
  connectDeepgram();
  requestWakeLock();
}

function connectDeepgram() {
  const params = new URLSearchParams({
    model: settings.model,
    language: 'fr',
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    diarize: 'true',
    punctuate: 'true',
    smart_format: 'true',
    interim_results: 'true',
    endpointing: '400',
    utterance_end_ms: '1500',
  });

  wsOpened = false;
  const socket = new WebSocket('wss://api.deepgram.com/v1/listen?' + params.toString(), ['token', settings.apiKey]);
  socket.binaryType = 'arraybuffer';
  ws = socket;

  socket.onopen = () => {
    wsOpened = true;
    reconnectAttempts = 0;
    setStatus(`J'écoute… (français · ${settings.model})`, 'on');
  };

  socket.onmessage = (e) => {
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    handleDeepgram(data);
  };

  socket.onclose = (e) => {
    if (ws !== socket) return;
    if (e.reason) console.warn('Deepgram fermé :', e.code, e.reason);
    ws = null;
    if (!listening) return;

    // Échec immédiat avec nova-3 : on réessaie avec nova-2.
    if (!wsOpened && settings.model === 'nova-3' && !triedFallbackModel) {
      triedFallbackModel = true;
      settings.model = 'nova-2';
      saveSettings();
      connectDeepgram();
      return;
    }

    reconnectAttempts++;
    if (!wsOpened && reconnectAttempts >= 3) {
      stopListening();
      setStatus('Connexion impossible', 'error');
      alert('Impossible de se connecter à Deepgram. Vérifiez la clé dans les réglages et la connexion internet.');
      return;
    }
    if (reconnectAttempts > 10) {
      stopListening();
      setStatus('Connexion perdue', 'error');
      return;
    }
    setStatus('Reconnexion…', 'wait');
    reconnectTimer = setTimeout(connectDeepgram, Math.min(1000 * reconnectAttempts, 5000));
  };
}

function handleDeepgram(data) {
  if (data.type !== 'Results') return;
  const alt = data.channel && data.channel.alternatives && data.channel.alternatives[0];
  if (!alt) return;
  const words = alt.words || [];

  if (!data.is_final) {
    const dg = words.length && words[0].speaker !== undefined ? words[0].speaker : 0;
    showInterim(alt.transcript, personForSpeaker(dg));
    return;
  }

  showInterim('', 0);
  if (!words.length) return;
  lastSpeechAt = Date.now();

  // Découpe le résultat en segments par personne.
  let currentDg = null;
  let parts = [];
  const flush = () => {
    if (parts.length) addSpokenSegment(currentDg, parts.join(' '));
    parts = [];
  };
  words.forEach((w) => {
    const dg = w.speaker !== undefined ? w.speaker : 0;
    if (dg !== currentDg) {
      flush();
      currentDg = dg;
    }
    parts.push(w.punctuated_word || w.word);
  });
  flush();
}

function stopListening() {
  listening = false;
  clearTimeout(reconnectTimer);
  if (ws) {
    try {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'CloseStream' }));
      ws.close();
    } catch {}
    ws = null;
  }
  if (workletNode) {
    workletNode.port.onmessage = null;
    workletNode.disconnect();
    workletNode = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  if (stream) {
    stream.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    stream = null;
  }
  releaseWakeLock();
  showInterim('', 0);
  els.micBtn.textContent = '🎤 Écouter';
  els.micBtn.classList.remove('on');
  els.levelWrap.classList.add('hidden');
  els.level.style.width = '0%';
  setStatus('En pause');
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch {}
}

function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !listening) return;
  requestWakeLock();
  if (audioCtx && audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
});

// Pause automatique pour ne pas consommer de crédit quand personne ne parle.
setInterval(() => {
  if (!listening || !settings.autoPause) return;
  if (Date.now() - lastSpeechAt > settings.autoPause * 60000) {
    stopListening();
    setStatus('En pause (silence)');
  }
}, 15000);

// ---------- Correction de la personne ----------

let editingId = null;

function onBubbleTap(id) {
  const msg = conv.messages.find((m) => m.id === id);
  if (!msg) return;
  if (msg.kind === 'me') {
    // Relire à voix haute sans dupliquer la bulle.
    if ('speechSynthesis' in window) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(msg.text);
      u.lang = 'fr-FR';
      u.rate = settings.rate;
      const voice = frenchVoices.find((v) => v.voiceURI === settings.voiceURI);
      if (voice) u.voice = voice;
      setMicMuted(true);
      u.onend = u.onerror = () => setTimeout(() => setMicMuted(false), 400);
      speechSynthesis.speak(u);
    }
    return;
  }

  editingId = id;
  $('speakerDialogText').textContent = '« ' + msg.text + ' »';
  $('applyFuture').checked = false;
  const choices = $('speakerChoices');
  choices.replaceChildren();
  for (let i = 0; i < PERSON_COUNT; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `bubble other p${i}`;
    b.style.maxWidth = '100%';
    b.textContent = (i === msg.person ? '✓ ' : '') + personName(i);
    b.addEventListener('click', () => {
      msg.person = i;
      if ($('applyFuture').checked) speakerMap[msg.dg] = i;
      renderMessage(msg);
      saveConversation();
      els.speakerDialog.close();
    });
    choices.appendChild(b);
  }
  els.speakerDialog.showModal();
}

els.speakerDialog.addEventListener('close', () => {
  if (els.speakerDialog.returnValue === 'delete' && editingId !== null) {
    conv.messages = conv.messages.filter((m) => m.id !== editingId);
    const el = bubbleEls.get(editingId);
    if (el) el.remove();
    bubbleEls.delete(editingId);
    updateEmptyState();
    saveConversation();
  }
  els.speakerDialog.returnValue = '';
  editingId = null;
});

// ---------- Réglages ----------

function openSettings() {
  $('apiKey').value = settings.apiKey;
  $('fontSize').value = settings.fontSize;
  $('voiceRate').value = settings.rate;
  $('quickPhrasesInput').value = settings.quick.join('\n');
  $('autoPause').value = String(settings.autoPause);
  $('model').value = settings.model;
  $('showComposer').checked = settings.showComposer;
  loadVoices();

  const names = $('speakerNames');
  names.replaceChildren();
  for (let i = 0; i < PERSON_COUNT; i++) {
    const row = document.createElement('div');
    row.className = 'name-row';
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = `var(--p${i})`;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = personName(i);
    input.addEventListener('input', () => {
      settings.names[i] = input.value.trim() || `Personne ${i + 1}`;
      saveSettings();
      conv.messages.forEach((m) => { if (m.kind === 'other' && m.person === i) renderMessage(m); });
    });
    row.append(sw, input);
    names.appendChild(row);
  }
  els.settingsDialog.showModal();
}

$('apiKey').addEventListener('input', (e) => { settings.apiKey = e.target.value.trim(); saveSettings(); });
$('copyLinkBtn').addEventListener('click', async () => {
  const btn = $('copyLinkBtn');
  if (!settings.apiKey) {
    alert('Collez d\'abord la clé Deepgram.');
    return;
  }
  const link = configLink();
  try {
    await navigator.clipboard.writeText(link);
    btn.textContent = '✓ Lien copié';
  } catch {
    prompt('Copiez ce lien :', link);
  }
  setTimeout(() => { btn.textContent = '🔗 Copier le lien de configuration'; }, 2500);
});
$('fontSize').addEventListener('input', (e) => { settings.fontSize = Number(e.target.value); applyFontSize(); saveSettings(); });
$('voiceRate').addEventListener('input', (e) => { settings.rate = Number(e.target.value); saveSettings(); });
$('voiceSelect').addEventListener('change', (e) => { settings.voiceURI = e.target.value; saveSettings(); });
$('autoPause').addEventListener('change', (e) => { settings.autoPause = Number(e.target.value); saveSettings(); });
$('model').addEventListener('change', (e) => { settings.model = e.target.value; saveSettings(); });
$('showComposer').addEventListener('change', (e) => { settings.showComposer = e.target.checked; saveSettings(); applyComposerVisibility(); });
$('quickPhrasesInput').addEventListener('input', (e) => {
  settings.quick = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean);
  saveSettings();
  renderQuickPhrases();
});

// ---------- Historique ----------

function archiveCurrent() {
  if (conv.messages.length) {
    history.unshift(conv);
    history = history.slice(0, 30);
    save('history', history);
  }
  conv = newConversation();
  speakerMap = {};
  save('conversation', conv);
  save('speakerMap', speakerMap);
  renderAll();
}

function openHistory() {
  const list = $('historyList');
  list.replaceChildren();
  if (!history.length) {
    const p = document.createElement('p');
    p.textContent = 'Aucune conversation enregistrée.';
    list.appendChild(p);
  }
  history.forEach((c) => {
    const d = document.createElement('details');
    const s = document.createElement('summary');
    const date = new Date(c.startedAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
    s.textContent = `${date} – ${c.messages.length} messages`;
    d.appendChild(s);
    c.messages.forEach((m) => {
      const p = document.createElement('p');
      const who = m.kind === 'me' ? 'Moi' : personName(m.person);
      p.textContent = `${formatTime(m.t)} · ${who} : ${m.text}`;
      d.appendChild(p);
    });
    list.appendChild(d);
  });
  els.historyDialog.showModal();
}

// ---------- Boutons ----------

els.micBtn.addEventListener('click', () => {
  if (listening) stopListening();
  else startListening();
});

els.sayForm.addEventListener('submit', (e) => {
  e.preventDefault();
  unlockSpeech();
  sayAloud(els.sayInput.value);
  els.sayInput.value = '';
});

$('settingsBtn').addEventListener('click', openSettings);
$('historyBtn').addEventListener('click', openHistory);
$('newBtn').addEventListener('click', () => {
  if (!conv.messages.length) return;
  if (confirm('Commencer une nouvelle conversation ? L\'actuelle sera gardée dans l\'historique.')) archiveCurrent();
});

// ---------- Démarrage ----------

if ('speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}
applyFontSize();
renderQuickPhrases();
applyComposerVisibility();
renderAll();
if (!settings.apiKey) setTimeout(openSettings, 300);
