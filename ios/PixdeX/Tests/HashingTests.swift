import XCTest
@testable import PixdeX

final class HashingTests: XCTestCase {
    private func fixture(_ name: String, _ ext: String) throws -> URL {
        try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: ext))
    }

    func testSha256MatchesAFixedVector() throws {
        // NIST vector for "abc".
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("abc-\(UUID().uuidString)")
        try Data("abc".utf8).write(to: url)
        defer { try? FileManager.default.removeItem(at: url) }
        XCTAssertEqual(try sha256Hex(of: url), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    }

    func testTheSameBytesGiveTheAgentsHash() throws {
        // The fixture is a little over 1 MB, so the loop reads more than one chunk.
        let expected = try String(contentsOf: fixture("hash-fixture", "sha256"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        XCTAssertEqual(try sha256Hex(of: fixture("hash-fixture", "bin")), expected)
    }

    func testMissingFileThrows() {
        XCTAssertThrowsError(try sha256Hex(of: URL(fileURLWithPath: "/nonexistent/pixdex")))
    }
}
