export interface CapturedStorageOp {
  operation: 'upload' | 'download' | 'delete' | 'list';
  bucket: string;
  path: string;
  options?: Record<string, unknown>;
}

const storageSink: CapturedStorageOp[] = [];

export function getCapturedStorageOps(): readonly CapturedStorageOp[] {
  return storageSink;
}

export function clearCapturedStorageOps(): void {
  storageSink.length = 0;
  listHooks.length = 0;
  objects.clear();
}

// ---------------------------------------------------------------------------
// Objects: a bucket in memory. A test puts the bytes a read should find, and
// finds what the code under test wrote. A read of a path nobody put anything at
// fails the way storage does, so a missing file is a real failure case.
// ---------------------------------------------------------------------------

const objects = new Map<string, Uint8Array>();
const objectKey = (bucket: string, path: string) => `${bucket}/${path}`;

/** Make `bytes` what a download of `bucket/path` returns. */
export function putStorageObject(bucket: string, path: string, bytes: Uint8Array): void {
  objects.set(objectKey(bucket, path), bytes);
}

/** Every object written through an upload, as `{ bucket, path, bytes }`. */
export function getStoredStorageObjects(): Array<{ bucket: string; path: string; bytes: Uint8Array }> {
  return [...objects.entries()].map(([key, bytes]) => {
    const slash = key.indexOf('/');
    return { bucket: key.slice(0, slash), path: key.slice(slash + 1), bytes };
  });
}

export async function downloadStorageObjectDouble(
  bucket: string,
  path: string,
): Promise<{ data: Blob | null; error: { message: string } | null }> {
  storageSink.push({ operation: 'download', bucket, path });
  const bytes = objects.get(objectKey(bucket, path));
  if (!bytes) return { data: null, error: { message: 'Object not found' } };
  return { data: new Blob([bytes as BlobPart]), error: null };
}

export async function uploadStorageObjectDouble(
  bucket: string,
  path: string,
  body: Uint8Array,
  options?: Record<string, unknown>,
): Promise<{ data: { path: string } | null; error: { message: string } | null }> {
  storageSink.push({ operation: 'upload', bucket, path, options: { ...options, direct: true } });
  objects.set(objectKey(bucket, path), body);
  return { data: { path }, error: null };
}

export async function createPresignedUploadUrlDouble(
  bucket: string,
  path: string,
  options?: { upsert?: boolean },
): Promise<{ signedUrl: string; token: string; path: string }> {
  storageSink.push({
    operation: 'upload',
    bucket,
    path,
    options: options ? { upsert: options.upsert ?? false } : undefined,
  });

  const encodedPath = encodeURIComponent(path);
  return {
    signedUrl: `https://storage.test/upload/${bucket}/${encodedPath}`,
    token: `test-upload-token-${storageSink.length}`,
    path,
  };
}

export async function createPresignedDownloadUrlDouble(
  bucket: string,
  path: string,
  expiresIn: number = 3600,
): Promise<string> {
  storageSink.push({
    operation: 'download',
    bucket,
    path,
    options: { expiresIn },
  });
  const encodedPath = encodeURIComponent(path);
  return `https://storage.test/download/${bucket}/${encodedPath}?expiresIn=${expiresIn}`;
}

export async function deleteStorageObjectDouble(
  bucket: string,
  path: string,
): Promise<void> {
  storageSink.push({
    operation: 'delete',
    bucket,
    path,
  });
}

// ---------------------------------------------------------------------------
// list: an empty bucket, unless a test hooked a list under a prefix. The
// community purge's sweeps list before they remove, so a hook here runs
// between the purge's claim and its first deletion, or between two sweeps.
// ---------------------------------------------------------------------------

const listHooks: Array<{ bucket: string; prefix: string; run: () => Promise<void> }> = [];

/** Run `run` (once) when a `list` of `bucket` under `prefix` is next called. */
export function beforeNextStorageList(bucket: string, prefix: string, run: () => Promise<void>): void {
  listHooks.push({ bucket, prefix, run });
}

export async function listStorageObjectsDouble(
  bucket: string,
  prefix: string,
): Promise<{ data: { name: string }[]; error: null }> {
  storageSink.push({ operation: 'list', bucket, path: prefix });
  const index = listHooks.findIndex((h) => h.bucket === bucket && prefix.startsWith(h.prefix));
  if (index !== -1) {
    const [hook] = listHooks.splice(index, 1);
    await hook!.run();
  }
  return { data: [], error: null };
}
