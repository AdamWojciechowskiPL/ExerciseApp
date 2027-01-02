// netlify/functions/_owner.js
'use strict';

/** Identyfikator Auth0 właściciela aplikacji: tylko on wysyła treningi do Garmina i zmienia bazę ćwiczeń. */
const getOwnerId = (env = process.env) => String(env.GARMIN_OWNER_USER_ID || '').trim();

/** Brak zmiennej oznacza, że właścicielem nie jest nikt. */
function isOwner(userId, env = process.env) {
    const ownerId = getOwnerId(env);
    return ownerId !== '' && userId === ownerId;
}

module.exports = { getOwnerId, isOwner };
