import { callAPI } from './apiClient.js';

export const garminStore = {
    async sendToGarmin(sessionId, { startedAt, confirmResend = false } = {}) {
        const start = new Date(startedAt);
        const response = await callAPI('garmin-upload', {
            method: 'POST',
            body: {
                sessionId: String(sessionId),
                confirmResend,
                utcOffsetMinutes: Number.isNaN(start.getTime()) ? 0 : -start.getTimezoneOffset()
            }
        });
        return response.garmin;
    }
};
