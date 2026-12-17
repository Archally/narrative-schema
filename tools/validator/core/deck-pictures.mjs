import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { deckPictureBindings, deckRows } from './deck-bindings.mjs';
import { readPictureDimensions } from './picture-dimensions.mjs';

const PICTURE_EXTENSION = /\.(?:svg|png|jpe?g|gif|webp)$/iu;
const UNSAFE_PATH_CHARACTERS = /[\\:%?#{}\p{Cc}]/u;

function isPicturePath(uri) {
  return PICTURE_EXTENSION.test(uri) && !UNSAFE_PATH_CHARACTERS.test(uri)
    && uri.split('/').every((part) => part !== '' && part !== '.' && part !== '..' && part === part.trim());
}

function isInside(root, target) {
  const fromRoot = relative(root, target);
  return !isAbsolute(fromRoot) && fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`);
}

// Check existing parents because a recipe can create a missing picture later.
export function pictureFileStatus(root, uri) {
  const target = join(root, uri);
  let candidate = target;
  while (candidate !== root) {
    let entry;
    try {
      entry = lstatSync(candidate);
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') {
        return 'missing';
      }
      candidate = dirname(candidate);
      continue;
    }
    try {
      const resolved = realpathSync(candidate);
      if (!isInside(root, resolved)) {
        return 'unsafe';
      }
      return candidate === target && statSync(resolved).isFile() ? 'available' : 'missing';
    } catch {
      return entry.isSymbolicLink() ? 'unsafe' : 'missing';
    }
  }
  return 'missing';
}

/**
 * Create a filesystem-backed availability probe rooted at `rootDirectory`.
 *
 * @param {string} rootDirectory
 * @returns {(uri: string) => 'available' | 'missing' | 'unsafe'}
 */
export function createFilesystemPictureProbe(rootDirectory) {
  let root;
  try {
    root = realpathSync(rootDirectory);
  } catch {
    return () => 'missing';
  }
  return (uri) => pictureFileStatus(root, uri);
}

/**
 * Create a filesystem-backed reader of a picture's displayed width and height, rooted at
 * `rootDirectory`. Returns null when the file is unsafe, absent or of an unknown format.
 *
 * @param {string} rootDirectory
 * @returns {(uri: string) => { width: number, height: number } | null}
 */
export function createFilesystemPictureDimensionsProbe(rootDirectory) {
  let root;
  try {
    root = realpathSync(rootDirectory);
  } catch {
    return () => null;
  }
  return (uri) => {
    if (!isPicturePath(uri) || pictureFileStatus(root, uri) !== 'available') {
      return null;
    }
    try {
      return readPictureDimensions(new Uint8Array(readFileSync(join(root, uri))));
    } catch {
      return null;
    }
  };
}

export function readDeckPictures(pointer, slides, language, issue) {
  const assets = new Map();
  deckRows(pointer?.content?.assets).forEach((asset, index) => {
    if (typeof asset?.id === 'string') {
      assets.set(asset.id, assets.has(asset.id) ? undefined : { asset, index });
    }
  });

  const pictures = new Map();
  for (const slide of slides) {
    const uses = [];
    for (const reference of deckPictureBindings(slide.record, slide.path)) {
      const match = assets.get(reference.assetId);
      const picture = match?.asset.deck_picture;
      const hasUri = picture != null && Object.hasOwn(picture, 'uri');
      const template = hasUri ? picture.uri : match?.asset.media?.source?.file;
      if (!match || (!hasUri && template === undefined)) {
        issue('slide_picture_ref_invalid', 'error', slide.file, reference.path,
          `${reference.assetId} must resolve uniquely to an asset that declares a picture URI or media file.`);
        continue;
      }

      const path = `assets[${match.index}].${hasUri ? 'deck_picture.uri' : 'media.source.file'}`;
      const file = pointer.location.file;
      const declaredPath = typeof template === 'string' ? template : '';
      const localized = hasUri ? declaredPath.replaceAll('{language}', () => language) : declaredPath;
      const uri = localized.replace(/^\.\//u, '');
      const localeValid = !hasUri || !declaredPath.includes('{language}')
        || /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/u.test(language);
      if (!localeValid || !isPicturePath(uri)) {
        issue('slide_picture_path_invalid', 'error', file, path,
          `${reference.assetId} has an unsafe or unsupported picture path ${JSON.stringify(template)} for ${language}.`);
        continue;
      }
      uses.push({ assetId: reference.assetId, file, path, uri });
    }
    pictures.set(slide, uses);
  }
  return pictures;
}

export function inspectSelectedDeckPictures(rootDirectory, selected, pictures, language, issue) {
  let root;
  try {
    root = realpathSync(rootDirectory);
  } catch {
    // An unavailable root leaves its pictures unavailable.
  }
  const seen = new Set();
  for (const slide of selected) {
    for (const picture of pictures.get(slide) ?? []) {
      if (seen.has(picture.assetId)) {
        continue;
      }
      seen.add(picture.assetId);
      const status = root === undefined ? 'missing' : pictureFileStatus(root, picture.uri);
      if (status === 'unsafe') {
        issue('slide_picture_path_invalid', 'error', picture.file, picture.path,
          `${picture.assetId} has an unsafe picture path ${picture.uri} for ${language}.`);
      } else if (status === 'missing') {
        issue('slide_picture_file_missing', 'warning', picture.file, picture.path,
          `${picture.assetId} picture ${picture.uri} is unavailable for ${language}.`);
      }
    }
  }
}
