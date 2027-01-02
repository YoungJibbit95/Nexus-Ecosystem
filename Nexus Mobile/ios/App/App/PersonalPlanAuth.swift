import CryptoKit
import Foundation
import Network
import SafariServices
import Security
import UIKit

// Only for the local, open-source client. No app-server, relay or API-key fallback.
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
@MainActor
final class PersonalPlanAuth {
    struct Failure: LocalizedError {
        let code: String
        init(_ code: String = "PLAN_INVALID") { self.code = code }
        var errorDescription: String? { code }
    }

    final class NoRedirect: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private static let issuer = "https://auth.openai.com"
    private static let resource = "https://api.openai.com/v1"
    private static let direct = "chatgpt.tokens.use.direct"
    private static let initial = "dynamic_agent_client"
    private static let tokenRoute = "/api/accounts/oauth/token"
    private static let revokeRoute = "/api/accounts/oauth/revoke"

    private struct Index: Codable {
        let hostId: String
        var active: String?
        var ids: [String]
    }

    private struct Profile: Codable {
        let id: String
        let clientId: String
        let subject: String
        let issuer: String
        let name: String
        var email: String
        var grant: Grant?
    }

    private struct Grant: Codable {
        let token: String
        let refresh: String?
        let idToken: String
        let scopes: [String]
        let expires: Int
        let earliest: Int
    }

    private struct Credentials: Decodable {
        let access_token: String
        let refresh_token: String?
        let id_token: String?
        let token_type: String
        let scope: String?
        let expires_in: Int
        var earliest: Int = 0

        private enum CodingKeys: String, CodingKey {
            case access_token, refresh_token, id_token, token_type, scope, expires_in
        }
    }

    private var loginTask: Task<[String: Any], Error>?
    private var browser: Browser?
    private var renewing: Task<Grant, Error>?
    private var signingOut = false

    init() {}

