/**
 * Minimal, defensive ZIP reader.
 *
 * Bun.Archive is still rough, and GNU tar cannot read zip files, so this reads
 * the central directory itself. Only store and deflate entries are accepted,
 * zip64 and encryption are rejected, entry names are validated against traversal
 * before a single byte is written, and the total uncompressed size is capped.
 */
import { inflateRawSync } from "node:zlib";
import fs from "node:fs/promises";
import path from "node:path";

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_ENTRIES = 50_000;
const MAX_UNCOMPRESSED = 1.5 * 1024 * 1024 * 1024;

export function safeEntryName(rawName) {
  const name = String(rawName).replaceAll("\\", "/");
  if (!name || name.length > 512) throw new Error("The zip contains an entry with an invalid name.");
  if (/[\u0000-\u001f]/.test(name)) throw new Error("The zip contains an entry with control characters.");
  if (name.startsWith("/")) throw new Error("The zip contains an absolute path.");
  if (/^[A-Za-z]:/.test(name)) throw new Error("The zip contains an absolute Windows path.");
  const parts = name.split("/");
  if (parts.some((part) => part === "..")) throw new Error("The zip contains a path traversal entry.");
  return parts.filter((part) => part !== "" && part !== ".").join("/");
}

function findEndOfCentralDirectory(buffer) {
  const lowest = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= lowest; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset;
  }
  return -1;
}

/** List and decode every file in a zip buffer. */
export function readZip(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buffer.length < 22) throw new Error("That file is not a zip archive.");
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) throw new Error("That file is not a zip archive.");

  const count = buffer.readUInt16LE(eocd + 10);
  const directorySize = buffer.readUInt32LE(eocd + 12);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);

  if (count === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff) {
    throw new Error("Zip64 archives are not supported. Re-zip the build as a normal zip.");
  }
  if (count > MAX_ENTRIES) throw new Error(`That zip has too many entries (${count}).`);

  const entries = [];
  let totalBytes = 0;
  let cursor = directoryOffset;

  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error("The zip's central directory is damaged.");
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const rawName = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);

    cursor += 46 + nameLength + extraLength + commentLength;

    if (flags & 0x1) throw new Error("Encrypted zips are not supported.");
    if (!rawName || rawName.endsWith("/")) continue;

    const name = safeEntryName(rawName);
    if (!name) continue;

    totalBytes += uncompressedSize;
    if (totalBytes > MAX_UNCOMPRESSED) throw new Error("That zip expands to more than 1.5 GB.");

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
      throw new Error(`The zip entry ${name} is damaged.`);
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) throw new Error(`The zip entry ${name} is truncated.`);

    const compressed = buffer.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = compressed;
    } else if (method === 8) {
      data = inflateRawSync(compressed);
    } else {
      throw new Error(`The zip entry ${name} uses an unsupported compression method (${method}).`);
    }
    if (uncompressedSize > 0 && data.length !== uncompressedSize) {
      throw new Error(`The zip entry ${name} did not decompress to the expected size.`);
    }

    entries.push({ name, data, size: data.length });
  }

  return entries;
}

/** Read a zip from disk and return its entries. */
export async function readZipFile(file) {
  return readZip(new Uint8Array(await fs.readFile(file)));
}

/**
 * Read one small text entry out of a zip without inflating the rest of it.
 * A mod jar is a few megabytes of classes and assets; listing mods only needs
 * fabric.mod.json, and decoding every entry to get it would read hundreds of
 * megabytes for a folder of mods.
 */
export function readZipTextEntry(input, wanted, limit = 512 * 1024) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (!wanted || buffer.length < 22) return null;
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) return null;

  const count = buffer.readUInt16LE(eocd + 10);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || directoryOffset === 0xffffffff) return null;

  let cursor = directoryOffset;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) return null;
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const rawName = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    cursor += 46 + nameLength + extraLength + commentLength;

    if (rawName !== wanted) continue;
    if (flags & 0x1) return null;
    if (uncompressedSize > limit) return null;
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) return null;

    const localName = buffer.readUInt16LE(localOffset + 26);
    const localExtra = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localName + localExtra;
    const end = start + compressedSize;
    if (end > buffer.length) return null;

    const raw = buffer.subarray(start, end);
    let data;
    try {
      data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
    } catch {
      return null;
    }
    if (!data || data.length > limit) return null;
    return data.toString("utf8");
  }
  return null;
}

/**
 * Extract a zip into `destination`, optionally stripping a single top-level
 * folder. Every target is re-checked to stay inside the destination.
 */
export async function extractZip(buffer, destination, stripPrefix = "") {
  const entries = readZip(buffer);
  if (entries.length === 0) throw new Error("That zip is empty.");

  const prefix = stripPrefix ? stripPrefix.replace(/\/?$/, "/") : "";
  let written = 0;
  let bytes = 0;

  for (const entry of entries) {
    const relative = prefix && entry.name.startsWith(prefix) ? entry.name.slice(prefix.length) : entry.name;
    if (!relative) continue;
    const target = path.resolve(destination, ...relative.split("/"));
    if (!target.startsWith(path.resolve(destination) + path.sep)) {
      throw new Error(`The zip entry ${entry.name} escapes the destination folder.`);
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, entry.data);
    written += 1;
    bytes += entry.size;
  }

  return { written, bytes };
}
