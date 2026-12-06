import XCTest
@testable import PixdeX

final class ThermalPolicyTests: XCTestCase {
    private let policy = ThermalPolicy()

    func testSeriousThermalStatePauses() {
        for state in [ProcessInfo.ThermalState.serious, .critical] {
            XCTAssertEqual(policy.action(state: state, charging: true, chargingOnly: true), .pause)
            XCTAssertEqual(policy.action(state: state, charging: false, chargingOnly: false), .pause)
        }
    }

    func testNominalAndFairRun() {
        for state in [ProcessInfo.ThermalState.nominal, .fair] {
            XCTAssertEqual(policy.action(state: state, charging: true, chargingOnly: true), .run)
            XCTAssertEqual(policy.action(state: state, charging: false, chargingOnly: false), .run)
        }
    }

    func testNotChargingWaitsWhenChargingOnly() {
        XCTAssertEqual(policy.action(state: .nominal, charging: false, chargingOnly: true), .wait)
        XCTAssertEqual(policy.action(state: .fair, charging: false, chargingOnly: true), .wait)
        XCTAssertEqual(policy.action(state: .nominal, charging: true, chargingOnly: true), .run)
    }
}
