import Foundation

/// Rose's telephone past. Places, people and 555-01 numbers are all made up.
public struct PretendPast: Sendable {
    let daysAgo: Int
    let time: (hour: Int, minute: Int)
    let errand: String
    let place: Place
    let task: String
    let ending: Ending
    let answer: String
    let proof: Int?
    let talk: [String]

    init(_ daysAgo: Int, _ hour: Int, _ minute: Int, _ name: String, _ number: String, _ task: String, _ ending: Ending, _ answer: String, proof: Int? = nil, errand: String? = nil, _ talk: [String]) {
        self.daysAgo = daysAgo
        time = (hour, minute)
        place = Place(name: name, number: number)
        self.errand = errand ?? "errand-\(name.filter(\.isLetter).lowercased())"
        (self.task, self.ending, self.answer, self.proof, self.talk) = (task, ending, answer, proof, talk)
    }

    private static let hotel = "Find a hotel near Union Square, one person, under $150"

    static let all: [PretendPast] = [
        PretendPast(0, 17, 48, "Luigi's Pretty Good Pizza", "+16155550142", "Ask Luigi's for a table for 4, Friday at 7", .gotIt, "Friday at 7:30, table for 4.", proof: 4, [
            "T Luigi's, hello.", "B ~Do you have a table for 4 on Friday at 7?", "T 7 is full. I have 7:30, next to the piano.", "B 7:30 is good. So Friday at 7:30, for Rose. Right?",
            "T Okay, see you Friday. Nobody plays the piano, don't worry.", "B Thank you, goodbye.",
        ]),
        PretendPast(0, 16, 12, "Never Leave Fitness", "+16155550176", "Cancel my membership at Never Leave Fitness", .gotIt, "Cancelled. It ends on January 31.", proof: 4, [
            "T Never Leave Fitness, this is Kyle.", "B ~This is about cancelling her membership.", "T Can I ask why?", "B She would like to stop paying for it.", "T Fair enough. It ends on January 31.",
            "B January 31. Thank you, goodbye.",
        ]),
        PretendPast(0, 11, 20, "Cycle Corner", "+16155550179", "Ask Cycle Corner if they have the blue kids' bike, 20 inch", .theySaidNo, "No. The blue bike is gone.", proof: 2, [
            "T Cycle Corner.", "B ~Do you still have the blue kids' bike, 20 inch?", "T The blue one is gone. We get more in March.", "B In March. Thank you, goodbye.",
        ]),
        PretendPast(1, 21, 20, "The Almost Grand Hotel", "+14155550131", hotel, .nobodyPickedUp, "Nobody picked up.", errand: "errand-hotels", []),
        PretendPast(1, 21, 22, "Hotel Probably Quiet", "+14155550132", hotel, .theySaidNo, "They are full tonight.", proof: 2, errand: "errand-hotels", [
            "T Probably Quiet, good evening.", "B ~Do you have a room tonight, for one person, under $150?", "T Let me look. No, we are full. There is a harp convention.", "B Thank you, goodbye.",
        ]),
        PretendPast(1, 21, 24, "The Sleepy Moose", "+14155550133", hotel, .gotIt, "One left, $129, kept until 9.", proof: 4, errand: "errand-hotels", [
            "T Sleepy Moose.", "B ~Do you have a room tonight, for one person, under $150?", "T One left. $129. It faces the moose.", "B Can you keep it for Rose until 9?", "T Sure, until 9.", "B Until 9, for Rose. Thank you, goodbye.",
        ]),
        PretendPast(1, 17, 15, "Oak Street Pharmacy", "+16155550108", "Ask the pharmacy if they are open on Sunday", .gotIt, "Open on Sunday, 10 to 4.", proof: 2, [
            "T Oak Street Pharmacy.", "B ~Are you open on Sunday?", "T Yes, from ten to four.", "B Ten to four on Sunday. Thank you, goodbye.",
        ]),
        PretendPast(1, 15, 40, "Mom", "+16155550102", "Ask Mom what she wants for dinner on Sunday", .gotIt, "Soup. And you should call her yourself.", proof: 4, [
            "T Hello?", "B ~What would you like for dinner on Sunday?", "T An AI. My daughter has an AI call her mother.", "B That's right. It's about dinner.", "T Soup. And tell her she can call me herself.",
            "B Soup, and she should call you herself. I'll tell her. Goodbye.",
        ]),
        PretendPast(1, 9, 5, "Bella's Shoe Repair", "+16155550114", "Ask Bella's if my boots are ready, ticket 214", .gotIt, "Your boots are ready. Open until 6.", proof: 2, [
            "T Bella's.", "B ~Are her boots ready? The ticket says 214.", "T 214. The brown ones. They're ready.", "B Until when are you open today?", "T Six. After that I am a private person.", "B Until six. Thank you, goodbye.",
        ]),
        PretendPast(2, 14, 31, "Miller Hardware", "+16155550121", "Ask Miller Hardware if they can cut a key like this one", .nobodyCouldSay, "Nobody could say. Ann is back on Monday.", [
            "T Miller Hardware.", "B ~Can you cut a key for an old garden gate?", "T Only Ann can do that. She is back on Monday.", "B I'll tell her. Thank you, goodbye.",
        ]),
        PretendPast(2, 10, 8, "Citywide Internet", "+16155550181", "Call Citywide Internet, my January bill is $14 too high", .gotIt, "The bill was wrong. You get $14 back.", proof: 5, [
            "T Citywide Internet, this is Priya.", "B ~Her January bill is fourteen dollars too high. Can you take a look?", "T One second. Yes. That's for a box she sent back in November.", "B Can she get the money back?",
            "T Sure, I see it here.", "T She gets fourteen dollars back on the next bill.", "B Fourteen dollars, on the next bill. Thank you, Priya. Goodbye.",
        ]),
        PretendPast(3, 8, 50, "Bay Plumbing", "+16155550128", "Ask Bay Plumbing when they can look at the kitchen sink, and what it costs", .gotIt, "Tomorrow, 8 to 10. $90 to take a look.", proof: 4, [
            "T Bay Plumbing.", "B ~Her kitchen sink is blocked. When could somebody come?", "T Tomorrow morning, between eight and ten.", "B And what does it cost?", "T Ninety dollars to take a look. The pipe costs extra.",
            "B Tomorrow, eight to ten, ninety dollars. Yes, please.", "T See you tomorrow.",
        ]),
        PretendPast(4, 16, 2, "Airport Lost and Found", "+16155550190", "Ask the airport if they found my green umbrella", .theySaidNo, "No. Eleven umbrellas, none of them yours.", proof: 2, [
            "T Lost and Found.", "B ~She left a green umbrella at gate 12 on Thursday. Did you find it?", "T I have eleven umbrellas. None of them is green.", "B Is there another place she could ask?",
            "T The sky. Sorry. Try again on Friday.", "B She'll try again on Friday. Thank you, goodbye.",
        ]),
        PretendPast(5, 11, 11, "Main Library", "+16155550150", "Ask the library if they have The Long Quiet by A. Marsh", .gotIt, "They have it, and keep it until Friday.", proof: 4, [
            "T Main Library, good morning.", "B ~Do you have a book called The Long Quiet, by A. Marsh?", "T One copy. Nobody has ever taken it.", "B Could you put it aside for Rose?", "T Yes, until Friday. At the front desk.",
            "B Until Friday, at the front desk. Thank you, goodbye.",
        ]),
        PretendPast(8, 13, 25, "Dolores Hair", "+16155550137", "Get me a haircut at Dolores this week", .gotIt, "Thursday at 4:15, with Dolores.", proof: 4, [
            "T Dolores Hair.", "B ~Is there a time for a haircut this week?", "T Thursday at 3, or at 4:15.", "B 4:15 is good. It's for Rose.", "T Thursday, 4:15, Rose. With me.", "B Thank you, goodbye.",
        ]),
        PretendPast(9, 18, 0, "Dr. Lee", "+16155550164", "Ask Dr. Lee to move my appointment to next week", .nobodyPickedUp, "Nobody picked up.", []),
        PretendPast(16, 12, 40, "Parking Office", "+16155550118", "Ask the parking office how to pay ticket 8841", .gotIt, "Online or at window 3, until December 30.", proof: 2, [
            "T Parking Office.", "B ~How can she pay ticket 8841?", "T Online, or here at window 3. Until December 30.", "B Until December 30. Thank you, goodbye.",
        ]),
        PretendPast(23, 9, 45, "Green Thumb Nursery", "+16155550125", "Ask Green Thumb if a lemon tree survives in my kitchen", .gotIt, "Yes, by the window. Water it once a week.", proof: 2, [
            "T Green Thumb.", "B ~Does a lemon tree survive in a kitchen?", "T By the window, yes. Once a week some water. Not more, they drown.", "B Once a week. Thank you, goodbye.",
        ]),
    ]

