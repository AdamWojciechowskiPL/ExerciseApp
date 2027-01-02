const { Pool } = require('@neondatabase/serverless');
const { getUserIdFromEvent } = require('./_auth-helper.js');
const { buildUserContext, checkExerciseAvailability, findSafetyDataGaps } = require('./_clinical-rule-engine.js');
const { calculateTiming } = require('./_pacing-engine.js'); // IMPORT NOWEGO SILNIKA (Task B3)
const { analyzePainResponse, PAIN_HISTORY_SESSIONS } = require('./_pain-monitoring.js');

const normalizeEquipment = (rawEquipment) => {
  if (!rawEquipment) return [];

  let items = [];
  if (Array.isArray(rawEquipment)) {
    items = rawEquipment.map(item => String(item).trim());
  } else if (typeof rawEquipment === 'string') {
    items = rawEquipment.split(',').map(item => item.trim());
  } else {
    return [];
  }

  const IGNORE_LIST = ['brak', 'none', 'brak sprzętu', 'masa własna', 'bodyweight', ''];
  const normalizedSet = new Set();

  items.forEach(item => {
    if (IGNORE_LIST.includes(item.toLowerCase())) return;
    const formatted = item.charAt(0).toUpperCase() + item.slice(1);
    normalizedSet.add(formatted);
  });

  return Array.from(normalizedSet);
};

const normalizePainZones = (zones) => {
  if (Array.isArray(zones)) return zones;
  return [];
};

const normalizeArray = (arr) => {
  if (Array.isArray(arr)) return arr;
  return [];
};

