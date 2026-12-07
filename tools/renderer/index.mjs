// @ts-check

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { getBlockingPointerDiagnostics, loadAndBuildNarrativeModel } from '../model-builder/index.mjs';
import { formatValidationReportText, resolveDefaultSchemasDir, validateNarrative } from '../validator/index.mjs';
import { renderOutline } from './outline.mjs';

const help = `Usage: node index.mjs <model dir or manifest> [--output file] [--language tag]
                      [--no-graph] [--skip-preflight] [--help]

Write the Narrative Markdown outline to stdout or to --output.
--language tag    Use titles from the matching delivery script where available.
--no-graph       Use a numbered scene list in place of the Mermaid story graph.
--skip-preflight Skip conformance validation. The model still needs to load.
--help           Show this help.

Exit 0 on success or help. Exit 2 on usage, validation, load or write failure.
`;

/** @param {string} modelPath */
function validateForRender(modelPath) {
  const originalWarn = console.warn;
  // The standalone validator treats these schema formats as advisory.
  const advisoryFormatWarning = /^unknown format "(?:uri|date|date-time)" ignored in schema at path "[^"\r\n]+"$/u;
  console.warn = (...messages) => {
    if (messages.length === 1 && typeof messages[0] === 'string' && advisoryFormatWarning.test(messages[0])) {
      return;
    }
    originalWarn.apply(console, messages);
  };
  try {
    return validateNarrative({ modelPath, schemasPath: resolveDefaultSchemasDir() });
  } finally {
    console.warn = originalWarn;
  }
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string' },
      language: { type: 'string' },
      'no-graph': { type: 'boolean' },
      'skip-preflight': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    process.stdout.write(help);
  } else {
    if (positionals.length !== 1 || !positionals[0]) {
      throw new Error('Provide exactly one model directory or manifest. See --help.');
    }
    if (values.output === '' || values.language?.trim() === '') {
      throw new Error('--output and --language require nonempty values.');
    }
    const modelPath = positionals[0];
    if (!values['skip-preflight']) {
      const validation = validateForRender(modelPath);
      if (validation.exit_code !== 0) {
        throw new Error(`Conformance preflight failed.\n${formatValidationReportText(validation)}`);
      }
    }
    const built = loadAndBuildNarrativeModel(modelPath);
    const blocking = getBlockingPointerDiagnostics(built.model);
    if (blocking.length > 0) {
      throw new Error(blocking.map((diagnostic) => diagnostic.message).join('\n'));
    }
    const outline = renderOutline(built, { language: values.language, noGraph: values['no-graph'] });
    if (values.output) {
      mkdirSync(dirname(values.output), { recursive: true });
      writeFileSync(values.output, outline, 'utf8');
    } else {
      process.stdout.write(outline);
    }
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Narrative renderer failed: ${message}\n`);
  process.exitCode = 2;
}
