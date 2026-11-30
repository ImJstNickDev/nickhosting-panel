import {
  cachedParseSaveHeader,
  satisfactoryFileKind,
  saveHeaderReadLimit,
} from '@nickhosting/satisfactory/ui';
import { validFilename } from '../../features/inline-file-rename-model.js';

export function worldSaveFilename(name: string) {
  return (
    validFilename(name) &&
    new TextEncoder().encode(name).length <= 255 &&
    name.trim() === name &&
    name.length > 4 &&
    satisfactoryFileKind(name) === 'save'
  );
}
export async function inspectWorldFile(file: File) {
  if (!worldSaveFilename(file.name))
    throw { messageKey: 'games.satisfactory.worldFiles.invalidFile' };
  const prefix = await file.slice(0, saveHeaderReadLimit).arrayBuffer();
  return describeSaveHeader(new Uint8Array(prefix));
}
export function describeSaveHeader(bytes: Uint8Array) {
  try {
    return cachedParseSaveHeader(bytes);
  } catch (error) {
    throw {
      messageKey:
        error instanceof Error && error.message === 'unsupported_save_header'
          ? 'games.satisfactory.viewers.save.unsupported'
          : 'games.satisfactory.worldFiles.invalidHeader',
    };
  }
}
