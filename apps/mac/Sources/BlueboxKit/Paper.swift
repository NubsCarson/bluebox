import Foundation

/// What must outlive the app: the words of the person, and which answers nobody has seen yet.
struct Paper: Codable, Equatable {
    var wish = Wish()
    /// Wishes that made room for a saved one. The last one comes back first.
    var aside: [Wish] = []
    /// The words of a saved wish or an old errand, as long as nobody changed them.
    var borrowed: Wish?
    var sent: [String: Wish] = [:]
    var waited: [String] = []
    /// Answers that nobody has looked at yet.
    var unseen: [String] = []
    /// Written while a call ran. They go out one after the other when the line is free.
    var queue: [Wish] = []
    /// They still waited when the app ended. Only the person sends them.
    var left: [Wish] = []
    var shown: String?

    init() {}

    init(from decoder: any Decoder) throws {
        let kept = try decoder.container(keyedBy: CodingKeys.self)
        wish = (try? kept.decode(Wish.self, forKey: .wish)) ?? Wish()
        aside = (try? kept.decode([Wish].self, forKey: .aside)) ?? []
        borrowed = try? kept.decode(Wish.self, forKey: .borrowed)
        sent = (try? kept.decode([String: Wish].self, forKey: .sent)) ?? [:]
        waited = (try? kept.decode([String].self, forKey: .waited)) ?? []
        unseen = (try? kept.decode([String].self, forKey: .unseen)) ?? []
        queue = (try? kept.decode([Wish].self, forKey: .queue)) ?? []
        left = (try? kept.decode([Wish].self, forKey: .left)) ?? []
        shown = try? kept.decode(String.self, forKey: .shown)
    }

    /// A new start sends nothing. The first one that waited stands in the bar, and the others come after it.
    mutating func takeTheQueueBack() {
        guard let first = queue.first else { return }
        let typed = wish.isEmpty || wish == first ? [] : [wish]
        aside = (aside + typed + queue.dropFirst().reversed()).suffix(10)
        (wish, left, queue, borrowed) = (first, queue, [], nil)
    }

    static func file(in dataDir: URL) -> URL { dataDir.appending(path: "mac-wish.json") }

    static func read(from file: URL) -> Paper {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Paper.self, from: $0) } ?? Paper()
    }

    func write(to file: URL) throws {
        try makePrivateFolder(file.deletingLastPathComponent())
        try JSONEncoder().encode(self).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }
}
