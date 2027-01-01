// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import CoreGraphics

public struct SetUpKeeper: Equatable, Sendable {
    private var wasThere: [String: Bool] = [:]

    public init() {}

    public mutating func opens(_ app: String, isVisible: Bool) { if wasThere[app] == nil { wasThere[app] = isVisible } }
    public func mayPutAway(_ app: String) -> Bool { wasThere[app] == false }
}

extension SetUpHelp {
    public func mayShow(isInFront: Bool, other: String?, list: String?) -> Bool {
        if self == .done || self == .back || isInFront { return true }
        guard let other else { return true }
        return other == list || SetUpWay.askers.contains(other)
    }
}

extension SetUpNews.Drop {
    public init(at point: CGPoint, wasTaken: Bool, window: CGRect?) {
        let isInside = window?.contains(point) ?? false
        self = isInside && wasTaken ? .inTheBox : !isInside && wasTaken ? .copied : .beside
    }
}
