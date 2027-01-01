import MapKit
import SwiftUI

/// The track lines on an Apple map. The lines show also without a network.
struct TrackMap: View {
    var segments: [[TrackPoint]]
    var showsUser = false
    @State private var position = MapCameraPosition.automatic

    var body: some View {
        Map(position: $position) {
            ForEach(segments.indices, id: \.self) { index in
                let coordinates = segments[index].map {
                    CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude)
                }
                if coordinates.count > 1 {
                    MapPolyline(coordinates: coordinates).stroke(.tint, lineWidth: 4)
                } else if let only = coordinates.first {
                    Marker("Point", coordinate: only)
                }
            }
            if showsUser { UserAnnotation() }
        }
        .frame(height: 280)
        .listRowInsets(EdgeInsets())
        .onChange(of: segments.count) { position = .automatic }
        .onChange(of: segments.first?.first?.time) { position = .automatic }
    }
}
