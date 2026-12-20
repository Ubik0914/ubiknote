import { createHash } from "node:crypto";

/**
 * The SHA git will give a blob holding this text.
 *
 * Git names a blob by the hash of `blob <bytes>\0` followed by its contents,
 * so this is not a guess: a file written with this content comes back from
 * GitHub under exactly this SHA.
 *
 * Which is what makes it useful here. A cache that records "I read this note
 * at SHA X" has nothing to record for a note it has just written — the commit
 * reports its own SHA, not the blob's — and would mark its own writes stale
 * the moment it finished them. Computing the SHA closes that gap without a
 * second read.
 */
export function gitBlobSha(content: string): string {
  const bytes = Buffer.from(content, "utf-8");
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
}
