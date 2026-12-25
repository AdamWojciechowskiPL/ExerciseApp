// ExerciseApp/clinicalContext.js
import { state } from './state.js';
import { buildClinicalContext } from './clinicalEngine.js';

// Ten sam stan bólu, na którym serwer oparł bieżący plan.
export function getUserClinicalContext() {
    const ctx = buildClinicalContext(state.settings.wizardData || {}, state.settings.dynamicPlanData?.meta);
    ctx.blockedIds = new Set(state.blacklist || []);
    return ctx;
}

// Odświeżamy plan tylko wtedy, gdy zmiana stanu bólu go zaostrza albo luzuje.
export function shouldRefreshPlanForPain(painStatus) {
    const planStatus = state.settings.dynamicPlanData?.meta?.painStatus;
    const isRestricted = (status) => status === 'amber' || status === 'red';
    return painStatus !== planStatus && (isRestricted(painStatus) || isRestricted(planStatus));
}