    func began(_ now: Date, at place: Int) -> Date {
        let calendar = Calendar.current
        let day = calendar.date(byAdding: .day, value: -daysAgo, to: calendar.startOfDay(for: now)) ?? now
        let wanted = calendar.date(bySettingHour: time.hour, minute: time.minute, second: 0, of: day) ?? day
        return wanted < now ? wanted : now.addingTimeInterval(-Double(place + 1) * 2820)
    }
}

/// What the pretend program keeps besides the call that runs.
struct PretendShelf: Sendable {
    var calls: [WholeCall] = []
    var errands: [Errand] = []
    var numbers: [SavedNumber] = []
    var voices = PretendShelf.ready
    var account = Account(plan: "starter", minutesLeft: 87, renewsAt: nil, email: "rose@example.com")
    var callerName = "Rose"
    var asksFirst = false

    static let ready = [
        Voice(id: "nora", name: "Nora", line: "Calm. Never in a hurry.", isOwn: false, isChosen: true),
        Voice(id: "sam", name: "Sam", line: "Friendly. Everybody's neighbor.", isOwn: false, isChosen: false),
        Voice(id: "june", name: "June", line: "Bright. Has had her coffee.", isOwn: false, isChosen: false),
        Voice(id: "otis", name: "Otis", line: "Deep. Good with landlords.", isOwn: false, isChosen: false),
    ]

