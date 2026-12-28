// @ts-check
// Markdown → model extraction for doc-snippet-validate. Kept separate from `cli.mjs` so it can be
// imported and tested without running the CLI.

/**
 * A heading (or bold line) whose leading content is a backticked path ending in .yaml/.yml/.jsonl.
 * Matching the *heading* rather than any inline code keeps prose mentions of a filename from
 * being mistaken for a declaration.
 */
const FILE_HEADING = /^\s{0,3}(?:#{1,6}\s+|\*\*)\s*`([^`]+\.(?:ya?ml|jsonl))`/;

/**
 * Return the fence kind expected for a declared file path.
 * @param {string} declaredPath
 * @returns {"yaml" | "jsonl"}
 */
function pathKind(declaredPath) {
  return /\.jsonl$/i.test(declaredPath) ? "jsonl" : "yaml";
}

/**
 * Extract fenced yaml and jsonl blocks together with the file each one claims to be.
 *
 * A block is "named" when the line immediately above it (blank lines aside) is a heading naming a
 * matching `.yaml`, `.yml` or `.jsonl` file:
 *
 *     #### `.blueprint/repair-jobs/domain.yaml`
 *
 *     ```yaml
 *     ...
 *     ```
 *
 * Unnamed blocks are illustrative fragments, not documents; they are counted and skipped rather
 * than guessed at, because validating a fragment against a whole-document schema produces
 * failures that are noise.
 *
 * @param {string} markdown
 * @returns {{ blocks: Array<{path: string, body: string, line: number}>, unnamed: number }}
 */
export function extractBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  const blocks = [];
  let unnamed = 0;
  let pendingPath = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const heading = FILE_HEADING.exec(line);
    if (heading) {
      pendingPath = heading[1];
      continue;
    }

    const fence = /^\s*```\s*(ya?ml|jsonl)\s*$/.exec(line);
    if (!fence) {
      // A non-blank line between the heading and its fence breaks the association - otherwise a
      // filename mentioned pages earlier would capture an unrelated block.
      if (line.trim() !== "" && pendingPath !== null) {
        pendingPath = null;
      }
      continue;
    }

    const fenceKind = fence[1] === "jsonl" ? "jsonl" : "yaml";
    if (pendingPath !== null && pathKind(pendingPath) !== fenceKind) {
      pendingPath = null;
    }

    let start = i + 1;
    let end = start;
    while (end < lines.length && !/^\s*```\s*$/.test(lines[end])) end++;

    // In-block opt-in: `# file: .blueprint/domain.yaml` as a YAML block's first line. Guides that
    // organise fences under conceptual headings ("Causal chain pattern") rather than filenames
    // have no way to declare a document otherwise - this lets a fragment opt in without the
    // surrounding prose changing shape. The marker line is not part of the YAML written out.
    const marker = fenceKind === "yaml" && start < end
      ? /^\s*#\s*file:\s*(\S+\.ya?ml)\s*$/.exec(lines[start])
      : null;
    if (marker) {
      pendingPath = marker[1];
      start++;
    }

    const body = lines.slice(start, end).join("\n");
    i = end;

    if (pendingPath === null) {
      unnamed++;
    } else {
      // 1-indexed: the number an editor shows for the block's first content line.
      blocks.push({ path: pendingPath, body, line: start + 1 });
    }
    pendingPath = null;
  }

  return { blocks, unnamed };
}

/**
 * Normalize a declared snippet path relative to the temporary model root.
 * Without `modelRoot`, strips a leading dot-prefixed model folder (such as `.blueprint/` or
 * `.treasury/`) while preserving nested `.migrations/` paths. With `modelRoot`, strips that
 * exact leading directory prefix instead.
 *
 * @param {string} declaredPath
 * @param {string} [modelRoot]
 */
export function modelRelativePath(declaredPath, modelRoot) {
  const normalized = declaredPath.replace(/\\/g, "/");
  if (modelRoot !== undefined) {
    const stripped = normalized.replace(/^\.?\//, "");
    const prefix = modelRoot
      .replace(/\\/g, "/")
      .replace(/^\.?\//, "")
      .replace(/\/+$/, "");
    if (prefix === "" || prefix === ".") {
      return stripped;
    }
    if (stripped.startsWith(`${prefix}/`)) {
      return stripped.slice(prefix.length + 1);
    }
    return stripped;
  }
  return normalized
    .replace(/^\.?\/?\.(?!migrations\/)[a-z][a-z0-9-]*\//, "")
    .replace(/^\.?\//, "");
}
