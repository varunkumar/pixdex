// Runs the app's face code on the Mac. Usage: see compare/faces.sh
import Foundation

let arguments = CommandLine.arguments
let folder = URL(fileURLWithPath: arguments[1])
let pipeline = FacePipeline(
    detector: try await Models.load(folder.appendingPathComponent("FaceDetector.mlpackage")),
    embedder: try await Models.load(folder.appendingPathComponent("FaceEmbedder.mlpackage")))
var results: [String: [Face]] = [:]
for path in arguments.dropFirst(2) {
    let data = try Data(contentsOf: URL(fileURLWithPath: path))
    results[URL(fileURLWithPath: path).lastPathComponent] =
        try pipeline.faces(in: Raster(Raster.upright(data, maxSide: 1280)!))
}
print(String(data: try JSONEncoder().encode(results), encoding: .utf8)!)
