import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parse } from 'yaml';
import { relationKind } from './relations.mjs';

const metamodelFile = 'schema/narrative.metamodel.schema.yaml';
const manifestFile = 'schema/narrative.talk.schema.yaml';
const mapKeywords = ['$defs', 'properties', 'patternProperties', 'dependentSchemas'];
const singleKeywords = [
  'if', 'then', 'else', 'not', 'items', 'contains', 'additionalProperties', 'propertyNames',
  'unevaluatedItems', 'unevaluatedProperties', 'contentSchema',
];
const arrayKeywords = ['allOf', 'anyOf', 'oneOf', 'prefixItems'];
const fieldKeywords = new Set(['properties', 'patternProperties', 'additionalProperties']);
const escapePointer = token => token.replaceAll('~', '~0').replaceAll('/', '~1');
const unescapePointer = token => token.replaceAll('~1', '/').replaceAll('~0', '~');

export function readSuite(directory) {
  const sources = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
    .filter(path => /\.schema\.ya?ml$/.test(path))
    .sort();
  const files = sources.map(path => {
    const file = 'schema/' + relative(directory, path).split(sep).join('/');
    const bytes = readFileSync(path);
    try {
      return {
        file,
        document: parse(bytes.toString('utf8')),
        digest: createHash('sha256').update(bytes).digest('hex'),
      };
    } catch (error) {
      throw new Error(`${file}: ${error.message}`, { cause: error });
    }
  });
  return inspectSuite(files);
}

/**
 * The planes and schema files every narrative has. A manifest that lists its files names them;
 * one that does not still needs an intent and scenes.
 */
function requiredParts(manifest) {
  const envelopes = manifest.properties.planes;
  if (envelopes === undefined) {
    return {
      planes: ['intent', 'orchestration'],
      schemas: ['intent/narrative.intent.schema.yaml', 'orchestration/narrative.scenes.schema.yaml'],
    };
  }
  const planes = envelopes.required ?? [];
  return {
    planes,
    schemas: planes.flatMap(plane => (envelopes.properties[plane].required ?? [])
      .filter(name => name !== 'folder')
      .map(name => `${plane}/narrative.${name}.schema.yaml`)),
  };
}

function inspectSuite(files) {
  const byFile = new Map(files.map(source => [source.file, source]));
  const byId = new Map();
  for (const { file, document } of files) {
    if (!document?.$id) {
      throw new Error(`Missing $id in ${file}`);
    }
    if (byId.has(document.$id)) {
      throw new Error(`Duplicate $id ${document.$id}`);
    }
    byId.set(document.$id, document);
  }

  const metadata = byFile.get(metamodelFile)?.document['x-gdsm'];
  const manifest = byFile.get(manifestFile)?.document;
  if (!metadata?.planes) {
    throw new Error(`Missing planes in ${metamodelFile}`);
  }
  if (!metadata.schema_graph) {
    throw new Error(`Missing schema_graph in ${metamodelFile}`);
  }
  if (!manifest) {
    throw new Error(`Missing ${manifestFile}`);
  }

  const required = requiredParts(manifest);
  const requiredFiles = new Set([manifestFile, ...required.schemas.map(schema => `schema/${schema}`)]);

  const rows = [];
  const assignedFiles = new Set();
  const planeIds = new Set(['shared']);
  const planes = metadata.planes.map((plane, index) => {
    if (!/^[a-z][a-z0-9-]*$/.test(plane.id)) {
      throw new Error(`Invalid plane ID: ${plane.id}`);
    }
    if (planeIds.has(plane.id)) {
      throw new Error(`Duplicate plane ID: ${plane.id}`);
    }
    planeIds.add(plane.id);
    const schemas = plane.schemas.map(file => {
      const path = `schema/${file}`;
      if (!byFile.has(path)) {
        throw new Error(`Unknown schema ${path} in plane ${plane.id}`);
      }
      if (assignedFiles.has(path)) {
        throw new Error(`Schema assigned to more than one plane: ${path}`);
      }
      assignedFiles.add(path);
      return path;
    });
    const row = {
      kind: 'plane', file: metamodelFile, pointer: `/x-gdsm/planes/${index}`,
      label: plane.id, description: plane.description, required: required.planes.includes(plane.id), schemas,
    };
    rows.push(row);
    return row;
  });

  for (const [prefix, entity] of Object.entries(metadata.schema_graph)) {
    const schemaFile = entity.schema === null ? null : `schema/${entity.schema}`;
    if (schemaFile !== null) {
      if (!byFile.has(schemaFile)) {
        throw new Error(`Unknown schema ${schemaFile} for ${prefix}`);
      }
    }
    rows.push({
      kind: 'entity', file: metamodelFile, pointer: `/x-gdsm/schema_graph/${escapePointer(prefix)}`,
      prefix, label: entity.entity, description: entity.description, schemaFile,
    });
  }

  const fileRows = new Map();
  for (const { file, document } of files) {
    const start = rows.length;
    const schema = file.split('/').at(-1).match(/^narrative\.(.+)\.schema\.ya?ml$/)?.[1];
    if (!schema) {
      throw new Error(`Unexpected Narrative schema filename: ${file}`);
    }
    walk(document, {
      add: (kind, pointer, details) => rows.push({ kind, file, pointer, ...details }),
      schema,
      resolve: resolver(document, byId),
    }, '', requiredFiles.has(file));
    fileRows.set(file, rows.slice(start));
  }

  return {
    version: metadata.version, manifestListsFiles: manifest.properties.planes !== undefined, planes, files, rows, fileRows,
  };
}

