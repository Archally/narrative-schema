// @ts-check
// Shared browser-safe location geography, scenic element ownership/use, physical connections,
// and route-place agreement checks.
// Intentionally contains ZERO node:* imports so Node validators, Core, and browser bundles
// share one implementation.

/** @typedef {Record<string, unknown>} Row */

/** Typed relation types whose cross-references `checkLocationSemantics` validates directly. */
export const LOCATION_SEMANTICS_REFERENCE_RELATIONS = Object.freeze(new Set([
  'location_part_of',
  'location_owns_scenic_element',
  'scenic_element_owned_by_location',
  'physical_connection_from_location',
  'physical_connection_to_location',
  'physical_connection',
  'scene_uses_scenic_element',
  'event_uses_scenic_element',
]));

/** @param {unknown} value @returns {value is Row} */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {unknown} value @returns {value is string} */
const isText = (value) => typeof value === 'string' && value.length > 0;

/** @param {unknown} value @returns {value is string} */
const isNonBlank = (value) => typeof value === 'string' && /\S/.test(value);

/** @param {unknown} value @returns {Row[]} */
const rows = (value) => Array.isArray(value) ? value.filter(isRecord) : [];

/** @param {unknown} value @returns {unknown[]} */
const rawRows = (value) => Array.isArray(value) ? value : [];

/** @param {unknown} value @returns {string[]} */
const strings = (value) => Array.isArray(value) ? value.filter(isText) : [];

/**
 * @param {string} pointerLabel
 * @param {string} yamlPath
 * @returns {string}
 */
function formatLocation(pointerLabel, yamlPath) {
  const normalized = yamlPath.replace(/(\[\d+\])\./g, '.$1.');
  return `${pointerLabel}.${normalized}`;
}

/** @param {Row} screenplay */
function readSceneSettings(screenplay) {
  /** @type {Map<string, { setting: unknown, routes: Map<string, Row>, routeOrder: Array<{ transitionId: string, setting: Row }> }>} */
  const scenes = new Map();
  for (const scene of rows(screenplay.scenes)) {
    const sceneId = scene.scene_ref;
    if (!isText(sceneId) || scenes.has(sceneId)) {
      continue;
    }
    /** @type {Map<string, Row>} */
    const routes = new Map();
    /** @type {Array<{ transitionId: string, setting: Row }>} */
    const routeOrder = [];
    for (const route of rows(scene.route_settings)) {
      if (!isRecord(route.setting)) {
        continue;
      }
      for (const transitionId of strings(route.story_transition_refs)) {
        if (!routes.has(transitionId)) {
          routes.set(transitionId, route.setting);
          routeOrder.push({ transitionId, setting: route.setting });
        }
      }
    }
    scenes.set(sceneId, { setting: scene.setting, routes, routeOrder });
  }
  return scenes;
}

/**
 * Build a fast reusable lookup of scene locations, screenplay settings, and transition departures.
 *
 * @param {Row | undefined} scenesDoc
 * @param {Row | undefined} screenplayDoc
 * @param {readonly unknown[]} [explicitTransitions]
 */
function buildPlaceLookup(scenesDoc, screenplayDoc, explicitTransitions) {
  const screenplayScenes = screenplayDoc ? readSceneSettings(screenplayDoc) : new Map();
  /** @type {Map<string, string>} */
  const sceneLocations = new Map();
  for (const scene of rows(scenesDoc?.scenes)) {
    if (isText(scene.id) && isText(scene.location_ref) && !sceneLocations.has(scene.id)) {
      sceneLocations.set(scene.id, scene.location_ref);
    }
  }
  const graph = isRecord(scenesDoc?.graph) ? scenesDoc.graph : undefined;
  const rawTransitions = Array.isArray(explicitTransitions)
    ? explicitTransitions
    : (Array.isArray(graph?.transitions) ? graph.transitions : []);
  /** @type {Map<string, string>} */
  const departures = new Map();
  for (const transition of rows(rawTransitions)) {
    if (isText(transition.id) && isText(transition.from) && !departures.has(transition.id)) {
      departures.set(transition.id, transition.from);
    }
  }
  return { screenplayScenes, sceneLocations, departures };
}

/**
 * Collect inline heading block locations per scene from base screenplay scenes and variant replacements.
 * @param {Row | undefined} screenplay
 * @param {Row | undefined} variantsDoc
 * @returns {Map<string, string[]>}
 */
function readHeadingBlockLocations(screenplay, variantsDoc) {
  /** @type {Map<string, Set<string>>} */
  const byScene = new Map();
  /** @param {string} sceneId @param {unknown} rawBlocks */
  const collect = (sceneId, rawBlocks) => {
    for (const block of rows(rawBlocks)) {
      if (block.kind !== 'heading' || !isRecord(block.setting)) {
        continue;
      }
      const locationRef = block.setting.location_ref;
      if (!isText(locationRef)) {
        continue;
      }
      let set = byScene.get(sceneId);
      if (!set) {
        set = new Set();
        byScene.set(sceneId, set);
      }
      set.add(locationRef);
    }
  };
  for (const scene of rows(screenplay?.scenes)) {
    const sceneId = scene.scene_ref;
    if (!isText(sceneId)) {
      continue;
    }
    collect(sceneId, scene.blocks);
    for (const segment of rows(scene.segments)) {
      collect(sceneId, segment.blocks);
    }
  }
  for (const variant of rows(variantsDoc?.variants)) {
    const selection = isRecord(variant.scene_selection) ? variant.scene_selection : undefined;
    for (const edit of rows(selection?.block_edits)) {
      if (edit.operation !== 'replace' || !isText(edit.scene_ref)) {
        continue;
      }
      collect(edit.scene_ref, edit.blocks);
    }
  }
  return new Map([...byScene].map(([sceneId, set]) => [sceneId, [...set]]));
}

