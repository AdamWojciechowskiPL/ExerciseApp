// ExerciseApp/safetyGate.js
// Jedno miejsce, które decyduje, czy wolno pokazać plan i zacząć trening.
import './shared/clinical-core/triage.js';
import { state } from './state.js';
import { getUserPayload } from './auth.js';
import { callAPI } from './apiClient.js';

const { CODES, LEVEL_COPY, buildSafetyBlock, mergeSafetyBlocks } = globalThis.__ClinicalTriage;

const getStorageKey = () => `safety_block_${getUserPayload()?.sub || 'local'}`;

function readLocalBlock() {
    try { return JSON.parse(localStorage.getItem(getStorageKey())); } catch (_) { return null; }
}

function writeLocalBlock(block, synced) {
    try {
        if (block) localStorage.setItem(getStorageKey(), JSON.stringify({ ...block, synced }));
        else localStorage.removeItem(getStorageKey());
    } catch (error) { console.warn('[SafetyGate] Brak dostępu do pamięci przeglądarki:', error); }
}

const withoutSyncFlag = (block) => {
    if (!block) return null;
    const { level, flags, created_at } = block;
    return { level, flags, created_at };
};

export const getActiveSafetyBlock = () => state.settings.safety_block || withoutSyncFlag(readLocalBlock());

export function applyServerSafetyBlock(block) {
    state.settings.safety_block = block || null;
    writeLocalBlock(block, true);
}

async function pushSafetyBlock(block) {
    try {
        const result = await callAPI('save-settings', { method: 'PUT', body: { ...state.settings, raise_safety_block: block } });
        applyServerSafetyBlock(result?.safety_block || block);
    } catch (error) {
        console.error('[SafetyGate] Blokada zapisana na razie tylko na tym urządzeniu:', error.message);
    }
}

// Po starcie aplikacji: blokada zapisana bez sieci trafia na konto, w pozostałych przypadkach decyduje serwer.
export async function syncSafetyBlock() {
    const local = readLocalBlock();
    if (local && !local.synced) {
        const merged = mergeSafetyBlocks(state.settings.safety_block, local);
        state.settings.safety_block = merged;
        await pushSafetyBlock(merged);
        return;
    }
    writeLocalBlock(state.settings.safety_block, true);
}

export function raiseSafetyBlock(codes) {
    const merged = mergeSafetyBlocks(getActiveSafetyBlock(), buildSafetyBlock(codes));
    if (!merged) return Promise.resolve();
    state.settings.safety_block = merged;
    writeLocalBlock(merged, false);
    return pushSafetyBlock(merged);
}

export async function redirectIfBlocked() {
    if (!getActiveSafetyBlock()) return false;
    const { renderMainScreen } = await import('./ui/screens/dashboard.js');
    renderMainScreen(false);
    return true;
}

export function generateSafetyBlockHTML(block) {
    const copy = LEVEL_COPY[block.level] || LEVEL_COPY.planned;
    const reasons = (block.flags || []).filter((flag) => CODES[flag]).map((flag) => `<li>${CODES[flag].label}</li>`).join('');
    return `
        <section class="safety-block safety-block-${block.level}" role="alert">
            <h2>${copy.title}</h2>
            <p>${copy.body}</p>
            ${copy.callEmergency ? '<a class="safety-call-btn" href="tel:112">Zadzwoń pod 112</a>' : ''}
            <h3>Zaznaczone odpowiedzi</h3>
            <ul>${reasons}</ul>
            <p>Plan i protokoły są wstrzymane. Historia treningów zostaje.</p>
            <button type="button" id="safety-recheck-btn" class="nav-btn">Lekarz ocenił objawy. Chcę odpowiedzieć ponownie</button>
        </section>`;
}
