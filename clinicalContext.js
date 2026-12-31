// ExerciseApp/clinicalContext.js
import { state } from './state.js';
import { buildClinicalContext } from './clinicalEngine.js';

// Zmiana planu po bólu nie doszła do skutku; ponawiamy ją przy starcie.
export const PENDING_PLAN_REFRESH_KEY = 'plan_refresh_pending';

const PAIN_PAUSE_DAYS = 7; // ta sama wartość w generate-plan/session-structure.js
const DAY_MS = 24 * 60 * 60 * 1000;
const toDayNumber = (date) => Math.floor(new Date(date).getTime() / DAY_MS);

// Ćwiczenia oznaczone „Bolało” w ostatnim tygodniu: nie wracają w protokołach, wymianie ani wznowionej sesji. Decyduje ostatni trening z danym ćwiczeniem.
export function getPainPausedIds() {
    const latest = new Map();
    Object.values(state.userProgress || {}).flat().forEach((session) => {
        if (toDayNumber(Date.now()) - toDayNumber(session.completedAt) >= PAIN_PAUSE_DAYS) return;
        const time = new Date(session.completedAt).getTime();
        (session.sessionLog || []).forEach((log) => {
            const id = log.exerciseId || log.id;
            if (!id || log.isRest || (log.status === 'skipped' && !log.painful)) return;
            const known = latest.get(id);
            if (known && known.time > time) return;
            latest.set(id, { time, painful: log.painful === true || (known?.time === time && known.painful) });
        });
    });
    return new Set([...latest].filter(([, entry]) => entry.painful).map(([id]) => id));
}

// Ten sam stan bólu, na którym serwer oparł bieżący plan.
export function getUserClinicalContext() {
    const ctx = buildClinicalContext(state.settings.wizardData || {}, state.settings.dynamicPlanData?.meta);
    ctx.blockedIds = new Set([...(state.blacklist || []), ...getPainPausedIds()]);
    return ctx;
}

// Odświeżamy plan tylko wtedy, gdy zmiana stanu bólu go zaostrza albo luzuje.
export function shouldRefreshPlanForPain(painStatus) {
    const planStatus = state.settings.dynamicPlanData?.meta?.painStatus;
    const isRestricted = (status) => status === 'amber' || status === 'red';
    return painStatus !== planStatus && (isRestricted(painStatus) || isRestricted(planStatus));
}
