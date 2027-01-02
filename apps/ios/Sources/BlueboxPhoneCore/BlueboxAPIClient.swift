import Foundation

public protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

public struct URLSessionHTTPTransport: HTTPTransport {
    private let session: URLSession

    public init(session: URLSession = .shared) {
        self.session = session
    }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw BlueboxAPIError.invalidResponse
        }
        return (data, http)
    }
}

public enum BlueboxAPIError: Error, LocalizedError, Equatable, Sendable {
    case invalidBaseURL(String)
    case invalidResponse
    case serverRefusal(statusCode: Int, code: String, message: String)
    case decodingFailed(String)
    case transportError(String)

    public var refusalCode: String? {
        if case .serverRefusal(_, let code, _) = self { return code }
        return nil
    }

    public var errorDescription: String? {
        switch self {
        case .invalidBaseURL(let url):
            return "Invalid Bluebox server URL: \(url)"
        case .invalidResponse:
            return "Unexpected response from Bluebox server."
        case .serverRefusal(_, let code, let message):
            if code == "NO_PLAN" || code == "NO_MONEY" {
                return "An active Bluebox plan with available minutes is required. Manage your Bluebox plan and balance on your account online."
            }
            return message
        case .decodingFailed(let detail):
            return "Could not parse server response: \(detail)"
        case .transportError(let detail):
            return detail
        }
    }
}

/// Strictly matches Bluebox Cloud Phone V2 & PR #20 endpoints (Apple Guideline 3.1.1 / 3.1.3(b) compliant — no in-app checkout):
/// - `GET /v1/health` (capabilities: `cloud_calls`, `phone_sms_auth`, etc.)
/// - `POST /api/cloud/codes`, `POST /api/cloud/sessions`, `GET /api/cloud/account`, `DELETE /api/cloud/sessions`
/// - `POST /api/cloud/auth/phone/start`, `POST /api/cloud/auth/phone/verify` (only when `phone_sms_auth == true`)
/// - `GET /api/cloud/voices`
/// - Calls & Numbers: `/api/cloud/calls*` & `/api/cloud/numbers*` (session cookie) OR `/v1/calls*` & `/v1/numbers*` (Bearer API key)
/// - Read-only account balance status: `GET /api/cloud/wallet`
public struct BlueboxAPIClient: Sendable {
    public static let defaultBaseURL = "https://app.blueboxphone.com"

    public let baseURL: URL
    public let bearerToken: String?
    private let transport: any HTTPTransport
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    public init(
        baseURLString: String = BlueboxAPIClient.defaultBaseURL,
        bearerToken: String? = nil,
        transport: any HTTPTransport = URLSessionHTTPTransport()
    ) throws {
        let cleaned = Self.sanitizeBaseURLString(baseURLString)
        guard let url = URL(string: cleaned),
              let scheme = url.scheme?.lowercased(),
              (scheme == "https" || scheme == "http"),
              url.host != nil else {
            throw BlueboxAPIError.invalidBaseURL(baseURLString)
        }
        let cleanedToken = bearerToken?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.baseURL = url
        self.bearerToken = (cleanedToken?.isEmpty == false) ? cleanedToken : nil
        self.transport = transport
        let enc = JSONEncoder()
        enc.outputFormatting = [.sortedKeys]
        self.encoder = enc
        self.decoder = JSONDecoder()
    }

    public var usesBearerAuth: Bool {
        bearerToken != nil
    }

