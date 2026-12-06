import XCTest
@testable import PixdeX

/// Cases follow agent/src/species/decide.ts and the animal cue in agent/src/species/cue.ts.
final class SpeciesGuardTests: XCTestCase {
    private func cand(_ common: String, _ sci: String, _ kind: String, _ score: Double) -> Candidate {
        Candidate(common: common, scientific: sci, kind: kind, score: score)
    }

    private func detection(whole: [Candidate], boxes: [SpeciesBox] = []) -> SpeciesResult {
        SpeciesResult(whole: whole, boxes: boxes)
    }

    private let langur = ("Gray Langur", "Semnopithecus entellus", "Mammalia")

    func testGuardDropsAWeakSpeciesWhenSubjectsNameNoAnimal() {
        let d = detection(whole: [cand(langur.0, langur.1, langur.2, 0.6)])
        XCTAssertNil(guardSpecies(d, subjects: ["woman", "beach"]))
    }

    func testGuardKeepsAWeakSpeciesWhenSubjectsNameAnAnimal() throws {
        let d = detection(whole: [cand(langur.0, langur.1, langur.2, 0.6)])
        let kept = try XCTUnwrap(guardSpecies(d, subjects: ["leopard", "big cat"]))
        XCTAssertEqual(decideSpecies(kept, subjects: nil).map(\.scientific), [langur.1])
    }

    func testGuardKeepsAStrongSpeciesWithoutACue() {
        let d = detection(whole: [cand(langur.0, langur.1, langur.2, 0.95)])
        XCTAssertNotNil(guardSpecies(d, subjects: ["woman"]))
    }

    func testCueCanBeTheLastWordOfThePredictedName() {
        let d = detection(whole: [cand("Black-rumped Flameback", "Dinopium benghalense", "Aves", 0.6)])
        XCTAssertNotNil(guardSpecies(d, subjects: ["flameback"]))
        XCTAssertNil(guardSpecies(d, subjects: ["black"]))
    }

    func testCueMatchesWholeWordsOnly() {
        let d = detection(whole: [cand(langur.0, langur.1, langur.2, 0.6)])
        XCTAssertNil(guardSpecies(d, subjects: ["catalog", "dogma"]))
        XCTAssertNotNil(guardSpecies(d, subjects: ["Cat!"]))
    }

    func testBirdBoxesAreNotGuardedAndReplaceAWholeFrameBird() throws {
        let box = SpeciesBox(box: [0.1, 0.2, 0.5, 0.6], det: 0.9, preds: [cand("Indian Roller", "Coracias benghalensis", "Aves", 0.8)])
        let d = detection(whole: [cand("Bee-eater", "Merops orientalis", "Aves", 0.7)], boxes: [box])
        let kept = try XCTUnwrap(guardSpecies(d, subjects: ["a person"]))
        let entries = decideSpecies(kept, subjects: nil)
        XCTAssertEqual(entries.map(\.scientific), ["Coracias benghalensis"])
        XCTAssertEqual(entries.first?.box, [0.1, 0.2, 0.5, 0.6])
    }

    func testBelowTheMinimumGivesNothingAndEachSpeciesIsListedOnce() {
        XCTAssertNil(guardSpecies(detection(whole: [cand(langur.0, langur.1, langur.2, 0.4)]), subjects: ["monkey"]))
        let box = SpeciesBox(box: [0, 0, 1, 1], det: 0.9, preds: [cand("A", "Aus bus", "Aves", 0.6)])
        let twin = SpeciesBox(box: [0, 0, 0.5, 0.5], det: 0.9, preds: [cand("A", "Aus bus", "Aves", 0.9)])
        let entries = decideSpecies(detection(whole: [], boxes: [box, twin]), subjects: nil)
        XCTAssertEqual(entries.count, 1)
        XCTAssertEqual(entries[0].score, 0.9)
    }

    func testNoSubjectsMeansNoGuardInDecide() {
        let d = detection(whole: [cand(langur.0, langur.1, langur.2, 0.6)])
        XCTAssertEqual(decideSpecies(d, subjects: nil).count, 1)
        XCTAssertEqual(decideSpecies(d, subjects: []).count, 0)
    }
}
