// netlify/functions/save-settings.js
const { pool, getUserIdFromEvent } = require('./_auth-helper.js');
const { mergeSafetyBlocks } = require('../../shared/clinical-core/triage.js');

// Pola, które użytkownik zmienia w Ustawieniach. Reszta (ankieta, blokada, faza, daty) należy do serwera.
const PREFERENCE_FIELDS = ['appStartDate', 'ttsEnabled', 'prepAnimation', 'secondsPerRep', 'restTimeFactor', 'painZones', 'equipment', 'schedule', 'garminEnabled'];

const pickPreferences = (incoming) => Object.fromEntries(
  PREFERENCE_FIELDS.filter((field) => incoming[field] !== undefined).map((field) => [field, incoming[field]])
);

// Przeglądarka przysyła całą swoją kopię ustawień, także nieaktualną, dlatego punktem wyjścia jest stan z bazy.
// Nową blokadę zgłasza w osobnym polu raise_safety_block. Zdejmuje ją wyłącznie generate-plan.
function mergeServerOwnedState(stored, incoming) {
  const merged = {
    ...stored,
    ...pickPreferences(incoming),
    safety_block: mergeSafetyBlocks(stored?.safety_block, incoming.raise_safety_block)
  };
  // Ręczna zmiana dnia dotyczy tylko bieżącego planu.
  if (stored?.dynamicPlanData?.id && incoming.dynamicPlanData?.id === stored.dynamicPlanData.id) {
    merged.dynamicPlanData = incoming.dynamicPlanData;
  }
  const schedule = incoming.wizardData?.schedule_pattern;
  if (stored?.wizardData && Array.isArray(schedule)) {
    merged.wizardData = { ...stored.wizardData, schedule_pattern: schedule };
  }
  return merged;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'PUT') return { statusCode: 405, body: 'Method Not Allowed' };

  try {
    const userId = await getUserIdFromEvent(event);
    const newSettings = JSON.parse(event.body);
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        const current = await client.query('SELECT settings FROM user_settings WHERE user_id = $1 FOR UPDATE', [userId]);
        const settings = mergeServerOwnedState(current.rows[0]?.settings, newSettings);
        const query = `
            INSERT INTO user_settings (user_id, settings, updated_at) 
            VALUES ($1, $2, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id) 
            DO UPDATE SET settings = EXCLUDED.settings, updated_at = CURRENT_TIMESTAMP`;
        await client.query(query, [userId, JSON.stringify(settings)]);
        await client.query('COMMIT');
        return { statusCode: 200, body: JSON.stringify({ message: "Settings updated", safety_block: settings.safety_block }) };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
  } catch (error) {
    console.error('Error saving settings:', error.message);
    return { statusCode: 401, body: `Unauthorized or bad request: ${error.message}` };
  }
};

module.exports.mergeServerOwnedState = mergeServerOwnedState;
