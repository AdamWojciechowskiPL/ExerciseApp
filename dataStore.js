import { callAPI } from './apiClient.js';
import { settingsStore } from './settingsStore.js';
import { historyStore } from './historyStore.js';
import { preferencesStore } from './preferencesStore.js';
import { garminStore } from './garminStore.js';

const dataStore = {
    ...settingsStore,
    ...historyStore,
    ...preferencesStore,
    ...garminStore,
    callAPI
};

export default dataStore;
