// @ts-check

import { closeSync, constants, fstatSync, ftruncateSync, mkdirSync, openSync, statSync, writeFileSync } from 'node:fs';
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

/**
 * @param {string} output
 * @param {string[]} sourcePaths
 * @param {string} outline
 */
function writeOutlineFile(output, sourcePaths, outline) {
  const protectedFiles = sourcePaths.map((sourcePath) => statSync(sourcePath, { bigint: true }));
  mkdirSync(dirname(output), { recursive: true });
  // Open without truncation so the identity check also covers symbolic and hard links.
  const descriptor = openSync(output, constants.O_WRONLY | constants.O_CREAT);
  try {
    const destination = fstatSync(descriptor, { bigint: true });
    if (protectedFiles.some((source) => source.dev === destination.dev && source.ino === destination.ino)) {
      throw new Error(`Output would overwrite a Narrative source file: ${output}`);
    }
    if (destination.isFile()) {
      ftruncateSync(descriptor, 0);
    }
    writeFileSync(descriptor, outline, 'utf8');
  } finally {
    closeSync(descriptor);
  }
}

/** @param {unknown} error */
function reportFailure(error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Narrative renderer failed: ${message}\n`);
  process.exitCode = 2;
}

process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') {
    reportFailure(error);
  }
});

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
    let noticesPrinted = false;
    if (!values['skip-preflight']) {
      const validation = validateForRender(modelPath);
      if (validation.exit_code !== 0) {
        throw new Error(`Conformance preflight failed.\n${formatValidationReportText(validation)}`);
      }
      for (const notice of validation.notices ?? []) {
        process.stderr.write(`Notice: ${notice.message}\n`);
        noticesPrinted = true;
      }
    }
    const built = loadAndBuildNarrativeModel(modelPath);
    const blocking = getBlockingPointerDiagnostics(built.model);
    if (blocking.length > 0) {
      throw new Error(blocking.map((diagnostic) => diagnostic.message).join('\n'));
    }
    if (!noticesPrinted) {
      for (const notice of built.notices ?? []) {
        process.stderr.write(`Notice: ${notice.message}\n`);
      }
    }
    const outline = renderOutline(built, { language: values.language, noGraph: values['no-graph'] });
    if (values.output) {
      const loadedFiles = built.source.pointers.flatMap((pointer) =>
        pointer.status === 'loaded' && pointer.resolvedPath ? [pointer.resolvedPath] : []);
      writeOutlineFile(values.output, [built.source.manifestPath, ...loadedFiles], outline);
    } else {
      process.stdout.write(outline);
    }
  }
} catch (error) {
  reportFailure(error);
}
