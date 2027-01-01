// spec/mac/index.md, "Story: See and manage everything without the website"
import BlueboxKit
import SwiftUI

/// Everything about the person and this Mac. Paying is the one thing that is on app.blueboxphone.com.
struct GearPlace: View {
    let desk: Desk
    let mac: MacSettings
    let size: CGSize
    @State private var hasOpened = false

    private var gear: GearRoom { desk.gear }
    private var board: Switchboard { desk.board }

    var body: some View {
        ScrollViewReader { reader in
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    HStack(alignment: .bottom, spacing: 30) {
                        Head(headline: gear.headline)
                        if gear.account == .nobody { Button("Sign in") { desk.getReady(nil, false) }.buttonStyle(Key()) } else if gear.account != nil { getMore }
                    }
                    rows
                }
                .column()
                .padding(.top, size.height < 720 ? 80 : 98)
                .padding(.bottom, 20)
            }
            .safeAreaPadding(.bottom, 64)
            .scrollIndicators(.never)
            .softEdges(top: 24, bottom: 0)
            .onChange(of: gear.fold, initial: true) { _, fold in
                guard let fold else { return }
                withAnimation(Motion.smooth) { reader.scrollTo(fold, anchor: .bottom) }
            }
        }
    }

    private var hasAPlan: Bool { gear.account?.plan != nil }

    private var getMore: some View {
        Button {
            if !hasAPlan { desk.showPlans() } else if let page = URL(string: "https://app.blueboxphone.com/plans#more") { desk.openPage(page) }
            hasOpened = true
            Task {
                try? await Task.sleep(for: .seconds(2.6))
                hasOpened = false
            }
        } label: {
            HStack(spacing: 7) {
                Text(hasOpened ? "It's in your browser" : hasAPlan ? "Get more" : "See the price")
                Image(systemName: hasOpened ? "checkmark" : "arrow.up.right").font(.system(size: 11, weight: .bold))
            }
        }
        .buttonStyle(Key(kind: .second))
    }

    private var rows: some View {
        VStack(alignment: .leading, spacing: 0) {
            if desk.needsSetUp { Setting("This Mac can't call yet") { Button("Get it ready") { desk.getReady(nil, false) }.buttonStyle(Key(kind: .second, high: 34)) } }
            Setting("I call for") { TypedOver(words: board.callerName, hint: "Your name") { gear.callFor($0) } }
            Setting("I call with") { Text(mac.phoneName).words(15).foregroundStyle(Ink.soft) }
            Setting("Open me anywhere", note: mac.isShortcutTaken ? "Another app has these keys." : nil) {
                if let spare = mac.spareShortcut { Button("Use \(spare.words)") { mac.setShortcut(spare) }.buttonStyle(Key(kind: .second, high: 34)).accessibilityLabel("Use \(spare.spoken)") }
                ShortcutKeys(mac: mac)
            }
            Switch("One sound when there's an answer", isOn: mac.isLoud) { mac.isLoud = $0 }
            Switch("Start with this Mac", isOn: mac.startsWithTheMac) { mac.setStartsWithTheMac($0) }
            Switch("Ask me before each call", isOn: board.asksFirst) { gear.askFirst($0) }
            Switch("Pick up calls for me", isOn: gear.pickingUp?.isOn == true, note: gear.pickUpWords) { gear.pickUp($0) }.disabled(gear.pickingUp == nil || gear.isChangingPickUp)
            if !mac.isPretending { SoundRow { [board] in board.isBusy || board.line != .quiet } }
            Folded(gear: gear, fold: .numbers, name: "Saved numbers", count: gear.numbers.count) { NumberList(gear: gear) }
            Folded(gear: gear, fold: .saved, name: "Saved calls", count: gear.saved.count) { SavedOnes(gear: gear) }
            if gear.isSignedIn, gear.account != nil {
                Setting(gear.account?.email == nil ? "Connected with your account" : "Signed in") {
                    if let email = gear.account?.email { Text(email).words(15).foregroundStyle(Ink.soft).textSelection(.enabled) }
                    Button("Sign out") { gear.signOut() }.buttonStyle(QuietKey()).padding(.trailing, -8).disabled(!gear.maySignOut).opacity(gear.maySignOut ? 1 : 0.4).help(gear.maySignOut ? "" : "After the call")
                }
            }
            Folded(gear: gear, fold: .delete, name: "Delete", count: nil, isLast: true) { Wiping(desk: desk) }
        }
    }
}

private struct Setting<End: View>: View {
    let name: String
    let note: String?
    @ViewBuilder let end: End
    @Environment(\.textScale) private var scale

