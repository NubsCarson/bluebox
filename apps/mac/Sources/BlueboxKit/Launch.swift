import Foundation

public struct Launch: Equatable, Sendable {
    public var dataDir: URL
    public var port: Int?
    public var picture: URL?
    /// Everything can be tried without a call, a key or a permission.
    public var pretends = false
    /// Pictures of every state go into this folder.
    public var pictures: URL?

    /// `alwaysPretends`: a build for trying out, which calls nobody until it is started with --real.
    public init(arguments: [String], homeDir: URL, alwaysPretends: Bool = false) {
        func value(_ name: String) -> String? {
            guard let at = arguments.firstIndex(of: name), at + 1 < arguments.count else { return nil }
            return arguments[at + 1]
        }
        dataDir = value("--data-dir").map { URL(fileURLWithPath: $0, isDirectory: true) }
            ?? homeDir.appending(path: ".bluebox", directoryHint: .isDirectory)
        port = value("--port").flatMap(Int.init).flatMap { (1...65535).contains($0) ? $0 : nil }
        picture = value("--picture").map { URL(fileURLWithPath: $0) }
        pictures = value("--pictures").map { URL(fileURLWithPath: $0, isDirectory: true) }
        pretends = arguments.contains("--pretend") || pictures != nil || alwaysPretends && !arguments.contains("--real")
        if pretends, value("--data-dir") == nil { dataDir = Launch.pretendDir }
    }

    /// It never touches the real one.
    static let pretendDir = FileManager.default.temporaryDirectory.appending(path: "bluebox-pretend", directoryHint: .isDirectory)
}
