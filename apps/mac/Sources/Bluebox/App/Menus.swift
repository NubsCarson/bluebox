// spec/mac/index.md, "Story: Use Bluebox like any other app / Everything can be done with the keyboard"
import AppKit

/// Everything that can be done stands in a menu with its keys, so nobody has to guess them.
@MainActor
func makeMainMenu(for app: BlueboxApp) -> NSMenu {
    let menu = NSMenu()
    func add(_ title: String, _ items: [NSMenuItem]) {
        let holder = NSMenuItem()
        holder.submenu = NSMenu(title: title)
        items.forEach { holder.submenu?.addItem($0) }
        menu.addItem(holder)
    }
    func item(_ title: String, _ action: Selector, _ key: String = "", _ extra: NSEvent.ModifierFlags = [], own: Bool = true) -> NSMenuItem {
        let next = NSMenuItem(title: title, action: action, keyEquivalent: key)
        next.keyEquivalentModifierMask = extra.union(.command)
        if own { next.target = app }
        return next
    }
    add("Bluebox", [
        item("About Bluebox", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), own: false),
        item("Licenses of the parts inside", #selector(BlueboxApp.showLicenses)),
        item("Look for a newer one", #selector(BlueboxApp.lookForANewerOne)),
        .separator(),
        item("Settings", #selector(BlueboxApp.showGear), ","),
        item("Get this Mac ready for calls", #selector(BlueboxApp.getReady)),
        .separator(),
        item("Hide Bluebox", #selector(NSApplication.hide(_:)), "h", own: false),
        item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", .option, own: false),
        .separator(),
        item("Quit Bluebox", #selector(NSApplication.terminate(_:)), "q", own: false),
    ])
    add("Call", [
        item("New call", #selector(BlueboxApp.newCall), "n"),
        item("Saved calls", #selector(BlueboxApp.pickSaved), "k"),
        .separator(),
        item("Hang up", #selector(BlueboxApp.hangUpNow), "."),
        .separator(),
        item("Close", #selector(NSWindow.performClose(_:)), "w", own: false),
    ])
    add("Edit", [
        item("Undo Delete", #selector(BlueboxApp.undoDelete), "z"),
        item("Undo", Selector(("undo:")), "z", own: false),
        item("Redo", Selector(("redo:")), "z", .shift, own: false),
        .separator(),
        item("Cut", #selector(NSText.cut(_:)), "x", own: false),
        item("Copy", #selector(NSText.copy(_:)), "c", own: false),
        item("Paste", #selector(NSText.paste(_:)), "v", own: false),
        item("Select All", #selector(NSText.selectAll(_:)), "a", own: false),
        .separator(),
        item("Find a word somebody said", #selector(BlueboxApp.find), "f"),
    ])
    add("Go", [
        item("Home", #selector(BlueboxApp.showHome), "1"),
        item("Calls", #selector(BlueboxApp.showCalls), "2"),
        item("Voice", #selector(BlueboxApp.showVoice), "3"),
        item("Settings", #selector(BlueboxApp.showGear), "4"),
    ])
    add("Window", [
        item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m", own: false),
        item("Zoom", #selector(NSWindow.performZoom(_:)), own: false),
        item("Open Bluebox", #selector(BlueboxApp.openWindow), "0"),
    ])
    NSApp.windowsMenu = menu.items.last?.submenu
    add("Help", [
        item("All keys", #selector(BlueboxApp.showAllKeys), "/"),
        item("Ask us", #selector(BlueboxApp.askUs)),
    ])
    NSApp.helpMenu = menu.items.last?.submenu
    return menu
}
