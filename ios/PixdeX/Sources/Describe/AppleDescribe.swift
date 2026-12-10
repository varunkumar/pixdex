import CoreGraphics
import FoundationModels
import Foundation

/// The fields that the Mac agent asks the Ollama model for (see agent/src/ollama/analyzeImage.ts and ratePhoto.ts).
@Generable
struct PhotoAnalysis: Codable {
    @Guide(description: "The main subjects visible. For wildlife, give the species and its broader category, for example leopard and big cat. For people or other things, name what is shown.")
    var subjects: [String]
    @Guide(description: "Dominant colors")
    var colors: [String]
    @Guide(description: "Notable patterns or textures")
    var patterns: [String]
    @Guide(description: "Indian season if apparent, otherwise an empty string")
    var season: String
    @Guide(description: "Detailed description of the habitat or setting")
    var environment: String
    @Guide(description: "Search keywords, at most 15, with specific and broader terms. Add \"captive\" if an animal is in a zoo, cage, aviary, enclosure or tank, or is a pet held by people")
    var tags: [String]
    @Guide(description: "A detailed, professional description of the photo")
    var description: String
    @Guide(description: "True if a photographer's watermark, signature or logo is overlaid on the photo")
    var watermark: Bool
}

@Generable
struct PhotoRating: Codable {
    @Guide(description: "How good the photo looks, 1 to 10. Be strict: most photos are ordinary.")
    var score: Int
    @Guide(description: "A short title of 2 to 4 words, with no place names")
    var caption: String
}

/// The result of the description step, free of FoundationModels types so that tests can make one.
struct PhotoDescription: Equatable {
    var subjects: [String]
    var colors: [String]
    var patterns: [String]
    var tags: [String]
    var season: String
    var environment: String
    var description: String
    var watermark: Bool
    var score: Int
    var caption: String
}

protocol PhotoDescriber: Sendable {
    /// Nil when ready. Else the reason (Apple Intelligence off, model not ready). Cheap: no model run.
    func unavailableReason() -> String?
    func describe(_ image: CGImage) async throws -> PhotoDescription
}

enum DescribeError: Error, LocalizedError {
    case unavailable(String)
    var errorDescription: String? {
        switch self { case .unavailable(let why): return "Apple model unavailable: \(why)" }
    }
}

/// Apple Foundation Models (iOS 27). Needs a phone with Apple Intelligence: it cannot run in the simulator tests.
struct AppleDescriber: PhotoDescriber {
    static var status: String {
        switch SystemLanguageModel.default.availability {
        case .available: return "available"
        case .unavailable(let reason): return "unavailable: \(reason)"
        }
    }

    private static let analysisPrompt = """
    Analyze this photo (mostly wildlife, but it may also show people, places or other subjects) and fill in the fields.
    Do not guess where the photo was taken: never name a specific park, reserve, city or country unless it is legible in the image.
    Describe the habitat instead (for example "dry deciduous forest"). Never mention watermarks in the other fields.
    """

    private static let ratingPrompt = """
    You are a demanding photo editor. Judge only the picture: is the subject sharp and visible, is the light pleasing, is the composition strong, is there something striking.
    1-3 poor, 4-5 mediocre, 6 decent, 7-8 good, 9-10 exceptional and rare. The caption has 2 to 4 words and describes what is shown.
    """

    func unavailableReason() -> String? {
        SystemLanguageModel.default.availability == .available ? nil : "description unavailable: \(Self.status)"
    }

    func describe(_ image: CGImage) async throws -> PhotoDescription {
        guard SystemLanguageModel.default.availability == .available else { throw DescribeError.unavailable(Self.status) }
        let instructions = "You are a wildlife photography expert. State only what is visible in the photo."
        let analysis = try await LanguageModelSession(instructions: instructions)
            .respond(generating: PhotoAnalysis.self) {
                Self.analysisPrompt
                Attachment(image)
            }.content
        let rating = try await LanguageModelSession(instructions: instructions)
            .respond(generating: PhotoRating.self) {
                Self.ratingPrompt
                Attachment(image)
            }.content
        return PhotoDescription(subjects: analysis.subjects, colors: analysis.colors, patterns: analysis.patterns,
                                tags: analysis.tags, season: analysis.season, environment: analysis.environment,
                                description: analysis.description, watermark: analysis.watermark,
                                score: rating.score, caption: rating.caption)
    }
}
