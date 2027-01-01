// spec/mac/index.md, "Story: Get this Mac ready without Terminal"

public struct SetUpPhoneShow: Equatable, Sendable {
    public struct Now: Equatable, Sendable {
        public let page: Int
        public let time: Double

        public init(page: Int, time: Double) { (self.page, self.time) = (page, time) }
    }

    public static let pages = 5
    public static let each = 3.8
    public static let rest = 2.4

    private var from: Double
    private var chosen: Now?
    private var sawTheLast = false

    init(at time: Double) { from = time }

    public var isByHand: Bool { chosen != nil }

    public func now(at time: Double) -> Now {
        if let chosen {
            let length = SetUpPhoneShow.each + (chosen.page == SetUpPhoneShow.pages - 1 ? SetUpPhoneShow.rest : 0.6)
            return Now(page: chosen.page, time: max(0, time - chosen.time).truncatingRemainder(dividingBy: length))
        }
        let loop = max(0, time - from).truncatingRemainder(dividingBy: Double(SetUpPhoneShow.pages) * SetUpPhoneShow.each + SetUpPhoneShow.rest)
        let page = min(SetUpPhoneShow.pages - 1, Int(loop / SetUpPhoneShow.each))
        return Now(page: page, time: loop - Double(page) * SetUpPhoneShow.each)
    }

    public func hasRun(at time: Double) -> Bool {
        sawTheLast || (chosen == nil && time - from >= Double(SetUpPhoneShow.pages) * SetUpPhoneShow.each - 1)
    }

    mutating func turn(by steps: Int, at time: Double) {
        let ran = hasRun(at: time)
        let next = min(SetUpPhoneShow.pages - 1, max(0, now(at: time).page + steps))
        chosen = Now(page: next, time: time)
        sawTheLast = ran || next == SetUpPhoneShow.pages - 1
    }
}
