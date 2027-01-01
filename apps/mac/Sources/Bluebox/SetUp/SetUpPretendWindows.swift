// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import BlueboxKit
import SwiftUI
import UniformTypeIdentifiers

struct SetUpPretendWindow: View {
    let window: SetUpPretendMac.Window
    let mac: SetUpPretendMac
    var word = "RIVER"
    var act: (SetUpPretendMac.Act) -> Void = { _ in }
    @State private var allowed: Set<String> = []
    @State private var isOver = false
    @State private var email = ""
    @State private var code = ""
    @Environment(\.setUpDrawn) private var isDrawn

    static func size(_ window: SetUpPretendMac.Window) -> CGSize {
        switch window {
        case .browser: CGSize(width: 620, height: 470)
        case .password: CGSize(width: 330, height: 292)
        case .allow: CGSize(width: 330, height: 270)
        case .control: CGSize(width: 380, height: 220)
        case .finger: CGSize(width: 270, height: 226)
        case .hearingList, .pressingList, .accountPage: CGSize(width: 660, height: 500)
        case .phoneApp: CGSize(width: 520, height: 400)
        case .phoneSettings: CGSize(width: 470, height: 270)
        case .threeApps: CGSize(width: 430, height: 280)
        }
    }

    static func title(_ window: SetUpPretendMac.Window) -> String {
        switch window {
        case .browser: "Pretend browser"
        case .password, .allow, .control, .finger, .threeApps: "Pretend question"
        case .hearingList, .pressingList, .accountPage: "Pretend System Settings"
        case .phoneApp: "Pretend Phone"
        case .phoneSettings: "Pretend Phone settings"
        }
    }

    var body: some View {
        content
            .padding(24)
            .frame(width: Self.size(window).width, height: Self.size(window).height)
            .background(SetUpInk.pane)
    }

    @ViewBuilder private var content: some View {
        switch window {
        case .browser: browser
        case .password: password
        case .allow: allow
        case .control: control
        case .finger: finger
        case .hearingList: settings { hearing }
        case .pressingList: settings { pressing }
        case .accountPage: settings { account }
        case .phoneApp: phoneApp
        case .phoneSettings: phoneSettings
        case .threeApps: threeApps
        }
    }

    // MARK: The website

