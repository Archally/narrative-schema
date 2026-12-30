#!/usr/bin/env node
// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import process from 'node:process';
import { parseArgs } from 'node:util';
import { createReport, formatReport, updateNarrative } from './index.mjs';

const usage = [
  'Usage:',
  '  node tools/schema-update/cli.mjs <model-root> [--from <release>] [--to <release>] [--dry-run] [--split-plan <file>] [--accept-order <list>...] [--leave-out <file>...] [--json]',
  '  node tools/schema-update/cli.mjs <model-root> [--from <release>] [--to <release>] --output <new-root> [--split-plan <file>] [--accept-order <list>...] [--leave-out <file>...] [--json]',
  '  node tools/schema-update/cli.mjs --help',
].join('\n');

/** @param {string[]} args */
function run(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  try {
    const { positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        'dry-run': { type: 'boolean' },
        output: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        'split-plan': { type: 'string' },
        'accept-order': { type: 'string', multiple: true },
        'leave-out': { type: 'string', multiple: true },
        json: { type: 'boolean' },
      },
    });
    const applies = values.output !== undefined;
    if (positionals.length !== 1 || (Boolean(values['dry-run']) && applies) || (applies && !values.output.trim())) {
      throw new Error('Supply one model root and either preview (default / --dry-run) or --output <new-root>.');
    }
    const { status, report } = updateNarrative(positionals[0], {
      output: values.output,
      from: values.from,
      to: values.to,
      splitPlan: values['split-plan'],
      acceptOrder: values['accept-order'],
      leaveOut: values['leave-out'],
      validateCommand: 'validate',
    });
    const text = values.json ? JSON.stringify(report, null, 2) : formatReport(report);
    if (status === 2 && !values.json) {
      console.error(text);
    } else {
      console.log(text);
    }
    return status;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (args.includes('--json')) {
      const report = createReport(args.includes('--output') ? 'apply' : 'preview');
      report.outcome = 'error';
      report.issues.push({ file: '.', path: 'arguments', message });
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.error(message);
      console.error(usage);
    }
    return 2;
  }
}

process.exitCode = run(process.argv.slice(2));
