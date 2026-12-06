import XCTest
@testable import PixdeX

@MainActor
final class ModelFakeAuth: Authenticating {
    var signedIn = true
    var signOutCalls = 0
    var signInCalls = 0
    func signIn() async throws -> SignInResult { signInCalls += 1; return .signedIn }
    func hasSession() async -> Bool { signedIn }
    func signOut() async { signOutCalls += 1; signedIn = false }
}

@MainActor
final class AppModelTests: XCTestCase {
    func makeModel(auth: ModelFakeAuth) -> AppModel {
        let suite = "app-model-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        let settings = Settings(defaults: defaults)
        settings.siteURL = URL(string: "https://photos.example.test")!
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("am-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
        return AppModel(settings: settings, state: SyncState(directory: dir), auth: auth)
    }

    func testColdAuthLinkIsIgnored() async {
        let auth = ModelFakeAuth()
        let model = makeModel(auth: auth)
        model.tab = .sync
        let page = model.pageURL
        let load = model.loadID
        model.open(URL(string: "pixdex://auth?token=a.b.c&state=abcdEFGH1234_-xyz0123456789")!)
        try? await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(model.tab, .sync)
        XCTAssertEqual(model.pageURL, page)
        XCTAssertEqual(model.loadID, load)
        XCTAssertNil(model.message)
        XCTAssertEqual(auth.signOutCalls + auth.signInCalls, 0)
    }

    func testPhotoLinkOpensSiteRoute() {
        let model = makeModel(auth: ModelFakeAuth())
        model.open(URL(string: "pixdex://photo/0b9c7f3e-52a1-4d8e-9a64")!)
        XCTAssertEqual(model.tab, .site)
        XCTAssertEqual(model.pageURL.absoluteString, "https://photos.example.test/photos/0b9c7f3e-52a1-4d8e-9a64")
    }

    func testSessionEndedRemovesSessionAndShowsSignIn() async {
        let auth = ModelFakeAuth()
        let model = makeModel(auth: auth)
        await model.refreshSession()
        XCTAssertTrue(model.signedIn)
        await model.sessionEnded()
        XCTAssertFalse(model.signedIn)
        XCTAssertEqual(auth.signOutCalls, 1)
    }
}
