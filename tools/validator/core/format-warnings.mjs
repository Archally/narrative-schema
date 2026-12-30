// SPDX-License-Identifier: Apache-2.0
import formats from 'ajv-formats';
import { releaseAtLeast } from './suite-releases.mjs';

const ADVISORY_FORMAT_RELEASES = new Set(['1.8.10', '1.8.11', '1.8.12', '1.8.13', '1.8.14', '1.8.15']);

const predicates = new Map([
  ['date', asPredicate(formats.get('date'))],
  ['date-time', asPredicate(formats.get('date-time'))],
  ['uri', asPredicate(formats.get('uri'))],
]);

export const NARRATIVE_FORMAT_ANNOTATIONS = Object.freeze(
  Object.fromEntries([...predicates.keys()].map((name) => [name, true])),
);

const scriptInstant = {
  check: instantWithOffset,
  requirement: 'a date-time with a T separator and Z or a signed HH:MM offset',
};
const refinements = new Map([
  ['urn:narrative:script:1.0.0#/properties/generation/properties/created_at', scriptInstant],
  ['urn:narrative:script:1.0.0#/properties/generation/properties/updated_at', scriptInstant],
  ['urn:narrative:script:1.0.0#/properties/script/properties/posts/items/properties/call_to_action/properties/url', {
    check: webPage,
    requirement: 'an absolute HTTP(S) URL with a valid authority',
  }],
]);

function asPredicate(format) {
  if (typeof format === 'function') {
    return format;
  }
  if (format instanceof RegExp) {
    return (value) => format.test(value);
  }
  return asPredicate(format.validate);
}

function instantWithOffset(value) {
  return /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/iu.test(value);
}

function webPage(value) {
  const authority = /^https?:\/\/([^/?#]+)/iu.exec(value)?.[1];
  if (!authority
    || authority.endsWith(':')) {
    return false;
  }
  try {
    return new URL(value).hostname !== '';
  } catch {
    return false;
  }
}

function escapeSegment(segment) {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

/**
 * Compile the format annotations under Narrative's document properties and array items.
 * The check also runs on documents with unrelated structural errors.
 */
function compileChecks(schema, schemaAddress) {
  const predicate = predicates.get(schema?.format);
  const refinement = refinements.get(schemaAddress);
  const properties = [];
  for (const [name, child] of Object.entries(schema?.properties ?? {})) {
    const escapedName = escapeSegment(name);
    const check = compileChecks(child, `${schemaAddress}/properties/${escapedName}`);
    if (check) {
      properties.push({ name, escapedName, check });
    }
  }
  const items = schema?.items ? compileChecks(schema.items, `${schemaAddress}/items`) : undefined;

  if (!predicate
    && properties.length === 0
    && !items) {
    return undefined;
  }
  return (value, path, report) => {
    if (predicate
      && typeof value === 'string') {
      const matchesFieldFormat = predicate(value)
        && (refinement?.check(value) ?? true);
      if (!matchesFieldFormat) {
        report(path || '/', refinement?.requirement ?? `the "${schema.format}" format`);
      }
    }
    if (value
      && typeof value === 'object'
      && !Array.isArray(value)) {
      for (const { name, escapedName, check } of properties) {
        if (Object.hasOwn(value, name)) {
          check(value[name], `${path}/${escapedName}`, report);
        }
      }
    }
    if (items
      && Array.isArray(value)) {
      value.forEach((item, index) => items(item, `${path}/${index}`, report));
    }
  };
}

export function createNarrativeFormatChecks(release, schemas) {
  const advisory = ADVISORY_FORMAT_RELEASES.has(release);
  const strict = !advisory && releaseAtLeast(release, '1.9.0');
  if (!advisory && !strict) {
    return undefined;
  }
  const code = strict ? 'schema_format_invalid' : 'schema_format_warning';
  const severity = strict ? 'error' : 'warning';
  const section = strict ? 'schema' : 'warnings';
  const byUrn = new Map();
  for (const schema of schemas) {
    const check = compileChecks(schema, `${schema.$id}#`);
    if (check) {
      byUrn.set(schema.$id, check);
    }
  }
  return (urn, document, file, pointerLabel, findings, locate) => {
    byUrn.get(urn)?.(document, '', (composedPath, requirement) => {
      const location = locate?.(pointerLabel, file, composedPath) ?? { file, path: composedPath };
      const { path } = location;
      const alreadyReported = findings.some((finding) => finding.code === code
        && finding.file === location.file
        && finding.path === path);
      if (alreadyReported) {
        return;
      }
      findings.push({
        layer: 'schema',
        code,
        severity,
        file: location.file,
        path,
        pointerLabel,
        section,
        message: `${pointerLabel}: ${path} -> must match ${requirement}`,
      });
    });
  };
}