    init(_ name: String, note: String? = nil, @ViewBuilder end: () -> End) {
        (self.name, self.note) = (name, note)
        self.end = end()
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).words(16, .medium).foregroundStyle(Ink.text)
                    if let note { Text(note).words(14).foregroundStyle(Ink.soft) }
                }
                .padding(.vertical, note == nil ? 0 : 8)
                Spacer(minLength: 10)
                end
            }
            .frame(minHeight: 50 * min(scale, 1.4))
            Hairline()
        }
    }
}

private struct Switch: View {
    let name: String
    let isOn: Bool
    let note: String?
    let set: (Bool) -> Void
    @Environment(\.colorScheme) private var scheme

    init(_ name: String, isOn: Bool, note: String? = nil, set: @escaping (Bool) -> Void) { (self.name, self.isOn, self.note, self.set) = (name, isOn, note, set) }

    var body: some View {
        Setting(name, note: note) {
            Toggle(name, isOn: Binding { isOn } set: { set($0) }).toggleStyle(.switch).controlSize(.large).labelsHidden().tint(Ink.sign.of(scheme))
        }
    }
}

/// A row that opens in its place.
private struct Folded<Inside: View>: View {
    let gear: GearRoom
    let fold: GearRoom.Fold
    let name: String
    let count: Int?
    var isLast = false
    @ViewBuilder let inside: Inside
    @Environment(\.textScale) private var scale

    private var isOpen: Bool { gear.fold == fold }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { gear.fold = isOpen ? nil : fold } label: {
                HStack(spacing: 14) {
                    Text(name).words(16, .medium).foregroundStyle(Ink.text)
                    Spacer(minLength: 0)
                    if let count { Text("\(count)").words(15).monospacedDigit().foregroundStyle(Ink.soft) }
                    Image(systemName: "chevron.down").font(.system(size: 11, weight: .semibold)).foregroundStyle(Ink.faint).rotationEffect(.degrees(isOpen ? 180 : 0))
                }
                .frame(minHeight: 50 * min(scale, 1.4))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(isOpen ? "open" : "closed")
            if isOpen { inside.padding(.bottom, 18).transition(.opacity) }
            if !isLast { Hairline() }
        }
        .id(fold)
        .moves(Motion.smooth, isOpen)
    }
}

/// It reads like a word, and you can type over it.
struct TypedOver: View {
    let words: String
    let hint: String
    var isWide = false
    let done: (String) -> Void
    @State private var typed = ""
    @FocusState private var isWriting: Bool
    @Environment(\.isPicture) private var isPicture

    var body: some View {
        Group {
            if isPicture { Text(words.isEmpty ? hint : words) } else {
                TextField("", text: $typed, prompt: Text(hint).foregroundStyle(Ink.faint)).textFieldStyle(.plain).focused($isWriting).multilineTextAlignment(isWide ? .leading : .trailing)
            }
        }
        .words(isWide ? 15 : 16, isWide ? .medium : .semibold)
        .foregroundStyle(Ink.text)
        .fixedSize(horizontal: !isWide, vertical: true)
        .frame(minWidth: isWide ? nil : 18, maxWidth: isWide ? .infinity : 260, alignment: isWide ? .leading : .trailing)
        .fixedSize(horizontal: !isWide, vertical: false)
        .overlay(alignment: .bottom) { Rectangle().fill(Ink.blue).frame(height: 1.5).offset(y: 2).opacity(!isWide || isWriting ? 1 : 0) }
        .onSubmit { isWriting = false }
        .onExitCommand {
            typed = words
            isWriting = false
        }
        .onChange(of: words, initial: true) { typed = words }
        .onChange(of: isWriting) { _, now in if !now { if typed.trimmingCharacters(in: .whitespaces).isEmpty { typed = words } else { done(typed) } } }
        .accessibilityLabel(hint)
    }
}

/// Click, press the new keys, done.
private struct ShortcutKeys: View {
    let mac: MacSettings
    @State private var listens = false
    @State private var ear: Any?

