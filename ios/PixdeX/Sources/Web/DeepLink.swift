import Foundation

/// A `pixdex://` link. The token of `.auth` is a secret: the description hides it and nothing logs it.
enum DeepLink: Equatable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    case photo(id: String)
    case auth(token: String, state: String)

    static let scheme = "pixdex"
    static let maxIdLength = 64
    static let maxTokenBytes = 8 * 1024

    static func parse(_ url: URL) -> DeepLink? {
        guard url.scheme == scheme, let host = url.host else { return nil }
        switch host {
        case "photo":
            // The path is "/<id>": one segment only.
            let path = url.path
            guard path.hasPrefix("/") else { return nil }
            let id = String(path.dropFirst())
            return isValidId(id) ? .photo(id: id) : nil
        case "auth":
            guard let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
                  let token = items.first(where: { $0.name == "token" })?.value,
                  !token.isEmpty, token.utf8.count <= maxTokenBytes,
                  let state = items.first(where: { $0.name == "state" })?.value, isValidState(state) else { return nil }
            return .auth(token: token, state: state)
        default:
            return nil
        }
    }

    /// Photo ids are lowercase UUIDs: hex digits and dashes, at most 64 characters.
    static func isValidId(_ id: String) -> Bool {
        guard !id.isEmpty, id.utf8.count <= maxIdLength else { return false }
        return id.utf8.allSatisfy { ($0 >= 0x30 && $0 <= 0x39) || ($0 >= 0x61 && $0 <= 0x66) || $0 == 0x2D }
    }

    /// The sign-in state: 1 to 64 characters of base64url (the route needs 16 or more).
    static func isValidState(_ state: String) -> Bool {
        !state.isEmpty && state.utf8.count <= 64
            && state.utf8.allSatisfy { ($0 >= 0x30 && $0 <= 0x39) || ($0 >= 0x41 && $0 <= 0x5A) || ($0 >= 0x61 && $0 <= 0x7A) || $0 == 0x2D || $0 == 0x5F }
    }

    /// `dump` and the debugger show this, so the token and the state stay out of it.
    var customMirror: Mirror {
        switch self {
        case .photo(let id): return Mirror(self, children: ["photo": id])
        case .auth: return Mirror(self, children: ["auth": "<redacted>"])
        }
    }

    var description: String {
        switch self {
        case .photo(let id): return "photo(id: \(id))"
        case .auth: return "auth(<redacted>)"
        }
    }

    var debugDescription: String { description }
}
