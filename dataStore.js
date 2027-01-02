import { callAPI } from './apiClient.js';
import { settingsStore } from './settingsStore.js';
import { historyStore } from './historyStore.js';
import { preferencesStore } from './preferencesStore.js';
import { garminStore } from './garminStore.js';
import { exerciseAdminStore } from './exerciseAdminStore.js';

const dataStore = {
    ...settingsStore,
    ...historyStore,
    ...preferencesStore,
    ...garminStore,
    ...exerciseAdminStore,
    callAPI
};

export default dataStore;
