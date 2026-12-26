import { encodeStoredJson } from "./storageCodec";

/** LZ-compresses a large project off the UI thread; the page writes localStorage. */
self.onmessage = ({ data }: MessageEvent<{ version: number; key: string; raw: string }>) => {
  self.postMessage({ version: data.version, key: data.key, stored: encodeStoredJson(data.raw) });
};
