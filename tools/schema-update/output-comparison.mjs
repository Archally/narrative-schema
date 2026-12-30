// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
// Words for the comparison of what readers get from a model and from its migrated copy. The program that
// draws the outputs passes the result in; this folder draws nothing.

/** @typedef {import('./index.mjs').OutputComparison} OutputComparison */

/** @param {OutputComparison} comparison */
function nameOf({ output, telling, language }) {
  return `${output.replaceAll('_', ' ')}, ${telling}${language ? ` (${language})` : ''}`;
}

/** @param {readonly OutputComparison[]} outputs @returns {Record<OutputComparison['result'], number>} */
export function countOutputs(outputs) {
  const counts = { equal: 0, not_applicable: 0, not_compared: 0, different: 0 };
  for (const { result } of outputs) counts[result] += 1;
  return counts;
}

/**
 * What the comparison proves. `incomplete`: nothing differs, but an output could be made from neither model.
 * @param {readonly OutputComparison[]} outputs @returns {'equal' | 'incomplete' | 'different'}
 */
export function verdictOnOutputs(outputs) {
  const { different, not_compared: notCompared } = countOutputs(outputs);
  if (different > 0) return 'different';
  return notCompared > 0 ? 'incomplete' : 'equal';
}

/** @param {readonly OutputComparison[]} outputs @returns {string[]} */
export function formatOutputs(outputs) {
  const counts = countOutputs(outputs);
  const lines = [
    `Outputs of the source and the copy: ${counts.equal} equal, ${counts.not_applicable} not applicable, ${counts.not_compared} not compared, ${counts.different} different.`,
  ];
  for (const comparison of outputs) {
    if (comparison.result === 'not_compared') {
      lines.push(`Not compared: ${nameOf(comparison)}. It could be made from neither model: ${comparison.reason}`);
    }
    if (comparison.result === 'different') {
      lines.push(`Different: ${nameOf(comparison)}, ${comparison.difference_count} ${comparison.difference_count === 1 ? 'place' : 'places'}`);
      for (const { place, source, copy } of comparison.differences ?? []) {
        lines.push(`  ${place}`, `    source: ${source}`, `    copy:   ${copy}`);
      }
    }
  }
  /** @type {Map<string, string[]>} */
  const notApplicable = new Map();
  for (const { output, telling, result, reason } of outputs) {
    if (result === 'not_applicable') {
      const heading = `Not applicable: ${output.replaceAll('_', ' ')}. ${reason}`;
      notApplicable.set(heading, [...(notApplicable.get(heading) ?? []), telling]);
    }
  }
  for (const [heading, tellings] of notApplicable) lines.push(`${heading} (${[...new Set(tellings)].join(', ')})`);
  return lines;
}
