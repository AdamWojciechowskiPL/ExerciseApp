// netlify/functions/_fit-activity.js
// Minimalny plik FIT zakończonego treningu siłowego: nazwa, początek, czas trwania, typ aktywności i serie.
// Bez GPS, tętna i kalorii. Test sprawdza wynik oficjalnym dekoderem Garmin.
'use strict';

const FIT_EPOCH_OFFSET_S = 631065600; // 1989-12-31T00:00:00Z
const PROTOCOL_VERSION = 0x10;
const PROFILE_VERSION = 2132;
const MANUFACTURER_DEVELOPMENT = 255;
const SPORT_TRAINING = 10;
const SUB_SPORT_STRENGTH = 20;
const SET_TYPE_ACTIVE = 1;
const DEFAULT_SET_SECONDS = 30;

const TYPES = {
    enum: { id: 0x00, size: 1, write: (buf, v) => buf.writeUInt8(v) },
    uint8: { id: 0x02, size: 1, write: (buf, v) => buf.writeUInt8(v) },
    uint16: { id: 0x84, size: 2, write: (buf, v) => buf.writeUInt16LE(v) },
    uint32: { id: 0x86, size: 4, write: (buf, v) => buf.writeUInt32LE(v) },
    uint32z: { id: 0x8c, size: 4, write: (buf, v) => buf.writeUInt32LE(v) }
};

const CRC_TABLE = [
    0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
    0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400
];

function crc16(buffer) {
    let crc = 0;
    for (const byte of buffer) {
        for (const nibble of [byte & 0xf, byte >> 4]) {
            const tmp = CRC_TABLE[crc & 0xf];
            crc = ((crc >> 4) & 0x0fff) ^ tmp ^ CRC_TABLE[nibble];
        }
    }
    return crc;
}

const stringField = (number, text) => {
    const value = Buffer.from(`${text}\0`, 'utf8');
    return { number, size: value.length, typeId: 0x07, value };
};

const field = (number, type, value) => {
    const buffer = Buffer.alloc(TYPES[type].size);
    TYPES[type].write(buffer, value);
    return { number, size: buffer.length, typeId: TYPES[type].id, value: buffer };
};

// Każda wiadomość dostaje własną definicję (typ lokalny 0). Kilkadziesiąt bajtów więcej, za to bez stanu.
function message(globalNumber, fields) {
    const header = Buffer.from([0x40, 0, 0, 0, 0, fields.length]);
    header.writeUInt16LE(globalNumber, 3);
    return Buffer.concat([
        header,
        ...fields.map((f) => Buffer.from([f.number, f.size, f.typeId])),
        Buffer.from([0x00]),
        ...fields.map((f) => f.value)
    ]);
}

const toFitTime = (date) => Math.floor(date.getTime() / 1000) - FIT_EPOCH_OFFSET_S;

// Początek i koniec każdej serii. Garmin Connect odrzuca trening, w którym serie nie mają
// własnych godzin (sprawdzone ręcznym importem). Gdy aplikacja zapisała wszystkie, zostają;
// gdy choć jednej brakuje, serie są rozkładane po kolei na czas treningu (szacunek).
function setTimes(sets, activityStart, activityEnd) {
    const lengths = sets.map((set) => Math.round(set.durationSeconds || DEFAULT_SET_SECONDS));
    const ends = sets.map((set) => (set.endedAt ? toFitTime(set.endedAt) : null));
    const isRecorded = ends.every((end) => end !== null && end >= activityStart && end <= activityEnd);
    if (isRecorded) {
        return ends.map((end, i) => ({ begin: Math.max(activityStart, end - lengths[i]), end }));
    }

    const span = activityEnd - activityStart;
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const scale = Math.min(1, span / total);
    const gap = Math.max(0, span - total) / sets.length;
    let cursor = activityStart;
    return lengths.map((length) => {
        const begin = cursor + gap;
        cursor = begin + length * scale;
        return { begin: Math.round(begin), end: Math.round(cursor) };
    });
}

