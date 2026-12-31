// Stan wysyłki treningu do Garmin po stronie przeglądarki. O duplikatach rozstrzyga serwer;
// tutaj tylko blokada wielokrotnych kliknięć i zgoda na ponowienie niejednoznacznej wysyłki.

const GARMIN_MESSAGES = {
    sent: 'Wysłano do Garmin Connect.',
    sent_without_details: 'Wysłano do Garmin Connect, ale bez opisu z ćwiczeniami.',
    duplicate: 'Ten trening jest już w Garmin Connect.',
    sending: 'Trwa wysyłanie do Garmin Connect…',
    unavailable: 'Serwis Garmin nie odpowiada. Trening nie został wysłany.',
    api_key: 'Serwis Garmin odrzucił klucz API. Sprawdź konfigurację Netlify.',
    rejected: 'Garmin odrzucił plik.',
    unconfirmed: 'Garmin nie potwierdził importu.',
    service_config: 'Błąd konfiguracji serwisu Garmin na Railway.',
    garmin_auth: 'Sesja Garmin wygasła. Wygeneruj nowy token i ustaw go na Railway.',
    consent: 'Wyraź w Garmin Connect zgodę na przesyłanie danych.',
    unknown: 'Nie wiadomo, czy Garmin przyjął trening. Sprawdź w Garmin Connect przed ponowną wysyłką.',
    request: 'Nie udało się rozpocząć wysyłki do Garmin.'
};

const ACTIONS = {
    sending: 'Sprawdź status',
    error: 'Ponów',
    unknown: 'Wyślij ponownie'
};

export function describeGarminState(garmin) {
    if (!garmin?.status) return { text: '', actionLabel: 'Wyślij do Garmin' };
    return {
        text: GARMIN_MESSAGES[garmin.code] || GARMIN_MESSAGES.unknown,
        actionLabel: ACTIONS[garmin.status] || null
    };
}

export function createGarminSync({ send, confirmResend, onState }) {
    const inFlight = new Set();

    const run = async (sessionId, garmin, { startedAt } = {}) => {
        const id = String(sessionId);
        if (inFlight.has(id) || garmin?.status === 'sent') return null;

        const isResend = garmin?.status === 'unknown';
        if (isResend && !confirmResend()) return null;

        inFlight.add(id);
        onState(id, { status: 'sending', code: 'sending' });
        let outcome;
        try {
            outcome = await send(id, { startedAt, confirmResend: isResend });
        } catch (error) {
            // 4xx: serwer odmówił przed wysyłką. Każdy inny błąd nie mówi, co zdążyło się stać.
            const isRefused = error.status >= 400 && error.status < 500;
            outcome = isRefused ? { status: 'error', code: 'request' } : { status: 'unknown', code: 'unknown' };
        } finally {
            inFlight.delete(id);
        }
        onState(id, outcome);
        return outcome;
    };

    return { run, isSending: (sessionId) => inFlight.has(String(sessionId)) };
}
