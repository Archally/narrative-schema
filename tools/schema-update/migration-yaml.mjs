// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import YAML from 'yaml';

export function findPair(map, key) {
  return map.items.find((pair) => (YAML.isScalar(pair.key) ? pair.key.value : pair.key) === key);
}

export function commentLines(node, deep = true) {
  const lines = [];
  const collect = (item) => {
    for (const comment of [item?.commentBefore, item?.comment]) {
      if (typeof comment === 'string') lines.push(...comment.split('\n').filter((line) => line !== ''));
    }
  };
  if (YAML.isDocument(node) || !deep) collect(node);
  if (deep) YAML.visit(node, (_, item) => collect(item));
  return lines;
}

export function transferComments(from, to, { deep = true, after = false } = {}) {
  const lines = commentLines(from, deep);
  if (lines.length === 0) return;
  const property = after ? 'comment' : 'commentBefore';
  to[property] = [to[property], ...lines].filter((line) => line != null).join('\n');
}

// The parser gives a list the comment above its first row and the one below its
// last row. Hand both to those rows before a row leaves the list. A comment
// that a blank line separates from the first row stays with the list.
export function bindBoundaryComments(sequence) {
  if (sequence.flow || sequence.items.length === 0) return;
  const first = sequence.items[0];
  const last = sequence.items.at(-1);
  const before = sequence.commentBefore;
  if (before && YAML.isNode(first) && !before.endsWith('\n')) {
    const blank = before.lastIndexOf('\n\n');
    first.commentBefore = [before.slice(blank < 0 ? 0 : blank + 2), first.commentBefore].filter(Boolean).join('\n');
    sequence.commentBefore = blank < 0 ? undefined : before.slice(0, blank + 1);
  }
  if (sequence.comment && YAML.isNode(last)) {
    last.comment = [last.comment, sequence.comment].filter(Boolean).join('\n');
    sequence.comment = undefined;
  }
}

// A block scalar cannot stand inside a flow collection.
export function expandFlowAroundBlockText(document) {
  YAML.visit(document, {
    Scalar(_, node, ancestors) {
      if (node.type !== 'BLOCK_LITERAL' && node.type !== 'BLOCK_FOLDED') return;
      for (const ancestor of ancestors) if (YAML.isCollection(ancestor)) ancestor.flow = false;
    },
  });
}

// Compare the styles of real scalar nodes across serialization. New untyped
// nodes let the emitter choose their style.
export function scalarStyles(document) {
  const styles = new Map();
  YAML.visit(document, {
    Scalar(_, node, ancestors) {
      const pair = ancestors.at(-1);
      const isKey = YAML.isPair(pair) && pair.key === node;
      if (!isKey && ((node.type && node.type !== 'PLAIN') || node.format)) {
        const key = JSON.stringify([node.value, node.type, node.format]);
        styles.set(key, (styles.get(key) ?? 0) + 1);
      }
    },
  });
  return styles;
}

export function setMapKey(doc, map, key, value, { flow } = {}) {
  const existing = findPair(map, key);
  if (YAML.isScalar(existing?.value) && !YAML.isNode(value) && typeof value === 'string') {
    existing.value.value = value;
    return;
  }
  const node = YAML.isNode(value) ? value : doc.createNode(value);
  if (flow && YAML.isCollection(node)) node.flow = true;
  if (existing) {
    transferComments(existing.value, node);
    existing.value = node;
  } else {
    map.items.push(doc.createPair(key, node));
  }
}

export function deleteMapKey(map, key, commentTarget = map) {
  const pair = findPair(map, key);
  if (!pair) return false;
  transferComments(pair, commentTarget, { after: commentTarget === map });
  map.items.splice(map.items.indexOf(pair), 1);
  return true;
}

export function replaceSequence(doc, seq, values) {
  const items = seq.items;
  seq.items = values.map((value) => {
    const index = items.findIndex((node) => YAML.isScalar(node) && node.value === value);
    return index < 0 ? doc.createNode(value) : items.splice(index, 1)[0];
  });
  for (const item of items) transferComments(item, seq, { after: true });
}

export function updateLinkList(doc, map, key, values) {
  const seq = findPair(map, key)?.value;
  if (YAML.isSeq(seq)) replaceSequence(doc, seq, values);
  else setMapKey(doc, map, key, values, { flow: true });
  return findPair(map, key)?.value;
}
