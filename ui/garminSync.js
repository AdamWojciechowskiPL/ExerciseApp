import { state } from '../state.js';
import dataStore from '../dataStore.js';
import { createGarminSync, describeGarminState } from '../shared/garmin-sync.mjs';

const PREFERENCE_KEY = 'garminSendAfterTraining';
const SENT_TOAST_MS = 6000;
const startTimes = new Map();
const states = new Map();
let toastTimer = null;

export const isGarminEnabled = () => state.garmin?.status === 'ready' && !!state.settings.garminEnabled;

export const getSendPreference = () => localStorage.getItem(PREFERENCE_KEY) !== 'false';
export const setSendPreference = (value) => localStorage.setItem(PREFERENCE_KEY, String(value));

const findSessions = (sessionId) => Object.values(state.userProgress || {})
    .flat()
    .filter((session) => String(session.sessionId) === sessionId);

const actionButton = (sessionId, label) => (label
    ? `<button type="button" class="nav-btn garmin-send-btn" data-session-id="${sessionId}">${label}</button>`
    : '');

function controlContent(sessionId, garmin) {
    const { text, actionLabel } = describeGarminState(garmin);
    // W trakcie własnej wysyłki nie ma czego klikać.
    const label = sync.isSending(sessionId) ? null : actionLabel;
    return `${text ? `<span class="garmin-status">${text}</span>` : ''}${actionButton(sessionId, label)}`;
}

function showToast(sessionId, garmin) {
    let toast = document.getElementById('garmin-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'garmin-toast';
        toast.setAttribute('role', 'status');
        toast.addEventListener('click', (event) => {
            if (event.target.closest('.garmin-toast-close')) toast.remove();
            else handleGarminClick(event);
        });
        document.body.appendChild(toast);
    }
    toast.innerHTML = `${controlContent(sessionId, garmin)}<button type="button" class="garmin-toast-close" aria-label="Zamknij">×</button>`;
    clearTimeout(toastTimer);
    if (garmin.status === 'sent') toastTimer = setTimeout(() => toast.remove(), SENT_TOAST_MS);
}

function applyState(sessionId, garmin) {
    states.set(sessionId, garmin);
    findSessions(sessionId).forEach((session) => { session.garmin = garmin; });
    document.querySelectorAll(`[data-garmin-session="${sessionId}"]`).forEach((element) => {
        element.innerHTML = controlContent(sessionId, garmin);
    });
    showToast(sessionId, garmin);
}

const sync = createGarminSync({
    send: (sessionId, options) => dataStore.sendToGarmin(sessionId, options),
    confirmResend: () => confirm('Sprawdź w Garmin Connect, czy ten trening już tam jest. Wysłać go mimo to ponownie?'),
    onState: applyState
});

const stateOf = (sessionId) => findSessions(sessionId)[0]?.garmin || states.get(sessionId);

export function renderGarminControl(session) {
    if (!isGarminEnabled() || !session.sessionId) return '';
    const sessionId = String(session.sessionId);
    startTimes.set(sessionId, session.startedAt);
    const garmin = sync.isSending(sessionId) ? { status: 'sending', code: 'sending' } : session.garmin;
    return `<div class="garmin-sync" data-garmin-session="${sessionId}">${controlContent(sessionId, garmin)}</div>`;
}

// Bez await w wywołującym: zapis treningu i nawigacja nie czekają na Garmin.
export function sendAfterTraining(sessionId, startedAt) {
    startTimes.set(String(sessionId), startedAt);
    sync.run(sessionId, undefined, { startedAt }).catch((error) => console.error('[garmin]', error));
}

export function handleGarminClick(event) {
    const button = event.target.closest('.garmin-send-btn');
    if (!button) return false;
    const { sessionId } = button.dataset;
    sync.run(sessionId, stateOf(sessionId), { startedAt: startTimes.get(sessionId) })
        .catch((error) => console.error('[garmin]', error));
    return true;
}
