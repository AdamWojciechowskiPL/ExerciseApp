import { callAPI } from './apiClient.js';
import { settingsStore } from './settingsStore.js';
import { historyStore } from './historyStore.js';
import { preferencesStore } from './preferencesStore.js';

const dataStore = {
    ...settingsStore,
    ...historyStore,
    ...preferencesStore,
    callAPI
};

export default dataStore;
