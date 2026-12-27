import type { AppArtifactFile } from "@/lib/types";

function writeString(buf: Buffer, str: string, offset: number, length: number) {
  const bytes = Buffer.from(str, "utf8");
  bytes.copy(buf, offset, 0, Math.min(bytes.length, length));
}

function writeOctal(buf: Buffer, num: number, offset: number, length: number) {
  const oct = num.toString(8).padStart(length - 1, "0");
  writeString(buf, oct, offset, length - 1);
  buf[offset + length - 1] = 0;
}

function buildHeader(params: {
  name: string;
  size: number;
  mode: number;
  typeflag: "0" | "5";
  uid?: number;
  gid?: number;
}): Buffer {
  const header = Buffer.alloc(512, 0);
  const { name, size, mode, typeflag, uid = 1000, gid = 1000 } = params;

  // Support paths > 100 bytes via POSIX ustar prefix split
  let namePart = name;
  let prefixPart = "";
  if (Buffer.byteLength(name, "utf8") > 100) {
    const idx = name.lastIndexOf("/");
    if (idx > 0) {
      prefixPart = name.slice(0, idx);
      namePart = name.slice(idx + 1);
    }
  }

  writeString(header, namePart, 0, 100);
  writeOctal(header, mode, 100, 8);
  writeOctal(header, uid, 108, 8);
  writeOctal(header, gid, 116, 8);
  writeOctal(header, size, 124, 12);
  writeOctal(header, Math.floor(Date.now() / 1000), 136, 12);

  // Checksum field filled with spaces during calculation
  header.fill(0x20, 148, 156);
  writeString(header, typeflag, 156, 1);
  writeString(header, "ustar\0", 257, 6);
  writeString(header, "00", 263, 2);
  writeString(header, "node", 265, 32);
  writeString(header, "node", 297, 32);
  if (prefixPart) {
    writeString(header, prefixPart, 345, 155);
  }

  let checksum = 0;
  for (let i = 0; i < 512; i++) {
    checksum += header[i];
  }
  const chkStr = checksum.toString(8).padStart(6, "0") + "\0 ";
  writeString(header, chkStr, 148, 8);
  return header;
}

/**
 * Pure-JS POSIX ustar tar archive builder for uploading per-task files
 * directly into an isolated Docker container via PUT /containers/{id}/archive.
 */
export function buildTarBuffer(files: AppArtifactFile[]): Buffer {
  const chunks: Buffer[] = [];
  const createdDirs = new Set<string>();

  for (const file of files) {
    const cleanPath = file.path.trim().replace(/^\/+/, "").replace(/^\.\//, "");
    if (!cleanPath || cleanPath.includes("..")) continue;

    // Emit directory entries for nested paths so uid=1000 owns every directory
    const parts = cleanPath.split("/");
    let curDir = "";
    for (let i = 0; i < parts.length - 1; i++) {
      curDir = curDir ? `${curDir}/${parts[i]}` : parts[i];
      if (!createdDirs.has(curDir)) {
        createdDirs.add(curDir);
        chunks.push(
          buildHeader({
            name: `${curDir}/`,
            size: 0,
            mode: 0o755,
            typeflag: "5",
          })
        );
      }
    }

    const body = Buffer.from(file.content, "utf8");
    chunks.push(
      buildHeader({
        name: cleanPath,
        size: body.length,
        mode: 0o644,
        typeflag: "0",
      })
    );
    chunks.push(body);

    const remainder = body.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }

  // Two 512-byte zero blocks mark end-of-archive
  chunks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(chunks);
}