    static let page = PageToRead(
        sentenceId: "sentence-1",
        words: "My name is my own, this is my voice, and I agree that Bluebox makes a copy of it. My words are apple, river, seven.",
        page: [
            "Today I am trying something new. In a moment a computer will talk with my voice, which is a little funny and a little strange.",
            "I like slow mornings, warm bread and long walks by the water. When a friend calls, I say: hello, how are you? What are we doing this weekend?",
            "Well, that was easy. Thank you for listening!",
        ].joined(separator: "\n\n")
    )

    static let ownWords = "Hi, it's me. I never said this out loud. I just typed it."

    static func says(_ voice: Voice) -> String {
        switch voice.id {
        case "nora": "Hi Kyle. I'm an AI, calling for Rose. She'd like to cancel."
        case "sam": "Hi, I'm an AI, calling for Rose. Do you have a table on Friday?"
        case "june": "Hi! I'm an AI, calling for Rose. Are her boots ready?"
        case "otis": "Good evening. I'm an AI, calling for Rose. It's about the rent."
        default: ownWords
        }
    }

    /// A telephone that was used for weeks.
    static func lived(_ now: Date) -> PretendShelf {
        var shelf = PretendShelf()
        shelf.account = Account(plan: "starter", minutesLeft: 87, renewsAt: now.addingTimeInterval(7 * 86400), email: "rose@example.com")
        for (at, past) in PretendPast.all.enumerated() {
            let began = past.began(now, at: at)
            var time = began
            let turns = past.talk.map { line in
                let isBluebox = line.hasPrefix("B")
                let words = line.dropFirst(2).replacingOccurrences(of: "~", with: "\(PretendPlace.hello) ")
                defer { time += Double(words.split(separator: " ").count) * 0.38 + 0.9 }
                return Spoken(isBluebox: isBluebox, words: words, at: time)
            }
            let call = PastCall(
                id: "call-past-\(at)", errandId: past.errand, name: past.place.name, number: past.place.number, startedAt: began,
                seconds: turns.isEmpty ? 30 : Int(time.timeIntervalSince(began)), ending: past.ending, answer: past.answer, proof: past.proof.map { turns[$0].words }
            )
            shelf.calls.append(WholeCall(call: call, task: past.task, turns: turns))
        }
        shelf.calls.sort { $0.call.startedAt > $1.call.startedAt }
        for call in shelf.calls where !shelf.errands.contains(where: { $0.id == call.call.errandId }) {
            let all = shelf.calls.filter { $0.call.errandId == call.call.errandId }.reversed()
            var places = all.map { CalledPlace(name: $0.call.name, number: $0.call.number, state: .done, callId: $0.call.id, ending: $0.call.ending, answer: $0.call.answer) }
            if places.count > 1 { places.append(CalledPlace(name: "Two Pillows Inn", number: "+14155550134", state: .skipped)) }
            guard let id = call.call.errandId, let best = all.first(where: { $0.call.ending == .gotIt }) ?? all.last else { continue }
            shelf.errands.append(Errand(
                id: id, startedAt: all.first?.call.startedAt ?? now, task: call.task, places: places, ending: best.call.ending,
                answer: places.count > 1 ? "\(best.call.name): \(best.call.answer ?? "")" : best.call.answer, proof: best.call.proof
            ))
        }
        shelf.numbers = [
            ("Bella's Shoe Repair", "+16155550114"), ("Dr. Lee", "+16155550164"), ("Luigi's Pretty Good Pizza", "+16155550142"),
            ("Main Library", "+16155550150"), ("Mom", "+16155550102"), ("Never Leave Fitness", "+16155550176"), ("Oak Street Pharmacy", "+16155550108"),
        ].map { SavedNumber(number: $0.1, name: $0.0) }
        return shelf
    }
}