    var body: some View {
        Button { if listens { stop() } else { listen() } } label: {
            HStack(spacing: 5) {
                if listens {
                    Text("Press the new keys").words(14, .semibold).foregroundStyle(Ink.blue).padding(.horizontal, 12).frame(height: 28).overlay { Capsule().strokeBorder(Ink.blue, lineWidth: 1.5) }
                } else {
                    ForEach(mac.shortcut.keys, id: \.self) { key in
                        Text(key).words(13, .semibold).foregroundStyle(Ink.text).padding(.horizontal, 9).frame(minWidth: 28).frame(height: 28).background(Ink.fill, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    }
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(listens ? "Press the new keys" : "Shortcut, \(mac.shortcut.spoken). Press to change it.")
        .onDisappear(perform: stop)
    }

    private func listen() {
        listens = true
        mac.pauseShortcut()
        ear = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { press in
            if press.keyCode == 53 { stop() } else if let next = Shortcut(press) {
                mac.setShortcut(next)
                stop()
            }
            return nil
        }
    }

    private func stop() {
        guard listens else { return }
        if let ear { NSEvent.removeMonitor(ear) }
        (ear, listens) = (nil, false)
        mac.setShortcut(mac.shortcut)
    }
}

private struct NumberList: View {
    let gear: GearRoom
    @State private var name = ""
    @State private var number = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if gear.numbers.isEmpty { Text("Nobody yet. Everybody I call for you lands here.").words(15).foregroundStyle(Ink.soft).padding(.bottom, 8) }
            ForEach(gear.numbers) { one in
                HStack(spacing: 16) {
                    TypedOver(words: one.name, hint: "A name", isWide: true) { if $0 != one.name { gear.save(number: one.number, as: $0) } }
                    Text(phoneWords(one.number)).words(15).monospacedDigit().foregroundStyle(Ink.soft).textSelection(.enabled)
                    Button { gear.delete(one) } label: { Image(systemName: "xmark") }.buttonStyle(RoundKey(side: 28, isBare: true)).accessibilityLabel("Delete \(one.name)")
                }
                .frame(minHeight: 44)
            }
            HStack(spacing: 10) {
                Box(words: $name, hint: "Name", go: add)
                Box(words: $number, hint: "Phone number", go: add)
                Button("Save", action: add).buttonStyle(Key(kind: .second)).disabled(number.filter(\.isNumber).count < 7)
            }
            .padding(.top, 8)
        }
    }

    private func add() {
        guard number.filter(\.isNumber).count >= 7 else { return }
        gear.save(number: number, as: name)
        (name, number) = ("", "")
    }
}

private struct Box: View {
    @Binding var words: String
    let hint: String
    let go: () -> Void
    @Environment(\.isPicture) private var isPicture

    var body: some View {
        Group {
            if isPicture { Text(hint).foregroundStyle(Ink.faint).frame(maxWidth: .infinity, alignment: .leading) } else { TextField("", text: $words, prompt: Text(hint).foregroundStyle(Ink.faint)).textFieldStyle(.plain).onSubmit(go) }
        }
        .words(15)
        .padding(.horizontal, 14)
        .frame(minHeight: 38)
        .background(Ink.fill, in: Capsule())
        .accessibilityLabel(hint)
    }
}

private struct SavedOnes: View {
    let gear: GearRoom

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if gear.saved.isEmpty { Text("Nothing yet. After an answer, press Save this.").words(15).foregroundStyle(Ink.soft) }
            ForEach(gear.saved) { one in
                HStack(spacing: 16) {
                    TypedOver(words: one.name, hint: "A name", isWide: true) { gear.rename(one, to: $0) }
                    Text(one.wish.sentence).words(15).foregroundStyle(Ink.soft).lineLimit(1).frame(maxWidth: .infinity, alignment: .trailing)
                    Button { gear.delete(one) } label: { Image(systemName: "xmark") }.buttonStyle(RoundKey(side: 28, isBare: true)).accessibilityLabel("Delete \(one.name)")
                }
                .frame(minHeight: 44)
            }
        }
    }
}

/// Two buttons that want to be held. Off while somebody is on the line.
private struct Wiping: View {
    let desk: Desk

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            one("All calls", "Every answer, every word, every name and number. Your voice, your settings, your saved calls and who said never to call again stay.") { desk.gear.deleteAllCalls() }
            one("Everything", "Calls, numbers, your voice, your account on this Mac. Your plan stays until you end it on app.blueboxphone.com.") {
                Task { if await desk.gear.deleteEverything().value { desk.enter(.home) } }
            }
        }
        .padding(.top, 8)
        .disabled(!desk.gear.mayDeleteAll)
    }

    private func one(_ name: String, _ words: String, done: @escaping () -> Void) -> some View {
        HStack(spacing: 36) {
            VStack(alignment: .leading, spacing: 1) {
                Text(name).words(15, .semibold).foregroundStyle(Ink.text)
                Text(desk.gear.mayDeleteAll ? words : "Not while somebody is on the line.").words(14.5).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            HoldKey(words: "Hold to delete", done: done).accessibilityHint(name)
        }
    }
}
