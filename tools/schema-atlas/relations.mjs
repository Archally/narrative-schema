// Narrative uses typed references alongside named, untyped link roles. Keep the
// untyped vocabulary explicit until the schema carries machine-readable link roles.
const namedRoles = new Set(`
  x-sources refs covers illustrates on_transitions recorded_by pays_off prev next
  supports_goals anticipated_questions depends_on_claims key_terms prerequisites
  used_in_claims taught_in_scenes illustrated_by_assets backs_claims supports_concepts
  used_in_scenes relevant_scenes cover_asset portrait_asset picture_asset initial_holder
  requires_events required_characters recounts_events occurs_in overlaps pin_to tension_evidence
  main_path no_input_choice after_segment from_segment to_segment from_scene to_scene
  ending_code variable entry scene object by from to physical_connections scenic_elements
  suggested_slides channel
`.trim().split(/\s+/));

const nonLinkNames = new Set(['include_refs', 'inline_refs', 'build_id']);
const externalAddresses = new Set(['render', 'shows', 'model_ref', 'external_link', 'running_example']);
const addressFields = new Set(['project', 'target', 'surface']);
const externalResources = new Set(['anchor_model_id', 'library_ref', 'prompt_ref', 'x-sources', 'file_ref']);
const schemaRoles = new Set([
  'presentation:layout', 'storyworld:before', 'intent:concept',
]);
const pointerRoles = new Set([
  'scenes.v1.1:/$defs/graph_assignments/additionalProperties',
  'film-ir:/$defs/render_address/properties/manifest',
  'film-ir:/$defs/picture/properties/manifest_entry/properties/manifest',
  'film-ir:/$defs/picture/properties/manifest_entry/properties/output',
  'film-ir:/properties/audio/properties/cues/items/properties/id',
  'film-ir:/properties/audio/properties/silence_windows/items/properties/id',
  'film-ir:/properties/film/properties/provenance/properties/source_narrative/properties/path',
]);
const outputSchemas = new Set(['presentation', 'film-ir']);

export function relationKind({ schema, label, pointer, keyword, shape, resolve }) {
  if (shape === false) {
    return;
  }
  if (nonLinkNames.has(label)) {
    return;
  }

  const path = pointer.split('/');
  const planeFile = path[2] === 'planes' && path.length === 7 && label !== 'folder';
  if (schema === 'talk' && path[1] === 'properties' && (planeFile || pointer === '/properties/slides')) {
    return 'Local link';
  }

  const kind = domainRelation({ schema, label, pointer, path, keyword, shape, resolve });
  if (!kind) {
    return;
  }
  if (outputSchemas.has(schema)) {
    return 'Generated back-reference';
  }
  if (path.some(segment => externalAddresses.has(segment))) {
    return 'External link';
  }
  if (externalResources.has(label)) {
    return 'External link';
  }
  if (label.startsWith('external_')) {
    return 'External link';
  }
  if (schema === 'infographics') {
    if (path.at(-3) === 'renderer') {
      return 'External link';
    }
  }
  return 'Local link';
}

function domainRelation({ schema, label, pointer, path, keyword, shape, resolve }) {
  if (schemaRoles.has(`${schema}:${label}`)) {
    return true;
  }
  if (pointerRoles.has(`${schema}:${pointer}`)) {
    return true;
  }
  if (schema === 'presentation') {
    if (keyword === 'patternProperties') {
      return true;
    }
  }
  if (path[2] === 'render_address') {
    if (addressFields.has(label)) {
      return true;
    }
  }
  if (addressFields.has(label)) {
    if (path.some(segment => externalAddresses.has(segment))) {
      return true;
    }
  }
  if (label === 'evidence') {
    if (path.some(segment => ['dramatic_promises', 'grammatical_agreement'].includes(segment))) {
      return true;
    }
  }
  if (label === 'id') {
    return path.some(segment => ['model_ref', 'renderer', 'source_narrative'].includes(segment));
  }
  if (namedRoles.has(label)) {
    return true;
  }
  if (/(?:_refs?|_ids?)$/.test(label)) {
    return true;
  }
  if (label.startsWith('external_')) {
    return true;
  }
  if (path[2] === 'graph_transition') {
    if (['when', 'effects'].includes(label)) {
      return true;
    }
  }
  if (path.at(-2) === 'properties') {
    if (['refs', 'illustrates'].includes(path.at(-3))) {
      return true;
    }
  }
  return hasTypedId(shape, resolve);
}

function hasTypedId(shape, resolve, seen = new Set()) {
  if (seen.has(shape)) {
    return false;
  }
  seen.add(shape);
  if (shape.$ref) {
    const target = resolve(shape.$ref);
    if (hasTypedId(target.node, target.resolve, seen)) {
      return true;
    }
  }
  if (shape.items) {
    if (hasTypedId(shape.items, resolve, seen)) {
      return true;
    }
  }
  if (/^\^(?:[A-Z]+|\([A-Z]+(?:\|[A-Z]+)+\))(?:\[0-9\]|\\d)/.test(shape.pattern ?? '')) {
    return true;
  }
  return ['oneOf', 'anyOf', 'allOf'].some(keyword =>
    shape[keyword]?.some(branch => hasTypedId(branch, resolve, seen)));
}
