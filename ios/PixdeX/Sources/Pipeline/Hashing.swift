import CryptoKit
import Foundation

/// SHA-256 of a file as lowercase hex, the same as `sha256ContentHash` in agent/src/hashing.ts.
/// Reads 1 MB at a time, so a ProRAW original of about 62 MB never sits in memory.
func sha256Hex(of url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hasher = SHA256()
    while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
        hasher.update(data: chunk)
    }
    return hex(hasher.finalize())
}

func sha256Hex(of data: Data) -> String {
    hex(SHA256.hash(data: data))
}

private func hex(_ digest: SHA256.Digest) -> String {
    digest.map { String(format: "%02x", $0) }.joined()
}

/// The photo id for one asset. The agent uses a random UUID. The phone needs the same id on every run, so this is a
/// UUID built from SHA-256 of `ph://<localIdentifier>` (version 5 and variant bits set, as `z.uuid()` needs).
func photoId(forLocalIdentifier localIdentifier: String) -> String {
    var bytes = Array(SHA256.hash(data: Data("ph://\(localIdentifier)".utf8)).prefix(16))
    bytes[6] = (bytes[6] & 0x0F) | 0x50
    bytes[8] = (bytes[8] & 0x3F) | 0x80
    let uuid = UUID(uuid: (bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
                           bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]))
    return uuid.uuidString.lowercased()
}