    public static func sanitizeBaseURLString(_ raw: String) -> String {
        var trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") {
            trimmed.removeLast()
        }
        return trimmed.isEmpty ? defaultBaseURL : trimmed
    }

    public var originHeaderValue: String {
        var parts = "\(baseURL.scheme ?? "https")://\(baseURL.host ?? "app.blueboxphone.com")"
        if let port = baseURL.port {
            parts += ":\(port)"
        }
        return parts
    }

    // MARK: - Request Builder

    public func makeRequest<Body: Encodable>(
        method: String,
        path: String,
        body: Body?,
        attachBearer: Bool = true
    ) throws -> URLRequest {
        let normalizedPath = path.hasPrefix("/") ? path : "/\(path)"
        guard let url = URL(string: normalizedPath, relativeTo: baseURL)?.absoluteURL else {
            throw BlueboxAPIError.invalidBaseURL("\(baseURL.absoluteString)\(normalizedPath)")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 20
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        // Matches `cameFromOurPages(asked)` in `apps/cloud/src/session.vibe`
        request.setValue("1", forHTTPHeaderField: "x-bluebox")
        request.setValue(originHeaderValue, forHTTPHeaderField: "Origin")
        if attachBearer, let token = bearerToken {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try encoder.encode(body)
        }
        return request
    }

    public func makeRequest(method: String, path: String, attachBearer: Bool = true) throws -> URLRequest {
        let normalizedPath = path.hasPrefix("/") ? path : "/\(path)"
        guard let url = URL(string: normalizedPath, relativeTo: baseURL)?.absoluteURL else {
            throw BlueboxAPIError.invalidBaseURL("\(baseURL.absoluteString)\(normalizedPath)")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 20
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("1", forHTTPHeaderField: "x-bluebox")
        request.setValue(originHeaderValue, forHTTPHeaderField: "Origin")
        if attachBearer, let token = bearerToken {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    private func perform<Response: Decodable>(_ request: URLRequest, as type: Response.Type) async throws -> Response {
        let (data, _) = try await performRaw(request)
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw BlueboxAPIError.decodingFailed(error.localizedDescription)
        }
    }

    private func performVoid(_ request: URLRequest) async throws {
        _ = try await performRaw(request)
    }

    private func performRaw(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let data: Data
        let http: HTTPURLResponse
        do {
            (data, http) = try await transport.send(request)
        } catch let apiError as BlueboxAPIError {
            throw apiError
        } catch {
            throw BlueboxAPIError.transportError(error.localizedDescription)
        }

        guard (200..<300).contains(http.statusCode) else {
            if let refusal = try? decoder.decode(CloudRefusalBody.self, from: data) {
                throw BlueboxAPIError.serverRefusal(
                    statusCode: http.statusCode,
                    code: refusal.error,
                    message: refusal.userMessage
                )
            }
            let text = String(data: data, encoding: .utf8) ?? "HTTP \(http.statusCode)"
            throw BlueboxAPIError.serverRefusal(
                statusCode: http.statusCode,
                code: "HTTP_\(http.statusCode)",
                message: text
            )
        }
        return (data, http)
    }

    /// Removes session cookies for this server's host from `HTTPCookieStorage.shared`.
    public func clearSessionCookies() {
        guard let host = baseURL.host?.lowercased(),
              let cookies = HTTPCookieStorage.shared.cookies else { return }
        for cookie in cookies {
            let domain = cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased()
            if domain == host || host.hasSuffix(".\(domain)") {
                HTTPCookieStorage.shared.deleteCookie(cookie)
            }
        }
    }

    // MARK: - Health & Capabilities

    public func fetchHealth() async throws -> CloudHealthResponse {
        let request = try makeRequest(method: "GET", path: "/v1/health", attachBearer: false)
        return try await perform(request, as: CloudHealthResponse.self)
    }

    // MARK: - Email Auth & Session Lifecycle

    public func startEmailSignIn(email: String, robotCheck: String? = nil) async throws -> EmailCodeStartResponse {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/codes",
            body: EmailCodeStartRequest(email: email.trimmingCharacters(in: .whitespacesAndNewlines), robotCheck: robotCheck),
            attachBearer: false
        )
        return try await perform(request, as: EmailCodeStartResponse.self)
    }

    public func verifyEmailSignIn(codeId: String, code: String, agreedVersion: Int? = 1) async throws -> AccountView {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/sessions",
            body: EmailSessionCreateRequest(codeId: codeId, code: code, agreed: agreedVersion),
            attachBearer: false
        )
        return try await perform(request, as: AccountView.self)
    }

    public func fetchAccount() async throws -> AccountView {
        let request = try makeRequest(method: "GET", path: "/api/cloud/account", attachBearer: false)
        return try await perform(request, as: AccountView.self)
    }

    public func signOutSession() async throws {
        let request = try makeRequest(method: "DELETE", path: "/api/cloud/sessions", attachBearer: false)
        try await performVoid(request)
    }

    // MARK: - Phone Auth (gated behind `capabilities.phoneSmsAuth`)

    public func startPhoneSignIn(phone: String, agentPairCode: String? = nil, robotCheck: String? = nil) async throws -> PhoneAuthStartResponse {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/auth/phone/start",
            body: PhoneAuthStartRequest(phone: phone, agentPairCode: agentPairCode, robotCheck: robotCheck),
            attachBearer: false
        )
        return try await perform(request, as: PhoneAuthStartResponse.self)
    }

    public func verifyPhoneSignIn(challengeId: String, code: String) async throws -> PhoneAuthVerifyResponse {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/auth/phone/verify",
            body: PhoneAuthVerifyRequest(challengeId: challengeId, code: code),
            attachBearer: false
        )
        return try await perform(request, as: PhoneAuthVerifyResponse.self)
    }

    // MARK: - Voices

    public func fetchVoices() async throws -> VoicesView {
        let request = try makeRequest(method: "GET", path: "/api/cloud/voices")
        return try await perform(request, as: VoicesView.self)
    }

    // MARK: - Call Endpoints (Session `/api/cloud/calls` or Bearer `/v1/calls`)

    private var callsBasePath: String {
        usesBearerAuth ? "/v1/calls" : "/api/cloud/calls"
    }

    private var numbersBasePath: String {
        usesBearerAuth ? "/v1/numbers" : "/api/cloud/numbers"
    }

    public func listCalls() async throws -> ListCallsResponse {
        let request = try makeRequest(method: "GET", path: callsBasePath)
        return try await perform(request, as: ListCallsResponse.self)
    }

    public func startOutboundCall(_ payload: StartOutboundCallRequest) async throws -> StartOutboundCallResponse {
        let request = try makeRequest(method: "POST", path: callsBasePath, body: payload)
        return try await perform(request, as: StartOutboundCallResponse.self)
    }

    public func endCall(callId: String) async throws -> OkResponse {
        let encoded = callId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? callId
        let request = try makeRequest(method: "POST", path: "\(callsBasePath)/\(encoded)/end", body: EmptyBody())
        return try await perform(request, as: OkResponse.self)
    }

    public func sendDTMF(callId: String, digits: String) async throws -> SendDTMFResponse {
        let encoded = callId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? callId
        let request = try makeRequest(
            method: "POST",
            path: "\(callsBasePath)/\(encoded)/dtmf",
            body: SendDTMFRequest(digits: digits)
        )
        return try await perform(request, as: SendDTMFResponse.self)
    }

    // MARK: - Number Endpoints

    public func listNumbers() async throws -> ListNumbersResponse {
        let request = try makeRequest(method: "GET", path: numbersBasePath)
        return try await perform(request, as: ListNumbersResponse.self)
    }

    public func startCallerIdVerification(number: String, channel: String = "sms") async throws -> VerifyNumberStartResponse {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/numbers/verify/start",
            body: VerifyNumberStartRequest(number: number, channel: channel)
        )
        return try await perform(request, as: VerifyNumberStartResponse.self)
    }

    public func confirmCallerIdVerification(verificationId: String, code: String) async throws -> NumberResponse {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/numbers/verify/confirm",
            body: VerifyNumberConfirmRequest(verificationId: verificationId, code: code)
        )
        return try await perform(request, as: NumberResponse.self)
    }

    public func provisionDedicatedNumber(areaCode: String? = nil, carrier: CarrierKind? = nil) async throws -> NumberResponse {
        let request = try makeRequest(
            method: "POST",
            path: "\(numbersBasePath)/dedicated",
            body: ProvisionDedicatedNumberRequest(carrier: carrier, areaCode: areaCode)
        )
        return try await perform(request, as: NumberResponse.self)
    }

    public func releaseNumber(numberId: String) async throws -> OkResponse {
        let encoded = numberId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? numberId
        let request = try makeRequest(method: "DELETE", path: "\(numbersBasePath)/\(encoded)")
        return try await perform(request, as: OkResponse.self)
    }

    // MARK: - Read-Only Wallet & Plan Status (`GET /api/cloud/wallet`)

    public func fetchWallet() async throws -> WalletView {
        let request = try makeRequest(method: "GET", path: "/api/cloud/wallet")
        return try await perform(request, as: WalletView.self)
    }

    private struct EmptyBody: Codable {}
}
