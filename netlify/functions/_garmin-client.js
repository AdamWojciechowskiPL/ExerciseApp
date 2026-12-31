// netlify/functions/_garmin-client.js
// Klient mikroserwisu Garmin Uploader API (Railway, Serverless).
// Wynik: 'sent' (Garmin ma aktywność), 'error' (na pewno nie przyjął), 'unknown' (mógł przyjąć).
'use strict';

// Netlify przerywa funkcję po 60 s: budzenie (20 s) + upload z opisem (35 s) + zapas na bazę.
const WAKE_BUDGET_MS = 20000;
const HEALTH_TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 2000;
const UPLOAD_TIMEOUT_MS = 35000;

const result = (status, code) => ({ status, code });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getConfig(env = process.env) {
    const baseUrl = String(env.GARMIN_UPLOADER_URL || '').trim().replace(/\/+$/, '');
    const apiKey = String(env.GARMIN_UPLOADER_API_KEY || '').trim();
    const ownerId = String(env.GARMIN_OWNER_USER_ID || '').trim();
    // Tylko HTTPS: klucz API nie może iść otwartym tekstem.
    if (!baseUrl.startsWith('https://') || !apiKey || !ownerId) return null;
    return { baseUrl, apiKey, ownerId };
}

// Do logów funkcji: tylko nazwy zmiennych, nigdy wartości.
function configProblems(env) {
    const problems = ['GARMIN_UPLOADER_URL', 'GARMIN_UPLOADER_API_KEY', 'GARMIN_OWNER_USER_ID']
        .filter((name) => !String(env[name] || '').trim())
        .map((name) => `brak ${name}`);
    const url = String(env.GARMIN_UPLOADER_URL || '').trim();
    if (url && !url.startsWith('https://')) problems.push('GARMIN_UPLOADER_URL nie zaczyna się od https://');
    return problems.join(', ');
}

// 'ready' | 'not_configured' | 'forbidden'. Nie odpytuje Railway.
function getAvailability(userId, env = process.env) {
    const config = getConfig(env);
    if (!config) {
        console.warn(`[garmin] Brak konfiguracji: ${configProblems(env)}`);
        return 'not_configured';
    }
    return userId === config.ownerId ? 'ready' : 'forbidden';
}

async function wakeService(baseUrl, { fetchImpl, sleep, now }) {
    const deadline = now() + WAKE_BUDGET_MS;
    while (now() < deadline) {
        try {
            const response = await fetchImpl(`${baseUrl}/health`, {
                redirect: 'error',
                signal: AbortSignal.timeout(Math.max(1, Math.min(HEALTH_TIMEOUT_MS, deadline - now())))
            });
            if (response.status === 200) return true;
        } catch (_) { /* uśpiony serwis: kolejna próba */ }
        if (now() + RETRY_DELAY_MS >= deadline) break;
        await sleep(RETRY_DELAY_MS);
    }
    return false;
}

function classifyResponse(status, body, { expectsDetails = false } = {}) {
    if (status === 200) {
        if (body?.status !== 'ok') return result('unknown', 'unknown');
        // Starsza wersja mikroserwisu pomija nazwę i opis bez błędu.
        return result('sent', expectsDetails && body.details !== 'ok' ? 'sent_without_details' : 'sent');
    }

    const detail = typeof body?.detail === 'string' ? body.detail : '';
    if (status === 401) return result('error', 'api_key');
    if (status === 422 && /^Garmin nie potwierdził/.test(detail)) return result('error', 'unconfirmed');
    if ([400, 404, 405, 413, 422].includes(status)) return result('error', 'rejected');
    if (status !== 500) return result('unknown', 'unknown');

    // Garmin zgłasza powtórkę jako błąd, a to znaczy, że aktywność już tam jest.
    if (/duplicate|API Error 409/i.test(detail)) return result('sent', 'duplicate');
    if (/^Błąd (konfiguracji serwera|sesji Garmin)/.test(detail)) return result('error', 'service_config');
    if (/^Błąd autoryzacji Garmin/.test(detail)) return result('error', 'garmin_auth');
    if (/API Error 412|consent/i.test(detail)) return result('error', 'consent');
    if (/^Garmin odrzucił plik/.test(detail) || /API Error 4(?!08)\d\d/.test(detail)) return result('error', 'rejected');
    return result('unknown', 'unknown');
}

/**
 * Jeden POST, bez automatycznych powtórzeń: po zerwanym połączeniu Garmin mógł już przyjąć plik.
 */
async function sendActivity({ config, file, fileName, details = {} }, { fetchImpl = fetch, sleep = delay, now = Date.now } = {}) {
    if (!await wakeService(config.baseUrl, { fetchImpl, sleep, now })) return result('error', 'unavailable');

    const form = new FormData();
    form.append('file', new Blob([file], { type: 'application/octet-stream' }), fileName);
    Object.entries(details).forEach(([key, value]) => value && form.append(key, value));

    let response;
    try {
        response = await fetchImpl(`${config.baseUrl}/upload`, {
            method: 'POST',
            headers: { 'X-API-Key': config.apiKey },
            body: form,
            redirect: 'error',
            signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
        });
    } catch (error) {
        console.error('[garmin] Upload interrupted:', error.name);
        return result('unknown', 'unknown');
    }

    const body = await response.json().catch(() => null);
    const outcome = classifyResponse(response.status, body, { expectsDetails: Boolean(details.name || details.description) });
    if (outcome.code !== 'sent') {
        console.warn('[garmin] Upload response:', response.status, String(body?.detail || '').slice(0, 300));
    }
    return outcome;
}

module.exports = { getConfig, getAvailability, classifyResponse, sendActivity };
