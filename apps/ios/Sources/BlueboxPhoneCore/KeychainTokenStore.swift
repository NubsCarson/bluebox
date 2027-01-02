import Foundation
#if canImport(Security)
import Security
#endif

public protocol SecureTokenStore: Sendable {
    func loadAPIKey() -> String?
    func saveAPIKey(_ key: String)
    func deleteAPIKey()
    /// Removes stale Keychain tokens surviving an app uninstall/reinstall when UserDefaults has been cleared.
    func clearOnFreshInstallIfNeeded()
}

public extension SecureTokenStore {
    func clearOnFreshInstallIfNeeded() {}
}

/// Keychain-backed store for persisting Bluebox API keys (`bbx_key_...`) across app launches.
public struct KeychainTokenStore: SecureTokenStore {
    private let service: String
    private let account: String
    private static let installSentinelKey = "bluebox.hasLaunchedBefore"

    public init(service: String = "com.blueboxphone.app.auth", account: String = "api_key") {
        self.service = service
        self.account = account
    }

    public func clearOnFreshInstallIfNeeded() {
        let defaults = UserDefaults.standard
        if !defaults.bool(forKey: Self.installSentinelKey) {
            deleteAPIKey()
            defaults.set(true, forKey: Self.installSentinelKey)
        }
    }

    public func loadAPIKey() -> String? {
        #if canImport(Security)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess,
              let data = result as? Data,
              let string = String(data: data, encoding: .utf8),
              !string.isEmpty else {
            return nil
        }
        return string
        #else
        return nil
        #endif
    }

    public func saveAPIKey(_ key: String) {
        #if canImport(Security)
        let trimmed = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let data = trimmed.data(using: .utf8) else {
            deleteAPIKey()
            return
        }
        let baseQuery: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(baseQuery as CFDictionary)
        var addQuery = baseQuery
        addQuery[kSecValueData as String] = data
        addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(addQuery as CFDictionary, nil)
        #endif
    }

    public func deleteAPIKey() {
        #if canImport(Security)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
        #endif
    }
}

/// Thread-safe in-memory token store for deterministic unit testing.
public final class InMemoryTokenStore: SecureTokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var key: String?

    public init(initialKey: String? = nil) {
        self.key = initialKey
    }

    public func loadAPIKey() -> String? {
        lock.withLock { key }
    }

    public func saveAPIKey(_ key: String) {
        lock.withLock { self.key = key.trimmingCharacters(in: .whitespacesAndNewlines) }
    }

    public func deleteAPIKey() {
        lock.withLock { key = nil }
    }
}
