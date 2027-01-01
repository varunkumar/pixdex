import CoreLocation

/// What Start needs is "Always" with precise location.
enum LocationAccess: Equatable { case ready, notAsked, notAlways, approximate, denied }

/// Where fixes come from. Both closures are called on the main thread.
protocol LocationSource: AnyObject {
    var access: LocationAccess { get }
    var onFix: ((TrackPoint) -> Void)? { get set }
    var onAccessChange: (() -> Void)? { get set }
    func requestAccess()
    func start()
    func stop()
}

/// Core Location, also in the background. It has no distance filter: the recorder applies the rule, so that Stop
/// knows the latest position.
final class CoreLocationSource: NSObject, LocationSource, CLLocationManagerDelegate {
    var onFix: ((TrackPoint) -> Void)?
    var onAccessChange: (() -> Void)?
    private let manager = CLLocationManager()
    private var wantsAlways = false

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
        manager.pausesLocationUpdatesAutomatically = false
    }

    var access: LocationAccess {
        switch manager.authorizationStatus {
        case .notDetermined: .notAsked
        case .authorizedWhenInUse: .notAlways
        case .authorizedAlways: manager.accuracyAuthorization == .fullAccuracy ? .ready : .approximate
        default: .denied
        }
    }

    /// iOS asks "While Using" first. The "Always" question follows when the answer arrives.
    func requestAccess() {
        if manager.authorizationStatus == .notDetermined {
            wantsAlways = true
            manager.requestWhenInUseAuthorization()
        } else {
            manager.requestAlwaysAuthorization()
        }
    }

    func start() {
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
    }

    func stop() {
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        for location in locations {
            onFix?(TrackPoint(time: location.timestamp, latitude: location.coordinate.latitude,
                              longitude: location.coordinate.longitude, elevation: location.altitude,
                              accuracy: location.horizontalAccuracy))
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // A lost signal is normal. A lost permission arrives in the authorization callback.
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if wantsAlways, manager.authorizationStatus == .authorizedWhenInUse {
            wantsAlways = false
            manager.requestAlwaysAuthorization()
        }
        onAccessChange?()
    }
}
