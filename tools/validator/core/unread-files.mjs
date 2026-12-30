// @ts-check

const YAML_FILE = /\.ya?ml$/i;
const LOWER_YAML_FILE = /\.ya?ml$/;

// The presentation plane describes generated IR and the separate visual configuration.
// Examples ship renderer specs under visuals/, recipes under .artifacts/, and media sidecars.
// Course Factory writes preparation.yaml; the wave-one CQ fixtures use *.cq-suite.yaml controls.
const SIDE_DIRECTORIES = new Set([
  '.artifacts', '.git', '_studio_previews', 'build', 'media', 'node_modules', 'reports', 'visuals',
]);
const SIDE_BASENAMES = new Set(['slides', 'slide-thumbnails', 'story-claims']);
const PRESENTATION_SIDE_STEMS = new Set(['visual-config', 'presentation', 'film-ir']);
// The deck and film renderers resolve these files relative to the model directory.
const MOTION_SIDECAR = /^motion\/[\w-]+\.motion(?:\.[a-z]{2,3}(?:-[\w-]+)?)?\.ya?ml$/i;
const FILM_TOKENS = /^film\.tokens(?:\.[\w-]+)?$/;
const ROOT_SIDE_STEMS = new Set([
  '.narrative-lint', 'cq-suite', 'film.product', 'film.render.manifest', 'preparation', 'presentation',
  'render.manifest', 'versions',
  'visual-config', 'wave1-cq-suite', 'wave1-expectations',
]);
// The validator also accepts a schema suite deployed next to the model.
const PRESENTATION_SCHEMA_SAMPLE = /(?:^|\/)presentation\/examples\/(?:presentation\.example|theme\.default)\.yaml$/;
const GENERATED_ROOT_STEM = /^film\.DLV\d+$/;
const LOCALIZED_RENDER_STEM = /^(?:presentation|flow-(?:endings|routes|storm))\.[a-z]{2,3}(?:-[\w-]+)?$/i;

/** @param {string} name */
export function isNarrativeSideDirectory(name) {
  return SIDE_DIRECTORIES.has(name);
}

/**
 * True when a model-relative YAML path is a recognized side file left untouched by model discovery.
 *
 * @param {string} relative
 * @param {{ includeSlides?: boolean, presentationPlane?: boolean, caseSensitiveYaml?: boolean }} [options]
 */
export function isNarrativeSideFile(relative, options = {}) {
  const {
    includeSlides = true,
    presentationPlane = false,
    caseSensitiveYaml = false,
  } = options;
  const parts = relative.split('/');
  const base = parts.pop() ?? '';
  if (parts.length > 0 && isNarrativeSideDirectory(parts[0] ?? '')) return true;
  if (caseSensitiveYaml && !LOWER_YAML_FILE.test(base)) return false;
  const stem = base.replace(YAML_FILE, '');
  if (presentationPlane && parts[0] === 'presentation') {
    return parts.length === 1 && PRESENTATION_SIDE_STEMS.has(stem);
  }
  if ((SIDE_BASENAMES.has(stem) && (includeSlides || stem !== 'slides'))
    || stem.endsWith('.cq-suite') || stem.endsWith('.schema')) return true;
  if (PRESENTATION_SCHEMA_SAMPLE.test(relative) || MOTION_SIDECAR.test(relative)) return true;
  if (parts.length === 0 && (ROOT_SIDE_STEMS.has(stem)
    || FILM_TOKENS.test(stem) || GENERATED_ROOT_STEM.test(stem) || LOCALIZED_RENDER_STEM.test(stem))) return true;
  return false;
}

/**
 * Compare names with resolved manifest pointers. Candidate bytes are never needed.
 * Names, pointers and the manifest are relative to the same origin; a browser snapshot
 * can contain a wrapper directory. Findings always name the file relative to the manifest.
 *
 * @param {{manifestFile: string, pointers: readonly {relativeFile?: string | null}[]}} source
 * @param {Iterable<string>} names
 */
export function collectUnreadModelFiles(source, names) {
  const slash = source.manifestFile.lastIndexOf('/');
  const prefix = source.manifestFile.slice(0, slash + 1);
  const declared = new Set([source.manifestFile, ...source.pointers.map(({ relativeFile }) => relativeFile)]);
  const inventory = [...new Set(names)].sort();
  const nestedRoots = new Set(inventory.filter((file) =>
    !declared.has(file) && file.endsWith('/narrative.yaml')));
  const manifestName = source.manifestFile.slice(prefix.length);

  return inventory.flatMap((file) => {
    if (!YAML_FILE.test(file) || !file.startsWith(prefix) || declared.has(file)) return [];
    const relative = file.slice(prefix.length);
    if (isNarrativeSideFile(relative)) return [];
    const parts = relative.split('/');
    parts.pop();
    if (parts.some((_, index) =>
      nestedRoots.has(prefix + parts.slice(0, index + 1).join('/') + '/narrative.yaml'))) return [];
    return [{
      layer: /** @type {const} */ ('load'),
      code: 'unread_model_file',
      severity: /** @type {const} */ ('warning'),
      file: relative,
      path: 'root',
      section: /** @type {const} */ ('warnings'),
      message: `Unread YAML file "${relative}". Name it in ${manifestName} if it belongs to the model, or move it outside the model folder.`,
    }];
  });
}
