// @ts-check

import { compareNarrativeIds } from '../validator/core/id-format.mjs';
import { authoredSceneAppearanceDetails, normalizeNarrativeModel } from '../validator/core/normalize-190.mjs';

/** @param {unknown} value */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {any} pointer */
function kindFromPointer(pointer) {
  if (pointer.label === 'intent') return 'intent';
  if (pointer.label === 'delivery.script' || pointer.label.startsWith('delivery.scripts.')) return 'script';
  if (pointer.label === 'delivery.slides') return 'slides';
  const dot = typeof pointer.label === 'string' ? pointer.label.indexOf('.') : -1;
  return dot >= 0 && dot + 1 < pointer.label.length ? pointer.label.slice(dot + 1) : pointer.role;
}

/** @param {any} source */
function normalizeOutlineSource(source) {
  const slidesPointer = array(source?.pointers).find(
    (pointer) => (pointer?.label === 'delivery.slides' || pointer?.role === 'slides') && pointer.status === 'loaded',
  );
  const slides = source?.slides !== undefined ? source.slides : (slidesPointer?.content ?? null);
  if (isRecord(source?.composed)) {
    return normalizeNarrativeModel(source.composed, slides);
  }
  /** @type {Record<string, Record<string, unknown>>} */
  const documents = {};
  /** @type {Record<string, Record<string, unknown>>} */
  const scripts = {};
  /** @type {string | null} */
  let primaryLanguage = null;
  for (const pointer of array(source?.pointers)) {
    if (pointer?.status !== 'loaded' || !isRecord(pointer.content)) continue;
    const kind = kindFromPointer(pointer);
    if (kind === 'slides') continue;
    if (kind === 'script' || pointer.role === 'script' || pointer.role === 'scripts') {
      const voice = isRecord(pointer.content.voice) ? pointer.content.voice : undefined;
      const rawLang =
        typeof pointer.language === 'string' && pointer.language.length > 0
          ? pointer.language
          : typeof voice?.language === 'string' && voice.language.length > 0
            ? voice.language
            : typeof pointer.label === 'string' && pointer.label.startsWith('delivery.scripts.')
              ? pointer.label.slice('delivery.scripts.'.length)
              : String(pointer.label ?? '');
      if (!Object.hasOwn(scripts, rawLang)) {
        scripts[rawLang] = pointer.content;
      }
      if ((pointer.label === 'delivery.script' || pointer.role === 'script') && primaryLanguage === null) {
        primaryLanguage = rawLang;
      }
      continue;
    }
    if (typeof kind === 'string' && !Object.hasOwn(documents, kind)) {
      documents[kind] = pointer.content;
    }
  }
  return normalizeNarrativeModel({
    manifest: isRecord(source?.root) ? source.root : {},
    documents,
    scripts,
    primaryLanguage,
  }, slides);
}

/** @param {unknown} value */
function array(value) {
  return Array.isArray(value) ? value : [];
}

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
}

/** @param {unknown} value */
function markdown(value) {
  return text(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]~!]/gu, '\\$&');
}

