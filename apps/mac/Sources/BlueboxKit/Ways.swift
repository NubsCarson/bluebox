// spec/mac/index.md, "Story: Use Bluebox like any other app / No link can dial"
import Foundation

public enum Way: Equatable, Sendable {
    case inTheBrowser
    case nowhere
}

public func way(to url: URL) -> Way { url.scheme == "https" || url.scheme == "mailto" ? .inTheBrowser : .nowhere }

/// macOS starts an app from a disk image, or from a hidden copy of a download. Neither place stays.
public func isPlaceToStay(_ app: URL) -> Bool {
    !app.path.hasPrefix("/Volumes/") && !app.path.contains("/AppTranslocation/")
}
