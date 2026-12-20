// SPDX-License-Identifier: Apache-2.0
// @ts-check

export const EVENT_DEPENDENCY_KINDS = Object.freeze([
  'cause',
  'necessary_condition',
  'motivation',
]);

export const TYPED_EVENT_DEPENDENCY_MIN_RELEASE = '1.8.11';

const EVENT_ID_RE = /^EVT[0-9]{3}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/u;
const DEPENDENCY_PATH_RE = /^\/story_events\/(\d+)\/requires_events(?:\/(\d+)(?:\/.*)?)?$/;
const DEPENDENCY_UNION_PATH = '#/properties/requires_events/items/oneOf';
const BARE_EVENT_REF_TYPE_PATH = 'urn:narrative:metamodel:1.0.0#/$defs/event_ref/type';

/**
 * @typedef {'cause' | 'necessary_condition' | 'motivation'} EventDependencyKind
 * @typedef {{
 *   form: 'bare' | 'typed' | 'invalid';
 *   index: number;
 *   rawEventRef: unknown;
 *   eventRef: string | null;
 *   kind: EventDependencyKind | null;
 *   isValidShape: boolean;
 *   refPathSuffix: '' | '.event_ref';
 *   jsonPathSuffix: '' | '/event_ref';
 * }} NormalizedEventDependency
 * @typedef {{
 *   event_ref: string;
 *   kind: EventDependencyKind | null;
 *   form: 'bare' | 'typed';
 *   index: number;
 * }} StructuredEventDependency
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  if (value === null) {
    return false;
  }
  if (typeof value !== 'object') {
    return false;
  }
  return !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is EventDependencyKind}
 */
export function isEventDependencyKind(value) {
  if (value === 'cause') {
    return true;
  }
  if (value === 'necessary_condition') {
    return true;
  }
  return value === 'motivation';
}

/**
 * Normalize one authored item of `story_events[].requires_events[]` while preserving its index.
 *
 * @param {unknown} item
 * @param {number} index
 * @returns {NormalizedEventDependency}
 */
export function normalizeEventDependencyItem(item, index) {
  if (typeof item === 'string') {
    const eventRef = item.length > 0 ? item : null;
    const isValidShape = eventRef !== null ? EVENT_ID_RE.test(eventRef) : false;
    return {
      form: 'bare',
      index,
      rawEventRef: item,
      eventRef,
      kind: null,
      isValidShape,
      refPathSuffix: '',
      jsonPathSuffix: '',
    };
  }
  if (isPlainObject(item)) {
    const rawEventRef = item['event_ref'];
    let eventRef = null;
    if (typeof rawEventRef === 'string') {
      if (rawEventRef.length > 0) {
        eventRef = rawEventRef;
      }
    }
    const rawKind = item['kind'];
    const kind = isEventDependencyKind(rawKind) ? rawKind : null;
    const keys = Object.keys(item);
    let hasOnlyAllowedKeys = keys.length === 2;
    if (hasOnlyAllowedKeys) {
      hasOnlyAllowedKeys = keys.every((key) => key === 'event_ref' || key === 'kind');
    }
    let hasValidEventId = false;
    if (eventRef !== null) {
      hasValidEventId = EVENT_ID_RE.test(eventRef);
    }
    let isValidShape = false;
    if (hasOnlyAllowedKeys) {
      if (hasValidEventId) {
        if (kind !== null) {
          isValidShape = true;
        }
      }
    }
    return {
      form: 'typed',
      index,
      rawEventRef,
      eventRef,
      kind,
      isValidShape,
      refPathSuffix: '.event_ref',
      jsonPathSuffix: '/event_ref',
    };
  }
  return {
    form: 'invalid',
    index,
    rawEventRef: item,
    eventRef: null,
    kind: null,
    isValidShape: false,
    refPathSuffix: '',
    jsonPathSuffix: '',
  };
}

/**
 * Normalize every item of an event's `requires_events` array, preserving authored indices.
 *
 * @param {unknown} rawRequiresEvents
 * @returns {NormalizedEventDependency[]}
 */
export function readEventDependencies(rawRequiresEvents) {
  if (!Array.isArray(rawRequiresEvents)) {
    return [];
  }
  return rawRequiresEvents.map((item, index) => normalizeEventDependencyItem(item, index));
}

/**
 * Check authored refs and collect graph endpoints in order. Exact repeats belong to the
 * schema's uniqueItems check. Shape-invalid objects may have a ref error, but supply no edge.
 *
 * @param {NormalizedEventDependency[]} parsed
 * @param {(dependency: NormalizedEventDependency) => string | null} checkRef
 * @param {(dependency: NormalizedEventDependency, resolved: string) => void} onDuplicate
 * @returns {string[]}
 */
