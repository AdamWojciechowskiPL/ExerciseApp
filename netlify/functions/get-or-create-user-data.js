// netlify/functions/get-or-create-user-data.js
const { pool, getUserIdFromEvent } = require('./_auth-helper.js');
const { applyEntropy } = require('./_stats-helper.js');
const { loadAllLimits } = require('./_dose-limits.js');
const { getAvailability } = require('./_garmin-client.js');
const { isOwner } = require('./_owner.js');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Method Not Allowed' };

  try {
    const userId = await getUserIdFromEvent(event);
    const client = await pool.connect();

    try {
      // 1. GWARANCJA ISTNIENIA UŻYTKOWNIKA
      await client.query('BEGIN');
      await client.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [userId]);

      const settingsCheck = await client.query('SELECT 1 FROM user_settings WHERE user_id = $1', [userId]);
      if (settingsCheck.rowCount === 0) {
        const defaultSettings = {
            appStartDate: new Date().toISOString().split('T')[0],
            planMode: 'dynamic'
        };
        await client.query('INSERT INTO user_settings (user_id, settings) VALUES ($1, $2)', [userId, JSON.stringify(defaultSettings)]);
      }
      await client.query('COMMIT');

      // 2. APLIKACJA ENTROPII (SMART REHAB)
      // "Studzenie" emocji przed pobraniem danych
      await applyEntropy(client, userId);

      // 3. RÓWNOLEGŁE POBIERANIE DANYCH
      const [
        settingsResult,
        recentSessionsResult,
        paceResult,
        preferencesResult,
        blacklistResult,
        overridesResult,
        exerciseLimits
      ] = await Promise.all([
        client.query('SELECT settings FROM user_settings WHERE user_id = $1', [userId]),
        client.query(`
            SELECT session_id, plan_id, started_at, completed_at, session_data
            FROM training_sessions
            WHERE user_id = $1
            ORDER BY completed_at DESC
            LIMIT 3
        `, [userId]),
        client.query('SELECT exercise_id, avg_seconds_per_rep FROM user_exercise_stats WHERE user_id = $1', [userId]),
        client.query('SELECT exercise_id, affinity_score, difficulty_rating FROM user_exercise_preferences WHERE user_id = $1', [userId]),
        client.query('SELECT exercise_id, preferred_replacement_id FROM user_exercise_blacklist WHERE user_id = $1', [userId]),
        client.query('SELECT original_exercise_id, replacement_exercise_id FROM user_plan_overrides WHERE user_id = $1', [userId]),
        loadAllLimits(client, userId)
      ]);

      const userSettings = settingsResult.rows.length > 0 ? settingsResult.rows[0].settings : {};

      const exercisePace = {};
      paceResult.rows.forEach(row => {
          exercisePace[row.exercise_id] = parseFloat(row.avg_seconds_per_rep);
      });

      const recentSessions = recentSessionsResult.rows.map(row => ({
          ...row.session_data,
          sessionId: row.session_id,
          planId: row.plan_id,
          startedAt: row.started_at,
          completedAt: row.completed_at
      }));

      // Zaokrąglanie wyników Affinity do liczb całkowitych (po kalkulacjach zmiennoprzecinkowych)
      const preferencesMap = {};
      preferencesResult.rows.forEach(row => {
          preferencesMap[row.exercise_id] = {
              score: Math.round(row.affinity_score || 0),
              difficulty: row.difficulty_rating
          };
      });

      const blacklist = blacklistResult.rows.map(row => row.exercise_id);

      const overrides = {};
      overridesResult.rows.forEach(row => {
          overrides[row.original_exercise_id] = row.replacement_exercise_id;
      });

      const dataToReturn = {
        settings: userSettings,
        exercisePace: exercisePace,
        recentSessions: recentSessions,
        userPreferences: preferencesMap,
        blacklist: blacklist,
        overrides: overrides,
        exerciseLimits,
        garmin: { status: getAvailability(userId) },
        isOwner: isOwner(userId)
      };

      return {
        statusCode: 200,
        headers: { 'Cache-Control': 'private, max-age=5' },
        body: JSON.stringify(dataToReturn)
      };

    } catch (dbError) {
      console.error("DB Error in Bootstrap:", dbError);
      throw dbError;
    } finally {
      client.release();
    }
  } catch (error) {
    return { statusCode: 500, body: `Server error: ${error.message}` };
  }
};