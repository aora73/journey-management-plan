const test = require('node:test');
const assert = require('node:assert/strict');
const tracking = require('./tracking.js');

function memoryStorage(initial) {
  const data = { ...(initial || {}) };
  return {
    getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key, value) { data[key] = String(value); },
    removeItem(key) { delete data[key]; },
    dump: data
  };
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return JSON.stringify(body); }
  };
}

test('start payload is filled from the journey form', () => {
  const payload = tracking.buildStartPayload({
    driverName: ' Alex Driver ',
    vehicle: 'Toyota LandCruiser',
    rego: 'TST123',
    purpose: 'Field travel',
    legs: [
      { placeStart: 'Alice Springs', placeEnd: 'Tennant Creek' },
      { placeStart: 'Tennant Creek', placeEnd: 'Mount Isa' }
    ],
    viewerIds: ['staff-1', 'staff-2'],
    shareLink: true
  });

  assert.deepEqual(payload, {
    driverName: 'Alex Driver',
    vehicle: 'Toyota LandCruiser, TST123',
    title: 'Field travel: Alice Springs to Mount Isa',
    updateIntervalSec: 900,
    viewerIds: ['staff-1', 'staff-2'],
    shareLink: true
  });
  assert.equal(payload.driverToken, undefined);
  assert.equal(payload.deviceToken, undefined);
});

test('title and vehicle fall back cleanly', () => {
  assert.equal(tracking.buildJourneyTitle('', []), 'Journey');
  assert.equal(tracking.buildJourneyTitle('Recovery', []), 'Recovery');
  assert.equal(tracking.buildVehicleLabel('', 'ABC123'), 'ABC123');
  assert.equal(
    tracking.buildJourneyTitle('', [{ placeStart: 'Dubbo', placeEnd: 'Dubbo' }]),
    'Dubbo'
  );
});

test('position payload keeps speed in metres per second and omits missing fields', () => {
  const full = tracking.positionFromGeolocation({
    coords: { latitude: -27.45, longitude: 152.95, accuracy: 8, speed: 12 },
    timestamp: Date.UTC(2026, 11, 16, 9, 0, 0)
  }, 80);
  assert.deepEqual(full, {
    lat: -27.45,
    lng: 152.95,
    accuracy: 8,
    speed: 12,
    battery: 80,
    recordedAt: '2026-12-16T09:00:00.000Z'
  });

  const sparse = tracking.buildPositionPayload({
    lat: -27.45,
    lng: 152.95,
    accuracy: null,
    speed: null,
    battery: undefined,
    recordedAt: '2026-12-16T09:15:00.000Z'
  });
  assert.deepEqual(Object.keys(sparse).sort(), ['lat', 'lng', 'recordedAt']);
});

test('staff list keeps names and ids only', async () => {
  const fetchImpl = async () => jsonResponse(200, {
    staff: [
      { id: 'staff-1', name: 'Jordan Monitor', email: 'jordan@example.com' },
      { id: '', name: 'Missing id' },
      { id: 'staff-2', name: 'Casey Backup' }
    ]
  });
  const staff = await tracking.fetchStaff(fetchImpl);
  assert.deepEqual(staff, [
    { id: 'staff-1', name: 'Jordan Monitor' },
    { id: 'staff-2', name: 'Casey Backup' }
  ]);
  assert.equal(staff[0].email, undefined);
});

test('an unreachable tracker does not throw a raw network error', async () => {
  const fetchImpl = async () => { throw new Error('Failed to fetch'); };
  await assert.rejects(() => tracking.fetchStaff(fetchImpl), (error) => {
    assert.equal(error.code, 'offline');
    assert.match(error.message, /rest of the journey plan still works/);
    return true;
  });
});

test('session persistence round-trips and clears', () => {
  const storage = memoryStorage();
  const session = tracking.sessionFromStart({
    sessionId: 'session-1',
    driverToken: 'driver-secret',
    deviceToken: 'device-secret',
    shareToken: 'share-secret',
    updateIntervalSec: 900
  }, {
    viewerIds: ['staff-1'],
    viewerNames: ['Jordan Monitor'],
    shareLink: true
  });
  tracking.saveSession(storage, session);
  const loaded = tracking.loadSession(storage);
  assert.equal(loaded.sessionId, 'session-1');
  assert.equal(loaded.driverToken, 'driver-secret');
  assert.equal(loaded.deviceToken, 'device-secret');
  assert.deepEqual(loaded.viewerIds, ['staff-1']);
  assert.equal(tracking.shareUrl(loaded.shareToken), 'https://convoy-tracker.apps.grok.bot/journey/share-secret');
  assert.equal(tracking.intervalMs(loaded), 900000);

  tracking.clearSession(storage);
  assert.equal(tracking.loadSession(storage), null);
});

test('corrupt stored sessions are ignored', () => {
  const storage = memoryStorage({ [tracking.STORAGE_KEY]: '{not json' });
  assert.equal(tracking.loadSession(storage), null);
  const empty = memoryStorage({ [tracking.STORAGE_KEY]: JSON.stringify({ sessionId: 'only-id' }) });
  assert.equal(tracking.loadSession(empty), null);
});

