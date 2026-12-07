// @ts-check

/** @typedef {Record<string, unknown>} Row */

/** @param {unknown} value @returns {value is Row} */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {unknown} value @returns {value is string} */
const isText = (value) => typeof value === 'string' && value.length > 0;

/** @param {unknown} value @returns {Row[]} */
const rows = (value) => Array.isArray(value) ? value.filter(isRecord) : [];

/** @param {unknown} value @returns {string[]} */
const strings = (value) => Array.isArray(value) ? value.filter(isText) : [];

/** @param {Row} screenplay */
function readSceneSettings(screenplay) {
  /** @type {Map<string, { setting: unknown, routes: Map<string, Row> }>} */
  const scenes = new Map();
  for (const scene of rows(screenplay.scenes)) {
    const sceneId = scene.scene_ref;
    if (!isText(sceneId) || scenes.has(sceneId)) {
      continue;
    }
    /** @type {Map<string, Row>} */
    const routes = new Map();
    for (const route of rows(scene.route_settings)) {
      if (!isRecord(route.setting)) {
        continue;
      }
      for (const transitionId of strings(route.story_transition_refs)) {
        if (!routes.has(transitionId)) {
          routes.set(transitionId, route.setting);
        }
      }
    }
    scenes.set(sceneId, { setting: scene.setting, routes });
  }
  return scenes;
}

/**
 * An outgoing transition uses its route setting when present. Other visits use the scene setting.
 * @param {unknown[]} events
 * @param {Row | undefined} screenplay
 * @param {unknown[]} transitions
 * @param {(code: string, path: string, message: string) => void} issue
 */
export function checkEventLocations(events, screenplay, transitions, issue) {
  if (!screenplay) {
    return;
  }
  const scenes = readSceneSettings(screenplay);
  /** @type {Map<string, unknown>} */
  const departures = new Map();
  for (const transition of rows(transitions)) {
    if (isText(transition.id) && !departures.has(transition.id)) {
      departures.set(transition.id, transition.from);
    }
  }

  rows(events).forEach((event, eventIndex) => {
    const eventLocation = event.location_ref;
    const sceneId = event.occurs_in;
    if (!isText(eventLocation) || !isText(sceneId)) {
      return;
    }
    const scene = scenes.get(sceneId);
    if (!scene) {
      return;
    }
    const listedTransitions = strings(event.on_transitions);
    const visits = listedTransitions.length > 0 ? listedTransitions : [null];
    for (const transitionId of visits) {
      const routeSetting = transitionId !== null && departures.get(transitionId) === sceneId
        ? scene.routes.get(transitionId)
        : undefined;
      const setting = routeSetting ?? scene.setting;
      const settingLocation = isRecord(setting) ? setting.location_ref : undefined;
      if (!isText(settingLocation) || settingLocation === eventLocation) {
        continue;
      }
      const eventId = isText(event.id) ? event.id : '?';
      const where = transitionId === null
        ? `the setting of ${sceneId}`
        : `the ${routeSetting ? 'route setting' : 'scene setting'} of ${sceneId} for ${transitionId}`;
      issue(
        'storyworld_event_location_mismatch',
        `story_events[${eventIndex}].location_ref`,
        `event '${eventId}' happens at '${eventLocation}', but ${where} is '${settingLocation}'`,
      );
    }
  });
}
