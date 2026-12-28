// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Release guard for thread roles, groups and membership, subjects of a fact, false beliefs,
// headings inside a scene, unnamed voices, alleged events, objective results and promise answers.

import { forEachRecord, isRecord, visitScreenplayBlocks } from './screenplay-blocks.mjs';
import { releaseAtLeast } from './suite-releases.mjs';

const MIN_RELEASE = '1.8.15';
const STORYWORLD = 'knowledge.storyworld';
const SCENES = 'orchestration.scenes';
const SCREENPLAY = 'orchestration.screenplay';
const VARIANTS = 'delivery.variants';
const MEMBERSHIP_KINDS = ['member_of', 'leads'];

/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ content?: unknown, location: { file: string } }} Pointer */

/**
 * Core already requires a speech immediately after a parenthetical. The portable check covers
 * the heading introduced in this release and preserves earlier portable verdicts.
 * @param {unknown} release
 * @param {Pointer | undefined} screenplay
 * @returns {ReturnType<typeof collectFeatureChecks>}
 */
export function collectPortableHeadingAdjacencyFindings(release, screenplay) {
  if (!releaseAtLeast(release, MIN_RELEASE) || !isRecord(screenplay?.content)) return [];
  /** @type {ReturnType<typeof collectFeatureChecks>} */
  const findings = [];
  visitScreenplayBlocks(screenplay.content, (block, pointer, scene, segment) => {
    if (block.kind !== 'heading') return;
    const blocks = (segment ?? scene.row).blocks;
    const indexStart = pointer.lastIndexOf('/') + 1;
    const index = Number(pointer.slice(indexStart));
    const previous = Array.isArray(blocks) ? blocks[index - 1] : undefined;
    if (previous?.kind !== 'parenthetical') return;
    const path = toYamlPath(`${pointer.slice(0, indexStart)}${index - 1}`);
    findings.push({
      layer: 'screenplay', code: 'screenplay_parenthetical_without_speech', severity: 'error',
      file: screenplay.location.file, path, pointerLabel: SCREENPLAY, section: 'cross',
      message: `${SCREENPLAY}.${path}: parenthetical ${previous.id ?? '?'} must be followed by a speech, found a heading`,
    });
  });
  return findings;
}

