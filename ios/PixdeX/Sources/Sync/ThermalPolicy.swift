import Foundation

/// When the sync may run. Serious or critical heat pauses. Not charging waits when the user chose charging only.
struct ThermalPolicy {
    enum Action: Equatable { case run, pause, wait }

    func action(state: ProcessInfo.ThermalState, charging: Bool, chargingOnly: Bool) -> Action {
        switch state {
        case .serious, .critical: return .pause
        default: return chargingOnly && !charging ? .wait : .run
        }
    }
}