function resolver(document, byId) {
  return reference => {
    const [id, fragment = ''] = reference.split('#');
    const target = id ? byId.get(id) : document;
    const pointer = decodeURIComponent(fragment);
    const node = pointer.split('/').slice(1).map(unescapePointer).reduce((parent, key) => parent?.[key], target);
    if (node === undefined) {
      throw new Error(`Unresolved $ref ${reference} in ${document.$id}`);
    }
    return { node, resolve: resolver(target, byId) };
  };
}

function* children(node) {
  for (const keyword of mapKeywords) {
    for (const [label, child] of Object.entries(node[keyword] ?? {})) {
      yield { keyword, label, child, suffix: `/${keyword}/${escapePointer(label)}` };
    }
  }
  for (const keyword of singleKeywords) {
    const child = node[keyword];
    if (child === undefined) {
      continue;
    }
    if (keyword === 'additionalProperties') {
      if (typeof child === 'boolean') {
        continue;
      }
    }
    yield { keyword, label: '*', child, suffix: `/${keyword}` };
  }
  for (const keyword of arrayKeywords) {
    for (const [index, child] of (node[keyword] ?? []).entries()) {
      yield { keyword, label: String(index), child, suffix: `/${keyword}/${index}` };
    }
  }
}

function describe(node, resolve) {
  if (node.description) {
    return node.description;
  }
  if (node.$ref) {
    return resolve(node.$ref).node.description;
  }
  if (node.items?.$ref) {
    return resolve(node.items.$ref).node.description;
  }
}

function shapeOf(node) {
  if (typeof node === 'boolean') {
    return node ? 'any' : 'forbidden';
  }
  if (node.$ref) {
    return node.$ref;
  }
  if (node.const !== undefined) {
    return `const ${JSON.stringify(node.const)}`;
  }
  if (node.enum) {
    return `enum ${JSON.stringify(node.enum)}`;
  }
  if (node.type === 'array') {
    return node.items === undefined ? 'array' : `array of ${shapeOf(node.items)}`;
  }
  if (node.pattern) {
    return `${node.type ?? 'string'} · ${node.pattern}`;
  }
  if (node.type) {
    return [].concat(node.type).join(' | ');
  }
  return ['allOf', 'anyOf', 'oneOf'].find(keyword => node[keyword]) ?? 'unspecified';
}

function recordKind(node, pointer) {
  if (!pointer) {
    return 'document';
  }
  if (/^\/\$defs\/[^/]+$/.test(pointer)) {
    return 'definition';
  }
  if (node.type === 'object') {
    return 'record';
  }
  if (node.properties?.id) {
    if (!pointer.endsWith('/then')) {
      return 'record';
    }
  }
  if (node.required) {
    return 'constraint';
  }
  if (node.dependentRequired) {
    return 'constraint';
  }
}

function walk(node, scope, pointer, required) {
  const { add, resolve, schema } = scope;
  const kind = recordKind(node, pointer);
  if (kind) {
    add(kind, pointer, {
      label: node.title, description: describe(node, resolve), shape: shapeOf(node),
      required, requires: node.required, dependentRequired: node.dependentRequired,
    });
  }
  if (node.$ref) {
    resolve(node.$ref);
    add('binding', `${pointer}/$ref`, { target: node.$ref });
  }

  for (const { keyword, label, child, suffix } of children(node)) {
    const address = pointer + suffix;
    const requiredHere = keyword === 'properties' && (node.required ?? []).includes(label);
    if (fieldKeywords.has(keyword)) {
      const linkKind = relationKind({ schema, label, pointer: address, keyword, shape: child, resolve });
      const field = {
        label, required: requiredHere, forbidden: child === false, shape: shapeOf(child),
        description: describe(child, resolve), linkKind,
      };
      add('field', address, field);
      if (linkKind) add('relation', address, field);
    }
    walk(child, scope, address, requiredHere);
  }
}