exports.handler = async (event) => {
  if (!process.env.NETLIFY_DATABASE_URL) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Server config error' }) };
  }

  const pool = new Pool({ connectionString: process.env.NETLIFY_DATABASE_URL });
  const client = await pool.connect();

  try {
    let userId = null;
    try {
      if (event.headers.authorization) {
        userId = await getUserIdFromEvent(event);
      }
    } catch (e) {
      console.warn("Public access to app content (no personalization)");
    }

    // 1. Pobierz Ćwiczenia
    const exercisesResult = await client.query('SELECT * FROM exercises;');

    // 2. Pobierz Personalizację
    let overrides = {};
    let blockedIds = new Set();
    let clinicalContext = null;
    let userData = null; // NAPRAWA: Deklaracja zmiennej userData

    if (userId) {
      const [overridesResult, blacklistResult, settingsResult, recentSessionsResult] = await Promise.all([
        client.query('SELECT original_exercise_id, replacement_exercise_id FROM user_plan_overrides WHERE user_id = $1', [userId]),
        client.query('SELECT exercise_id, preferred_replacement_id FROM user_exercise_blacklist WHERE user_id = $1', [userId]),
        client.query('SELECT settings FROM user_settings WHERE user_id = $1', [userId]),
        client.query(`SELECT completed_at, session_data->'feedback' as feedback FROM training_sessions WHERE user_id = $1 ORDER BY completed_at DESC LIMIT ${PAIN_HISTORY_SESSIONS}`, [userId])
      ]);

      overridesResult.rows.forEach(row => {
        overrides[row.original_exercise_id] = row.replacement_exercise_id;
      });

      blacklistResult.rows.forEach(row => {
        if (row.preferred_replacement_id) {
          overrides[row.exercise_id] = row.preferred_replacement_id;
        } else {
          blockedIds.add(row.exercise_id);
        }
      });

      if (settingsResult.rows.length > 0 && settingsResult.rows[0].settings) {
        const settings = settingsResult.rows[0].settings;
        if (settings.wizardData) {
          userData = settings.wizardData; // NAPRAWA: Przypisanie danych użytkownika
          clinicalContext = buildUserContext(settings.wizardData, analyzePainResponse(recentSessionsResult.rows, { painAnswersAt: settings.pain_answers_at }));
          blacklistResult.rows.forEach(row => clinicalContext.blockedIds.add(row.exercise_id));
        }
      }
    }

    // 3. Transformacja Ćwiczeń z Walidacją i Normalizacją
    const exercises = exercisesResult.rows.reduce((acc, ex) => {
      const normalizedEquipment = normalizeEquipment(ex.equipment);
      const normalizedZones = normalizePainZones(ex.pain_relief_zones);

      const exForCheck = {
        ...ex,
        is_unilateral: !!ex.is_unilateral,
        pain_relief_zones: normalizedZones,
        equipment: normalizedEquipment,
        default_tempo: ex.default_tempo,
        primary_plane: ex.primary_plane || 'multi',
        position: ex.position || null,
        is_foot_loading: !!ex.is_foot_loading,
        impact_level: ex.impact_level || 'low',
        spine_load_level: ex.spine_load_level || 'low',
        knee_load_level: ex.knee_load_level || 'none'
      };

      let isAllowed = true;
      let rejectionReason = null;

      if (clinicalContext) {
        const check = checkExerciseAvailability(exForCheck, clinicalContext);
        isAllowed = check.allowed;
        rejectionReason = check.reason;
      }

      // US-09: Pass experience if available, otherwise default
      // userData jest teraz poprawnie zdefiniowane wyżej
      const experience = userData?.exercise_experience || 'intermediate';
      const timing = calculateTiming(exForCheck, experience);

      acc[ex.id] = {
        name: ex.name,
        description: ex.description,
        equipment: normalizedEquipment,
        youtube_url: ex.youtube_url,
        categoryId: ex.category_id,
        difficultyLevel: ex.difficulty_level,
        maxDuration: ex.max_recommended_duration,
        maxReps: ex.max_recommended_reps,
        nextProgressionId: ex.next_progression_id,
        painReliefZones: normalizedZones,

        hasAnimation: !!ex.animation_svg && ex.animation_svg.length > 10,
        updatedAt: ex.updated_at || null,

        defaultTempo: ex.default_tempo || null,
        tempoControl: ex.tempo_control || null,
        tempoMobility: ex.tempo_mobility || null,
        tempoCapacity: ex.tempo_capacity || null,
        tempoStrength: ex.tempo_strength || null,
        tempoMetabolic: ex.tempo_metabolic || null,
        tempoRehab: ex.tempo_rehab || null,

        isUnilateral: ex.is_unilateral || false,
        primaryPlane: ex.primary_plane || 'multi',
        position: ex.position || null,
        isFootLoading: !!ex.is_foot_loading,

        goalTags: normalizeArray(ex.goal_tags),
        metabolicIntensity: ex.metabolic_intensity || 1,
        impactLevel: ex.impact_level || 'low',
        spineLoadLevel: ex.spine_load_level || 'low',
        kneeLoadLevel: ex.knee_load_level || null,
        kneeFlexionMaxDeg: ex.knee_flexion_max_deg ?? null,
        shoulderLoadLevel: ex.shoulder_load_level || 'low',
        overheadRequired: ex.overhead_required === true,
        spineMotionProfile: ex.spine_motion_profile || 'neutral',
        safetyDataGaps: findSafetyDataGaps(ex),
        toleranceTags: normalizeArray(ex.tolerance_tags),
        conditioningStyle: ex.conditioning_style || 'none',
        recommendedInterval: ex.recommended_interval_sec || null,

        isAllowed: isAllowed,
        rejectionReason: rejectionReason,

        // DODANO:
        baseRestSeconds: timing.rest_sec,
        baseTransitionSeconds: timing.transition_sec
      };
      return acc;
    }, {});

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exercises }),
    };

  } catch (error) {
    console.error('Database query error:', error);
    return { statusCode: 500, body: JSON.stringify({ error: 'Failed to fetch content.' }) };
  } finally {
    if (client) client.release();
    await pool.end();
  }
};