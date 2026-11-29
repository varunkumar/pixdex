/**
 * A file in the private storage of this site (OPFS), for a video that is too large for the memory of a phone. On its
 * own, so the page can clean up without loading the video library.
 */
const PREFIX = 'pixdex-video-';

export interface VideoStore {
  writable: FileSystemWritableFileStream;
  /** The finished file. The browser reads it from storage. */
  read(): Promise<Blob>;
  remove(): Promise<void>;
}

/** Removes the videos of earlier downloads. They hold photos, so none stays longer than needed. Never throws. */
export async function removeVideoFiles(): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    // The DOM types of the project do not list the names of a directory.
    const { keys } = root as unknown as { keys(): AsyncIterable<string> };
    for await (const name of keys.call(root)) if (name.startsWith(PREFIX)) names.push(name);
    for (const name of names) await root.removeEntry(name).catch(() => {});
  } catch {
    // No private storage: there is no file to remove.
  }
}

/** A new empty file, or null if this browser cannot write one. */
export async function openVideoStore(): Promise<VideoStore | null> {
  try {
    await removeVideoFiles();
    const root = await navigator.storage.getDirectory();
    const name = `${PREFIX}${Date.now()}.mp4`;
    const handle = await root.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    return {
      writable,
      read: async () => {
        const file = await handle.getFile();
        return file.slice(0, file.size, 'video/mp4');
      },
      remove: () => root.removeEntry(name).catch(() => {}),
    };
  } catch {
    return null;
  }
}
