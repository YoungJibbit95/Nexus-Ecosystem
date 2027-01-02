import Capacitor
import Foundation
import UIKit

// The WebView can request a user action, never an arbitrary URL or token.
// This plugin owns a personal sign-in independent of Nexus Cloud membership.
@objc(PersonalPlanPlugin)
public final class PersonalPlanPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PersonalPlanPlugin"
    public let jsName = "NexusPersonalPlan"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise)]
    @MainActor private lazy var auth = PersonalPlanAuth()
    @MainActor private var active: Task<Void, Never>?
    @MainActor private var requestID: String?
    @MainActor private var catalog: (profile: String, models: Set<String>)?
    private struct Failure: Error { let code: String }
    private func failure(_ code: String = "PLAN_INVALID") -> Failure { Failure(code: code) }

    @MainActor private var trusted: Bool {
        guard bridge?.config.loggingEnabled == false, let url = bridge?.webView?.url else { return false }
        return url.scheme == "capacitor" && url.host == "localhost" && url.port == nil &&
            url.user == nil && url.password == nil
    }

    @objc public func request(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard self.trusted, let op = call.getString("operation") else {
                call.resolve(["error":"PLAN_INVALID"])
                return
            }
            if op == "cancel" {
                if let key = call.getString("key"), self.requestID == key {
                    self.active?.cancel()
                    self.auth.cancel()
                }
                call.resolve(["value":true])
                return
            }
            if op == "usage" {
                if let url = URL(string: "https://chatgpt.com/settings/usage") {
                    _ = await UIApplication.shared.open(url)
                }
                call.resolve(["value":true])
                return
            }
            if op == "status" {
                do { call.resolve(["value": try self.auth.accountList()]) }
                catch { call.resolve(["error":"PLAN_STORAGE"]) }
                return
            }
            guard let key = call.getString("key"), UUID(uuidString:key) != nil else {
                call.resolve(["error":"PLAN_INVALID"])
                return
            }
            if op == "logout", let pending = self.active {
                pending.cancel()
                self.auth.cancel()
                await pending.value
            }
            guard self.active == nil, self.trusted else {
                call.resolve(["error":"PLAN_BUSY"])
                return
            }
            self.requestID = key
            self.active = Task { @MainActor in
                defer { self.active = nil; self.requestID = nil }
                do {
                    try Task.checkCancellation()
                    let value = try await self.perform(op, call, key)
                    try Task.checkCancellation()
                    guard self.trusted else { throw self.failure("PLAN_ABORTED") }
                    call.resolve(["value":value])
                } catch {
                    let code = (error as? PersonalPlanAuth.Failure)?.code ??
                        (error as? Failure)?.code ?? "PLAN_NETWORK"
                    call.resolve(["error":Task.isCancelled ? "PLAN_ABORTED" : code])
                }
            }
        }
    }

    @MainActor private func perform(_ op: String, _ call: CAPPluginCall, _ key: String) async throws -> Any {
        let id = call.getString("id")
        switch op {
        case "login", "switch":
            guard call.getBool("confirm") == true, let vc = bridge?.viewController,
                  vc.presentedViewController == nil else { throw failure() }
            catalog = nil
            if op == "switch" {
                guard let id = id else { throw failure() }
                return try await auth.switchAccount(id: id, from: vc)
            }
            return try await auth.login(id: id, consent: call.getBool("consent") == true, from: vc)
        case "logout":
            guard let id = id else { throw failure() }
            catalog = nil
            return try await auth.logout(id: id)
        case "models", "send":
            guard let id = id else { throw failure() }
            let sending = op == "send"
            var json: Data?
            if sending {
                guard let model = call.getString("model"), catalog?.profile == id,
                      catalog?.models.contains(model) == true,
                      call.getBool("confirm") == true,
                      let text = call.getString("text"), valid(text, 12000) else { throw failure() }
                var input = [[String:String]]()
                if call.options["projectPacket"] != nil {
                    guard call.getBool("confirmProject") == true, call.getBool("includeHistory") != true,
                          let packet = call.getString("projectPacket"), valid(packet, 64000) else { throw failure() }
                    input.append(["role":"user","content":packet])
                }
                if call.getBool("includeHistory") == true {
                    guard let pairs = call.options["history"] as? [[String:Any]], pairs.count <= 4 else {
                        throw failure()
                    }
                    var size = 0
                    for pair in pairs {
                        guard let question = pair["question"] as? String, valid(question, 12000),
                              let answer = pair["answer"] as? String, valid(answer, 64000) else { throw failure() }
                        size += question.utf16.count + answer.utf16.count
                        if size > 32000 { throw failure("PLAN_SIZE") }
                        input.append(["role":"user","content":question])
                        input.append(["role":"assistant","content":answer])
                    }
                }
                input.append(["role":"user","content":text])
                json = try JSONSerialization.data(withJSONObject: [
                    "model":model, "input":input, "stream":true, "store":false
                ] as [String:Any])
            } else {
                catalog = nil
            }

            let credentials = try await auth.authorize(id: id)
            try Task.checkCancellation()
            guard trusted, let url = URL(string: sending ? "https://api.openai.com/v1/responses" :
                                            "https://api.openai.com/v1/models") else { throw failure() }
            let config = URLSessionConfiguration.ephemeral
            config.httpCookieStorage = nil
            config.urlCache = nil
            config.urlCredentialStorage = nil
            config.timeoutIntervalForResource = sending ? 120 : 30
            let client = URLSession(configuration: config, delegate: PersonalPlanAuth.NoRedirect(), delegateQueue: nil)
            defer { client.invalidateAndCancel() }
            var req = URLRequest(url: url)
            req.setValue("Bearer " + credentials.token, forHTTPHeaderField: "Authorization")
            if sending {
                req.httpMethod = "POST"
                req.httpBody = json
                req.setValue("application/json", forHTTPHeaderField: "Content-Type")
                req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                let (bytes, response) = try await client.bytes(for: req)
                try check(response)
                return try await readReply(bytes, key)
            }
            let (bytes, response) = try await client.bytes(for: req)
            try check(response)
            guard let data = try await PersonalPlanBody.read(bytes, limit: 4_000_000) else { throw failure("PLAN_MODELS") }
            try Task.checkCancellation()
            guard let object = try JSONSerialization.jsonObject(with: data) as? [String:Any],
                  let rows = object["models"] as? [[String:Any]] else { throw failure("PLAN_MODELS") }
            var result = [[String:String]]()
            var allowed = Set<String>()
            for row in rows {
                guard row["visibility"] as? String == "list", let slug = row["slug"] as? String,
                      let name = row["display_name"] as? String, valid(slug,128), valid(name,128),
                      allowed.insert(slug).inserted else { continue }
                result.append(["name":name, "slug":slug])
            }
            guard !result.isEmpty else { throw failure("PLAN_MODELS") }
            catalog = (id,allowed)
            return result
        default:
            throw failure()
        }
    }

    private func valid(_ value: String, _ max: Int) -> Bool {
        value.utf16.count <= max && !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func check(_ response: URLResponse) throws {
        switch (response as? HTTPURLResponse)?.statusCode ?? 0 {
        case 200...299: return
        case 401: throw failure("PLAN_SIGN_IN")
        case 403: throw failure("PLAN_SCOPE")
        case 402, 429: throw failure("PLAN_LIMIT")
        default: throw failure("PLAN_NETWORK")
        }
    }

    @MainActor private func readReply(_ bytes: URLSession.AsyncBytes, _ key: String) async throws -> [String:String] {
        var answer = "", batch = ""
        var size = 0, length = 0
        var sent = Date.distantPast
        for try await line in bytes.lines {
            try Task.checkCancellation()
            size += line.utf8.count
            if size > 4_000_000 { throw failure("PLAN_SIZE") }
            guard line.hasPrefix("data:") else { continue }
            let value = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
            if value == "[DONE]" { break }
            guard let event = try JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String:Any],
                  let type = event["type"] as? String else { throw failure("PLAN_INTERRUPTED") }
            switch type {
            case "response.output_text.delta", "response.refusal.delta":
                guard let delta = event["delta"] as? String else { throw failure() }
                length += delta.utf16.count
                if length > 64000 { throw failure("PLAN_SIZE") }
                answer.append(delta)
                batch.append(delta)
                if Date().timeIntervalSince(sent) >= 0.06 {
                    guard trusted, requestID == key else { throw failure("PLAN_ABORTED") }
                    notifyListeners("partial", data:["key":key, "delta":batch])
                    batch = ""
                    sent = Date()
                }
            case "response.completed":
                let status = (event["response"] as? [String:Any])?["status"] as? String
                guard status == nil || status == "completed", valid(answer,64000) else { throw failure("PLAN_INTERRUPTED") }
                return ["answer":answer]
            case "response.failed", "response.incomplete", "error":
                let detail = (event["response"] as? [String:Any])?["error"] as? [String:Any]
                let code = event["code"] as? String ?? detail?["code"] as? String ?? ""
                if ["limit","quota","credit"].contains(where:{ code.contains($0) }) { throw failure("PLAN_LIMIT") }
                throw failure("PLAN_INTERRUPTED")
            default: continue
            }
        }
        throw failure("PLAN_INTERRUPTED")
    }
}
