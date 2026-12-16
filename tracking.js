(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AoraTracking = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const TRACKER_ORIGIN = 'https://convoy-tracker.apps.grok.bot';
  const STORAGE_KEY = 'aora_jmp_tracking_session';
  const UPDATE_INTERVAL_SEC = 900;
  const UPDATE_INTERVAL_MS = UPDATE_INTERVAL_SEC * 1000;

  function clean(value) {
    return String(value == null ? '' : value).trim();
  }

  function buildVehicleLabel(vehicle, rego) {
    const model = clean(vehicle);
    const plate = clean(rego);
    if (model && plate) return `${model}, ${plate}`;
    return model || plate;
  }

  function buildJourneyTitle(purpose, legs) {
    const list = Array.isArray(legs) ? legs : [];
    const first = list.length ? clean(list[0].placeStart) : '';
    const last = list.length ? clean(list[list.length - 1].placeEnd) : '';
    const route = first && last && first !== last ? `${first} to ${last}` : (first || last);
    const reason = clean(purpose);
    if (reason && route) return `${reason}: ${route}`;
    return reason || route || 'Journey';
  }

  function buildStartPayload({ driverName, vehicle, rego, purpose, legs, viewerIds, shareLink }) {
    return {
      driverName: clean(driverName),
      vehicle: buildVehicleLabel(vehicle, rego),
      title: buildJourneyTitle(purpose, legs),
      updateIntervalSec: UPDATE_INTERVAL_SEC,
      viewerIds: (viewerIds || []).map((id) => String(id)),
      shareLink: Boolean(shareLink)
    };
  }

  function buildPositionPayload(position) {
    const body = {
      lat: position.lat,
      lng: position.lng,
      recordedAt: position.recordedAt || new Date().toISOString()
    };
    if (Number.isFinite(position.accuracy)) body.accuracy = position.accuracy;
    if (Number.isFinite(position.speed)) body.speed = position.speed;
    if (Number.isFinite(position.battery)) body.battery = position.battery;
    return body;
  }

  function positionFromGeolocation(position, batteryPercent) {
    const coords = (position && position.coords) || {};
    const recordedAt = position && position.timestamp
      ? new Date(position.timestamp).toISOString()
      : new Date().toISOString();
    return buildPositionPayload({
      lat: coords.latitude,
      lng: coords.longitude,
      accuracy: coords.accuracy,
      speed: coords.speed,
      battery: batteryPercent,
      recordedAt
    });
  }

  function buildViewerPatch({ viewerIds, shareLink, rotateShare }) {
    return {
      viewerIds: (viewerIds || []).map((id) => String(id)),
      shareLink: Boolean(shareLink),
      rotateShare: Boolean(rotateShare)
    };
  }

  function shareUrl(shareToken) {
    if (!shareToken) return '';
    return `${TRACKER_ORIGIN}/journey/${shareToken}`;
  }

  function traccarDetails(deviceToken) {
    return {
      serverUrl: `${TRACKER_ORIGIN}/osmand/${deviceToken}`,
      deviceId: deviceToken || '',
      frequencySec: UPDATE_INTERVAL_SEC,
      frequencyLabel: '900 seconds (15 minutes)'
    };
  }

  function normaliseStaff(payload) {
    const list = payload && Array.isArray(payload.staff) ? payload.staff : [];
    return list
      .filter((person) => person && person.id && person.name)
      .map((person) => ({ id: String(person.id), name: String(person.name) }));
  }

  function sessionFromStart(response, { viewerIds, viewerNames, shareLink }) {
    const shareToken = response && response.shareToken ? String(response.shareToken) : null;
    const interval = Number(response && response.updateIntervalSec);
    return {
      sessionId: String(response.sessionId),
      driverToken: String(response.driverToken),
      deviceToken: String(response.deviceToken),
      shareToken,
      shareActive: Boolean(shareToken),
      shareLink: Boolean(shareLink),
      updateIntervalSec: Number.isFinite(interval) && interval > 0 ? interval : UPDATE_INTERVAL_SEC,
      viewerIds: (viewerIds || []).map((id) => String(id)),
      viewerNames: viewerNames || [],
      pingCount: 0,
      lastPingAt: null,
      lastPosition: null,
      startedAt: new Date().toISOString()
    };
  }

  function applyViewerUpdate(session, response, { viewerIds, viewerNames, shareLink, rotateShare }) {
    const next = {
      ...session,
      viewerIds: (viewerIds || []).map((id) => String(id)),
      viewerNames: viewerNames || [],
      shareLink: Boolean(shareLink)
    };
    const hasToken = response && Object.prototype.hasOwnProperty.call(response, 'shareToken');
    if (hasToken) {
      next.shareToken = response.shareToken ? String(response.shareToken) : null;
    } else if (rotateShare || shareLink === false) {
      next.shareToken = null;
    }
    if (response && Object.prototype.hasOwnProperty.call(response, 'shareActive')) {
      next.shareActive = Boolean(response.shareActive);
      if (!next.shareActive) next.shareToken = null;
    } else {
      next.shareActive = Boolean(next.shareToken);
    }
    return next;
  }

  function recordPing(session, position) {
    return {
      ...session,
      pingCount: (Number(session.pingCount) || 0) + 1,
      lastPingAt: position.recordedAt,
      lastPosition: {
        lat: position.lat,
        lng: position.lng,
        accuracy: Number.isFinite(position.accuracy) ? position.accuracy : null
      }
    };
  }

  function intervalMs(session) {
    const seconds = Number(session && session.updateIntervalSec);
    if (!Number.isFinite(seconds) || seconds <= 0) return UPDATE_INTERVAL_MS;
    return Math.round(seconds * 1000);
  }

  function trackingSummaryForPdf(session) {
    if (!session || !session.sessionId) return null;
    const minutes = Math.round((Number(session.updateIntervalSec) || UPDATE_INTERVAL_SEC) / 60);
    const names = Array.isArray(session.viewerNames) ? session.viewerNames.filter(Boolean) : [];
    return {
      status: `Enabled. ${minutes}-minute track log.`,
      viewers: names.length ? names.join(', ') : 'No AORA staff selected',
      shareUrl: session.shareActive && session.shareToken ? shareUrl(session.shareToken) : ''
    };
  }

  function saveSession(storage, session) {
    storage.setItem(STORAGE_KEY, JSON.stringify(session));
  }

  function loadSession(storage) {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      if (!data || !data.sessionId || !data.driverToken || !data.deviceToken) return null;
      return data;
    } catch (err) {
      return null;
    }
  }

  function clearSession(storage) {
    storage.removeItem(STORAGE_KEY);
  }

  function offlineError() {
    const error = new Error('The tracking service could not be reached. The rest of the journey plan still works.');
    error.code = 'offline';
    return error;
  }

  function httpError(status, body) {
    const message = body && body.error
      ? String(body.error)
      : `The tracking service returned HTTP ${status}.`;
    const error = new Error(message);
    error.code = 'http';
    error.status = status;
    return error;
  }

  async function request(fetchImpl, { method, path, token, body }) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    let response;
    try {
      response = await fetchImpl(`${TRACKER_ORIGIN}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch (err) {
      throw offlineError();
    }
    const text = await response.text();
    let payload = {};
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch (err) {
        payload = {};
      }
    }
    if (!response.ok) throw httpError(response.status, payload);
    return payload;
  }

  function fetchStaff(fetchImpl) {
    return request(fetchImpl, { method: 'GET', path: '/api/journeys/staff' }).then(normaliseStaff);
  }

  function startJourney(fetchImpl, payload) {
    return request(fetchImpl, { method: 'POST', path: '/api/journeys', body: payload });
  }

  function sendPosition(fetchImpl, session, position) {
    return request(fetchImpl, {
      method: 'POST',
      path: `/api/journeys/${session.sessionId}/positions`,
      token: session.driverToken,
      body: position
    });
  }

  function updateJourney(fetchImpl, session, patch) {
    return request(fetchImpl, {
      method: 'PATCH',
      path: `/api/journeys/${session.sessionId}`,
      token: session.driverToken,
      body: patch
    });
  }

  function endJourney(fetchImpl, session) {
    return request(fetchImpl, {
      method: 'POST',
      path: `/api/journeys/${session.sessionId}/end`,
      token: session.driverToken,
      body: { revokeShare: true }
    });
  }

  function gpsErrorMessage(error) {
    if (!error) return 'Location could not be read.';
    if (error.code === 1) {
      return 'Location permission was denied. Allow location for this page, or use the Traccar Client details below.';
    }
    if (error.code === 2) return 'Location is unavailable. Try again when you have a GPS signal.';
    if (error.code === 3) return 'The location request timed out. Use Send position now to try again.';
    return error.message || 'Location could not be read.';
  }

  return {
    TRACKER_ORIGIN,
    STORAGE_KEY,
    UPDATE_INTERVAL_SEC,
    UPDATE_INTERVAL_MS,
    buildVehicleLabel,
    buildJourneyTitle,
    buildStartPayload,
    buildPositionPayload,
    positionFromGeolocation,
    buildViewerPatch,
    shareUrl,
    traccarDetails,
    normaliseStaff,
    sessionFromStart,
    applyViewerUpdate,
    recordPing,
    intervalMs,
    trackingSummaryForPdf,
    saveSession,
    loadSession,
    clearSession,
    fetchStaff,
    startJourney,
    sendPosition,
    updateJourney,
    endJourney,
    gpsErrorMessage
  };
});