    @ViewBuilder private var browser: some View {
        switch mac.page {
        case .email: form("Your email", "No password. We send you a code to type in. In this try write what you like.", $email, "you@example.com", "Send code", .typeEmail)
        case .code: form("Code from the email", "Eight letters and digits. In this try any will do.", $code, "ABCD-2345", "Sign in", .typeCode)
        case .yes:
            VStack(spacing: 20) {
                Text("Is this your Mac?").setUpSmall(22, .semibold).foregroundStyle(SetUpInk.text)
                Text(word).setUpSmall(58, .bold).kerning(6).foregroundStyle(SetUpInk.text)
                pageButton("Yes, this is my Mac", .sayYes).padding(.top, 8)
            }
        case .plans:
            VStack(spacing: 12) {
                Text("Pick a plan").setUpHeadline(26).foregroundStyle(SetUpInk.text).padding(.bottom, 8)
                ForEach(Array([("Starter", "$9"), ("Creator", "$19"), ("Studio", "$39")].enumerated()), id: \.offset) { _, plan in
                    Button { act(.pickPlan) } label: {
                        HStack {
                            Text(plan.0).setUpSmall(18, .medium)
                            Spacer()
                            Text("\(plan.1) a month").setUpSmall(18, .semibold)
                        }
                        .foregroundStyle(SetUpInk.text)
                        .padding(.horizontal, 20)
                        .frame(height: 66)
                        .background { RoundedRectangle(cornerRadius: 16, style: .continuous).fill(SetUpInk.paneFill) }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .setUpMark(plan.0, .button)
                }
            }
            .frame(width: 420)
        case .free:
            VStack(spacing: 18) {
                SetUpRoundTick(side: 62, share: 1)
                Text("You're in.").setUpHeadline(28).foregroundStyle(SetUpInk.text)
                Text(SetUpWords.firstIsFree).setUpSmall(18, .medium).foregroundStyle(SetUpInk.soft)
                pageButton("Back to Bluebox", .pressBack).padding(.top, 12)
            }
        case .paid:
            VStack(spacing: 18) {
                SetUpRoundTick(side: 62, share: 1)
                Text("Thank you. You're in.").setUpHeadline(28).foregroundStyle(SetUpInk.text)
                pageButton("Back to Bluebox", .pressBack).padding(.top, 12)
            }
        }
    }

    private func pageButton(_ words: String, _ does: SetUpPretendMac.Act) -> some View {
        Button(words) { act(does) }.buttonStyle(SetUpMainKey(isBlue: true)).keyboardShortcut(.defaultAction).setUpMark(words, .button)
    }

    private func form(_ label: String, _ small: String, _ typed: Binding<String>, _ example: String, _ button: String, _ does: SetUpPretendMac.Act) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(label).setUpSmall(20, .semibold).foregroundStyle(SetUpInk.text)
            Group {
                if isDrawn { Text(example).foregroundStyle(SetUpInk.faint) } else { TextField(example, text: typed).textFieldStyle(.plain).onSubmit { act(does) } }
            }
            .setUpSmall(18)
            .padding(.horizontal, 16)
            .frame(width: 380, height: 50, alignment: .leading)
            .background { RoundedRectangle(cornerRadius: 13, style: .continuous).fill(SetUpInk.paneFill) }
            Text(small).setUpSmall(14).foregroundStyle(SetUpInk.paneSoft).fixedSize(horizontal: false, vertical: true)
            pageButton(button, does).padding(.top, 6)
        }
        .frame(width: 380)
    }

    // MARK: Questions of macOS

    private func question(_ head: String, _ text: String, @ViewBuilder _ middle: () -> some View, no: String, _ refuse: SetUpPretendMac.Act, yes: String, _ agree: SetUpPretendMac.Act) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 14) {
                SetUpAppIcon(side: 44)
                VStack(alignment: .leading, spacing: 5) {
                    Text(head).setUpSmall(15, .semibold).foregroundStyle(SetUpInk.text)
                    Text(text).setUpSmall(13).foregroundStyle(SetUpInk.paneSoft)
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            middle()
            Spacer(minLength: 10)
            HStack(spacing: 10) {
                Spacer(minLength: 0)
                Button(no) { act(refuse) }.buttonStyle(SetUpQuietKey(isStrong: true)).setUpMark(no, .button)
                Button(yes) { act(agree) }.buttonStyle(SetUpMainKey(isBlue: true)).setUpMark(yes, .button)
            }
        }
    }

    private var password: some View {
        question("Bluebox wants to make changes.", "Your real Mac asks for its password here. In this try it is filled in, so type nothing.", {
            HStack(spacing: 6) { ForEach(0..<8, id: \.self) { _ in Circle().fill(SetUpInk.text).frame(width: 7, height: 7) } }
                .padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
                .background { RoundedRectangle(cornerRadius: 10, style: .continuous).fill(SetUpInk.paneFill) }.padding(.top, 18)
        }, no: "Cancel", .refusePassword, yes: "OK", .givePassword)
    }

    private var allow: some View {
        question("\u{201C}Bluebox\u{201D} would like access to record your system audio.", SetUpAllowQuestion.why, { EmptyView() }, no: "Don\u{2019}t Allow", .dontAllow, yes: "Allow", .allow)
    }

    private var control: some View {
        question(
            "\u{201C}Bluebox\u{201D} would like to control this computer using accessibility features.", "Grant access to this application in Privacy & Security settings, located in System Settings.", { EmptyView() },
            no: "Deny", .deny, yes: "Open System Settings", .openTheList
        )
    }

    private var finger: some View {
        VStack(spacing: 14) {
            Image(systemName: "touchid").font(.system(size: 42)).foregroundStyle(SetUpInk.blue)
            Text("Your finger or your password").setUpSmall(14, .medium).foregroundStyle(SetUpInk.text)
            HStack(spacing: 8) {
                Button("Cancel") { act(.refuseFinger) }.buttonStyle(SetUpQuietKey(isStrong: true)).setUpMark("Cancel", .button)
                Button("Here you go") { act(.giveFinger) }.buttonStyle(SetUpMainKey(isBlue: true)).setUpMark("Here you go", .button)
            }
        }
    }

    private var threeApps: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("May Bluebox press buttons here?").setUpSmall(16, .semibold).foregroundStyle(SetUpInk.text).padding(.bottom, 14)
            ForEach(["Notification Center", "Phone", "FaceTime"], id: \.self) { name in
                HStack {
                    Text(name).setUpSmall(15).foregroundStyle(SetUpInk.text)
                    Spacer()
                    Button(allowed.contains(name) ? "At Any Time" : "Ask First") {
                        allowed.insert(name)
                        if allowed.count == 3 { act(.flipPressing) }
                    }
                    .buttonStyle(SetUpQuietKey(isStrong: allowed.contains(name)))
                    .setUpMark(name, .button)
                }
                .frame(height: 56)
                .overlay(alignment: .top) { Rectangle().fill(SetUpInk.hair).frame(height: 1) }
            }
        }
    }

    // MARK: Lists

    private func settings(@ViewBuilder _ page: () -> some View) -> some View {
        HStack(alignment: .top, spacing: 24) {
            VStack(alignment: .leading, spacing: 17) {
                ForEach(Array([72.0, 58, 86, 64, 92, 70, 52, 80].enumerated()), id: \.offset) { at, width in
                    HStack(spacing: 9) {
                        RoundedRectangle(cornerRadius: 5, style: .continuous).fill(at == 4 ? AnyShapeStyle(SetUpInk.blue) : AnyShapeStyle(SetUpInk.bone)).frame(width: 18, height: 18)
                        SetUpBone(width: width, height: 7)
                    }
                }
            }
            .padding(.top, 6)
            .frame(width: 130, alignment: .leading)
            page().frame(maxWidth: .infinity, alignment: .topLeading)
        }
        .frame(maxHeight: .infinity, alignment: .top)
    }

    private func toggle(_ name: String?, on: Bool, bone: Double = 90, press: @escaping () -> Void = {}) -> some View {
        Button(action: press) { SetUpListRow(name: name, bone: bone, on: on ? 1 : 0, scale: 0.84).contentShape(Rectangle()) }.buttonStyle(.plain).disabled(name == nil).setUpMark("switch at \(name ?? "nobody")", .button)
    }

    private var pressing: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(mac.way.listName).setUpSmall(18, .semibold).foregroundStyle(SetUpInk.text)
            Text(SetUpPressingPicture.summary).setUpSmall(13).foregroundStyle(SetUpInk.paneSoft).fixedSize(horizontal: false, vertical: true)
            VStack(spacing: 0) {
                if mac.hasOtherApps {
                    toggle(nil, on: true)
                    toggle(nil, on: false, bone: 120)
                    toggle(nil, on: true, bone: 70)
                }
                if mac.isListed { toggle("Bluebox", on: mac.facts.mayPress) { act(.flipPressing) } }
                if !mac.hasOtherApps, !mac.isListed { Text(SetUpPressingPicture.noItems).setUpSmall(14).foregroundStyle(SetUpInk.paneSoft).frame(maxWidth: .infinity, maxHeight: .infinity) }
                Spacer(minLength: 0)
                HStack {
                    Button { act(.giveFinger) } label: { Image(systemName: "plus").font(.system(size: 13, weight: .semibold)).foregroundStyle(SetUpInk.text).frame(width: 34, height: 30).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityLabel("Add").setUpMark("Add", .button)
                    Spacer()
                }
                .overlay(alignment: .top) { Rectangle().fill(SetUpInk.hair).frame(height: 1) }
            }
            .frame(height: 280)
            .setUpMark("the box", .picture)
            .background { RoundedRectangle(cornerRadius: 13, style: .continuous).fill(SetUpInk.paneFill) }
            .overlay { RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(SetUpInk.blue, lineWidth: 2.5).opacity(isOver ? 1 : 0).allowsHitTesting(false) }
            .modifier(SetUpDrop(isOver: $isOver) { act(.dropInTheBox) })
        }
    }

    private var hearing: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Screen & System Audio Recording").setUpSmall(18, .semibold).foregroundStyle(SetUpInk.text)
            VStack(spacing: 0) {
                toggle(nil, on: true)
                toggle(nil, on: false, bone: 120)
            }
            .background { RoundedRectangle(cornerRadius: 13, style: .continuous).fill(SetUpInk.paneFill) }
            Text("System Audio Recording Only").setUpSmall(15, .semibold).foregroundStyle(SetUpInk.text).padding(.top, 16)
            VStack(spacing: 0) {
                toggle("Bluebox", on: mac.facts.mayHear == .yes) { act(.flipHearing) }
                toggle(nil, on: false, bone: 76)
            }
            .background { RoundedRectangle(cornerRadius: 13, style: .continuous).fill(SetUpInk.paneFill) }
        }
    }

    private var account: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 14) {
                Image(systemName: "person.fill").font(.system(size: 24, weight: .semibold)).foregroundStyle(.white).frame(width: 54, height: 54).background { Circle().fill(mac.facts.sameAppleAccount == true ? AnyShapeStyle(SetUpInk.blue) : AnyShapeStyle(Color(white: 0.5))) }
                VStack(alignment: .leading, spacing: 5) {
                    Text("Apple Account").setUpSmall(18, .semibold).foregroundStyle(SetUpInk.text)
                    Text(mac.facts.sameAppleAccount == true ? "The one of your iPhone" : "Another one than on your iPhone").setUpSmall(13).foregroundStyle(SetUpInk.paneSoft)
                }
            }
            VStack(spacing: 0) {
                toggle(nil, on: true)
                toggle(nil, on: true, bone: 120)
                toggle(nil, on: true, bone: 70)
            }
            .background { RoundedRectangle(cornerRadius: 13, style: .continuous).fill(SetUpInk.paneFill) }
            Spacer(minLength: 0)
            Button("Sign Out, and in with the other") { act(.useOneAccount) }.buttonStyle(SetUpQuietKey(isStrong: true)).setUpMark("Sign Out", .button)
        }
    }

    // MARK: The Phone app

    private var phoneApp: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 8) {
                Text("In this try the menu stands here:").setUpSmall(13).foregroundStyle(SetUpInk.paneSoft)
                Button("Phone, then Settings\u{2026}") { act(.openPhoneSettings) }.buttonStyle(SetUpPillKey()).setUpMark("Phone menu", .button)
            }
            ForEach([120.0, 86, 140, 98, 110, 76], id: \.self) { width in
                HStack(spacing: 12) {
                    Circle().fill(SetUpInk.bone).frame(width: 30, height: 30)
                    SetUpBone(width: width, height: 8)
                    Spacer()
                    SetUpBone(width: 40, height: 7)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var phoneSettings: some View {
        VStack(alignment: .leading, spacing: 22) {
            SetUpBone(width: 210, height: 9)
            Button { act(.tickPhone) } label: {
                HStack(spacing: 12) {
                    RoundedRectangle(cornerRadius: 6, style: .continuous).fill(mac.facts.macSharesCalls == true ? AnyShapeStyle(SetUpInk.blue) : AnyShapeStyle(SetUpInk.strongFill)).frame(width: 22, height: 22)
                        .overlay { SetUpTick(share: mac.facts.macSharesCalls == true ? 1 : 0).stroke(SetUpInk.onBlue, style: StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round)).padding(5) }
                    Text("Calls from iPhone").setUpSmall(16, .semibold).foregroundStyle(SetUpInk.text)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .setUpMark("Calls from iPhone", .button)
            SetUpBone(width: 160, height: 9)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct SetUpDrop: ViewModifier {
    @Binding var isOver: Bool
    let dropped: () -> Void
    @Environment(\.setUpDrawn) private var isDrawn

    func body(content: Content) -> some View {
        if isDrawn {
            content
        } else {
            content.onDrop(of: [.fileURL], isTargeted: $isOver) { _ in
                dropped()
                return true
            }
        }
    }
}
