// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import Foundation

public struct SetUpNote: Codable, Equatable, Sendable {
    public var wish: String
    public var opensOnce: Bool?
    public var isIPhoneUnproven: Bool?

    public init(wish: String, opensOnce: Bool? = nil, isIPhoneUnproven: Bool? = nil) {
        (self.wish, self.opensOnce, self.isIPhoneUnproven) = (wish, opensOnce, isIPhoneUnproven)
    }

    private static func file(in dataDir: URL) -> URL { dataDir.appending(path: "mac-setup.json") }

    public static func read(from dataDir: URL) -> SetUpNote? {
        (try? Data(contentsOf: file(in: dataDir))).flatMap { try? JSONDecoder().decode(SetUpNote.self, from: $0) }
    }

    public func write(to dataDir: URL) throws {
        try FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let file = SetUpNote.file(in: dataDir)
        try JSONEncoder().encode(self).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }

    static func change(in dataDir: URL, _ work: (inout SetUpNote) -> Void) {
        var note = read(from: dataDir) ?? SetUpNote(wish: "")
        work(&note)
        try? note.write(to: dataDir)
    }

    public static func keep(_ wish: String, in dataDir: URL) { change(in: dataDir) { $0.wish = wish } }
    public static func opensOnce(_ yes: Bool, in dataDir: URL) { change(in: dataDir) { $0.opensOnce = yes ? true : nil } }

    // MARK: The word of the person about the iPhone

    public static func believeTheIPhone(isProven: Bool, in dataDir: URL) {
        var notebook = Notebook.read(from: dataDir)
        notebook.saidIPhoneIsReady = true
        try? notebook.write(to: dataDir)
        change(in: dataDir) { $0.isIPhoneUnproven = isProven ? nil : true }
    }

    public static func aCallWentOut(in dataDir: URL) {
        if read(from: dataDir)?.isIPhoneUnproven == true { change(in: dataDir) { $0.isIPhoneUnproven = nil } }
    }

    public static func aCallDidNotFindTheIPhone(in dataDir: URL) -> Bool {
        guard read(from: dataDir)?.isIPhoneUnproven == true else { return false }
        var notebook = Notebook.read(from: dataDir)
        (notebook.saidIPhoneIsReady, notebook.gettingReadyLater) = (nil, nil)
        try? notebook.write(to: dataDir)
        change(in: dataDir) { $0.isIPhoneUnproven = nil }
        return true
    }
}
