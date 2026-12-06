import Foundation

/// What the species models return for one photo (see `SpeciesDetection` in Species.swift).
typealias SpeciesResult = SpeciesDetection

/// Port of agent/src/species/decide.ts. Thresholds come from the evaluation on a labelled library.
enum SpeciesPolicy {
    static let wholeMin = 0.5
    static let birdMin = 0.5
    static let maxSpecies = 6
    /// A whole-frame answer below this needs an animal cue in the subjects. Bird boxes are exempt.
    static let wholeNoCueMin = 0.9
}

/// Port of agent/src/species/cue.ts: words that show the vision model saw an animal.
private let animalWords: Set<String> = [
    "animal", "animals", "wildlife", "mammal", "reptile", "amphibian", "bird", "birds", "raptor", "waterbird", "songbird",
    "feline", "canine", "primate", "monkey", "ape", "ungulate", "herbivore", "carnivore", "predator", "rodent", "bat",
    "cat", "dog", "deer", "antelope", "bovine", "cattle", "bison", "buffalo", "elephant", "bear", "boar", "pig", "squirrel",
    "mongoose", "otter", "hyena", "jackal", "fox", "wolf", "tiger", "leopard", "lion", "cheetah", "macaque", "langur",
    "snake", "lizard", "crocodile", "turtle", "tortoise", "frog", "toad", "owl", "eagle", "hawk", "kite", "vulture",
    "heron", "egret", "stork", "crane", "duck", "kingfisher", "woodpecker", "parrot", "peafowl", "peacock", "wildfowl",
]

private func words(_ text: String) -> [String] {
    text.lowercased().split(whereSeparator: { !("a"..."z").contains($0) }).map(String.init)
}

/// True if the subjects hold an animal word, or the last word of the predicted name (3 letters or more). Whole words only.
func hasAnimalCue(_ subjects: [String], _ predictedCommonName: String) -> Bool {
    let tokens = Set(subjects.flatMap(words))
    if tokens.contains(where: animalWords.contains) { return true }
    guard let head = words(predictedCommonName).last else { return false }
    return head.count >= 3 && tokens.contains(head)
}

private func isGuarded(_ d: SpeciesResult, subjects: [String]?) -> Bool {
    guard let subjects, let whole = d.whole.first else { return false }
    return whole.score < SpeciesPolicy.wholeNoCueMin && !hasAnimalCue(subjects, whole.common)
}

/// Chooses the species to store. Birds come from the bird boxes, other animals from the whole frame. With `subjects`,
/// a whole-frame answer below 0.9 is dropped unless the subjects show an animal. Without `subjects` there is no guard.
/// A species is listed once with its best score, best first, at most 6.
func decideSpecies(_ d: SpeciesResult, subjects: [String]?) -> [SpeciesEntry] {
    var birds: [SpeciesEntry] = []
    for b in d.boxes where b.kind == "bird" {
        if let top = b.preds.first, top.score >= SpeciesPolicy.birdMin {
            birds.append(SpeciesEntry(common: top.common, scientific: top.scientific, score: top.score, box: b.box))
        }
    }
    var found = birds
    if let whole = d.whole.first, whole.score >= SpeciesPolicy.wholeMin, !isGuarded(d, subjects: subjects),
       !(whole.kind == "Aves" && !birds.isEmpty) {
        found.append(SpeciesEntry(common: whole.common, scientific: whole.scientific, score: whole.score, box: nil))
    }
    var best: [String: SpeciesEntry] = [:]
    for s in found where best[s.scientific].map({ s.score > $0.score }) ?? true { best[s.scientific] = s }
    return best.values
        .sorted { $0.score != $1.score ? $0.score > $1.score : $0.scientific < $1.scientific }
        .prefix(SpeciesPolicy.maxSpecies)
        .map { var e = $0; e.score = (e.score * 1000).rounded() / 1000; return e }
}

/// Applies the animal-cue guard. A guarded whole-frame answer is removed. Gives nil when no species is left.
func guardSpecies(_ s: SpeciesResult, subjects: [String]) -> SpeciesResult? {
    var kept = s
    if isGuarded(s, subjects: subjects) { kept.whole = [] }
    return decideSpecies(kept, subjects: nil).isEmpty ? nil : kept
}