export function collectDependencyEndpoints(parsed, checkRef, onDuplicate) {
  /** @type {Map<string, Set<string>>} */
  const encodings = new Map();
  for (const dependency of parsed) {
    if (dependency.eventRef === null) {
      continue;
    }
    const resolved = checkRef(dependency);
    if (resolved === null) {
      continue;
    }
    if (dependency.form === 'typed') {
      if (!dependency.isValidShape) {
        continue;
      }
    }
    const encoding = dependency.form === 'bare' ? 'bare' : `typed:${dependency.kind}`;
    const prior = encodings.get(resolved);
    if (prior === undefined) {
      encodings.set(resolved, new Set([encoding]));
      continue;
    }
    if (!prior.has(encoding)) {
      onDuplicate(dependency, resolved);
      prior.add(encoding);
    }
  }
  return [...encodings.keys()];
}

/**
 * Select the active item branch from Ajv's object type error. An object fails the
 * string branch at the item path, while its event_ref errors have a nested path.
 * Preserve the legacy string diagnostic for all other JSON types.
 *
 * @template {{ instancePath?: string, schemaPath: string }} Error
 * @param {readonly Error[]} errors
 * @param {string} [resource]
 * @returns {readonly Error[]}
 */
export function filterEventDependencySchemaErrors(errors, resource) {
  if (resource !== 'urn:narrative:storyworld:1.0.0') {
    return errors;
  }
  const unionItems = new Set(errors.filter(({ schemaPath }) => schemaPath === DEPENDENCY_UNION_PATH)
    .map(({ instancePath }) => instancePath));
  const nonObjectItems = new Set(errors
    .filter(({ schemaPath }) => schemaPath === `${DEPENDENCY_UNION_PATH}/1/type`)
    .map(({ instancePath }) => instancePath));
  return errors.filter(({ instancePath, schemaPath }) => {
    if (!unionItems.has(instancePath)) {
      return true;
    }
    if (schemaPath === DEPENDENCY_UNION_PATH) {
      return false;
    }
    if (schemaPath === `${DEPENDENCY_UNION_PATH}/1/type`) {
      return false;
    }
    if (schemaPath === BARE_EVENT_REF_TYPE_PATH) {
      return nonObjectItems.has(instancePath);
    }
    return true;
  });
}

/**
 * Extract a valid dependency target ID from one `requires_events` item without guessing on
 * malformed typed objects.
 *
 * @param {unknown} item
 * @param {boolean} [allowTyped]
 * @returns {string | undefined}
 */
export function extractValidEventDependencyRef(item, allowTyped = true) {
  const entry = normalizeEventDependencyItem(item, 0);
  if (entry.form === 'bare') {
    if (entry.eventRef !== null) {
      return entry.eventRef;
    }
    return undefined;
  }
  if (!allowTyped) {
    return undefined;
  }
  if (entry.form === 'typed') {
    if (entry.isValidShape) {
      if (entry.eventRef !== null) {
        return entry.eventRef;
      }
    }
  }
  return undefined;
}

/**
 * Read deduplicated valid event dependency IDs in authored order for string[] consumers.
 *
 * @param {unknown} rawRequiresEvents
 * @param {boolean} [allowTyped]
 * @returns {string[]}
 */
export function readValidEventDependencyRefs(rawRequiresEvents, allowTyped = true) {
  if (!Array.isArray(rawRequiresEvents)) {
    return [];
  }
  /** @type {string[]} */
  const refs = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const item of rawRequiresEvents) {
    const ref = extractValidEventDependencyRef(item, allowTyped);
    if (ref === undefined) {
      continue;
    }
    if (seen.has(ref)) {
      continue;
    }
    seen.add(ref);
    refs.push(ref);
  }
  return refs;
}

/**
 * Read structured direct dependencies with their authored form and kind for valid items.
 *
 * @param {unknown} rawRequiresEvents
 * @returns {StructuredEventDependency[]}
 */
export function readStructuredEventDependencies(rawRequiresEvents) {
  /** @type {StructuredEventDependency[]} */
  const dependencies = [];
  for (const entry of readEventDependencies(rawRequiresEvents)) {
    if (entry.form === 'bare') {
      if (entry.eventRef !== null) {
        dependencies.push({
          event_ref: entry.eventRef,
          kind: null,
          form: 'bare',
          index: entry.index,
        });
      }
      continue;
    }
    if (entry.form === 'typed') {
      if (entry.isValidShape) {
        if (entry.eventRef !== null) {
          dependencies.push({
            event_ref: entry.eventRef,
            kind: entry.kind,
            form: 'typed',
            index: entry.index,
          });
        }
      }
    }
  }
  return dependencies;
}