    // Mapping and each issued client are separate, device-bound items. Keys
    // are random handles, never email addresses or ChatGPT subject claims.
    private func key(_ id: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "nexus") + ".personal-plan.v1",
         kSecAttrAccount as String: id,
         kSecAttrSynchronizable as String: false]
    }

    private func read<T: Decodable>(_ id: String, as type: T.Type) throws -> T? {
        var query = key(id)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var value: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &value)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let bytes = value as? Data,
              let record = try? JSONDecoder().decode(type, from: bytes) else { throw Failure("PLAN_STORAGE") }
        return record
    }

    private func write<T: Encodable>(_ value: T, id: String) throws {
        guard let bytes = try? JSONEncoder().encode(value) else { throw Failure("PLAN_STORAGE") }
        var attributes = key(id)
        attributes[kSecValueData as String] = bytes
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status = SecItemAdd(attributes as CFDictionary, nil)
        if status == errSecSuccess { return }
        guard status == errSecDuplicateItem,
              SecItemUpdate(key(id) as CFDictionary, [kSecValueData as String: bytes] as CFDictionary) == errSecSuccess
        else { throw Failure("PLAN_STORAGE") }
    }

    private func index() throws -> Index {
        if let existing = try read("index", as: Index.self) { return existing }
        let fresh = Index(hostId: "urn:uuid:" + UUID().uuidString.lowercased(), active: nil, ids: [])
        try write(fresh, id: "index")
        return fresh
    }

    private func profile(_ id: String) throws -> Profile {
        guard UUID(uuidString: id) != nil, let saved = try read(id, as: Profile.self),
              saved.id == id, saved.issuer == Self.issuer else { throw Failure("PLAN_SIGN_IN") }
        return saved
    }

    func accountList() throws -> [String: Any] {
        guard let entries = try read("index", as: Index.self) else {
            return ["active": NSNull(), "profiles": [[String: Any]]()]
        }
        let profiles: [[String: Any]] = try entries.ids.map { id in
            let p = try profile(id)
            return ["id": p.id, "name": p.name, "email": p.email, "signedIn": p.grant != nil,
                    "planEnabled": p.grant?.scopes.contains(Self.direct) == true]
        }
        return ["active": entries.active as Any? ?? NSNull(), "profiles": profiles]
    }

    func cancel() {
        loginTask?.cancel()
        browser?.stop()
    }

    func login(id: String? = nil, consent: Bool = false, from presenter: UIViewController) async throws -> [String: Any] {
        guard !signingOut, loginTask == nil, renewing == nil else { throw Failure("PLAN_BUSY") }
        let task = Task { @MainActor in
            try await self.register(id: id, consent: consent, presenter: presenter)
        }
        loginTask = task
        defer { loginTask = nil }
        do {
            return try await withTaskCancellationHandler(operation: {
                try await task.value
            }, onCancel: { task.cancel() })
        } catch { throw error as? Failure ?? Failure("PLAN_ABORTED") }
    }

    func switchAccount(id: String, from presenter: UIViewController) async throws -> [String: Any] {
        try await login(id: id, from: presenter)
    }

    private func register(id: String?, consent: Bool, presenter: UIViewController) async throws -> [String: Any] {
        var entries = try index()
        let existing = try entries.ids.map { try profile($0) }
        let selected = existing.first { $0.id == id }
        guard id == nil || selected != nil else { throw Failure("PLAN_SIGN_IN") }
        var clientId = selected?.clientId ?? Self.initial
        for retry in 0...1 {
            try Task.checkCancellation()
            let flow = Browser()
            browser = flow
            defer { browser = nil }
            let state = try Self.random(), nonce = try Self.random(), verifier = try Self.random()
            var params = ["client_id": clientId, "ext_agent_host_id": entries.hostId,
                          "scope": "openid profile email offline_access resource.invoke " + Self.direct,
                          "resource": Self.resource, "response_type": "code", "state": state,
                          "nonce": nonce, "code_challenge_method": "S256",
                          "code_challenge": Self.base64(Data(SHA256.hash(data: Data(verifier.utf8))))]
            if clientId == Self.initial { params["agent_name_hint"] = "Nexus Mobile" }
            if let hint = selected?.grant?.idToken { params["id_token_hint"] = hint }
            if consent { params["prompt"] = "consent" }
            let response = try await flow.open(params, from: presenter)
            try Task.checkCancellation()
            if let issued = response.clientId {
                guard Self.opaque(issued), issued.count <= 512, issued != Self.initial,
                      clientId == Self.initial || issued == clientId else { throw Failure() }
                clientId = issued
            }
            guard clientId != Self.initial,
                  !existing.contains(where: { $0.clientId == clientId && $0.id != selected?.id }) else { throw Failure() }
            let result: Credentials
            do {
                result = try await Self.exchange(["grant_type": "authorization_code", "client_id": clientId,
                    "code": response.code, "code_verifier": verifier, "redirect_uri": response.redirect,
                    "resource": Self.resource])
            } catch let failure as Failure where failure.code == "PLAN_SIGN_IN" && retry == 0 {
                // Retry a consumed code once with entirely fresh PKCE and state.
                continue
            }
            guard let jwt = result.id_token else { throw Failure() }
            let identity = try await Self.identity(jwt, client: clientId, nonce: nonce)
            guard selected == nil || selected?.subject == identity.sub else { throw Failure() }
            let label = identity.name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let name = label.isEmpty ? "ChatGPT" : String(label.prefix(100))
            var record = selected ?? Profile(id: UUID().uuidString, clientId: clientId, subject: identity.sub,
                issuer: Self.issuer, name: name + " · \(entries.ids.count + 1)", email: "", grant: nil)
            record.email = String((identity.email ?? "").prefix(320))
            record.grant = try Self.grant(result)
            try Task.checkCancellation()
            guard !signingOut else { throw Failure("PLAN_ABORTED") }
            try write(record, id: record.id)
            if selected == nil { entries.ids.append(record.id) }
            entries.active = record.id
            do { try write(entries, id: "index") } catch {
                if selected == nil { SecItemDelete(key(record.id) as CFDictionary) }
                throw error
            }
            return try accountList()
        }
        throw Failure("PLAN_SIGN_IN")
    }

    func logout(id: String) async throws -> [String: Any] {
        guard !signingOut else { throw Failure("PLAN_BUSY") }
        signingOut = true
        defer { signingOut = false }
        cancel()
        // Consume an already submitted grant so we revoke the latest refresh token.
        if let pending = renewing { _ = try? await pending.value }
        var entries = try index()
        guard entries.ids.contains(id) else { throw Failure("PLAN_SIGN_IN") }
        var saved = try profile(id)
        var confirmed = saved.grant == nil
        if let refresh = saved.grant?.refresh {
            for attempt in 0...1 {
                do {
                    _ = try await Self.request(Self.revokeRoute, form: ["client_id": saved.clientId,
                        "token_type_hint": "refresh_token", "token": refresh])
                    confirmed = true
                    break
                } catch let error as Failure where attempt == 0 && ["PLAN_NETWORK", "PLAN_TIMEOUT"].contains(error.code) {
                    try? await Task.sleep(nanoseconds: 300_000_000)
                } catch { break }
            }
        }
        saved.grant = nil
        try write(saved, id: id)
        if entries.active == id {
            entries.active = nil
            try write(entries, id: "index")
        }
        var list = try accountList()
        list["revocationConfirmed"] = confirmed
        return list
    }

    // Only the native request owner receives the bearer. This return type must
    // never be serialized by the Capacitor bridge.
    func authorize(id: String, forceRefresh: Bool = false) async throws -> (token: String, hostId: String) {
        guard !Task.isCancelled else { throw Failure("PLAN_ABORTED") }
        guard !signingOut, loginTask == nil else { throw Failure("PLAN_BUSY") }
        let entries = try index()
        guard entries.active == id, entries.ids.contains(id) else { throw Failure("PLAN_SIGN_IN") }
        let saved = try profile(id)
        guard var session = saved.grant else { throw Failure("PLAN_SIGN_IN") }
        guard session.scopes.contains(Self.direct) else { throw Failure("PLAN_SCOPE") }
        if let task = renewing {
            session = try await task.value
        } else if forceRefresh || session.expires <= Self.now + 90 {
            if Self.now >= session.earliest {
                let task = Task { @MainActor in try await self.refresh(saved) }
                renewing = task
                defer { renewing = nil }
                session = try await task.value
            } else if forceRefresh || session.expires <= Self.now { throw Failure("PLAN_SIGN_IN") }
        }
        guard !Task.isCancelled, !signingOut, try index().active == id else { throw Failure("PLAN_ABORTED") }
        guard session.scopes.contains(Self.direct) else { throw Failure("PLAN_SCOPE") }
        return (session.token, entries.hostId)
    }

    private func refresh(_ profile: Profile) async throws -> Grant {
        guard let current = profile.grant, let token = current.refresh else { throw Failure("PLAN_SIGN_IN") }
        var next = profile
        do {
            let result = try await Self.exchange(["grant_type": "refresh_token", "client_id": profile.clientId,
                                                  "refresh_token": token, "resource": Self.resource])
            if let jwt = result.id_token {
                let claims = try await Self.identity(jwt, client: profile.clientId, nonce: nil)
                guard claims.sub == profile.subject else { throw Failure() }
            }
            let renewed = try Self.grant(result, previous: current)
            next.grant = renewed
            try write(next, id: next.id)
            return renewed
        } catch let error as Failure where error.code == "PLAN_SIGN_IN" {
            next.grant = nil
            try write(next, id: next.id)
            var entries = try index()
            entries.active = nil
            try write(entries, id: "index")
            throw error
        }
    }

    private static var now: Int { Int(Date().timeIntervalSince1970) }

    private static func grant(_ result: Credentials, previous: Grant? = nil) throws -> Grant {
        guard opaque(result.access_token), result.token_type.lowercased() == "bearer",
              (1...3600).contains(result.expires_in),
              let scopes = result.scope?.split(separator: " ").map({ String($0) }) ?? previous?.scopes,
              let retained = result.id_token ?? previous?.idToken else { throw Failure() }
        if previous != nil || scopes.contains("offline_access") {
            guard let refresh = result.refresh_token, opaque(refresh) else { throw Failure() }
        }
        return Grant(token: result.access_token, refresh: result.refresh_token, idToken: retained,
                     scopes: scopes, expires: now + result.expires_in, earliest: result.earliest)
    }

    private static func formBody(_ values: [String: String]) -> String {
        let charset = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return values.map { pair in
            pair.key + "=" + (pair.value.addingPercentEncoding(withAllowedCharacters: charset) ?? "")
        }.joined(separator: "&")
    }

    private static func request(_ route: String, form: [String: String]? = nil) async throws -> Data {
        guard [tokenRoute, revokeRoute, "/.well-known/jwks.json"].contains(route),
              let url = URL(string: issuer + route) else { throw Failure() }
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.httpShouldSetCookies = false
        config.timeoutIntervalForResource = route == revokeRoute ? 5 : 15
        let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        if let form = form {
            request.httpMethod = "POST"
            request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
            request.httpBody = Data(formBody(form).utf8)
        }
        do {
            let (bytes, raw) = try await session.bytes(for: request)
            guard let response = raw as? HTTPURLResponse, response.url == url,
                  let body = try await PersonalPlanBody.read(bytes, limit: 262_144) else { throw Failure() }
            if response.statusCode == 200 { return body }
            if response.statusCode >= 500 || response.statusCode == 429 { throw Failure("PLAN_NETWORK") }
            if route == tokenRoute, let obj = try? JSONSerialization.jsonObject(with: body) as? [String: Any] {
                let code = obj["error"] as? String ?? (obj["error"] as? [String: Any])?["code"] as? String
                if code == "access_denied" { throw Failure("PLAN_DENIED") }
                if let code = code, ["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired",
                                     "refresh_token_invalidated", "refresh_token_reused"].contains(code) { throw Failure("PLAN_SIGN_IN") }
            }
            throw Failure()
        } catch let failure as Failure { throw failure }
        catch let error as URLError where error.code == .timedOut { throw Failure("PLAN_TIMEOUT") }
        catch { throw Failure(Task.isCancelled ? "PLAN_ABORTED" : "PLAN_NETWORK") }
    }

    private static func exchange(_ form: [String: String]) async throws -> Credentials {
        let data = try await request(tokenRoute, form: form)
        guard var result = try? JSONDecoder().decode(Credentials.self, from: data) else { throw Failure() }
        if let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            if let timestamp = object["earliest_refresh_at"] as? Int {
                result.earliest = timestamp
            } else if let value = object["earliest_refresh_at"] as? String {
                if let timestamp = Int(value) { result.earliest = timestamp }
                else if let date = ISO8601DateFormatter().date(from: value) {
                    result.earliest = Int(date.timeIntervalSince1970)
                }
            }
        }
        return result
    }

    private static func random() throws -> String {
        var data = Data(count: 32)
        let status = data.withUnsafeMutableBytes { raw in
            SecRandomCopyBytes(kSecRandomDefault, raw.count, raw.baseAddress!)
        }
        guard status == errSecSuccess else { throw Failure() }
        return base64(data)
    }

    private nonisolated static func opaque(_ value: String) -> Bool {
        (1...32768).contains(value.utf8.count) && value.utf8.allSatisfy { (33...126).contains($0) }
    }

    private static func base64(_ bytes: Data) -> String {
        bytes.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private static func decode(_ text: String) throws -> Data {
        guard !text.isEmpty, text.utf8.count <= 32768 else { throw Failure() }
        let padded = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
            + String(repeating: "=", count: (4 - text.utf8.count % 4) % 4)
        guard let bytes = Data(base64Encoded: padded), base64(bytes) == text else { throw Failure() }
        return bytes
    }

    private struct Header: Decodable {
        let alg: String
        let kid: String
        let crit: [String]?
    }

    private struct KeySet: Decodable {
        let keys: [Key]
        struct Key: Decodable {
            let kid: String?
            let kty: String
            let use: String?
            let alg: String?
            let n: String?
            let e: String?
        }
    }

    private struct Claims: Decodable {
        let iss: String
        let sub: String
        let nonce: String?
        let azp: String?
        let exp: Int
        let iat: Int?
        let nbf: Int?
        let email: String?
        let name: String?
    }

    // Security.framework imports public RSA keys as PKCS#1 DER. Wrap only the
    // modulus and exponent from the issuer's JWKS. Ignore all header key URLs.
    private static func publicKey(_ key: KeySet.Key) throws -> SecKey {
        func der(_ tag: UInt8, _ payload: Data) -> Data {
            var result = Data([tag])
            let size = payload.count
            if size < 128 { result.append(UInt8(size)) }
            else if size < 256 { result.append(contentsOf: [0x81, UInt8(size)]) }
            else { result.append(contentsOf: [0x82, UInt8(size >> 8), UInt8(size & 255)]) }
            result.append(payload)
            return result
        }
        func integer(_ bytes: Data) -> Data {
            der(2, (bytes.first ?? 0) >= 128 ? Data([0]) + bytes : bytes)
        }
        let modulus = try decode(key.n ?? "")
        let exponent = try decode(key.e ?? "")
        guard (256...1024).contains(modulus.count), (modulus.first ?? 0) >= 128,
              (1...8).contains(exponent.count) else { throw Failure() }
        let encoded = der(0x30, integer(modulus) + integer(exponent))
        let attributes: [String: Any] = [kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
                                         kSecAttrKeyClass as String: kSecAttrKeyClassPublic]
        guard let result = SecKeyCreateWithData(encoded as CFData, attributes as CFDictionary, nil)
        else { throw Failure() }
        return result
    }

    private static func identity(_ token: String, client: String, nonce: String?) async throws -> Claims {
        let parts = token.split(separator: ".", omittingEmptySubsequences: false).map { String($0) }
        guard opaque(token), parts.count == 3,
              let header = try? JSONDecoder().decode(Header.self, from: decode(parts[0])),
              header.alg == "RS256", opaque(header.kid), header.crit == nil else { throw Failure() }
        let signature = try decode(parts[2])
        let data = try await request("/.well-known/jwks.json")
        guard let jwks = try? JSONDecoder().decode(KeySet.self, from: data) else { throw Failure() }
        let matching = jwks.keys.filter { key in
            key.kid == header.kid && key.kty == "RSA" && (key.use == nil || key.use == "sig") &&
                (key.alg == nil || key.alg == "RS256")
        }
        guard matching.count == 1 else { throw Failure() }
        let rsa = try publicKey(matching[0])
        let signed = Data((parts[0] + "." + parts[1]).utf8)
        guard SecKeyVerifySignature(rsa, .rsaSignatureMessagePKCS1v15SHA256,
                                    signed as CFData, signature as CFData, nil) else { throw Failure() }
        let body = try decode(parts[1])
        guard let claims = try? JSONDecoder().decode(Claims.self, from: body),
              let record = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
              claims.iss == issuer, opaque(claims.sub), claims.exp > now,
              (claims.iat ?? 0) <= now + 30, (claims.nbf ?? 0) <= now + 30,
              nonce == nil || claims.nonce == nonce else { throw Failure() }
        let audience = record["aud"] as? [String] ?? [record["aud"] as? String ?? ""]
        guard audience.contains(client),
              (audience.count == 1 && claims.azp == nil) || claims.azp == client else { throw Failure() }
        return claims
    }

    @MainActor
    private final class Browser: NSObject, SFSafariViewControllerDelegate {
        struct Callback {
            let code: String
            let clientId: String?
            let redirect: String
        }

        private var pending: CheckedContinuation<Callback, Error>?
        private var listener: NWListener?
        private var sockets: [ObjectIdentifier: NWConnection] = [:]
        private var safari: SFSafariViewController?
        private var timeout: Task<Void, Never>?
        private var redirect = ""
        private var state = ""

        func open(_ input: [String: String], from presenter: UIViewController) async throws -> Callback {
            let params = NWParameters.tcp
            params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
            params.requiredInterfaceType = .loopback
            guard let server = try? NWListener(using: params), let expected = input["state"] else {
                throw Failure("PLAN_NETWORK")
            }
            state = expected
            listener = server
            return try await withTaskCancellationHandler(operation: {
                try await withCheckedThrowingContinuation { continuation in
                    pending = continuation
                    if Task.isCancelled { stop(); return }
                    server.newConnectionHandler = { [weak self] connection in
                        Task { @MainActor in
                            guard let owner = self else { connection.cancel(); return }
                            owner.accept(connection)
                        }
                    }
                    server.stateUpdateHandler = { [weak self, weak presenter] status in
                        Task { @MainActor in
                            guard let owner = self, owner.pending != nil else { return }
                            switch status {
                            case .ready: owner.present(input, from: presenter)
                            case .failed, .cancelled: owner.finish(.failure(Failure("PLAN_NETWORK")))
                            default: break
                            }
                        }
                    }
                    server.start(queue: .main)
                    timeout = Task { @MainActor [weak self] in
                        do { try await Task.sleep(nanoseconds: 300_000_000_000) } catch { return }
                        self?.finish(.failure(Failure("PLAN_TIMEOUT")))
                    }
                }
            }, onCancel: { [weak self] in Task { @MainActor in self?.stop() } })
        }

        private func present(_ values: [String: String], from presenter: UIViewController?) {
            guard safari == nil else { return }
            guard let host = presenter, host.viewIfLoaded?.window != nil,
                  host.presentedViewController == nil, let port = listener?.port else {
                finish(.failure(Failure("PLAN_BUSY")))
                return
            }
            redirect = "http://127.0.0.1:\(port.rawValue)/auth/callback"
            var params = values
            params["redirect_uri"] = redirect
            guard let url = URL(string: PersonalPlanAuth.issuer + "/api/accounts/authorize?" + PersonalPlanAuth.formBody(params))
            else { finish(.failure(Failure())); return }
            let controller = SFSafariViewController(url: url)
            controller.delegate = self
            controller.modalPresentationStyle = .fullScreen
            safari = controller
            host.present(controller, animated: true)
        }

        nonisolated func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
            Task { @MainActor [weak self] in self?.stop() }
        }

        func stop() { finish(.failure(Failure("PLAN_ABORTED"))) }

        private func finish(_ result: Result<Callback, Error>) {
            guard let continuation = pending else { return }
            pending = nil
            timeout?.cancel()
            timeout = nil
            listener?.cancel()
            listener = nil
            for socket in sockets.values { socket.cancel() }
            sockets.removeAll()
            safari?.delegate = nil
            safari?.dismiss(animated: false)
            safari = nil
            continuation.resume(with: result)
        }

        private func accept(_ socket: NWConnection) {
            guard pending != nil, safari != nil, sockets.count < 8,
                  case .hostPort(.ipv4(let address), _) = socket.endpoint,
                  address.rawValue == IPv4Address.loopback.rawValue
            else { socket.cancel(); return }
            let id = ObjectIdentifier(socket)
            sockets[id] = socket
            socket.start(queue: .main)
            receive(socket, bytes: Data())
            Task { @MainActor [weak self, weak socket] in
                try? await Task.sleep(nanoseconds: 5_000_000_000)
                if let connection = socket { self?.close(connection) }
            }
        }

        private func close(_ socket: NWConnection) {
            sockets[ObjectIdentifier(socket)] = nil
            socket.cancel()
        }

        private func receive(_ socket: NWConnection, bytes: Data) {
            socket.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] chunk, _, complete, error in
                Task { @MainActor in
                    guard let owner = self, owner.sockets[ObjectIdentifier(socket)] != nil else { return }
                    guard error == nil, let chunk = chunk, !chunk.isEmpty, bytes.count + chunk.count <= 16384 else {
                        owner.close(socket)
                        return
                    }
                    let data = bytes + chunk
                    if let end = data.range(of: Data("\r\n\r\n".utf8)) {
                        owner.respond(socket, header: String(decoding: data[..<end.lowerBound], as: UTF8.self))
                    } else if complete { owner.close(socket) }
                    else { owner.receive(socket, bytes: data) }
                }
            }
        }

        private func respond(_ socket: NWConnection, header: String) {
            let lines = header.components(separatedBy: "\r\n")
            let request = (lines.first ?? "").split(separator: " ").map { String($0) }
            let hosts = lines.dropFirst().filter { $0.lowercased().hasPrefix("host:") }
            guard let port = listener?.port, request.count == 3, request[0] == "GET",
                  request[1].hasPrefix("/auth/callback?"), hosts.count == 1,
                  hosts[0].dropFirst(5).trimmingCharacters(in: .whitespaces) == "127.0.0.1:\(port.rawValue)",
                  let query = URLComponents(string: request[1])?.queryItems else { close(socket); return }
            let states = query.filter { $0.name == "state" }
            guard states.count == 1, states.first?.value == state else { close(socket); return }

            let result: Result<Callback, Error> = Result {
                func field(_ name: String) throws -> String? {
                    let matches = query.filter { $0.name == name }
                    guard !matches.isEmpty else { return nil }
                    guard matches.count == 1, let value = matches.first?.value,
                          PersonalPlanAuth.opaque(value) else { throw Failure() }
                    return value
                }
                if let sender = try field("iss"), sender != PersonalPlanAuth.issuer { throw Failure() }
                if let error = try field("error") { throw Failure(error == "access_denied" ? "PLAN_DENIED" : "PLAN_INVALID") }
                guard let code = try field("code") else { throw Failure() }
                return Callback(code: code, clientId: try field("client_id"), redirect: redirect)
            }
            let message = "Zurück zu Nexus. Du kannst dieses Fenster schließen."
            let response = "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\n" +
                "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n" +
                "Content-Security-Policy: default-src 'none'\r\nContent-Length: \(message.utf8.count)\r\n\r\n" + message
            sockets[ObjectIdentifier(socket)] = nil
            socket.send(content: Data(response.utf8), completion: .contentProcessed { _ in socket.cancel() })
            finish(result)
        }
    }
}