/** @param {unknown} label */
function isScriptLabel(label) {
  return typeof label === 'string' && /^delivery\.script(?:$|s\[)/u.test(label);
}

/** @param {Row} block A speech that names nobody and prints no film line. */
function isUnnamedSpeech(block) {
  return block.kind === 'speech'
    && !['speaker_ref', 'speaker_refs', 'line_ref'].some((field) => Object.hasOwn(block, field));
}

/**
 * Refuse every use of these features in a model whose declared release is older or missing.
 * A speech without a speaker stays a warning in compat mode before stage annotations, where the
 * schema of those releases already reports it as one.
 * @param {unknown} release
 * @param {ReadonlyMap<string, Pointer>} pointers
 * @param {{ mode: 'strict' | 'compat', stageSupported: boolean }} policy
 */
export function collectFeatureReleaseFindings(release, pointers, policy) {
  if (releaseAtLeast(release, MIN_RELEASE)) {
    return [];
  }
  const pin = typeof release === 'string' ? `declared schemaVersion '${release}'` : 'missing schemaVersion';
  /** @type {ReturnType<typeof import('./feature-release.mjs').collectFeatureReleaseFindings>} */
  const findings = [];
  /** @param {string} label @param {string} path @param {string} feature @param {boolean} [warn] */
  const add = (label, path, feature, warn = false) => {
    findings.push({
      code: 'release_feature_unsupported',
      severity: warn ? 'warning' : 'error',
      layer: 'structure',
      section: warn ? 'warnings' : 'cross',
      file: pointers.get(label)?.location.file ?? '',
      pointerLabel: label,
      path,
      message: `${feature} requires schemaVersion ${MIN_RELEASE} or newer (${pin}).`,
    });
  };
  /** @param {string} label @param {Row} row @param {string} path @param {string[]} fields */
  const checkFields = (label, row, path, fields) => {
    for (const field of fields) {
      if (Object.hasOwn(row, field)) {
        add(label, `${path}/${field}`, field);
      }
    }
  };
  /** @param {string} label @param {Row} row @param {string} path @param {string} field @param {string[]} values */
  const checkValue = (label, row, path, field, values) => {
    const value = row[field];
    if (typeof value === 'string' && values.includes(value)) {
      add(label, `${path}/${field}`, `${field} '${value}'`);
    }
  };
  /** @param {string} label @param {Row} block @param {string} path */
  const checkBlock = (label, block, path) => {
    checkValue(label, block, path, 'kind', ['heading']);
    checkFields(label, block, path, ['setting', 'speaker_member']);
    if (isUnnamedSpeech(block)) {
      add(label, path, 'A speech without a speaker', policy.mode === 'compat' && !policy.stageSupported);
    }
  };
  /** @param {string} label @returns {Row | undefined} */
  const read = (label) => {
    const content = pointers.get(label)?.content;
    return isRecord(content) ? content : undefined;
  };

  const story = read(STORYWORLD);
  forEachRecord(story?.characters, '/characters', (character, path) => {
    checkFields(STORYWORLD, character, path, ['is_group']);
    forEachRecord(character.name_forms, `${path}/name_forms`, (form, formPath) => {
      checkValue(STORYWORLD, form, formPath, 'kind', ['full']);
    });
  });
  forEachRecord(story?.character_relations, '/character_relations', (relation, path) => {
    checkValue(STORYWORLD, relation, path, 'kind', MEMBERSHIP_KINDS);
    checkFields(STORYWORLD, relation, path, ['starts_with_event_ref', 'ends_with_event_ref']);
  });
  forEachRecord(story?.story_events, '/story_events', (event, path) => {
    checkValue(STORYWORLD, event, path, 'modality', ['alleged']);
    checkFields(STORYWORLD, event, path, ['false_beliefs']);
  });
  forEachRecord(story?.story_facts, '/story_facts', (fact, path) => {
    checkFields(STORYWORLD, fact, path, ['about_character_refs']);
  });

  const scenes = read(SCENES);
  forEachRecord(scenes?.plot_threads, '/plot_threads', (thread, path) => {
    checkFields(SCENES, thread, path, ['role']);
  });
  forEachRecord(scenes?.dramatic_promises, '/dramatic_promises', (promise, path) => {
    checkFields(SCENES, promise, path, ['answer_fact_ref']);
  });
  forEachRecord(scenes?.scenes, '/scenes', (scene, scenePath) => {
    forEachRecord(scene.scene_intents, `${scenePath}/scene_intents`, (intent, path) => {
      checkFields(SCENES, intent, path, ['objective_result', 'obstacle']);
    });
  });

  visitScreenplayBlocks(read(SCREENPLAY), (block, path) => checkBlock(SCREENPLAY, block, path));
  forEachRecord(read(VARIANTS)?.variants, '/variants', (variant, variantPath) => {
    const edits = isRecord(variant.scene_selection) ? variant.scene_selection.block_edits : undefined;
    forEachRecord(edits, `${variantPath}/scene_selection/block_edits`, (edit, editPath) => {
      forEachRecord(edit.blocks, `${editPath}/blocks`, (block, path) => checkBlock(VARIANTS, block, path));
    });
  });

  for (const label of pointers.keys()) {
    if (!isScriptLabel(label)) {
      continue;
    }
    const script = read(label)?.script;
    if (!isRecord(script)) {
      continue;
    }
    forEachRecord(script.screenplay, '/script/screenplay', (words, path) => {
      checkFields(label, words, path, ['speaker_cue']);
    });
    forEachRecord(script.character_wording, '/script/character_wording', (wording, path) => {
      checkFields(label, wording, path, ['member_cue']);
    });
  }
  return findings;
}

/**
 * Fields whose every schema error concerns one of these features, by the file that holds them.
 * @type {Record<string, RegExp>}
 */
const FEATURE_PATHS = {
  [STORYWORLD]: /^\/(?:characters\/\d+\/is_group|character_relations\/\d+\/(?:starts|ends)_with_event_ref|story_facts\/\d+\/about_character_refs|story_events\/\d+\/false_beliefs)(?:\/|$)/u,
  [SCENES]: /^\/(?:plot_threads\/\d+\/role|dramatic_promises\/\d+\/answer_fact_ref|scenes\/\d+\/scene_intents\/\d+\/(?:objective_result|obstacle))$/u,
};
const SCRIPT_FEATURE_PATH = /^\/script\/(?:screenplay\/\d+\/speaker_cue|character_wording\/\d+\/member_cue)$/u;

/**
 * Records in which a feature changes what an older field may hold. An error at the matched path
 * concerns the feature when the record uses it.
 * @type {readonly { label: string, path: RegExp, uses: (record: Row) => boolean }[]}
 */
const FEATURE_RECORDS = [
  {
    label: STORYWORLD,
    path: /^(\/character_relations\/\d+)\/(?:shifts_in_scene_ref|on_transitions)$/u,
    uses: (relation) => typeof relation.kind === 'string' && MEMBERSHIP_KINDS.includes(relation.kind),
  },
  {
    label: STORYWORLD,
    path: /^(\/story_events\/\d+)\/object_effects$/u,
    uses: (event) => event.modality === 'alleged',
  },
  {
    label: SCENES,
    path: /^(\/dramatic_promises\/\d+)\/expectation$/u,
    uses: (promise) => Object.hasOwn(promise, 'answer_fact_ref'),
  },
  {
    label: SCREENPLAY,
    path: /^(\/scenes\/\d+(?:\/segments\/\d+)?\/blocks\/\d+)(?:\/|$)/u,
    uses: (block) => block.kind === 'heading'
      || Object.hasOwn(block, 'setting') || Object.hasOwn(block, 'speaker_member'),
  },
];

/** @param {unknown} document @param {string} pointer */
function readAt(document, pointer) {
  let value = document;
  for (const key of pointer.split('/').slice(1)) {
    value = value !== null && typeof value === 'object' ? /** @type {Row} */ (value)[key] : undefined;
  }
  return value;
}

/**
 * Tell a schema error about one of these features from an older one, so compat mode keeps it an error.
 * @param {unknown} release
 * @param {{ pointerLabel?: string, path: string }} finding
 * @param {ReadonlyMap<string, Pointer>} pointers
 */
export function isFeatureSchemaError(release, finding, pointers) {
  const { pointerLabel: label, path } = finding;
  if (label === undefined || !releaseAtLeast(release, MIN_RELEASE)) {
    return false;
  }
  if (isScriptLabel(label)) {
    return SCRIPT_FEATURE_PATH.test(path);
  }
  if (Object.hasOwn(FEATURE_PATHS, label) && FEATURE_PATHS[label].test(path)) {
    return true;
  }
  return FEATURE_RECORDS.some((entry) => {
    const recordPath = entry.label === label ? entry.path.exec(path)?.[1] : undefined;
    if (recordPath === undefined) {
      return false;
    }
    const record = readAt(pointers.get(label)?.content, recordPath);
    return isRecord(record) && entry.uses(record);
  });
}

const PLAYED_KINDS = new Set(['action', 'speech', 'parenthetical']);

/** @param {unknown} value @returns {string | null} */
const nonEmpty = (value) => (typeof value === 'string' && value.length > 0 ? value : null);

/** @param {unknown} value @returns {string[]} */
const nonEmptyStrings = (value) => (Array.isArray(value)
  ? value.filter(/** @returns {value is string} */ (item) => typeof item === 'string' && item.length > 0)
  : []);

/** @param {Row} block */
const hasCastSpeaker = (block) =>
  Object.hasOwn(block, 'speaker_ref') || Object.hasOwn(block, 'speaker_refs') || Object.hasOwn(block, 'line_ref');

/** @param {string} pointer */
const toYamlPath = (pointer) => pointer.slice(1).replace(/\/(\d+)/gu, '[$1]').replaceAll('/', '.');

/**
 * Static reference, group, heading, cue and same-event contradiction checks for 1.8.15+ models.
 * Runs only on releases that support these features so older models keep their exact verdict.
 * @param {unknown} release
 * @param {ReadonlyMap<string, Pointer>} pointers
 * @param {readonly { id: string, entityType: string }[]} entityOccurrences
 * @param {(targetId: string) => boolean} [shouldWithholdMissingReference]
 */
export function collectFeatureChecks(release, pointers, entityOccurrences, shouldWithholdMissingReference) {
  if (!releaseAtLeast(release, MIN_RELEASE)) {
    return [];
  }
  /** @type {Array<{
   *   layer: 'reference' | 'storyworld' | 'screenplay',
   *   code: string,
   *   severity: 'error' | 'warning',
   *   file: string,
   *   path: string,
   *   pointerLabel: string,
   *   section: 'cross' | 'warnings',
   *   message: string,
   * }>} */
  const findings = [];
  /** @type {Map<string, Set<string>>} */
  const kindsById = new Map();
  /** @type {Map<string, number>} */
  const countByKindAndId = new Map();
  for (const { id, entityType } of entityOccurrences) {
    let kinds = kindsById.get(id);
    if (!kinds) {
      kinds = new Set();
      kindsById.set(id, kinds);
    }
    kinds.add(entityType);
    const key = `${entityType}\u0000${id}`;
    countByKindAndId.set(key, (countByKindAndId.get(key) ?? 0) + 1);
  }

  /**
   * @param {'reference' | 'storyworld' | 'screenplay'} layer
   * @param {string} code
   * @param {'error' | 'warning'} severity
   * @param {string} label
   * @param {string} path
   * @param {string} message
   */
  const push = (layer, code, severity, label, path, message) => {
    findings.push({
      layer, code, severity, path, pointerLabel: label,
      file: pointers.get(label)?.location.file ?? label,
      section: severity === 'warning' ? 'warnings' : 'cross',
      message,
    });
  };

  /**
   * @param {unknown} rawTarget
   * @param {string} expectedKind
   * @param {string} label
   * @param {string} yamlPath
   * @returns {string | null}
   */
  const checkRef = (rawTarget, expectedKind, label, yamlPath) => {
    const target = nonEmpty(rawTarget);
    if (target === null) return null;
    const count = countByKindAndId.get(`${expectedKind}\u0000${target}`) ?? 0;
    if (count === 1) return target;
    const loc = `${label}.${yamlPath.replace(/(\[\d+\])\./gu, '.$1.')}`;
    if (count > 1) {
      push('reference', 'ambiguous_reference', 'error', label, yamlPath,
        `Ambiguous reference '${target}' (${expectedKind}) at ${loc}`);
      return null;
    }
    const actualKinds = kindsById.get(target);
    if (actualKinds && actualKinds.size > 0) {
      push('reference', 'invalid_reference_kind', 'error', label, yamlPath,
        `Invalid reference '${target}' at ${loc}: expected ${expectedKind}, found ${[...actualKinds].sort().join(', ')}`);
      return null;
    }
    if (shouldWithholdMissingReference?.(target)) return null;
    push('reference', 'missing_reference', 'error', label, yamlPath,
      `Missing reference '${target}' (${expectedKind}) at ${loc}`);
    return null;
  };

  /** @param {string} label @returns {Row | undefined} */
  const read = (label) => {
    const content = pointers.get(label)?.content;
    return isRecord(content) ? content : undefined;
  };

  const story = read(STORYWORLD);
  const knownCharacters = new Set();
  const groupCharacters = new Set();
  /** @param {unknown} rawId @param {'storyworld' | 'screenplay'} layer @param {string} code @param {string} label @param {string} path */
  const requireGroup = (rawId, layer, code, label, path) => {
    const id = nonEmpty(rawId);
    if (id !== null && knownCharacters.has(id) && !groupCharacters.has(id)) {
      push(layer, code, 'error', label, path, `${label}.${path}: '${id}' is not marked is_group: true`);
    }
  };

  if (story) {
    forEachRecord(story.characters, '', (raw) => {
      const id = nonEmpty(raw.id);
      if (id === null || (countByKindAndId.get(`character\u0000${id}`) ?? 0) !== 1) return;
      knownCharacters.add(id);
      if (raw.is_group === true) groupCharacters.add(id);
    });

    forEachRecord(story.character_relations, '/character_relations', (raw, pointer) => {
      const kind = nonEmpty(raw.kind);
      if (kind === null || !MEMBERSHIP_KINDS.includes(kind)) return;
      const basePath = toYamlPath(pointer);
      requireGroup(raw.to_character_ref, 'storyworld', 'membership_target_not_group', STORYWORLD, `${basePath}.to_character_ref`);
      const startRef = checkRef(raw.starts_with_event_ref, 'story_event', STORYWORLD, `${basePath}.starts_with_event_ref`);
      const endRef = checkRef(raw.ends_with_event_ref, 'story_event', STORYWORLD, `${basePath}.ends_with_event_ref`);
      if (startRef !== null && startRef === endRef) {
        push('storyworld', 'membership_ends_before_it_starts', 'warning', STORYWORLD, `${basePath}.ends_with_event_ref`,
          `Storyworld: relation '${nonEmpty(raw.id) ?? basePath}' starts and ends on the same event '${startRef}'`);
      }
    });

    forEachRecord(story.story_facts, '/story_facts', (raw, pointer) => {
      const basePath = toYamlPath(pointer);
      if (Array.isArray(raw.about_character_refs)) {
        raw.about_character_refs.forEach((chrRef, refIndex) => {
          checkRef(chrRef, 'character', STORYWORLD, `${basePath}.about_character_refs[${refIndex}]`);
        });
      }
    });

    forEachRecord(story.story_events, '/story_events', (raw, pointer) => {
      if (!Array.isArray(raw.false_beliefs)) return;
      const basePath = toYamlPath(pointer);
      const eventLabel = nonEmpty(raw.id) ?? basePath;
      /** @type {Map<string, Set<string>>} */
      const revealedByFact = new Map();
      forEachRecord(raw.reveals_facts, '', (reveal) => {
        const factRef = nonEmpty(reveal.fact_ref);
        if (factRef === null) return;
        let bucket = revealedByFact.get(factRef);
        if (!bucket) {
          bucket = new Set();
          revealedByFact.set(factRef, bucket);
        }
        if (reveal.audience === true) bucket.add('audience');
        for (const chr of nonEmptyStrings(reveal.character_refs)) bucket.add(chr);
      });

      /** @type {Map<string, Set<string>>} */
      const beliefRecipients = new Map();
      forEachRecord(raw.false_beliefs, `${pointer}/false_beliefs`, (entry, entryPointer) => {
        const entryPath = toYamlPath(entryPointer);
        checkRef(entry.fact_ref, 'story_fact', STORYWORLD, `${entryPath}.fact_ref`);
        if (Array.isArray(entry.character_refs)) {
          entry.character_refs.forEach((chrRef, chrIndex) => {
            checkRef(chrRef, 'character', STORYWORLD, `${entryPath}.character_refs[${chrIndex}]`);
          });
        }
        const factRef = nonEmpty(entry.fact_ref);
        if (factRef === null) return;
        const recipients = [
          ...(entry.audience === true ? ['audience'] : []),
          ...nonEmptyStrings(entry.character_refs),
        ];
        const revealed = revealedByFact.get(factRef);
        const conflicts = revealed ? recipients.filter((recipient) => revealed.has(recipient)) : [];
        if (conflicts.length > 0) {
          push('storyworld', 'false_belief_with_reveal', 'error', STORYWORLD, entryPath,
            `Storyworld: event '${eventLabel}' reveals '${factRef}' and misleads ${conflicts.join(', ')} about it`);
        }
        let seen = beliefRecipients.get(factRef);
        if (!seen) {
          seen = new Set();
          beliefRecipients.set(factRef, seen);
        }
        const duplicate = recipients.find((recipient) => seen.has(recipient));
        if (duplicate !== undefined) {
          push('storyworld', 'fact_listed_twice', 'warning', STORYWORLD, `${entryPath}.fact_ref`,
            `Storyworld: event '${eventLabel}' lists a false belief about '${factRef}' twice for ${duplicate}`);
        }
        for (const recipient of recipients) seen.add(recipient);
      });
    });
  }

  forEachRecord(read(SCENES)?.dramatic_promises, '/dramatic_promises', (raw, pointer) => {
    checkRef(raw.answer_fact_ref, 'story_fact', SCENES, `${toYamlPath(pointer)}.answer_fact_ref`);
  });

  /** @typedef {{ id: string, kind: string, path: string, segment: string | null, fromVariant: boolean }} BlockItem */
  /** @type {Map<string, Array<{ kind: string, hasSpeaker: boolean }>>} */
  const blocksById = new Map();
  /** @type {Map<string, BlockItem[]>} */
  const baseScenes = new Map();

  /** @param {Row} block @param {string} blockPath @param {string} label */
  const inspectBlock = (block, blockPath, label) => {
    const id = nonEmpty(block.id);
    const kind = nonEmpty(block.kind);
    if (id !== null && kind !== null) {
      const list = blocksById.get(id) ?? [];
      list.push({ kind, hasSpeaker: hasCastSpeaker(block) });
      blocksById.set(id, list);
    }
    if (isRecord(block.setting)) {
      checkRef(block.setting.location_ref, 'location', label, `${blockPath}.setting.location_ref`);
    }
    if (Object.hasOwn(block, 'speaker_member')) {
      requireGroup(block.speaker_ref, 'screenplay', 'speaker_member_without_group', label, `${blockPath}.speaker_member`);
    }
  };

  /** @param {readonly BlockItem[]} list @param {boolean} onlyVariant @param {string} label */
  const checkHeadings = (list, onlyVariant, label) => {
    for (let index = 0; index < list.length; index += 1) {
      const block = list[index];
      if (block.kind !== 'heading' || (onlyVariant && !block.fromVariant)) continue;
      if (index === 0) {
        push('screenplay', 'screenplay_heading_without_content', 'error', label, block.path,
          `${label}.${block.path}: heading ${block.id} cannot open a scene`);
        continue;
      }
      let hasPlayed = false;
      for (let cursor = index + 1; cursor < list.length && list[cursor].kind !== 'heading'; cursor += 1) {
        if (PLAYED_KINDS.has(list[cursor].kind)) {
          hasPlayed = true;
          break;
        }
      }
      if (!hasPlayed) {
        push('screenplay', 'screenplay_heading_without_content', 'error', label, block.path,
          `${label}.${block.path}: heading ${block.id} has no played content under it`);
      }
    }
  };

  /** @type {Map<string, { sceneId: string | null, blocks: BlockItem[] }>} */
  const sceneListsByPath = new Map();
  visitScreenplayBlocks(read(SCREENPLAY), (rawBlock, pointer, scene, segment) => {
    const blockPath = toYamlPath(pointer);
    inspectBlock(rawBlock, blockPath, SCREENPLAY);
    const id = nonEmpty(rawBlock.id);
    const kind = nonEmpty(rawBlock.kind);
    if (id === null || kind === null) return;
    let bucket = sceneListsByPath.get(scene.path);
    if (!bucket) {
      bucket = { sceneId: nonEmpty(scene.row.scene_ref), blocks: [] };
      sceneListsByPath.set(scene.path, bucket);
    }
    bucket.blocks.push({ id, kind, path: blockPath, segment: nonEmpty(segment?.id), fromVariant: false });
  });
  for (const { sceneId, blocks } of sceneListsByPath.values()) {
    checkHeadings(blocks, false, SCREENPLAY);
    if (sceneId !== null && !baseScenes.has(sceneId)) baseScenes.set(sceneId, blocks);
  }

  forEachRecord(read(VARIANTS)?.variants, '/variants', (variant, variantPointer) => {
    const selection = isRecord(variant.scene_selection) ? variant.scene_selection : undefined;
    /** @type {Map<string, Array<{ targets: string[], blocks: BlockItem[] }>>} */
    const replaceByScene = new Map();
    forEachRecord(selection?.block_edits, `${variantPointer}/scene_selection/block_edits`, (edit, editPointer) => {
      if (edit.operation !== 'replace') return;
      /** @type {BlockItem[]} */
      const editBlocks = [];
      forEachRecord(edit.blocks, `${editPointer}/blocks`, (rawBlock, blockPointer) => {
        const blockPath = toYamlPath(blockPointer);
        inspectBlock(rawBlock, blockPath, VARIANTS);
        const id = nonEmpty(rawBlock.id);
        const kind = nonEmpty(rawBlock.kind);
        if (id !== null && kind !== null) {
          editBlocks.push({ id, kind, path: blockPath, segment: null, fromVariant: true });
        }
      });
      const sceneId = nonEmpty(edit.scene_ref);
      if (sceneId === null) return;
      const list = replaceByScene.get(sceneId) ?? [];
      list.push({ targets: nonEmptyStrings(edit.target_refs), blocks: editBlocks });
      replaceByScene.set(sceneId, list);
    });

    for (const [sceneId, sceneEdits] of replaceByScene) {
      if (!sceneEdits.some((edit) => edit.blocks.some((block) => block.kind === 'heading'))) continue;
      const baseList = baseScenes.get(sceneId);
      if (!baseList || baseList.length === 0) continue;
      const positions = new Map(baseList.map((block, index) => [block.id, index]));
      const removed = new Set();
      /** @type {Map<string, BlockItem[]>} */
      const insertions = new Map();
      for (const edit of sceneEdits) {
        if (edit.targets.length === 0 || new Set(edit.targets).size !== edit.targets.length) continue;
        const targetPositions = edit.targets.map((id) => positions.get(id));
        if (targetPositions.some((pos) => pos === undefined)) continue;
        const indices = /** @type {number[]} */ (targetPositions);
        if (indices.some((pos, offset) => pos !== indices[0] + offset || baseList[pos].segment !== baseList[indices[0]].segment)) continue;
        if (edit.targets.some((id) => removed.has(id))) continue;
        for (const id of edit.targets) removed.add(id);
        insertions.set(edit.targets[0], edit.blocks);
      }
      const effective = baseList.flatMap((block) => insertions.get(block.id) ?? (removed.has(block.id) ? [] : [block]));
      checkHeadings(effective, true, VARIANTS);
    }
  });

  const checkedScriptFiles = new Set();
  for (const label of pointers.keys()) {
    if (!isScriptLabel(label)) continue;
    const scriptFile = pointers.get(label)?.location.file ?? label;
    if (checkedScriptFiles.has(scriptFile)) continue;
    const script = read(label)?.script;
    if (!isRecord(script)) continue;
    checkedScriptFiles.add(scriptFile);

    forEachRecord(script.character_wording, '/script/character_wording', (wording, pointer) => {
      if (Object.hasOwn(wording, 'member_cue')) {
        requireGroup(wording.character_ref, 'screenplay', 'member_cue_without_group', label, `${toYamlPath(pointer)}.member_cue`);
      }
    });

    forEachRecord(script.screenplay, '/script/screenplay', (entry, pointer) => {
      const blockRef = nonEmpty(entry.block_ref);
      const decls = blockRef !== null ? blocksById.get(blockRef) : undefined;
      if (!decls || decls.length === 0) return;
      const entryPath = toYamlPath(pointer);
      if (decls.some((decl) => decl.kind === 'heading')) {
        push('screenplay', 'screenplay_heading_has_words', 'error', label, entryPath,
          `${label}.${entryPath}: heading '${blockRef}' must not have a script entry`);
        return;
      }
      const isUnnamed = decls.some((decl) => decl.kind === 'speech' && !decl.hasSpeaker);
      const hasCue = typeof entry.speaker_cue === 'string' && /\S/u.test(entry.speaker_cue);
      if (isUnnamed && !hasCue) {
        push('screenplay', 'speaker_cue_missing', 'error', label, entryPath,
          `${label}.${entryPath}: speech '${blockRef}' without a speaker needs a speaker_cue`);
      } else if (decls.some((decl) => decl.kind === 'speech' && decl.hasSpeaker) && Object.hasOwn(entry, 'speaker_cue')) {
        push('screenplay', 'speaker_cue_with_cast_speaker', 'error', label, entryPath,
          `${label}.${entryPath}: speech '${blockRef}' names a speaker and must not carry speaker_cue`);
      } else if (Object.hasOwn(entry, 'speaker_cue') && decls.every((decl) => decl.kind !== 'speech')) {
        push('screenplay', 'speaker_cue_without_speech', 'error', label, entryPath,
          `${label}.${entryPath}: remove speaker_cue from '${blockRef}'. Cues belong on unnamed speeches.`);
      }
    });
  }

  return findings;
}