test('viewer updates, rotation, and disabling the share link', () => {
  const session = tracking.sessionFromStart({
    sessionId: 'session-1',
    driverToken: 'driver-secret',
    deviceToken: 'device-secret',
    shareToken: 'share-secret',
    updateIntervalSec: 900
  }, { viewerIds: ['staff-1'], viewerNames: ['Jordan Monitor'], shareLink: true });

  const patch = tracking.buildViewerPatch({
    viewerIds: ['staff-1', 'staff-2'],
    shareLink: true,
    rotateShare: false
  });
  assert.deepEqual(patch, {
    viewerIds: ['staff-1', 'staff-2'],
    shareLink: true,
    rotateShare: false
  });

  const updated = tracking.applyViewerUpdate(session, {
    ok: true,
    shareToken: 'share-secret',
    shareActive: true
  }, {
    viewerIds: ['staff-1', 'staff-2'],
    viewerNames: ['Jordan Monitor', 'Casey Backup'],
    shareLink: true
  });
  assert.deepEqual(updated.viewerNames, ['Jordan Monitor', 'Casey Backup']);

  const rotated = tracking.applyViewerUpdate(updated, {
    ok: true,
    shareToken: 'share-secret-2',
    shareActive: true
  }, {
    viewerIds: updated.viewerIds,
    viewerNames: updated.viewerNames,
    shareLink: true,
    rotateShare: true
  });
  assert.equal(rotated.shareToken, 'share-secret-2');
  assert.notEqual(rotated.shareToken, 'share-secret');

  const disabled = tracking.applyViewerUpdate(rotated, {
    ok: true,
    shareToken: null,
    shareActive: false
  }, {
    viewerIds: rotated.viewerIds,
    viewerNames: rotated.viewerNames,
    shareLink: false
  });
  assert.equal(disabled.shareToken, null);
  assert.equal(disabled.shareActive, false);
  assert.equal(tracking.shareUrl(disabled.shareToken), '');
});

test('a rotated link with no returned token drops the old link', () => {
  const session = {
    sessionId: 'session-1',
    shareToken: 'old-secret',
    shareActive: true,
    viewerIds: [],
    viewerNames: []
  };
  const next = tracking.applyViewerUpdate(session, { ok: true }, {
    viewerIds: [],
    viewerNames: [],
    shareLink: true,
    rotateShare: true
  });
  assert.equal(next.shareToken, null);
  assert.equal(next.shareActive, false);
});

test('pings accumulate on the stored session', () => {
  let session = tracking.sessionFromStart({
    sessionId: 'session-1',
    driverToken: 'driver-secret',
    deviceToken: 'device-secret',
    shareToken: null,
    updateIntervalSec: 900
  }, { viewerIds: [], viewerNames: [], shareLink: false });
  session = tracking.recordPing(session, {
    lat: -27.45,
    lng: 152.95,
    accuracy: 8,
    recordedAt: '2026-12-16T09:00:00.000Z'
  });
  session = tracking.recordPing(session, {
    lat: -27.46,
    lng: 152.96,
    recordedAt: '2026-12-16T09:15:00.000Z'
  });
  assert.equal(session.pingCount, 2);
  assert.equal(session.lastPingAt, '2026-12-16T09:15:00.000Z');
  assert.equal(session.lastPosition.lat, -27.46);
});

test('PDF summary includes staff names and the private link only while tracking', () => {
  assert.equal(tracking.trackingSummaryForPdf(null), null);
  const summary = tracking.trackingSummaryForPdf({
    sessionId: 'session-1',
    updateIntervalSec: 900,
    viewerNames: ['Jordan Monitor', 'Casey Backup'],
    shareActive: true,
    shareToken: 'share-secret'
  });
  assert.equal(summary.status, 'Enabled. 15-minute track log.');
  assert.equal(summary.viewers, 'Jordan Monitor, Casey Backup');
  assert.equal(summary.shareUrl, 'https://convoy-tracker.apps.grok.bot/journey/share-secret');

  const withoutLink = tracking.trackingSummaryForPdf({
    sessionId: 'session-1',
    updateIntervalSec: 900,
    viewerNames: [],
    shareActive: false,
    shareToken: null
  });
  assert.equal(withoutLink.viewers, 'No AORA staff selected');
  assert.equal(withoutLink.shareUrl, '');
});

test('position and end calls send the driver token', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (String(url).endsWith('/end')) return jsonResponse(200, { ok: true, ended: true, shareActive: false });
    return jsonResponse(200, { ok: true });
  };
  const session = {
    sessionId: 'session-1',
    driverToken: 'driver-secret',
    deviceToken: 'device-secret'
  };
  await tracking.sendPosition(fetchImpl, session, { lat: 1, lng: 2, recordedAt: '2026-12-16T09:00:00.000Z' });
  await tracking.endJourney(fetchImpl, session);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer driver-secret');
  assert.equal(calls[0].options.method, 'POST');
  assert.match(calls[0].url, /\/api\/journeys\/session-1\/positions$/);
  assert.deepEqual(JSON.parse(calls[1].options.body), { revokeShare: true });
  assert.match(calls[1].url, /\/end$/);
});

test('Traccar Client details use the device token and a 15 minute frequency', () => {
  const details = tracking.traccarDetails('device-secret');
  assert.equal(details.serverUrl, 'https://convoy-tracker.apps.grok.bot/osmand/device-secret');
  assert.equal(details.deviceId, 'device-secret');
  assert.equal(details.frequencySec, 900);
  assert.equal(details.frequencyLabel, '900 seconds (15 minutes)');
});
