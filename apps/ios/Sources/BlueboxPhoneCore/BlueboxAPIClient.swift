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

    public var errorDescription: String? {
        switch self {
        case .invalidBaseURL(let url):
            return "Invalid Bluebox server URL: \(url)"
        case .invalidResponse:
            return "Unexpected response from Bluebox server."
        case .serverRefusal(_, _, let message):
            return message
        case .decodingFailed(let detail):
            return "Could not parse server response: \(detail)"
        case .transportError(let detail):
            return detail
        }
    }
}

/// Strictly matches Bluebox Cloud Phone V2 endpoints (`0020` & `0021`):
/// - `POST /api/cloud/auth/phone/start`
/// - `POST /api/cloud/auth/phone/verify`
/// - `GET /api/cloud/calls`
/// - `POST /api/cloud/calls`
/// - `POST /api/cloud/calls/:id/end`
/// - `POST /api/cloud/calls/:id/dtmf`
/// - `GET /api/cloud/numbers`
/// - `POST /api/cloud/numbers/verify/start`
/// - `POST /api/cloud/numbers/verify/confirm`
/// - `POST /api/cloud/numbers/dedicated`
/// - `DELETE /api/cloud/numbers/:id`
/// - `GET /api/cloud/wallet`
/// - `POST /api/cloud/checkout`
/// - `POST /api/cloud/wallet/keep-going`
public struct BlueboxAPIClient: Sendable {
    public static let defaultBaseURL = "https://app.blueboxphone.com"

    public let baseURL: URL
    private let transport: any HTTPTransport
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    public init(baseURLString: String = BlueboxAPIClient.defaultBaseURL, transport: any HTTPTransport = URLSessionHTTPTransport()) throws {
        let cleaned = Self.sanitizeBaseURLString(baseURLString)
        guard let url = URL(string: cleaned),
              let scheme = url.scheme?.lowercased(),
              (scheme == "https" || scheme == "http"),
              url.host != nil else {
            throw BlueboxAPIError.invalidBaseURL(baseURLString)
        }
        self.baseURL = url
        self.transport = transport
        let enc = JSONEncoder()
        enc.outputFormatting = [.sortedKeys]
        self.encoder = enc
        self.decoder = JSONDecoder()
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
        body: Body?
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
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try encoder.encode(body)
        }
        return request
    }

    public func makeRequest(method: String, path: String) throws -> URLRequest {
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
        return request
    }

    private func perform<Response: Decodable>(_ request: URLRequest, as type: Response.Type) async throws -> Response {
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

        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw BlueboxAPIError.decodingFailed(error.localizedDescription)
        }
    }

    // MARK: - Auth Endpoints

    public func startPhoneSignIn(phone: String, agentPairCode: String? = nil) async throws -> PhoneAuthStartResponse {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/auth/phone/start",
            body: PhoneAuthStartRequest(phone: phone, agentPairCode: agentPairCode)
        )
        return try await perform(request, as: PhoneAuthStartResponse.self)
    }

    public func verifyPhoneSignIn(challengeId: String, code: String) async throws -> PhoneAuthVerifyResponse {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/auth/phone/verify",
            body: PhoneAuthVerifyRequest(challengeId: challengeId, code: code)
        )
        return try await perform(request, as: PhoneAuthVerifyResponse.self)
    }

    // MARK: - Call Endpoints

    public func listCalls() async throws -> ListCallsResponse {
        let request = try makeRequest(method: "GET", path: "/api/cloud/calls")
        return try await perform(request, as: ListCallsResponse.self)
    }

    public func startOutboundCall(_ payload: StartOutboundCallRequest) async throws -> StartOutboundCallResponse {
        let request = try makeRequest(method: "POST", path: "/api/cloud/calls", body: payload)
        return try await perform(request, as: StartOutboundCallResponse.self)
    }

    public func endCall(callId: String) async throws -> OkResponse {
        let encoded = callId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? callId
        let request = try makeRequest(method: "POST", path: "/api/cloud/calls/\(encoded)/end", body: EmptyBody())
        return try await perform(request, as: OkResponse.self)
    }

    public func sendDTMF(callId: String, digits: String) async throws -> SendDTMFResponse {
        let encoded = callId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? callId
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/calls/\(encoded)/dtmf",
            body: SendDTMFRequest(digits: digits)
        )
        return try await perform(request, as: SendDTMFResponse.self)
    }

    // MARK: - Number Endpoints

    public func listNumbers() async throws -> ListNumbersResponse {
        let request = try makeRequest(method: "GET", path: "/api/cloud/numbers")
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
            path: "/api/cloud/numbers/dedicated",
            body: ProvisionDedicatedNumberRequest(carrier: carrier, areaCode: areaCode)
        )
        return try await perform(request, as: NumberResponse.self)
    }

    public func releaseNumber(numberId: String) async throws -> OkResponse {
        let encoded = numberId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? numberId
        let request = try makeRequest(method: "DELETE", path: "/api/cloud/numbers/\(encoded)")
        return try await perform(request, as: OkResponse.self)
    }

    // MARK: - Wallet & Plan Endpoints

    public func fetchWallet() async throws -> WalletView {
        let request = try makeRequest(method: "GET", path: "/api/cloud/wallet")
        return try await perform(request, as: WalletView.self)
    }

    public func startCheckout(item: CloudCheckoutItem) async throws -> CheckoutResponse {
        let request = try makeRequest(method: "POST", path: "/api/cloud/checkout", body: CheckoutRequest(item: item))
        return try await perform(request, as: CheckoutResponse.self)
    }

    public func setAutoRefill(on: Bool, limitMicros: Int? = nil) async throws -> WalletView {
        let request = try makeRequest(
            method: "POST",
            path: "/api/cloud/wallet/keep-going",
            body: KeepGoingUpdateRequest(on: on, limit: on ? (limitMicros ?? KeepGoingView.defaultLimitMicros) : nil)
        )
        return try await perform(request, as: WalletView.self)
    }

    private struct EmptyBody: Codable {}
}
