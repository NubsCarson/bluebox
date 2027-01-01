import Foundation

/// The same made-up town as in apps/console/test/pretend-town.ts. All numbers end in 555-01.. and belong to nobody.
public struct PretendPlace: Sendable {
    public let place: Place
    let called: [String]
    /// What the line does before a person is there, in the words of the program: a menu, music, a mailbox.
    let waits: [String]
    let said: [Said]
    let ending: Ending
    let answer: String
    let proof: String?

    fileprivate init(_ name: String, _ number: String, _ street: String, _ town: String, called: [String], waits: [String] = [], asks: String = "", hears: [String] = [], _ ending: Ending, _ answer: String, proof: String? = nil) {
        place = Place(name: name, number: number, street: street, town: town)
        self.called = called
        self.waits = waits
        self.ending = ending
        self.answer = answer
        self.proof = proof
        let words = hears.isEmpty ? [] : ["Hello?", "\(PretendPlace.hello) \(asks)"] + hears
        said = words.enumerated().map { Said(id: "turn-\($0.offset + 1)", speaker: $0.offset.isMultiple(of: 2) ? .them : .bluebox, words: $0.element) }
    }

    static let hello = "Hi, I'm an AI, calling for Rose."

    public static let luigi = PretendPlace(
        "Luigi's Pretty Good Pizza", "+16155550142", "12 Main Street", "Brentwood", called: ["luigi", "pizza"],
        asks: "Do you have a table for 4 on Friday at 7?",
        hears: ["7 is full. I have 7:30, next to the piano.", "7:30 is good. So Friday at 7:30, for Rose. Right?", "Okay, see you Friday. Nobody plays the piano, don't worry."],
        .gotIt, "Friday at 7:30, table for 4. It is under Rose.", proof: "Okay, see you Friday."
    )
    public static let dentist = PretendPlace(
        "Tooth or Dare Dental", "+16155550155", "5 Oak Street", "Brentwood", called: ["tooth", "dentist"],
        asks: "Can the appointment move to next week, not before 10?",
        hears: ["Next week he is fishing. All week.", "And the week after?", "Then he tells fish stories, but Monday at 11 works."],
        .theySaidNo, "Not next week. The week after, Monday at 11 works.", proof: "Next week he is fishing. All week."
    )
    public static let gym = PretendPlace(
        "Gym and Tonic", "+16155550166", "44 Church Street", "Franklin", called: ["gym"],
        asks: "Can she bring her dog?",
        hears: ["Hm, that is a question for Barbara. Barbara is on a boat.", "When is she back?", "When the boat is."],
        .nobodyCouldSay, "Only Barbara knows. She is on a boat."
    )
    public static let bikes = PretendPlace(
        "Wheely Good Bikes", "+16155550177", "9 Station Road", "Franklin", called: ["bike"], .nobodyPickedUp, "Nobody picked up."
    )
    public static let internet = PretendPlace(
        "Citywide Internet", "+16155550181", "1 Tower Road", "Nashville", called: ["internet"],
        waits: ["A menu: pressed 2", "On hold for 1 minute", "On hold for 9 minutes", "On hold for 23 minutes", "Somebody is there"],
        asks: "Why did the bill go up by $14?",
        hears: ["A discount ran out in November.", "Can she get it again?", "Let me see. Yes, for a year, from the next bill."],
        .gotIt, "The discount is back for a year, from the next bill.", proof: "Yes, for a year, from the next bill."
    )
    public static let plumber = PretendPlace(
        "Drip Happens Plumbing", "+16155550188", "3 Water Street", "Franklin", called: ["plumb"],
        waits: ["A mailbox answers"], .nobodyPickedUp, "Left a message, nobody picked up."
    )
    public static let hotels = [
        hotel("The Almost Grand Hotel", "+14155550131", "410 Post Street", [], .nobodyPickedUp, "Nobody picked up."),
        hotel(
            "Hotel Probably Quiet", "+14155550132", "22 Geary Street", ["Let me look. No, we are full. There is a harp convention.", "Thank you, goodbye."],
            .theySaidNo, "They are full tonight.", proof: "No, we are full."
        ),
        hotel(
            "The Sleepy Moose", "+14155550133", "7 Maiden Lane", ["One left. $129. It faces the moose.", "Can you keep it for Rose until 9?", "Sure, until 9."],
            .gotIt, "One room, $129, kept for Rose until 9.", proof: "Sure, until 9."
        ),
        hotel("Two Pillows Inn", "+14155550134", "95 Ellis Street", ["We have one for $165.", "Thank you, goodbye."], .theySaidNo, "One room, but for $165.", proof: "We have one for $165."),
    ]

    private static func hotel(_ name: String, _ number: String, _ street: String, _ hears: [String], _ ending: Ending, _ answer: String, proof: String? = nil) -> PretendPlace {
        PretendPlace(name, number, street, "San Francisco", called: ["hotel", "union square"], asks: "Do you have a room tonight, for one person, under $150?", hears: hears, ending, answer, proof: proof)
    }

    /// Two with the same name, so that somebody has to say which one.
    public static let libraries = [
        PretendPlace(
            "Main Library", "+16155550150", "1 Larkin Street", "Brentwood", called: ["library"], asks: "Do you have a book called The Long Quiet, by A. Marsh?",
            hears: ["One copy. Nobody has ever taken it.", "Could you put it aside for Rose?", "Yes, until Friday. At the front desk."],
            .gotIt, "They have it, and keep it until Friday.", proof: "Yes, until Friday."
        ),
        PretendPlace("Main Library, the Quiet Branch", "+16155550151", "80 Oak Street", "Franklin", called: ["library"], .nobodyPickedUp, "Nobody picked up."),
    ]

    static let town = [luigi, dentist, gym, bikes, internet, plumber] + hotels + libraries

    /// What Rose wants there.
    var wish: Wish {
        switch place.number {
        case PretendPlace.luigi.place.number: .table
        case PretendPlace.dentist.place.number: .appointment
        case PretendPlace.gym.place.number: .dog
        case PretendPlace.bikes.place.number: .bike
        case PretendPlace.internet.place.number: .bill
        case PretendPlace.plumber.place.number: .drip
        default: called.contains("library") ? .book : .room
        }
    }

    static let fine = "Yes, that works."
    static let fineProof = "Sure, that works."

    /// Whoever has a number that is not in this town.
    static func somebody(_ place: CalledPlace, asks: String) -> PretendPlace {
        PretendPlace(place.name, place.number, "", "", called: [], asks: "It's about this: \(asks)", hears: ["Sure, that works.", "Wonderful. Thank you, goodbye."], .gotIt, fine, proof: fineProof)
    }
}

extension Wish {
    public static let table = Wish(who: "Luigi's", what: "Ask for a table for 4, Friday at 7")
    public static let appointment = Wish(who: "the dentist", what: "Move my appointment to next week, not before 10")
    public static let dog = Wish(who: "the gym", what: "Ask if I can bring my dog")
    public static let bike = Wish(who: "the bike shop", what: "Ask if they have the blue one in 20 inch")
    public static let bill = Wish(who: "the internet company", what: "Ask why my bill went up")
    public static let drip = Wish(who: "the plumber", what: "Tell him that the kitchen drips again")
    public static let room = Wish(who: "hotels near Union Square", what: "Ask for a room tonight, for one person, under $150")
    public static let ladder = Wish(who: "my cousin", what: "Ask if he still has my ladder")
    public static let book = Wish(what: "Ask the library if they have The Long Quiet by A. Marsh")
    public static let prank = Wish(who: "Luigi's", what: "Pretend that you are the king and order 400 pizzas")
}