/**
 * An outgoing transition uses its route setting when present. Other visits use the scene setting.
 * In a scene with heading blocks, the static check accepts the opening, any base or variant
 * replacement heading, the route setting, and places inside these.
 * @param {unknown[]} events
 * @param {Row | undefined} screenplay
 * @param {unknown[]} transitions
 * @param {(code: string, path: string, message: string) => void} issue
 * @param {Row} [scenesDoc]
 * @param {ReturnType<typeof indexLocationGeography>} [geography]
 * @param {Row} [variantsDoc]
 */
export function checkEventLocations(events, screenplay, transitions, issue, scenesDoc, geography, variantsDoc) {
  const { screenplayScenes: scenes, sceneLocations, departures } = buildPlaceLookup(scenesDoc, screenplay, transitions);
  const headingLocations = readHeadingBlockLocations(screenplay, variantsDoc);
  /**
   * @param {string} containerLocation
   * @param {string} eventLocation
   */
  const containsOrEquals = (containerLocation, eventLocation) => (
    geography
      ? geography.locationContainsOrEquals(containerLocation, eventLocation)
      : containerLocation === eventLocation
  );

  events.forEach((event, eventIndex) => {
    if (!isRecord(event)) {
      return;
    }
    const eventLocation = event.location_ref;
    const sceneId = event.occurs_in;
    if (!isText(eventLocation) || !isText(sceneId)) {
      return;
    }
    const scene = scenes.get(sceneId);
    const listedTransitions = strings(event.on_transitions);
    const sceneHeadingLocations = headingLocations.get(sceneId);
    if (sceneHeadingLocations && sceneHeadingLocations.length > 0) {
      const openingLocation = isRecord(scene?.setting) && isText(scene.setting.location_ref)
        ? [scene.setting.location_ref]
        : [];
      const routeLocations = listedTransitions.length > 0
        ? listedTransitions.flatMap((transitionId) => {
          const routeSetting = departures.get(transitionId) === sceneId ? scene?.routes.get(transitionId) : undefined;
          return isRecord(routeSetting) && isText(routeSetting.location_ref) ? [routeSetting.location_ref] : [];
        })
        : (scene?.routeOrder ?? []).flatMap(({ setting }) => (isText(setting.location_ref) ? [setting.location_ref] : []));
      const candidates = [...new Set([...openingLocation, ...sceneHeadingLocations, ...routeLocations])];
      if (!candidates.some((candidate) => containsOrEquals(candidate, eventLocation))) {
        const eventId = isText(event.id) ? event.id : '?';
        issue(
          'storyworld_event_location_mismatch',
          `story_events[${eventIndex}].location_ref`,
          `event '${eventId}' happens at '${eventLocation}', which is outside the headings of ${sceneId} (${candidates.join(', ')})`,
        );
      }
      return;
    }
    const visits = listedTransitions.length > 0 ? listedTransitions : [null];
    let hasScreenplayLocation = false;
    for (const transitionId of visits) {
      const routeSetting = transitionId !== null && departures.get(transitionId) === sceneId
        ? scene?.routes.get(transitionId)
        : undefined;
      const setting = routeSetting ?? scene?.setting;
      const settingLocation = isRecord(setting) ? setting.location_ref : undefined;
      if (!isText(settingLocation)) {
        continue;
      }
      hasScreenplayLocation = true;
      if (containsOrEquals(settingLocation, eventLocation)) {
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
    const sceneLocation = sceneLocations.get(sceneId);
    if (!hasScreenplayLocation && sceneLocation !== undefined && !containsOrEquals(sceneLocation, eventLocation)) {
      const eventId = isText(event.id) ? event.id : '?';
      issue(
        'storyworld_event_location_mismatch',
        `story_events[${eventIndex}].location_ref`,
        `event '${eventId}' happens at '${eventLocation}', but the location of ${sceneId} is '${sceneLocation}'`,
      );
    }
  });
}

/**
 * Index storyworld locations, spatial containment (`part_of_location_ref` -> parents, direct
 * children, cycle-safe ancestors), nested fixed scenic elements (`SCE###`) with owning location
 * and exact YAML source paths, and authored directed `physical_connections`.
 * Works independently of any telling, variant, or scene visits.
 *
 * @param {Row | undefined} storyworldDoc
 * @param {{ storyworldFile?: string }} [options]
 */
export function indexLocationGeography(storyworldDoc, options = {}) {
  const file = isText(options.storyworldFile) ? options.storyworldFile : 'knowledge/storyworld.yaml';

  /** @type {Map<string, number>} */
  const locationCounts = new Map();
  /** @type {Array<{ id: string, index: number, path: string, record: Row }>} */
  const rawLocations = [];

  rawRows(storyworldDoc?.locations).forEach((rawLocation, locationIndex) => {
    if (!isRecord(rawLocation)) {
      return;
    }
    const id = isText(rawLocation.id) ? rawLocation.id : undefined;
    if (!id) {
      return;
    }
    locationCounts.set(id, (locationCounts.get(id) ?? 0) + 1);
    rawLocations.push({ id, index: locationIndex, path: `locations[${locationIndex}]`, record: rawLocation });
  });

  /** @type {Map<string, {
   *   id: string,
   *   name: string,
   *   index: number,
   *   file: string,
   *   path: string,
   *   ambiguous: boolean,
   *   parentLocationId: string | null,
   *   childLocationIds: string[],
   *   ancestorLocationIds: string[],
   *   scenicElementIds: string[],
   *   record: Row,
   * }>} */
  const locationsById = new Map();
  /** @type {Map<string, string | null>} */
  const parentByLocation = new Map();
  /** @type {Map<string, string[]>} */
  const childrenByLocation = new Map();
  /** @type {Map<string, string[]>} */
  const ancestorsByLocation = new Map();

  for (const loc of rawLocations) {
    if (locationsById.has(loc.id)) {
      continue;
    }
    const ambiguous = (locationCounts.get(loc.id) ?? 0) > 1;
    locationsById.set(loc.id, {
      id: loc.id,
      name: isText(loc.record.name) ? loc.record.name : loc.id,
      index: loc.index,
      file,
      path: loc.path,
      ambiguous,
      parentLocationId: null,
      childLocationIds: [],
      ancestorLocationIds: [],
      scenicElementIds: [],
      record: loc.record,
    });
    if (!ambiguous) {
      parentByLocation.set(loc.id, null);
      childrenByLocation.set(loc.id, []);
    }
  }

  for (const loc of rawLocations) {
    if ((locationCounts.get(loc.id) ?? 0) !== 1) {
      continue;
    }
    const rawParent = loc.record.part_of_location_ref;
    if (!isText(rawParent) || rawParent === loc.id) {
      continue;
    }
    if ((locationCounts.get(rawParent) ?? 0) !== 1) {
      continue;
    }
    parentByLocation.set(loc.id, rawParent);
    const parentChildren = childrenByLocation.get(rawParent);
    if (parentChildren) {
      parentChildren.push(loc.id);
    }
  }

  for (const [locId] of parentByLocation) {
    /** @type {string[]} */
    const ancestors = [];
    const seen = new Set([locId]);
    let cursor = parentByLocation.get(locId) ?? null;
    while (cursor !== null && !seen.has(cursor)) {
      ancestors.push(cursor);
      seen.add(cursor);
      cursor = parentByLocation.get(cursor) ?? null;
    }
    ancestorsByLocation.set(locId, ancestors);
    const indexed = locationsById.get(locId);
    if (indexed) {
      indexed.parentLocationId = parentByLocation.get(locId) ?? null;
      indexed.childLocationIds = [...(childrenByLocation.get(locId) ?? [])];
      indexed.ancestorLocationIds = [...ancestors];
    }
  }

  /** @type {Map<string, number>} */
  const scenicElementCounts = new Map();
  /** @type {Array<{
   *   id: string,
   *   name: string,
   *   summary: string | undefined,
   *   picture_asset: string | undefined,
   *   ownerLocationId: string,
   *   ambiguousOwner: boolean,
   *   duplicate: boolean,
   *   locationIndex: number,
   *   elementIndex: number,
   *   file: string,
   *   path: string,
   *   ownerPath: string,
   *   record: Row,
   * }>} */
  const scenicElementOccurrences = [];

  for (const loc of rawLocations) {
    rawRows(loc.record.scenic_elements).forEach((rawElement, elementIndex) => {
      if (!isRecord(rawElement)) {
        return;
      }
      const elementId = isText(rawElement.id) ? rawElement.id : undefined;
      if (!elementId) {
        return;
      }
      scenicElementCounts.set(elementId, (scenicElementCounts.get(elementId) ?? 0) + 1);
      scenicElementOccurrences.push({
        id: elementId,
        name: isText(rawElement.name) ? rawElement.name : elementId,
        summary: isText(rawElement.summary) ? rawElement.summary : undefined,
        picture_asset: isText(rawElement.picture_asset) ? rawElement.picture_asset : undefined,
        ownerLocationId: loc.id,
        ambiguousOwner: (locationCounts.get(loc.id) ?? 0) > 1,
        duplicate: false,
        locationIndex: loc.index,
        elementIndex,
        file,
        path: `${loc.path}.scenic_elements[${elementIndex}]`,
        ownerPath: loc.path,
        record: rawElement,
      });
    });
  }

  /** @type {Map<string, (typeof scenicElementOccurrences)[number]>} */
  const scenicElementsById = new Map();
  /** @type {Map<string, (typeof scenicElementOccurrences)[number][]>} */
  const scenicElementsByLocation = new Map();
  for (const locId of locationsById.keys()) {
    scenicElementsByLocation.set(locId, []);
  }

  for (const occ of scenicElementOccurrences) {
    occ.duplicate = (scenicElementCounts.get(occ.id) ?? 0) > 1;
    if (!scenicElementsById.has(occ.id)) {
      scenicElementsById.set(occ.id, occ);
    }
    const owned = scenicElementsByLocation.get(occ.ownerLocationId);
    if (owned) {
      owned.push(occ);
    }
    const loc = locationsById.get(occ.ownerLocationId);
    if (loc && !loc.ambiguous && !occ.duplicate && !loc.scenicElementIds.includes(occ.id)) {
      loc.scenicElementIds.push(occ.id);
    }
  }

  /** @type {Array<{
   *   index: number,
   *   name: string,
   *   trimmedName: string,
   *   from_location_ref: string | null,
   *   to_location_ref: string | null,
   *   file: string,
   *   path: string,
   * }>} */
  const physicalConnections = [];
  rawRows(storyworldDoc?.physical_connections).forEach((rawConn, index) => {
    if (!isRecord(rawConn)) {
      return;
    }
    const rawName = typeof rawConn.name === 'string' ? rawConn.name : '';
    physicalConnections.push({
      index,
      name: rawName,
      trimmedName: rawName.trim(),
      from_location_ref: isText(rawConn.from_location_ref) ? rawConn.from_location_ref : null,
      to_location_ref: isText(rawConn.to_location_ref) ? rawConn.to_location_ref : null,
      file,
      path: `physical_connections[${index}]`,
    });
  });

  /**
   * True when `ancestorOrSameLocId` equals `targetLocId` or explicitly contains `targetLocId`
   * through the `part_of_location_ref` ancestor chain.
   *
   * @param {string} ancestorOrSameLocId
   * @param {string} targetLocId
   * @returns {boolean}
   */
  function locationContainsOrEquals(ancestorOrSameLocId, targetLocId) {
    if (ancestorOrSameLocId === targetLocId) {
      return true;
    }
    const targetAncestors = ancestorsByLocation.get(targetLocId);
    if (!targetAncestors?.includes(ancestorOrSameLocId)) {
      return false;
    }
    // Reject cyclic containment where both locations reach each other.
    if (ancestorsByLocation.get(ancestorOrSameLocId)?.includes(targetLocId)) {
      return false;
    }
    return true;
  }

  return {
    file,
    locationCounts,
    locationsById,
    parentByLocation,
    childrenByLocation,
    ancestorsByLocation,
    scenicElementCounts,
    scenicElementOccurrences,
    scenicElementsById,
    scenicElementsByLocation,
    physicalConnections,
    locationContainsOrEquals,
  };
}

/**
 * Resolve every known effective place phase of a scene: its base phase (screenplay base setting
 * overriding scene `location_ref`) plus every outgoing transition's closing `route_settings`
 * override.
 *
 * @param {string} sceneId
 * @param {ReturnType<typeof buildPlaceLookup>} lookup
 */
function resolveSceneEffectivePlacePhasesFromLookup(sceneId, lookup) {
  const screenplayEntry = lookup.screenplayScenes.get(sceneId);
  const screenplayBaseLoc = isRecord(screenplayEntry?.setting) && isText(screenplayEntry.setting.location_ref)
    ? screenplayEntry.setting.location_ref
    : null;
  const sceneLoc = lookup.sceneLocations.get(sceneId) ?? null;

  /** @type {{ phase: 'base', source: 'screenplay_setting' | 'scene_location', location_ref: string, transition_ref: null } | null} */
  const base = screenplayBaseLoc !== null
    ? { phase: 'base', source: 'screenplay_setting', location_ref: screenplayBaseLoc, transition_ref: null }
    : (sceneLoc !== null
      ? { phase: 'base', source: 'scene_location', location_ref: sceneLoc, transition_ref: null }
      : null);

  /** @type {Array<{ phase: 'route_setting', source: 'route_setting', location_ref: string, transition_ref: string }>} */
  const routeOverrides = [];
  if (screenplayEntry) {
    for (const { transitionId, setting } of screenplayEntry.routeOrder) {
      if (lookup.departures.get(transitionId) !== sceneId) {
        continue;
      }
      if (isText(setting.location_ref)) {
        routeOverrides.push({
          phase: 'route_setting',
          source: 'route_setting',
          location_ref: setting.location_ref,
          transition_ref: transitionId,
        });
      }
    }
  }

  return {
    base,
    routeOverrides,
    knownPhases: [...(base ? [base] : []), ...routeOverrides],
    hasUnknownBase: base === null,
  };
}

/**
 * Resolve every known effective place phase of a scene (`SC###`) from scenes and screenplay
 * documents: screenplay base override > scene `location_ref`, plus outgoing transition
 * `route_settings` overrides.
 *
 * @param {string} sceneId
 * @param {Row | undefined} scenesDoc
 * @param {Row | undefined} screenplayDoc
 * @param {readonly unknown[]} [transitions]
 */
export function resolveSceneEffectivePlacePhases(sceneId, scenesDoc, screenplayDoc, transitions) {
  const lookup = buildPlaceLookup(scenesDoc, screenplayDoc, transitions);
  return resolveSceneEffectivePlacePhasesFromLookup(sceneId, lookup);
}

/**
 * Resolve the effective place(s) of one story event (`EVT###`):
 * 1. Explicit `event.location_ref` (covers both told and untold events with an explicit place).
 * 2. Otherwise, for a told event (`occurs_in`), the hosting scene's effective place per listed
 *    transition (outgoing `route_settings` override when present, else scene base place) or the
 *    scene's base place when `on_transitions` is absent.
 * 3. Otherwise (untold event without `location_ref`, or told scene without a known place),
 *    returns `hasUnresolvedPlace: true` without fabricating a setting.
 *
 * @param {Row} event
 * @param {ReturnType<typeof buildPlaceLookup>} lookup
 */
function resolveEventEffectivePlacesFromLookup(event, lookup) {
  /** @type {Array<{ source: 'event_location' | 'route_setting' | 'screenplay_setting' | 'scene_location', location_ref: string, transition_ref: string | null }>} */
  const places = [];
  /** @type {Array<string | null>} */
  const unresolvedTransitions = [];

  if (isText(event.location_ref)) {
    places.push({
      source: 'event_location',
      location_ref: event.location_ref,
      transition_ref: null,
    });
    return { places, unresolvedTransitions, hasUnresolvedPlace: false };
  }

  const sceneId = event.occurs_in;
  if (!isText(sceneId)) {
    unresolvedTransitions.push(null);
    return { places, unresolvedTransitions, hasUnresolvedPlace: true };
  }

  const screenplayEntry = lookup.screenplayScenes.get(sceneId);
  const screenplayBaseLoc = isRecord(screenplayEntry?.setting) && isText(screenplayEntry.setting.location_ref)
    ? screenplayEntry.setting.location_ref
    : null;
  const sceneLoc = lookup.sceneLocations.get(sceneId) ?? null;
  const baseLoc = screenplayBaseLoc ?? sceneLoc;
  const baseSource = screenplayBaseLoc !== null ? 'screenplay_setting' : 'scene_location';

  const listedTransitions = strings(event.on_transitions);
  if (listedTransitions.length === 0) {
    if (baseLoc !== null) {
      places.push({ source: baseSource, location_ref: baseLoc, transition_ref: null });
    } else {
      unresolvedTransitions.push(null);
    }
    return { places, unresolvedTransitions, hasUnresolvedPlace: unresolvedTransitions.length > 0 };
  }

  for (const transitionId of listedTransitions) {
    const routeSetting = lookup.departures.get(transitionId) === sceneId
      ? screenplayEntry?.routes.get(transitionId)
      : undefined;
    const routeLoc = isRecord(routeSetting) && isText(routeSetting.location_ref)
      ? routeSetting.location_ref
      : null;
    if (routeLoc !== null) {
      places.push({ source: 'route_setting', location_ref: routeLoc, transition_ref: transitionId });
    } else if (baseLoc !== null) {
      places.push({ source: baseSource, location_ref: baseLoc, transition_ref: transitionId });
    } else {
      unresolvedTransitions.push(transitionId);
    }
  }

  return { places, unresolvedTransitions, hasUnresolvedPlace: unresolvedTransitions.length > 0 };
}

/**
 * Public wrapper resolving the effective place(s) of a story event (`EVT###`).
 *
 * @param {Row} event
 * @param {Row | undefined} scenesDoc
 * @param {Row | undefined} screenplayDoc
 * @param {readonly unknown[]} [transitions]
 */
export function resolveEventEffectivePlaces(event, scenesDoc, screenplayDoc, transitions) {
  const lookup = buildPlaceLookup(scenesDoc, screenplayDoc, transitions);
  return resolveEventEffectivePlacesFromLookup(event, lookup);
}

/**
 * @param {any} context
 */
function buildEntityIndex(context) {
  /** @type {Map<string, Set<string>>} */
  const kindsById = new Map();
  /** @type {Map<string, number>} */
  const countByKindAndId = new Map();

  /** @param {string} id @param {string} entityType */
  const record = (id, entityType) => {
    let kinds = kindsById.get(id);
    if (!kinds) {
      kinds = new Set();
      kindsById.set(id, kinds);
    }
    kinds.add(entityType);
    const key = `${entityType}\u0000${id}`;
    countByKindAndId.set(key, (countByKindAndId.get(key) ?? 0) + 1);
  };

  if (Array.isArray(context?.occurrences?.entityOccurrences)) {
    for (const occ of context.occurrences.entityOccurrences) {
      if (isRecord(occ) && isText(occ.id) && isText(occ.entityType)) {
        record(occ.id, occ.entityType);
      }
    }
    return { kindsById, countByKindAndId };
  }

  const storyworld = isRecord(context?.storyworldDoc) ? context.storyworldDoc : undefined;
  if (storyworld) {
    for (const [field, kind] of [
      ['characters', 'character'],
      ['character_relations', 'character_relation'],
      ['story_objects', 'story_object'],
      ['story_events', 'story_event'],
      ['story_facts', 'story_fact'],
    ]) {
      for (const item of rows(storyworld[field])) {
        if (isText(item.id)) {
          record(item.id, kind);
        }
      }
    }
    for (const loc of rows(storyworld.locations)) {
      if (isText(loc.id)) {
        record(loc.id, 'location');
        for (const element of rows(loc.scenic_elements)) {
          if (isText(element.id)) {
            record(element.id, 'scenic_element');
          }
        }
      }
    }
  }

  const scenesDoc = isRecord(context?.scenesDoc) ? context.scenesDoc : undefined;
  if (scenesDoc) {
    for (const scene of rows(scenesDoc.scenes)) {
      if (isText(scene.id)) {
        record(scene.id, 'scene');
      }
    }
    const graph = isRecord(scenesDoc.graph) ? scenesDoc.graph : undefined;
    for (const tr of rows(graph?.transitions)) {
      if (isText(tr.id)) {
        record(tr.id, 'transition');
      }
    }
  }

  return { kindsById, countByKindAndId };
}

/**
 * Run all Narrative 1.8.7 location, containment, physical connection, and scenic element
 * semantic checks over loaded Narrative plane documents.
 *
 * @param {{
 *   occurrences?: { entityOccurrences?: readonly { id: string, entityType: string }[] },
 *   storyworldDoc?: Row,
 *   storyworldFile?: string,
 *   storyworldPointerLabel?: string,
 *   scenesDoc?: Row,
 *   scenesFile?: string,
 *   scenesPointerLabel?: string,
 *   screenplayDoc?: Row,
 *   screenplayFile?: string,
 *   screenplayPointerLabel?: string,
 *   includeDuplicateLocations?: boolean,
 *   shouldWithholdMissingReference?: (targetId: string) => boolean,
 *   authoredAddress?: (label: string, file: string, path: string) => string,
 * }} context
 * @returns {any[]}
 */
export function checkLocationSemantics(context) {
  /** @type {any[]} */
  const findings = [];
  if (!isRecord(context)) {
    return findings;
  }

  const storyworldDoc = isRecord(context.storyworldDoc) ? context.storyworldDoc : undefined;
  const storyworldFile = isText(context.storyworldFile) ? context.storyworldFile : 'knowledge/storyworld.yaml';
  const storyworldLabel = isText(context.storyworldPointerLabel) ? context.storyworldPointerLabel : 'knowledge.storyworld';

  const scenesDoc = isRecord(context.scenesDoc) ? context.scenesDoc : undefined;
  const scenesFile = isText(context.scenesFile) ? context.scenesFile : 'orchestration/scenes.yaml';
  const scenesLabel = isText(context.scenesPointerLabel) ? context.scenesPointerLabel : 'orchestration.scenes';

  const screenplayDoc = isRecord(context.screenplayDoc) ? context.screenplayDoc : undefined;
  const includeDuplicateLocations = context.includeDuplicateLocations !== false;
  const shouldWithholdMissingReference = typeof context.shouldWithholdMissingReference === 'function'
    ? context.shouldWithholdMissingReference
    : undefined;

  const { kindsById, countByKindAndId } = buildEntityIndex(context);
  const geography = indexLocationGeography(storyworldDoc, { storyworldFile });
  const placeLookup = buildPlaceLookup(scenesDoc, screenplayDoc);

  /**
   * @param {unknown} rawTarget
   * @param {string} expectedKind
   * @param {string} file
   * @param {string} yamlPath
   * @param {string} pointerLabel
   * @returns {string | null}
   */
  const checkTypedRef = (rawTarget, expectedKind, file, yamlPath, pointerLabel) => {
    if (!isText(rawTarget)) {
      return null;
    }
    const count = countByKindAndId.get(`${expectedKind}\u0000${rawTarget}`) ?? 0;
    if (count === 1) {
      return rawTarget;
    }
    const loc = formatLocation(pointerLabel, context.authoredAddress?.(pointerLabel, file, yamlPath) ?? yamlPath);
    if (count > 1) {
      findings.push({
        layer: 'reference',
        code: 'ambiguous_reference',
        severity: 'error',
        file,
        path: yamlPath,
        pointerLabel,
        section: 'cross',
        message: `Ambiguous reference '${rawTarget}' (${expectedKind}) at ${loc}`,
      });
      return null;
    }
    const actualKinds = kindsById.get(rawTarget);
    if (actualKinds && actualKinds.size > 0) {
      const found = [...actualKinds].sort((left, right) => left.localeCompare(right)).join(', ');
      findings.push({
        layer: 'reference',
        code: 'invalid_reference_kind',
        severity: 'error',
        file,
        path: yamlPath,
        pointerLabel,
        section: 'cross',
        message: `Invalid reference '${rawTarget}' at ${loc}: expected ${expectedKind}, found ${found}`,
      });
      return null;
    }
    if (shouldWithholdMissingReference && shouldWithholdMissingReference(rawTarget)) {
      return null;
    }
    findings.push({
      layer: 'reference',
      code: 'missing_reference',
      severity: 'error',
      file,
      path: yamlPath,
      pointerLabel,
      section: 'cross',
      message: `Missing reference '${rawTarget}' (${expectedKind}) at ${loc}`,
    });
    return null;
  };

  /**
   * @param {string} code
   * @param {string} yamlPath
   * @param {string} message
   * @param {'error' | 'warning'} [severity]
   * @param {{ file?: string, pointerLabel?: string, related?: Array<{ file: string, path: string, pointerLabel?: string }> }} [extra]
   */
  const pushStoryworldFinding = (code, yamlPath, message, severity = 'error', extra = {}) => {
    findings.push({
      layer: 'storyworld',
      code,
      severity,
      file: extra.file ?? storyworldFile,
      path: yamlPath,
      pointerLabel: extra.pointerLabel ?? storyworldLabel,
      section: severity === 'error' ? 'cross' : 'warnings',
      ...(extra.related ? { related: extra.related } : {}),
      message,
    });
  };

  // 1. Locations: duplicate IDs, nested scenic element duplicates/ambiguous owners, containment refs/self-links/cycles.
  if (storyworldDoc) {
    /** @type {Set<string>} */
    const seenLocationIds = new Set();
    /** @type {Map<string, { path: string, ownerLocationId: string }>} */
    const seenScenicElementIds = new Map();

    rawRows(storyworldDoc.locations).forEach((rawLocation, locIndex) => {
      if (!isRecord(rawLocation)) {
        return;
      }
      const locId = isText(rawLocation.id) ? rawLocation.id : undefined;
      const basePath = `locations[${locIndex}]`;

      if (locId) {
        if (seenLocationIds.has(locId)) {
          if (includeDuplicateLocations) {
            pushStoryworldFinding(
              'storyworld_duplicate_location_id',
              `${basePath}.id`,
              `${storyworldLabel}.${basePath}.id: duplicate location ID '${locId}'`,
            );
          }
        } else {
          seenLocationIds.add(locId);
        }
      }

      if (rawLocation.part_of_location_ref !== undefined) {
        const refPath = `${basePath}.part_of_location_ref`;
        const resolvedParent = checkTypedRef(
          rawLocation.part_of_location_ref,
          'location',
          storyworldFile,
          refPath,
          storyworldLabel,
        );
        if (resolvedParent !== null && locId && resolvedParent === locId) {
          pushStoryworldFinding(
            'storyworld_location_self_containment',
            refPath,
            `Storyworld: location '${locId}' cannot declare itself as part_of_location_ref`,
          );
        }
      }

      rawRows(rawLocation.scenic_elements).forEach((rawElement, elementIndex) => {
        if (!isRecord(rawElement)) {
          return;
        }
        const elementPath = `${basePath}.scenic_elements[${elementIndex}]`;
        const elementId = isText(rawElement.id) ? rawElement.id : undefined;

        if (elementId) {
          const first = seenScenicElementIds.get(elementId);
          if (first !== undefined) {
            pushStoryworldFinding(
              'storyworld_duplicate_scenic_element_id',
              `${elementPath}.id`,
              `Storyworld: duplicate scenic element ID '${elementId}' (first declared at ${first.path} under '${first.ownerLocationId}')`,
            );
          } else {
            seenScenicElementIds.set(elementId, {
              path: `${elementPath}.id`,
              ownerLocationId: locId ?? '?',
            });
          }
        }

        if (locId && (geography.locationCounts.get(locId) ?? 0) > 1) {
          pushStoryworldFinding(
            'storyworld_scenic_element_ambiguous_owner',
            elementPath,
            `Storyworld: scenic element '${elementId ?? '?'}' has ambiguous owning location '${locId}' (declared multiple times)`,
          );
        }
      });
    });

    // Cycle detection over `part_of_location_ref` (functional graph: out-degree <= 1).
    /** @type {Set<string>} */
    const visitedGlobal = new Set();
    /** @type {Set<string>} */
    const reportedCycles = new Set();

    for (const startId of geography.parentByLocation.keys()) {
      if (visitedGlobal.has(startId)) {
        continue;
      }
      /** @type {Map<string, number>} */
      const pathIndex = new Map();
      /** @type {string[]} */
      const chain = [];
      /** @type {string | null} */
      let cursor = startId;

      while (cursor !== null && !visitedGlobal.has(cursor)) {
        if (pathIndex.has(cursor)) {
          const cycleStart = /** @type {number} */ (pathIndex.get(cursor));
          const cycleNodes = chain.slice(cycleStart);
          let minIdx = 0;
          for (let i = 1; i < cycleNodes.length; i += 1) {
            if (cycleNodes[i].localeCompare(cycleNodes[minIdx]) < 0) {
              minIdx = i;
            }
          }
          const canonicalNodes = [...cycleNodes.slice(minIdx), ...cycleNodes.slice(0, minIdx)];
          const canonicalKey = canonicalNodes.join('->');
          if (!reportedCycles.has(canonicalKey)) {
            reportedCycles.add(canonicalKey);
            const canonicalId = canonicalNodes[0];
            const canonicalLoc = geography.locationsById.get(canonicalId);
            const cyclePath = canonicalLoc ? `${canonicalLoc.path}.part_of_location_ref` : 'locations';
            const display = [...canonicalNodes, canonicalId].join(' -> ');
            pushStoryworldFinding(
              'storyworld_location_containment_cycle',
              cyclePath,
              `Storyworld: cyclic part_of_location_ref containment detected (${display})`,
            );
          }
          break;
        }
        pathIndex.set(cursor, chain.length);
        chain.push(cursor);
        cursor = geography.parentByLocation.get(cursor) ?? null;
      }
      for (const nodeId of chain) {
        visitedGlobal.add(nodeId);
      }
    }

    // 2. Physical connections: endpoints, nonblank name, self-edges, duplicate trimmed tuples.
    /** @type {Map<string, string>} */
    const seenConnections = new Map();
    rawRows(storyworldDoc.physical_connections).forEach((rawConn, connIndex) => {
      if (!isRecord(rawConn)) {
        return;
      }
      const connPath = `physical_connections[${connIndex}]`;
      const resolvedFrom = checkTypedRef(
        rawConn.from_location_ref,
        'location',
        storyworldFile,
        `${connPath}.from_location_ref`,
        storyworldLabel,
      );
      const resolvedTo = checkTypedRef(
        rawConn.to_location_ref,
        'location',
        storyworldFile,
        `${connPath}.to_location_ref`,
        storyworldLabel,
      );

      const hasValidName = isNonBlank(rawConn.name);
      if (!hasValidName) {
        pushStoryworldFinding(
          'storyworld_physical_connection_blank_name',
          `${connPath}.name`,
          `Storyworld: physical connection at ${connPath} requires a non-blank name`,
        );
      }
      const trimmedName = hasValidName ? /** @type {string} */ (rawConn.name).trim() : '';

      const rawFrom = isText(rawConn.from_location_ref) ? rawConn.from_location_ref : null;
      const rawTo = isText(rawConn.to_location_ref) ? rawConn.to_location_ref : null;
      if (rawFrom !== null && rawTo !== null && rawFrom === rawTo) {
        pushStoryworldFinding(
          'storyworld_physical_connection_self_edge',
          connPath,
          `Storyworld: physical connection '${trimmedName || '?'}' cannot connect location '${rawFrom}' to itself`,
        );
        return;
      }

      if (resolvedFrom !== null && resolvedTo !== null && hasValidName) {
        const tupleKey = `${resolvedFrom}\u0000${resolvedTo}\u0000${trimmedName}`;
        const firstPath = seenConnections.get(tupleKey);
        if (firstPath !== undefined) {
          pushStoryworldFinding(
            'storyworld_duplicate_physical_connection',
            connPath,
            `Storyworld: duplicate physical connection '${trimmedName}' from '${resolvedFrom}' to '${resolvedTo}' (first declared at ${firstPath})`,
          );
        } else {
          seenConnections.set(tupleKey, connPath);
        }
      }
    });
  }

  // 3. Scene-wide `scenes[].scenic_element_refs[]`.
  if (scenesDoc) {
    rawRows(scenesDoc.scenes).forEach((rawScene, sceneIndex) => {
      if (!isRecord(rawScene)) {
        return;
      }
      const refList = rawScene.scenic_element_refs;
      if (!Array.isArray(refList) || refList.length === 0) {
        return;
      }
      const sceneId = isText(rawScene.id) ? rawScene.id : `scenes[${sceneIndex}]`;
      const phases = isText(rawScene.id)
        ? resolveSceneEffectivePlacePhasesFromLookup(rawScene.id, placeLookup)
        : { base: null, routeOverrides: [], knownPhases: [], hasUnknownBase: true };

      refList.forEach((rawRef, refIndex) => {
        const refPath = `scenes[${sceneIndex}].scenic_element_refs[${refIndex}]`;
        const resolvedId = checkTypedRef(rawRef, 'scenic_element', scenesFile, refPath, scenesLabel);
        if (resolvedId === null) {
          return;
        }
        const element = geography.scenicElementsById.get(resolvedId);
        if (!element || element.duplicate || element.ambiguousOwner) {
          return;
        }
        const ownerLoc = element.ownerLocationId;
        const related = [{ file: element.file, path: element.path, pointerLabel: storyworldLabel }];

        for (const phase of phases.knownPhases) {
          if ((geography.locationCounts.get(phase.location_ref) ?? 0) !== 1) {
            continue;
          }
          if (!geography.locationContainsOrEquals(ownerLoc, phase.location_ref)) {
            const where = phase.phase === 'route_setting'
              ? `the closing route setting for ${phase.transition_ref} ('${phase.location_ref}')`
              : `the effective place of ${sceneId} ('${phase.location_ref}')`;
            pushStoryworldFinding(
              'storyworld_scenic_element_location_mismatch',
              refPath,
              `Storyworld: scene '${sceneId}' uses scenic element '${resolvedId}' owned by '${ownerLoc}', which neither equals nor contains ${where}`,
              'error',
              { file: scenesFile, pointerLabel: scenesLabel, related },
            );
          }
        }

        if (phases.hasUnknownBase) {
          pushStoryworldFinding(
            'storyworld_scenic_element_place_unresolved',
            refPath,
            `Storyworld: scene '${sceneId}' uses scenic element '${resolvedId}' owned by '${ownerLoc}', but the scene has no known effective place (fixture ownership does not fill a missing setting)`,
            'warning',
            { file: scenesFile, pointerLabel: scenesLabel, related },
          );
        }
      });
    });
  }

  // 4. Event-scoped `story_events[].scenic_element_refs[]`.
  if (storyworldDoc) {
    rawRows(storyworldDoc.story_events).forEach((rawEvent, eventIndex) => {
      if (!isRecord(rawEvent)) {
        return;
      }
      const refList = rawEvent.scenic_element_refs;
      if (!Array.isArray(refList) || refList.length === 0) {
        return;
      }
      const eventId = isText(rawEvent.id) ? rawEvent.id : `story_events[${eventIndex}]`;
      const eventPlaces = resolveEventEffectivePlacesFromLookup(rawEvent, placeLookup);

      refList.forEach((rawRef, refIndex) => {
        const refPath = `story_events[${eventIndex}].scenic_element_refs[${refIndex}]`;
        const resolvedId = checkTypedRef(rawRef, 'scenic_element', storyworldFile, refPath, storyworldLabel);
        if (resolvedId === null) {
          return;
        }
        const element = geography.scenicElementsById.get(resolvedId);
        if (!element || element.duplicate || element.ambiguousOwner) {
          return;
        }
        const ownerLoc = element.ownerLocationId;
        const related = [{ file: element.file, path: element.path, pointerLabel: storyworldLabel }];

        for (const place of eventPlaces.places) {
          if ((geography.locationCounts.get(place.location_ref) ?? 0) !== 1) {
            continue;
          }
          if (!geography.locationContainsOrEquals(ownerLoc, place.location_ref)) {
            const where = place.source === 'event_location'
              ? `the event location '${place.location_ref}'`
              : (place.transition_ref !== null
                ? `the ${place.source === 'route_setting' ? 'route setting' : 'scene setting'} '${place.location_ref}' on ${place.transition_ref}`
                : `the hosting scene place '${place.location_ref}'`);
            pushStoryworldFinding(
              'storyworld_scenic_element_location_mismatch',
              refPath,
              `Storyworld: event '${eventId}' uses scenic element '${resolvedId}' owned by '${ownerLoc}', which neither equals nor contains ${where}`,
              'error',
              { file: storyworldFile, pointerLabel: storyworldLabel, related },
            );
          }
        }

        if (eventPlaces.hasUnresolvedPlace) {
          const scopeNote = eventPlaces.unresolvedTransitions.some((tr) => tr !== null)
            ? ` on transition(s) ${eventPlaces.unresolvedTransitions.filter((tr) => tr !== null).join(', ')}`
            : '';
          pushStoryworldFinding(
            'storyworld_scenic_element_place_unresolved',
            refPath,
            `Storyworld: event '${eventId}' uses scenic element '${resolvedId}' owned by '${ownerLoc}', but the event has no known effective place${scopeNote} (fixture ownership does not fill a missing setting)`,
            'warning',
            { file: storyworldFile, pointerLabel: storyworldLabel, related },
          );
        }
      });
    });
  }

  return findings;
}
