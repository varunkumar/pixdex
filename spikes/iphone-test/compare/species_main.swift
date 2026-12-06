// Runs the app's species code on the Mac. Usage: see compare/species.py
import Foundation

let arguments = CommandLine.arguments
let models = URL(fileURLWithPath: arguments[1])
let region = try SpeciesRegion(folder: URL(fileURLWithPath: arguments[2]), name: arguments[3])
let pipeline = SpeciesPipeline(
    classifier: try await Models.load(models.appendingPathComponent("BioCLIPImage.mlpackage")),
    detector: try await Models.load(models.appendingPathComponent("OWLv2Bird.mlpackage")))
var results: [String: SpeciesDetection] = [:]
for path in arguments.dropFirst(4) {
    try autoreleasepool {
        let data = try Data(contentsOf: URL(fileURLWithPath: path))
        results[path] = try pipeline.identify(Raster(Raster.upright(data, maxSide: 1600)!), region: region)
    }
}
print(String(data: try JSONEncoder().encode(results), encoding: .utf8)!)
