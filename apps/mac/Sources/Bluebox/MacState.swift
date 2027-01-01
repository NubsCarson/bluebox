import Foundation
import SystemConfiguration

enum MacState {
    static var computerName: String { SCDynamicStoreCopyComputerName(nil, nil) as String? ?? "this Mac" }
}