/**
 * Compare two numeric major.minor.patch release strings.
 *
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
function compareSemver(left, right) {
  const leftParts = left.split('.').map(BigInt);
  const rightParts = right.split('.').map(BigInt);
  for (let index = 0; index < leftParts.length; index += 1) {
    if (leftParts[index] < rightParts[index]) {
      return -1;
    }
    if (leftParts[index] > rightParts[index]) {
      return 1;
    }
  }
  return 0;
}

/**
 * Return true when a model's declared schemaVersion is 1.8.11 or newer.
 * Unknown future releases return true so they keep their existing schema_version_unknown treatment.
 *
 * @param {unknown} schemaVersion
 * @returns {boolean}
 */
export function releaseSupportsTypedEventDependencies(schemaVersion) {
  if (typeof schemaVersion !== 'string') {
    return false;
  }
  if (!SEMVER_RE.test(schemaVersion)) {
    return false;
  }
  return compareSemver(schemaVersion, TYPED_EVENT_DEPENDENCY_MIN_RELEASE) >= 0;
}

/**
 * Return true when the loaded storyworld schema declares the typed requires_events item union.
 *
 * @param {unknown} storyworldSchema
 * @returns {boolean}
 */
export function schemaSupportsTypedEventDependencies(storyworldSchema) {
  if (!isPlainObject(storyworldSchema)) {
    return false;
  }
  const defs = storyworldSchema['$defs'];
  if (!isPlainObject(defs)) {
    return false;
  }
  const storyEvent = defs['story_event'];
  if (!isPlainObject(storyEvent)) {
    return false;
  }
  const properties = storyEvent['properties'];
  if (!isPlainObject(properties)) {
    return false;
  }
  const requiresEvents = properties['requires_events'];
  if (!isPlainObject(requiresEvents)) {
    return false;
  }
  const items = requiresEvents['items'];
  if (!isPlainObject(items)) {
    return false;
  }
  const oneOf = items['oneOf'];
  if (!Array.isArray(oneOf)) {
    return false;
  }
  return oneOf.length >= 2;
}

/**
 * Keep schema violations on typed requires_events object items fatal in compat mode while
 * preserving existing bare-item compat downgrade behavior. Array-level uniqueness is
 * also fatal on an array that uses object syntax.
 *
 * @param {string | undefined} pointerLabel
 * @param {string} path
 * @param {Record<string, unknown> | undefined} storyworldDoc
 * @param {boolean} schemaSupportsTypedItems
 * @returns {boolean}
 */
export function isTypedEventDependencySchemaPath(pointerLabel, path, storyworldDoc, schemaSupportsTypedItems) {
  if (pointerLabel !== 'knowledge.storyworld') {
    return false;
  }
  if (!isPlainObject(storyworldDoc)) {
    return false;
  }
  const match = DEPENDENCY_PATH_RE.exec(path);
  if (!match) {
    return false;
  }
  const events = storyworldDoc['story_events'];
  if (!Array.isArray(events)) {
    return false;
  }
  const event = events[Number(match[1])];
  if (!isPlainObject(event)) {
    return false;
  }
  const requires = event['requires_events'];
  if (!Array.isArray(requires)) {
    return false;
  }
  if (match[2] === undefined) {
    return requires.some(isPlainObject);
  }
  if (!schemaSupportsTypedItems) {
    return false;
  }
  return isPlainObject(requires[Number(match[2])]);
}

/**
 * Report typed event dependencies whose model lacks a release declaration or declares
 * a release earlier than 1.8.11.
 *
 * @param {{ schemaVersion?: unknown } | undefined} root
 * @param {Record<string, unknown> | undefined} storyworldDoc
 * @param {string} storyworldFile
 */
export function collectTypedEventDependencyReleaseFindings(root, storyworldDoc, storyworldFile) {
  if (!isPlainObject(storyworldDoc)) {
    return [];
  }
  const declaredRelease = root?.schemaVersion;
  if (releaseSupportsTypedEventDependencies(declaredRelease)) {
    return [];
  }
  const events = storyworldDoc['story_events'];
  if (!Array.isArray(events)) {
    return [];
  }
  const releaseLabel = typeof declaredRelease === 'string'
    ? `declared schemaVersion '${declaredRelease}'`
    : 'missing schemaVersion';
  const findings = [];
  for (let eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
    const rawEvent = events[eventIndex];
    if (!isPlainObject(rawEvent)) {
      continue;
    }
    const entries = readEventDependencies(rawEvent['requires_events']);
    for (const entry of entries) {
      if (entry.form !== 'typed') {
        continue;
      }
      findings.push({
        layer: 'structure',
        code: 'release_feature_unsupported',
        severity: 'error',
        file: storyworldFile,
        path: `/story_events/${eventIndex}/requires_events/${entry.index}`,
        pointerLabel: 'knowledge.storyworld',
        section: 'cross',
        message: `Storyworld: typed event dependency at story_events[${eventIndex}].requires_events[${entry.index}] requires schemaVersion ${TYPED_EVENT_DEPENDENCY_MIN_RELEASE} or newer (${releaseLabel})`,
      });
    }
  }
  return findings;
}