// Wiadomość „set”.
function setMessage(set, index, { begin, end }) {
    return message(225, [
        field(254, 'uint32', end),
        field(5, 'uint8', SET_TYPE_ACTIVE),
        field(7, 'uint16', set.category),
        ...(set.exercise !== null ? [field(8, 'uint16', set.exercise)] : []),
        field(10, 'uint16', index),
        field(0, 'uint32', Math.round((set.durationSeconds || end - begin) * 1000)),
        ...(set.repetitions !== null ? [field(3, 'uint16', set.repetitions)] : []),
        field(6, 'uint32', begin)
    ]);
}

/**
 * @param {{ name: string, startedAt: Date, elapsedSeconds: number, timerSeconds: number, utcOffsetMinutes?: number,
 *   sets?: { category: number, exercise: number|null, repetitions: number|null, durationSeconds: number|null, endedAt: Date|null }[] }} activity
 * @returns {Buffer}
 */
function buildFitActivity({ name, startedAt, elapsedSeconds, timerSeconds, utcOffsetMinutes = 0, sets = [] }) {
    const start = toFitTime(startedAt);
    const end = start + Math.round(elapsedSeconds);
    const elapsedMs = Math.round(elapsedSeconds * 1000);
    const timerMs = Math.round(timerSeconds * 1000);

    const times = setTimes(sets, start, end);
    const timestamp = (value) => field(253, 'uint32', value);
    const timerEvent = (at, eventType) => message(21, [timestamp(at), field(0, 'enum', 0), field(1, 'enum', eventType)]);
    const summary = (eventId) => [
        field(254, 'uint16', 0), timestamp(end), field(0, 'enum', eventId), field(1, 'enum', 1),
        field(2, 'uint32', start), field(7, 'uint32', elapsedMs), field(8, 'uint32', timerMs)
    ];

    const body = Buffer.concat([
        // file_id: aktywność
        message(0, [
            field(0, 'enum', 4), field(1, 'uint16', MANUFACTURER_DEVELOPMENT), field(2, 'uint16', 0),
            field(3, 'uint32z', start), field(4, 'uint32', start)
        ]),
        // sport z nazwą treningu
        message(12, [field(0, 'enum', SPORT_TRAINING), field(1, 'enum', SUB_SPORT_STRENGTH), stringField(3, name)]),
        timerEvent(start, 0),
        // record zawiera wyłącznie czas: część importerów odrzuca plik bez tych wiadomości
        message(20, [timestamp(start)]),
        ...sets.map((set, index) => setMessage(set, index, times[index])),
        message(20, [timestamp(end)]),
        timerEvent(end, 4),
        // lap
        message(19, [...summary(9), field(25, 'enum', SPORT_TRAINING), field(39, 'enum', SUB_SPORT_STRENGTH)]),
        // session
        message(18, [
            ...summary(8), field(5, 'enum', SPORT_TRAINING), field(6, 'enum', SUB_SPORT_STRENGTH),
            field(25, 'uint16', 0), field(26, 'uint16', 1)
        ]),
        // activity
        message(34, [
            timestamp(end), field(0, 'uint32', timerMs), field(1, 'uint16', 1), field(2, 'enum', 0),
            field(3, 'enum', 26), field(4, 'enum', 1), field(5, 'uint32', end + utcOffsetMinutes * 60)
        ])
    ]);

    const header = Buffer.alloc(14);
    header.writeUInt8(14, 0);
    header.writeUInt8(PROTOCOL_VERSION, 1);
    header.writeUInt16LE(PROFILE_VERSION, 2);
    header.writeUInt32LE(body.length, 4);
    header.write('.FIT', 8, 'ascii');
    header.writeUInt16LE(crc16(header.subarray(0, 12)), 12);

    const content = Buffer.concat([header, body]);
    const fileCrc = Buffer.alloc(2);
    fileCrc.writeUInt16LE(crc16(content));
    return Buffer.concat([content, fileCrc]);
}

module.exports = { buildFitActivity };
