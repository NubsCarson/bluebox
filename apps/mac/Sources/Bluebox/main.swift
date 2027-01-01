import AppKit
import BlueboxKit

let app = NSApplication.shared
let launch = Launch(
    arguments: CommandLine.arguments, homeDir: FileManager.default.homeDirectoryForCurrentUser,
    alwaysPretends: Bundle.main.object(forInfoDictionaryKey: "BlueboxPretends") as? Bool == true
)
if let answer = SoundPart.answer(to: CommandLine.arguments, resources: Bundle.main.resourceURL) { exit(answer.rawValue) }
#if DEBUG
if SetUpShots.run(CommandLine.arguments) { exit(0) }
#endif
if let folder = launch.pictures {
    Shots.take(into: folder)
} else if CommandLine.arguments.contains(Walk.argument) {
    Walk.start()
} else {
    let bluebox = BlueboxApp(launch: launch)
    app.delegate = bluebox
    app.run()
}