/** @param {unknown} value */
function markdownParagraph(value) {
  return markdown(value)
    .replace(/^(#{1,6}|[+-])(?= |$)|^-{3,}$/u, '\\$&')
    .replace(/^(\d{1,9})([.)])(?= |$)/u, '$1\\$2');
}

/** @param {unknown} value */
function mermaid(value) {
  return text(value).replace(/["#&<>\[\]|`{}]/gu, (character) => `#${character.charCodeAt(0)};`);
}

/** @param {unknown} value */
function code(value) {
  const identifier = text(value);
  const runs = identifier.match(/`+/gu) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((run) => run.length)) + 1);
  const spacing = runs.length ? ' ' : '';
  return `${fence}${spacing}${identifier}${spacing}${fence}`;
}

/**
 * @param {any} graph
 * @param {any[]} scenes
 * @param {(identifier: string, fallback?: unknown) => string} name
 * @param {Set<string>} shown
 */
function flowchart(graph, scenes, name, shown) {
  const nodes = new Map(scenes.map((scene, index) => [scene.id, `scene${index + 1}`]));
  const lines = ['```mermaid', 'flowchart TD'];
  for (const scene of scenes) {
    lines.push(`  ${nodes.get(scene.id)}["${mermaid(name(scene.id, scene.title))}"]`);
  }
  for (const transition of array(graph.transitions)) {
    const source = nodes.get(transition?.from);
    const target = nodes.get(transition?.to);
    if (!source || !target) {
      continue;
    }
    const kind = transition.when ? 'conditional choice' : text(transition.kind);
    const label = name(transition.id, transition.label);
    lines.push(`  ${source} -->|"${mermaid([label, kind && `(${kind})`].filter(Boolean).join(' '))}"| ${target}`);
    shown.add(transition.id);
  }
  lines.push('```');
  return lines;
}

/**
 * @typedef {ReturnType<typeof import('../model-builder/index.mjs').loadAndBuildNarrativeModel>['model']} NarrativeModel
 */

/**
 * @param {string} sceneId
 * @param {NarrativeModel['relations']} relations
 * @param {Map<string, NarrativeModel['entities'][number]>} entities
 */
function collectSceneRecords(sceneId, relations, entities) {
  const claims = new Set();
  const directEvidence = new Set();
  const events = [];
  for (const relation of relations) {
    if (relation.type === 'covers_claim' && relation.source === sceneId) {
      claims.add(relation.target);
    }
    if (relation.type === 'covered_in_scene' && relation.target === sceneId) {
      claims.add(relation.source);
    }
    if (relation.type === 'covers_evidence' && relation.source === sceneId) {
      directEvidence.add(relation.target);
    }
    if (relation.type === 'used_in_scene' && relation.target === sceneId && entities.get(relation.source)?.type === 'evidence') {
      directEvidence.add(relation.source);
    }
    if (relation.type === 'occurs_in_scene' && relation.target === sceneId) {
      events.push(relation.source);
    }
  }
  const evidenceByClaim = new Map();
  for (const claim of claims) {
    const evidence = new Set();
    for (const relation of relations) {
      if (relation.type === 'backed_by_evidence' && relation.source === claim) {
        evidence.add(relation.target);
      }
      if (relation.type === 'backs_claim' && relation.target === claim) {
        evidence.add(relation.source);
      }
    }
    evidenceByClaim.set(claim, evidence);
  }
  return { evidenceByClaim, directEvidence, events };
}

/**
 * @param {ReturnType<typeof import('../model-builder/index.mjs').loadAndBuildNarrativeModel>} built
 * @param {{ language?: string, noGraph?: boolean }} options
 */
export function renderOutline({ source, model }, { language, noGraph }) {
  const normalized = normalizeOutlineSource(source);
  const intent = /** @type {any} */ (normalized.documents.intent);
  const orchestration = /** @type {any} */ (normalized.documents.scenes);
  const scriptEntries = Object.entries(normalized.documents.scripts);
  const matchedScript = language
    ? scriptEntries.find(([lang, doc]) =>
      lang.toLowerCase() === language.toLowerCase() ||
      text(/** @type {any} */ (doc)?.voice?.language).toLowerCase() === language.toLowerCase())?.[1]
    : undefined;
  const script = /** @type {any} */ (matchedScript)?.script;
  const titles = new Map(array(script?.record_titles).map((entry) => [entry?.target_ref, text(entry?.title)]));
  const endingTitles = new Map(array(script?.ending_labels).map((entry) => [entry?.ending_code, text(entry?.text)]));
  const entities = new Map(model.entities.map((entity) => [entity.id, entity]));
  const shown = new Set();

  /** @param {string} identifier @param {unknown} [fallback] */
  const name = (identifier, fallback) => titles.get(identifier) || text(fallback) || text(entities.get(identifier)?.name);
  /** @param {string} identifier @param {unknown} [fallback] */
  const reference = (identifier, fallback) =>
    [markdown(name(identifier, fallback)), identifier && code(identifier)].filter(Boolean).join(' ');
  /** @param {string} identifier */
  const showRecord = (identifier) => {
    shown.add(identifier);
    return reference(identifier);
  };

  const title = text(script?.title) || source.name || 'Narrative outline';
  shown.add(source.id);
  const heading = [markdown(title), source.id && code(source.id)].filter(Boolean).join(' ');
  const lines = [`# ${heading}`];
  if (intent?.topic_statement) {
    lines.push('', markdownParagraph(intent.topic_statement));
  }
  if (intent?.audience) {
    const audience = [intent.audience.level, ...array(intent.audience.roles)].map(markdown).filter(Boolean);
    if (audience.length > 0) {
      lines.push('', `**Audience**: ${audience.join(', ')}`);
    }
  }
  const goals = array(intent?.goals).filter((goal) => goal?.id);
  if (goals.length > 0) {
    lines.push('', '## Goals', '', ...goals.map((goal) => `- ${showRecord(goal.id)}`));
  }

  const scenes = array(orchestration?.scenes).filter((scene) => scene?.id);
  const graph = orchestration?.graph;
  const drawGraph = graph && !noGraph && scenes.length > 0;
  // The cast of a scene stands in the order in which the model lists its characters.
  const characterRanks = new Map(model.entities
    .filter((entity) => entity.type === 'character')
    .map((entity, index) => [entity.id, index]));
  /** @param {readonly string[] | null | undefined} transitionIds */
  const transitionQualifier = (transitionIds) => {
    const routes = array(transitionIds).map(showRecord);
    return routes.length > 0 ? ` on ${routes.join(' or ')}` : '';
  };

  lines.push('', '## Scenes');
  if (scenes.length === 0) {
    lines.push('', 'No scenes are modeled.');
  }
  if (!drawGraph && scenes.length > 0) {
    lines.push('');
  }
  for (const [index, scene] of scenes.entries()) {
    const sceneName = showRecord(scene.id);
    const role = scene.role ? `**Role**: ${markdown(scene.role)}` : '';
    const details = [];
    if (scene.idea) {
      details.push(`**Idea**: ${markdown(scene.idea)}`);
    }
    const { evidenceByClaim, directEvidence, events } = collectSceneRecords(scene.id, model.relations, entities);
    for (const [claim, evidence] of evidenceByClaim) {
      const support = [...evidence].sort(compareNarrativeIds).map(showRecord);
      const citation = support.length > 0 ? `. **Supporting evidence**: ${support.join(', ')}` : '';
      details.push(`**Claim**: ${showRecord(claim)}${citation}`);
    }
    if (directEvidence.size > 0) {
      details.push(`**Scene evidence**: ${[...directEvidence].map(showRecord).join(', ')}`);
    }
    const normalizedScene = normalized.scenes[scene.id];
    const sceneAppearances = array(normalizedScene?.appearances)
      .filter((appearance) => characterRanks.has(appearance.characterId))
      .sort((left, right) =>
        Number(characterRanks.get(left.characterId)) - Number(characterRanks.get(right.characterId)));
    const authoredAppearances = authoredSceneAppearanceDetails(scene);
    for (const appearance of sceneAppearances) {
      const authored = authoredAppearances[appearance.index];
      const presenceValue = authored?.presence ?? appearance.strongest;
      const presence = presenceValue ? ` (${markdown(presenceValue.replaceAll('_', ' '))})` : '';
      details.push(`**Cast**: ${showRecord(appearance.characterId)}${presence}${transitionQualifier(authored?.onTransitions)}`);
    }
    for (const event of events) {
      details.push(`**Event**: ${showRecord(event)}${transitionQualifier(entities.get(event)?.data?.on_transitions)}`);
    }
    if (drawGraph) {
      lines.push('', `### ${sceneName}`);
      if (role || details.length) {
        lines.push('', ...[role, ...details].filter(Boolean).map((detail) => `- ${detail}`));
      }
    } else {
      const marker = `${index + 1}. `;
      lines.push(`${marker}${sceneName}${role ? ` (${role})` : ''}`);
      const indent = ' '.repeat(marker.length);
      lines.push(...details.map((detail) => `${indent}- ${detail}`));
    }
  }

  const endings = array(graph?.endings).filter((ending) => ending?.scene_id);
  if (graph && (drawGraph || endings.length > 0 || graph.entry)) {
    lines.push('', drawGraph ? '## Choices and endings' : '## Entry and endings', '');
    if (graph.entry) {
      lines.push(`**Entry**: ${reference(graph.entry)}`, '');
    }
    if (drawGraph) {
      lines.push(...flowchart(graph, scenes, name, shown), '');
    }
    for (const ending of endings) {
      const label = endingTitles.get(ending.code) || ending.label;
      const endingName = [markdown(label), ending.code && code(ending.code)].filter(Boolean).join(' ');
      lines.push(`- **Ending**: ${endingName} at ${reference(ending.scene_id)}`);
    }
    if (lines.at(-1) === '') {
      lines.pop();
    }
  }

  const inventory = new Map();
  for (const entity of model.entities) {
    const count = inventory.get(entity.type) ?? { modeled: 0, omitted: 0 };
    count.modeled += 1;
    count.omitted += Number(!shown.has(entity.id));
    inventory.set(entity.type, count);
  }
  const supplemental = [
    ['delivery_script', scriptEntries.length],
    ['story_decision', array(graph?.decisions).length],
    ['story_state_variable', Object.keys(graph?.state ?? {}).length],
  ];
  for (const [type, count] of supplemental) {
    inventory.set(type, { modeled: count, omitted: count });
  }

  lines.push('', '## Not shown', '');
  lines.push('Counts cover indexed model records, delivery scripts, story decisions and state variables. Listed types have at least one omitted record.', '');
  const omittedTypes = [...inventory.keys()].sort().filter((type) => inventory.get(type).omitted > 0);
  if (omittedTypes.length === 0) {
    lines.push('Every counted record is shown.');
  } else {
    lines.push('| Record type | Modeled | Omitted |', '| --- | ---: | ---: |');
    for (const type of omittedTypes) {
      const { modeled, omitted } = inventory.get(type);
      lines.push(`| ${type.replaceAll('_', ' ')} | ${modeled} | ${omitted} |`);
    }
  }

  return `${lines.join('\n')}\n`;
}
