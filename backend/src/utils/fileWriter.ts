/**
 * File utilities for writing patch JSON files
 */

import fs from 'fs/promises';
import path from 'path';
import { logger } from './logger.js';
import type { PatchJson } from '../scraper/types.js';

export function getPatchVersionDir(baseDir: string, patchVersion: string): string {
  return path.join(baseDir, patchVersion);
}

/** Web path for a patch asset under /data/patch-notes/{version}/ */
export function buildPatchNotesPublicPath(patchVersion: string, filename: string): string {
  return `data/patch-notes/${patchVersion}/${filename}`;
}

/**
 * Write patch data to JSON file
 */
export async function writePatchJson(
  dir: string,
  filename: string,
  data: PatchJson
): Promise<void> {
  // Ensure directory exists
  await fs.mkdir(dir, { recursive: true });

  const filePath = path.join(dir, filename);

  logger.info({ filePath, patchVersion: data.patchVersion, locale: data.locale }, 'Writing patch JSON');

  await fs.writeFile(
    filePath,
    JSON.stringify(data, null, 2),
    'utf-8'
  );

  logger.info({ filePath }, 'Patch JSON written successfully');
}

/**
 * Write patch summary infographic to disk
 */
export async function writePatchImage(
  dir: string,
  filename: string,
  data: Buffer
): Promise<string> {
  await fs.mkdir(dir, { recursive: true });

  const filePath = path.join(dir, filename);

  logger.info({ filePath, size: data.length }, 'Writing patch summary image');

  await fs.writeFile(filePath, data);

  logger.info({ filePath }, 'Patch summary image written successfully');
  return filePath;
}

/**
 * Check if a patch file already exists
 */
export async function patchFileExists(
  dir: string,
  patchVersion: string,
  locale: string
): Promise<boolean> {
  const filename = `patch-${patchVersion}-${locale}.json`;
  const filePath = path.join(getPatchVersionDir(dir, patchVersion), filename);

  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
