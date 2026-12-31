import Capacitor
import CoreFoundation
import CryptoKit
import EventKit
import Foundation
import Security
import UIKit
import WebKit

final class NexusBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        setSurface(light: false)
        bridge?.registerPluginInstance(NexusApplePlugin())
        bridge?.registerPluginInstance(NexusDisplayPlugin())
        bridge?.registerPluginInstance(NexusCloudPlugin())
        bridge?.registerPluginInstance(PersonalPlanPlugin())
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // The controller can load before its scene has attached the window.
        webView?.window?.backgroundColor = webView?.backgroundColor
    }

    // Match the native area exposed during rotation and keyboard transitions.
    func setSurface(light: Bool) {
        let color = light
            ? UIColor(red: 244/255, green: 246/255, blue: 251/255, alpha: 1)
            : UIColor(red: 16/255, green: 19/255, blue: 29/255, alpha: 1)
        webView?.backgroundColor = color
        webView?.scrollView.backgroundColor = color
        webView?.window?.backgroundColor = color
        if #available(iOS 15.0, *) { webView?.underPageBackgroundColor = color }
        setStatusBarStyle(light ? .darkContent : .lightContent)
    }
}

// Local display hints only. These never request EventKit access or start a polling timer.
@objc(NexusDisplayPlugin)
public final class NexusDisplayPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NexusDisplayPlugin"
    public let jsName = "NexusDisplay"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "current", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSurface", returnType: CAPPluginReturnPromise)
    ]

    @objc public func setSurface(_ call: CAPPluginCall) {
        guard let light = call.getBool("light") else { call.reject("Missing display mode"); return }
        DispatchQueue.main.async {
            (self.bridge?.viewController as? NexusBridgeViewController)?.setSurface(light: light)
            call.resolve()
        }
    }

    public override func load() {
        let changes: [Notification.Name] = [
            .NSProcessInfoPowerStateDidChange,
            ProcessInfo.thermalStateDidChangeNotification,
            UIAccessibility.reduceMotionStatusDidChangeNotification,
            UIAccessibility.reduceTransparencyStatusDidChangeNotification,
            UIApplication.didBecomeActiveNotification
        ]
        for name in changes {
            NotificationCenter.default.addObserver(self, selector: #selector(changed(_:)), name: name, object: nil)
        }
    }

    deinit { NotificationCenter.default.removeObserver(self) }

    @MainActor private func snapshot() -> [String: Any] {
        let info = ProcessInfo.processInfo
        let thermal = info.thermalState
        return [
            "lowPower": info.isLowPowerModeEnabled,
            "hot": thermal == .serious || thermal == .critical,
            "reduceMotion": UIAccessibility.isReduceMotionEnabled,
            "reduceTransparency": UIAccessibility.isReduceTransparencyEnabled
        ]
    }

    @objc public func current(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.snapshot()) }
    }

    @objc private func changed(_ note: Notification) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.notifyListeners("displayChange", data: self.snapshot())
        }
    }
}

private enum Destination: String, Decodable {
    case calendar, reminders

    var entity: EKEntityType { self == .calendar ? .event : .reminder }

    var hasAccess: Bool {
        let status = EKEventStore.authorizationStatus(for: entity)
        if #available(iOS 17.0, *) { return status == .fullAccess }
        return status == .authorized
    }

    func accepts(_ item: EKCalendarItem) -> Bool {
        switch self {
        case .calendar: return item is EKEvent
        case .reminders: return item is EKReminder
        }
    }
}

private enum Cadence: String, Decodable {
    case none, daily, weekly, monthly

    var frequency: EKRecurrenceFrequency? {
        switch self {
        case .none: return nil
        case .daily: return .daily
        case .weekly: return .weekly
        case .monthly: return .monthly
        }
    }
}

private struct Export: Decodable {
    let target: Destination
    let key: String
    let title: String
    let notes: String
    let start: String?
    let end: String?
    let allDay: Bool?
    let completed: Bool
    let timeZone: String?
    let `repeat`: Cadence?

    func instant(_ raw: String?) throws -> Date? {
        guard let raw = raw else { return nil }
        // The bridge accepts instants only. Never let a missing offset turn
        // into a device-local appointment on another phone.
        let timestamp = #"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$"#
        guard raw.range(of: timestamp, options: .regularExpression) != nil else {
            throw ExportError.invalid
        }
        let parser = ISO8601DateFormatter()
        parser.formatOptions = raw.contains(".")
            ? [.withInternetDateTime, .withFractionalSeconds] : [.withInternetDateTime]
        guard let value = parser.date(from: raw) else { throw ExportError.invalid }
        return value
    }

    func configure(_ item: EKCalendarItem) throws {
        let frequency = self.repeat?.frequency
        let fallbackZone = target == .reminders && frequency != nil ? "UTC" : TimeZone.current.identifier
        guard !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let zone = TimeZone(identifier: timeZone ?? fallbackZone) else {
            throw ExportError.invalid
        }
        let from = try instant(start)
        let until = try instant(end)
        let dayOnly = allDay == true
        guard from != nil || (frequency == nil && until == nil && !dayOnly) else {
            throw ExportError.invalid
        }

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        item.title = title
        item.notes = notes
        item.timeZone = dayOnly || from == nil ? nil : zone
        if let event = item as? EKEvent {
            guard let from = from, let until = until, until > from else { throw ExportError.invalid }
            event.isAllDay = dayOnly
            if dayOnly {
                // All-day calendar entries float with the device. Preserve the civil dates
                // of both endpoints in the source zone, including the exclusive end.
                var local = Calendar(identifier: .gregorian)
                local.timeZone = .current
                let days: Set<Calendar.Component> = [.year, .month, .day]
                guard let first = local.date(from: calendar.dateComponents(days, from: from)),
                      let last = local.date(from: calendar.dateComponents(days, from: until)),
                      last > first else { throw ExportError.invalid }
                event.startDate = first
                event.endDate = last
            } else {
                event.startDate = from
                event.endDate = until
            }
        } else if let reminder = item as? EKReminder {
            if let from = from {
                var fields: Set<Calendar.Component> = [.year, .month, .day]
                if !dayOnly { fields.formUnion([.hour, .minute, .second]) }
                var components = calendar.dateComponents(fields, from: from)
                components.calendar = calendar
                components.timeZone = dayOnly ? nil : zone
                reminder.startDateComponents = components
                reminder.dueDateComponents = components
            } else {
                reminder.dueDateComponents = nil
                reminder.startDateComponents = nil
            }
        } else {
            throw ExportError.ownership
        }

        // Replacing a rule/alarm avoids appending another on each export. A stopped
        // reminder series must not generate a new occurrence when marked complete.
        let stopped = item is EKReminder && completed
        if let frequency = frequency, !stopped {
            item.recurrenceRules = [EKRecurrenceRule(recurrenceWith: frequency, interval: 1, end: nil)]
        } else {
            item.recurrenceRules = nil
        }
        item.alarms = from != nil && !dayOnly && !completed ? [EKAlarm(relativeOffset: 0)] : nil
        if let reminder = item as? EKReminder, reminder.isCompleted != completed {
            reminder.isCompleted = completed
        }
    }
}

private enum ExportError: String, Error {
    case invalid = "Ungültige Exportdaten oder Zeitangaben."
    case access = "Der Zugriff auf das gewählte Apple-Ziel fehlt."
    case destination = "Kein beschreibbares Standardziel verfügbar."
    case ownership = "Der frühere Export fehlt oder ist nicht mehr eindeutig zugeordnet. Bitte in Apple prüfen."
    case interrupted = "Der vorherige Export konnte nicht bestätigt werden. Bitte vor einem neuen Export in Apple prüfen."
}

// Only opaque IDs and the ownership marker are retained locally. A reservation
// precedes the first EventKit save so an interrupted export cannot create a
// second item on retry. Device-local identifiers may change after a full sync.
private struct Binding: Codable {
    let token: UUID
    let localID: String?
    let externalID: String?
    let calendarID: String

    var marker: URL { URL(string: "nexus-export://owned/" + token.uuidString)! }

    static func location(for export: Export) throws -> URL {
        guard !export.key.isEmpty else { throw ExportError.invalid }
        let root = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                               appropriateFor: nil, create: true)
        let directory = root.appendingPathComponent("NexusApple-v1", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let digest = SHA256.hash(data: Data(export.key.utf8)).map { String(format: "%02x", $0) }.joined()
        return directory.appendingPathComponent(export.target.rawValue + "-" + digest + ".json")
    }

    static func load(from url: URL) throws -> Binding? {
        do { return try JSONDecoder().decode(Self.self, from: Data(contentsOf: url)) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile { return nil }
    }

    func write(to url: URL) throws {
        let data = try JSONEncoder().encode(self)
        try data.write(to: url, options: [.atomic, .completeFileProtection])
    }

    func ownedItem(in store: EKEventStore, target: Destination) throws -> EKCalendarItem {
        guard let localID = localID else { throw ExportError.interrupted }
        func matches(_ item: EKCalendarItem) -> Bool {
            target.accepts(item) && item.url == marker && item.calendar?.calendarIdentifier == calendarID
        }
        if let item = store.calendarItem(withIdentifier: localID) {
            guard matches(item) else { throw ExportError.ownership }
            return item
        }
        guard let externalID = externalID, !externalID.isEmpty else { throw ExportError.ownership }
        let matchesByID = store.calendarItems(withExternalIdentifier: externalID).filter(matches)
        guard matchesByID.count == 1, let item = matchesByID.first else { throw ExportError.ownership }
        return item
    }
}

@objc(NexusApplePlugin)
public final class NexusApplePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NexusApplePlugin"
    public let jsName = "NexusApple"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "createInbox", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readInbox", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "upsert", returnType: CAPPluginReturnPromise)
    ]

    // One writer across bridge reloads. Permission prompts use a separate store
    // and only the explicitly invoked requestAccess method can display one.
    private static let writes = DispatchQueue(label: "dev.nexusproject.apple-export")
    private lazy var permissionStore = EKEventStore()
    private lazy var store = EKEventStore()

    @objc func requestAccess(_ call: CAPPluginCall) {
        guard let target = Destination(rawValue: call.getString("target") ?? "") else {
            call.reject(ExportError.invalid.rawValue)
            return
        }
        DispatchQueue.main.async {
            if target.hasAccess {
                call.resolve(["granted": true])
                return
            }
            let reply: @Sendable (Bool, Error?) -> Void = { granted, error in
                call.resolve(["granted": granted && error == nil && target.hasAccess])
            }
            if #available(iOS 17.0, *) {
                switch target {
                case .calendar: self.permissionStore.requestFullAccessToEvents(completion: reply)
                case .reminders: self.permissionStore.requestFullAccessToReminders(completion: reply)
                }
            } else {
                self.permissionStore.requestAccess(to: target.entity, completion: reply)
            }
        }
    }

    // A caller can only open a list this plugin created for the workspace.
    // Never use a title match or a web-supplied calendar identifier for reads.
    private func inboxKey(_ call: CAPPluginCall) throws -> String {
        guard let scope = call.getString("scope"),
              scope == "local" || UUID(uuidString: scope) != nil else { throw ExportError.invalid }
        return "nexus.reminder.inbox.v1." + scope
    }

    @objc func createInbox(_ call: CAPPluginCall) {
        Self.writes.async {
            do {
                guard Destination.reminders.hasAccess else { throw ExportError.access }
                let key = try self.inboxKey(call)
                let defaults = UserDefaults.standard
                self.store.reset()
                if let identifier = defaults.string(forKey: key),
                   let current = self.store.calendar(withIdentifier: identifier),
                   current.allowedEntityTypes.contains(.reminder) {
                    call.resolve(["name": current.title])
                    return
                }
                guard let destination = self.store.defaultCalendarForNewReminders(),
                      let source = destination.source as EKSource? else { throw ExportError.destination }
                let list = EKCalendar(for: .reminder, eventStore: self.store)
                list.source = source
                let base = "Nexus Eingang"
                let used = Set(self.store.calendars(for: .reminder).compactMap { $0.title })
                var name = base
                var suffix = 2
                while used.contains(name) {
                    name = base + " " + String(suffix)
                    suffix += 1
                }
                list.title = name
                try self.store.saveCalendar(list, commit: true)
                defaults.set(list.calendarIdentifier, forKey: key)
                call.resolve(["name": name])
            } catch {
                call.reject("Die Nexus-Liste konnte nicht eingerichtet werden. Bitte Standardkonto und Zugriff prüfen.")
            }
        }
    }

    @objc func readInbox(_ call: CAPPluginCall) {
        Self.writes.async {
            guard Destination.reminders.hasAccess,
                  let key = try? self.inboxKey(call),
                  let identifier = UserDefaults.standard.string(forKey: key) else {
                call.reject("Kein freigegebener Eingang. Bitte Zugriff und Einrichtung prüfen.")
                return
            }
            // Own store for the asynchronous fetch. An export must not reset it.
            let reader = EKEventStore()
            guard let list = reader.calendar(withIdentifier: identifier),
                  list.allowedEntityTypes.contains(.reminder) else {
                call.reject("Eingang fehlt. Bitte ausschalten und erneut einrichten.")
                return
            }
            let predicate = reader.predicateForReminders(in: [list])
            reader.fetchReminders(matching: predicate) { [reader] found in
                defer { withExtendedLifetime(reader) {} }
                guard let found = found, Destination.reminders.hasAccess else {
                    call.reject("Der Nexus-Eingang konnte nicht gelesen werden.")
                    return
                }
                let iso = ISO8601DateFormatter()
                var rows: [[String: String]] = []
                var skipped = 0
                for item in found where !item.isCompleted && item.calendar?.calendarIdentifier == identifier {
                    guard !item.hasRecurrenceRules, item.url?.scheme != "nexus-export",
                          let title = item.title, !title.isEmpty, title.count <= 250,
                          (item.notes ?? "").utf8.count <= 16000, !item.calendarItemIdentifier.isEmpty else {
                        skipped += 1
                        continue
                    }
                    let sourceID = key + ":" + item.calendarItemIdentifier
                    let digest = SHA256.hash(data: Data(sourceID.utf8)).map { String(format: "%02x", $0) }.joined()
                    var row = ["id": digest, "title": title, "text": item.notes ?? ""]
                    if let due = item.dueDateComponents {
                        var calendar = Calendar(identifier: .gregorian)
                        calendar.timeZone = due.timeZone ?? TimeZone.current
                        guard let year = due.year, let month = due.month, let day = due.day,
                              let date = calendar.date(from: due) else { skipped += 1; continue }
                        row["due"] = due.hour == nil
                            ? String(format: "%04d-%02d-%02d", year, month, day)
                            : iso.string(from: date)
                        row["zone"] = calendar.timeZone.identifier
                    } else if let date = item.alarms?.compactMap({ $0.absoluteDate }).min() {
                        row["due"] = iso.string(from: date)
                    }
                    rows.append(row)
                }
                call.resolve(["name": list.title, "items": rows, "skipped": skipped])
            }
        }
    }

    @objc func upsert(_ call: CAPPluginCall) {
        guard let export = try? call.decode(Export.self) else {
            call.reject(ExportError.invalid.rawValue)
            return
        }
        Self.writes.async {
            do {
                guard export.target.hasAccess else { throw ExportError.access }
                try self.save(export)
                call.resolve()
            } catch let error as ExportError {
                call.reject(error.rawValue)
            } catch {
                call.reject("Der Apple-Export konnte nicht bestätigt werden. Bitte Ziel und Speicher prüfen.")
            }
        }
    }

    private func save(_ export: Export) throws {
        // Discard any failed uncommitted changes before fetching the next item.
        store.reset()
        let url = try Binding.location(for: export)
        let previous = try Binding.load(from: url)
        let item: EKCalendarItem
        if let previous = previous {
            item = try previous.ownedItem(in: store, target: export.target)
        } else {
            switch export.target {
            case .calendar:
                guard let destination = store.defaultCalendarForNewEvents else { throw ExportError.destination }
                item = EKEvent(eventStore: store)
                item.calendar = destination
            case .reminders:
                guard let destination = store.defaultCalendarForNewReminders() else { throw ExportError.destination }
                item = EKReminder(eventStore: store)
                item.calendar = destination
            }
        }
        guard let calendar = item.calendar, calendar.allowsContentModifications else {
            throw ExportError.destination
        }
        guard !item.hasAttendees else { throw ExportError.ownership }
        let series = item.hasRecurrenceRules
        try export.configure(item)
        let token = previous?.token ?? UUID()
        let reservation = Binding(token: token, localID: nil, externalID: nil, calendarID: calendar.calendarIdentifier)
        item.url = reservation.marker
        if previous == nil { try reservation.write(to: url) }
        do {
            if let event = item as? EKEvent {
                try store.save(event, span: series || event.hasRecurrenceRules ? .futureEvents : .thisEvent, commit: true)
            } else if let reminder = item as? EKReminder {
                try store.save(reminder, commit: true)
            }
        } catch {
            // EventKit rejected the first save, so a later retry is safe.
            if previous == nil { try? FileManager.default.removeItem(at: url) }
            throw error
        }
        let identifier = item.calendarItemIdentifier
        guard !identifier.isEmpty else {
            throw ExportError.interrupted
        }
        let binding = Binding(token: token, localID: identifier, externalID: item.calendarItemExternalIdentifier,
                              calendarID: calendar.calendarIdentifier)
        try binding.write(to: url)
    }
}

// Report only fixed codes to Capacitor. A locked Keychain and invalid
// persisted records need different recovery, neither implies a full disk.
private struct NexusConnectionDenied: Error {}

private enum NexusVaultFailure: String, Error {
    case keychain
    case damaged = "session-damaged"

    static func decode<T: Decodable>(_ type: T.Type, _ status: OSStatus, _ item: CFTypeRef?) throws -> T {
        guard status == errSecSuccess else { throw Self.keychain }
        guard let data = item as? Data, let value = try? JSONDecoder().decode(type, from: data)
            else { throw Self.damaged }
        return value
    }
}

// Internal native device binding. No method is exported to the WebView.
// Only the native authenticated host may supply a confirmed device response.
@MainActor final class NexusCloudDevice {
    enum Failure: Error { case invalid, inactive, alreadyPaired, unavailable }
    struct Issued: Decodable {
        let id: String
        let client: String
        let name: String
        let token: String
        let expiresAt: String
    }
    private struct Secret: Codable {
        let id: String
        let token: String
        let expiry: Date
        let session: String?
    }

    private let account: String
    private let workspace: String
    private let scope: String
    private let sessionEnd: Date
    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "nexus.mobile.cloud.v1",
         kSecAttrAccount as String: scope,
         kSecAttrSynchronizable as String: false]
    }

    init(account: String, workspace: String, sessionEnd: Date) throws {
        guard account.range(of: #"\A[A-Za-z0-9._:-]{1,128}\z"#, options: .regularExpression) != nil,
              UUID(uuidString: workspace)?.uuidString.lowercased() == workspace else { throw Failure.invalid }
        let bytes = Data("nexus.mobile.cloud.v1|\(account)|\(workspace)".utf8)
        scope = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        self.account = account
        self.workspace = workspace
        self.sessionEnd = sessionEnd
    }

    @MainActor protocol AccountAPI {
        var binding: String { get }
        func isCurrent(account: String, workspace: String, sessionEnd: Date) -> Bool
        func create(path: String, body: [String:String]) async throws -> Issued
        func revoke(path: String) async throws
    }

    func pair(api: AccountAPI, consent: Bool) async throws -> String {
        func current() -> Bool {
            Date() < sessionEnd && api.isCurrent(account: account, workspace: workspace, sessionEnd: sessionEnd)
        }
        guard consent && current() else { throw Failure.inactive }
        switch SecItemCopyMatching(query as CFDictionary, nil) {
        case errSecSuccess: throw Failure.alreadyPaired
        case errSecItemNotFound: break
        default: throw NexusVaultFailure.keychain
        }
        let path = "/api/cloud/v1/workspaces/\(workspace)/devices"
        let item = try await api.create(path: path, body: ["client": "mobile", "name": "Nexus Mobile"])
        guard UUID(uuidString: item.id)?.uuidString.lowercased() == item.id else { throw Failure.invalid }
        do {
            guard current(), item.name == "Nexus Mobile" else { throw Failure.inactive }
            return try accept(item, binding: api.binding)
        } catch {
            if current() { try await api.revoke(path: "\(path)/\(item.id)") }
            throw error
        }
    }

    private func accept(_ item: Issued, binding: String) throws -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let now = Date()
        guard item.client == "mobile", UUID(uuidString: item.id)?.uuidString.lowercased() == item.id,
              item.token.range(of: #"\And_[A-Za-z0-9_-]{43}\z"#, options: .regularExpression) != nil,
              let expiry = formatter.date(from: item.expiresAt),
              expiry > now, expiry <= sessionEnd, expiry.timeIntervalSince(now) <= (NexusCloudWire.daily ? 91 : 1) * 86400 else {
            throw Failure.invalid
        }
        let secret = Secret(id: item.id, token: item.token, expiry: expiry, session: binding)
        var record = query
        record[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        record[kSecValueData as String] = try JSONEncoder().encode(secret)
        switch SecItemAdd(record as CFDictionary, nil) {
        case errSecSuccess: return item.id
        case errSecDuplicateItem: throw Failure.alreadyPaired
        default: throw NexusVaultFailure.keychain
        }
    }

    private func existing(api: AccountAPI) throws -> Secret? {
        guard Date() < sessionEnd else { throw Failure.inactive }
        var fetch = query
        fetch[kSecReturnData as String] = true
        fetch[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(fetch as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        let secret = try NexusVaultFailure.decode(Secret.self, status, item)
        guard UUID(uuidString: secret.id)?.uuidString.lowercased() == secret.id,
              secret.token.range(of: #"\And_[A-Za-z0-9_-]{43}\z"#, options: .regularExpression) != nil
            else { throw NexusVaultFailure.damaged }
        guard api.isCurrent(account: account, workspace: workspace, sessionEnd: sessionEnd) else { throw Failure.inactive }
        guard secret.session == api.binding, Date() < secret.expiry else {
            try forget()
            return nil
        }
        return secret
    }

    func deviceID(api: AccountAPI) throws -> String? {
        try existing(api: api)?.id
    }

    func journal<T>(api: AccountAPI, device: String, trustedCall: (String) throws -> T) throws -> T {
        guard let secret = try existing(api: api), device == secret.id else { throw Failure.inactive }
        return try trustedCall(secret.token)
    }

    func forgetIfBound(to device: String) throws -> Bool {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary,&item)
        if status == errSecItemNotFound { return false }
        guard try NexusVaultFailure.decode(Secret.self, status, item).id == device else { return false }
        try forget()
        return true
    }

    func forget() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw NexusVaultFailure.keychain }
    }
}

// The session belongs to the native host. No request parameter can supply
// an origin, a bearer token, or arbitrary request headers from the WebView.
private final class NexusNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor final class NexusCloudConnection: NexusCloudDevice.AccountAPI {
    typealias Failure = NexusCloudDevice.Failure
    @MainActor protocol Session: AnyObject {
        var binding: String { get }
        func active(account: String, workspace: String, end: Date) -> Bool
        func accountBearer() throws -> String
    }
    private struct Reply<T: Decodable>: Decodable {
        let ok: Bool
        let item: T
    }
    private struct Receipt: Decodable {
        let id: String
        let revoked: Bool
    }
    private let account: String
    private let workspace: String
    private let end: Date
    private let devices: String
    private let login: Session
    var binding: String { login.binding }
    private let vault: NexusCloudDevice
    private let session: URLSession
    private let cache: NexusCloudWire.AccessCache

    fileprivate init(account: String, workspace: String, end: Date, login: Session,
                     cache: NexusCloudWire.AccessCache) throws {
        self.cache = cache
        self.vault = try NexusCloudDevice(account: account, workspace: workspace, sessionEnd: end)
        self.account = account
        self.workspace = workspace
        self.end = end
        self.login = login
        self.devices = "/api/cloud/v1/workspaces/\(workspace)/devices"
        self.session = NexusCloudWire.isolated()
    }

    deinit { session.invalidateAndCancel() }

    func isCurrent(account: String, workspace: String, sessionEnd: Date) -> Bool {
        self.account == account && self.workspace == workspace && end == sessionEnd &&
        Date() < end && login.active(account: account, workspace: workspace, end: end)
    }
    private func check() throws {
        try Task.checkCancellation()
        guard isCurrent(account: account, workspace: workspace, sessionEnd: end) else {
            throw Failure.inactive
        }
    }

    private func send(_ method: String, _ path: String, body: Data? = nil,
                      device: String? = nil) async throws -> Data {
        try check()
        let journalPost = device != nil && path == "/api/cloud/v1/changes" && method == "POST"
        guard (body?.count ?? 0) <= (journalPost ? 2_101_248 : 65_536), (method == "POST") == (body != nil) else {
            throw Failure.invalid
        }
        let bearer: String
        if let device = device {
            guard (path == "/api/cloud/v1/changes" && method == "POST") ||
                  (path.hasPrefix("/api/cloud/v1/changes?cursor=") && method == "GET") else {
                throw Failure.invalid
            }
            bearer = try vault.journal(api: self, device: device) { $0 }
            guard bearer.range(of: #"\And_[A-Za-z0-9_-]{43}\z"#, options: .regularExpression) != nil
                else { throw Failure.invalid }
        } else {
            guard (["GET","POST"].contains(method) && path == devices) ||
                  (method == "DELETE" && path.hasPrefix(devices + "/")) else { throw Failure.invalid }
            bearer = try login.accountBearer()
            guard !bearer.hasPrefix("nd_"), !bearer.hasPrefix("ng_"),
                  bearer.range(of: #"\A[a-zA-Z0-9._~+/=:-]{1,2048}\z"#, options: .regularExpression) != nil
                else { throw Failure.inactive }
        }
        try check()
        let data = try await NexusCloudWire.request(session, cache: cache, method, path, body: body,
            bearer: bearer, limit: device != nil && method == "GET" ? 4194304 : 65536)
        try check()
        return data
    }

    func currentDevice() async throws -> String? {
        try check()
        guard let id = try vault.deviceID(api: self) else { return nil }
        struct Device: Decodable { let id: String; let client: String }
        let raw = try await send("GET", devices)
        let reply = try JSONDecoder().decode(Reply<[Device]>.self, from: raw)
        guard reply.ok else { throw Failure.invalid }
        if reply.item.contains(where: { $0.id == id && $0.client == "mobile" }) { return id }
        try check()
        try vault.forget()
        return nil
    }

    func create(path: String, body: [String:String]) async throws -> NexusCloudDevice.Issued {
        guard path == devices, body == ["client": "mobile", "name": "Nexus Mobile"] else {
            throw Failure.invalid
        }
        let raw = try await send("POST", devices, body: JSONEncoder().encode(body))
        let reply = try JSONDecoder().decode(Reply<NexusCloudDevice.Issued>.self, from: raw)
        guard reply.ok else { throw Failure.invalid }
        return reply.item
    }

    func revoke(path: String) async throws {
        let id = String(path.dropFirst(devices.count + 1))
        guard UUID(uuidString: id)?.uuidString.lowercased() == id, path == devices + "/" + id
            else { throw Failure.invalid }
        let raw = try await send("DELETE", path)
        let reply = try JSONDecoder().decode(Reply<Receipt>.self, from: raw)
        guard reply.ok, reply.item.id == id, reply.item.revoked else { throw Failure.invalid }
    }
    func pair(consent: Bool) async throws -> String {
        try await vault.pair(api: self, consent: consent)
    }
    func pull(device: String, cursor: String, limit: Int) async throws -> Data {
        guard (1...50).contains(limit),
              cursor.range(of: #"\A(0|[a-f0-9-]{36}:[1-9][0-9]{0,4}:[1-9][0-9]{0,4})\z"#,
                           options: .regularExpression) != nil else { throw Failure.invalid }
        return try await send("GET", "/api/cloud/v1/changes?cursor=\(cursor)&limit=\(limit)", device: device)
    }
    func push(device: String, mutation: Data) async throws -> Data {
        try await send("POST", "/api/cloud/v1/changes", body: mutation, device: device)
    }
    func disconnect(id: String) async throws {
        let _: Bool = try vault.journal(api: self, device: id) { _ in true }
        try await revoke(path: devices + "/" + id)
        try vault.forget()
    }
    func logout() throws {
        session.invalidateAndCancel()
        try vault.forget()
    }
}

// The acceptance package has a distinct sandbox and no production URL override.
private enum NexusBetaVault {
    struct Saved: Codable {
        let account: String
        let token: String
        let workspaces: Set<String>
    }

    private static let key = "nexus.mobile.beta.install.v1"
    static let deviceID: String = {
        if let id = UserDefaults.standard.string(forKey: key), UUID(uuidString: id) != nil { return id }
        let id = UUID().uuidString.lowercased()
        UserDefaults.standard.set(id, forKey: key)
        return id
    }()

    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "nexus.mobile.cloud.beta.v1",
         kSecAttrAccount as String: "native-login",
         kSecAttrSynchronizable as String: false]
    }

    static func save(_ saved: Saved) throws {
        let bytes = try JSONEncoder().encode(saved)
        var record = query
        record[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        record[kSecValueData as String] = bytes
        let status = SecItemAdd(record as CFDictionary,nil)
        if status == errSecSuccess { return }
        guard status == errSecDuplicateItem,
              SecItemUpdate(query as CFDictionary,[kSecValueData as String: bytes] as CFDictionary) == errSecSuccess
            else { throw NexusVaultFailure.keychain }
    }

    static func read() throws -> Saved? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        let saved = try NexusVaultFailure.decode(Saved.self, status, item)
        let pattern = NexusCloudWire.daily ? #"\Anxr_[A-Za-z0-9_-]{43}\z"# : #"\A[a-zA-Z0-9._~+/=:-]{1,2048}\z"#
        guard saved.account.range(of: #"\A[A-Za-z0-9._:-]{1,128}\z"#, options: .regularExpression) != nil,
              saved.token.range(of: pattern, options: .regularExpression) != nil,
              !saved.token.hasPrefix("nd_"), !saved.token.hasPrefix("ng_"),
              saved.workspaces.allSatisfy({ UUID(uuidString: $0)?.uuidString.lowercased() == $0 })
            else { throw NexusVaultFailure.damaged }
        return saved
    }

    static func clear() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw NexusVaultFailure.keychain }
    }
}

private enum NexusCloudWire {
    typealias Failure = NexusCloudDevice.Failure
    struct Status: Error {
        enum Reason: String, Decodable { case email, device, role }
        let value: Int
        var reason: Reason? = nil
        var retryAfterSeconds: Int? = nil
        struct Quota {
            let reason: String, added: Int, limit: Int
        }
        var quota: Quota? = nil
        var entryTooLarge = false
        var updateRequired = false
        var journalError: [String: Any] {
            var result: [String: Any] = ["code": code]
            if let seconds = retryAfterSeconds { result["retryAfterSeconds"] = seconds }
            if updateRequired { result["reason"] = "update_required" }
            if let quota = quota {
                result["reason"] = quota.reason
                result["added"] = quota.added
                result["limit"] = quota.limit
            }
            if entryTooLarge { result["reason"] = "entry_too_large" }
            return result
        }
        var code: String {
            switch value {
            case 400: return "invalid"
            case 401: return "unauthorized"
            case 403: return reason.map { "pending-" + $0.rawValue } ?? "forbidden"
            case 404: return "missing"
            case 409: return "conflict"
            case 410: return "expired"
            case 429: return retryAfterSeconds == nil ? "full" : "rate_limited"
            default: return "unavailable"
            }
        }
    }

    static var daily: Bool {
        #if DEBUG && NEXUS_DAILY && !NEXUS_CLOUD_ACCEPTANCE && !NEXUS_CLOUD_BETA
        return Bundle.main.bundleIdentifier == "com.youngjibbit95.nexus.clouddaily"
        #else
        return false
        #endif
    }
    static var beta: Bool {
        if daily { return true }
        #if DEBUG && targetEnvironment(simulator) && NEXUS_CLOUD_BETA && !NEXUS_CLOUD_ACCEPTANCE
        return Bundle.main.bundleIdentifier == "com.youngjibbit95.nexus.cloudbeta"
        #else
        return false
        #endif
    }
    static var enabled: Bool {
        if beta { return true }
        #if DEBUG && targetEnvironment(simulator) && NEXUS_CLOUD_ACCEPTANCE
        return Bundle.main.bundleIdentifier == "com.youngjibbit95.nexus.cloudtest"
        #else
        return false
        #endif
    }

    static func isolated() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 9
        config.timeoutIntervalForResource = 20
        return URLSession(configuration: config, delegate: NexusNoRedirect(), delegateQueue: nil)
    }

    static func request(_ session: URLSession, cache: AccessCache, _ method: String, _ path: String, body: Data?,
                        bearer: String, limit: Int) async throws -> Data {
        if !daily { return try await exchange(session,method,path,body:body,bearer:bearer,limit:limit) }
        let empty = Data("{}".utf8)
        if path == "/auth/login" {
            struct Initial: Decodable {
                struct User: Decodable { let id: String }
                let token: String
                let deviceId: String
                let user: User
                let ok: Bool
            }
            let bytes = try await exchange(session,method,path,body:body,bearer:bearer,limit:limit)
            let login = try JSONDecoder().decode(Initial.self,from:bytes)
            guard login.ok, login.deviceId == NexusBetaVault.deviceID,
                  login.token.range(of:#"\Anxt_[A-Za-z0-9_-]{32}\z"#,options:.regularExpression) != nil
                else { throw Failure.invalid }
            let result: Data
            do {
                result = try await exchange(session,"POST","/api/cloud/v1/enroll",body:empty,bearer:login.token,limit:65536)
            } catch {
                // Refine only a denied enrollment. A failed or unexpected probe
                // preserves the original error and never establishes a session.
                struct Denial: Decodable {
                    struct Detail: Decodable { let code: String; let reason: Status.Reason }
                    let ok: Bool
                    let error: Detail
                }
                var failure: Error = error
                if let status = error as? Status, status.value == 403,
                   let bytes = try? await exchange(session,"GET","/api/v1/session",body:nil,bearer:login.token,limit:1024,diagnose:true),
                   let denied = try? JSONDecoder().decode(Denial.self,from:bytes),
                   !denied.ok, denied.error.code == "forbidden" {
                    failure = Status(value:403,reason:denied.error.reason)
                }
                _ = try? await exchange(session,"POST","/auth/logout",body:empty,bearer:login.token,limit:65536)
                throw failure
            }
            _ = try? await exchange(session,"POST","/auth/logout",body:empty,bearer:login.token,limit:65536)
            let bound = try JSONDecoder().decode(Initial.self,from:result)
            guard bound.ok, bound.deviceId == login.deviceId, bound.user.id == login.user.id,
                  bound.token.range(of:#"\Anxr_[A-Za-z0-9_-]{43}\z"#,options:.regularExpression) != nil
                else { throw Failure.invalid }
            return result
        }
        guard bearer.range(of:#"\A(nxr|nd)_[A-Za-z0-9_-]{43}\z"#,options:.regularExpression) != nil else { throw Status(value:401) }
        if path == "/auth/logout" {
            // The cache is already closed. A stale access token cannot prove
            // that the persisted session was revoked after a service restart.
            guard method == "POST", bearer.hasPrefix("nxr_") else { throw Failure.invalid }
            let fresh = try await renew(session, bearer)
            do {
                return try await exchange(session, method, "/api/cloud/v1/end", body: body,
                                          bearer: fresh.token, limit: limit)
            } catch let error as Status where error.value == 401 {
                throw Failure.unavailable
            }
        }

        let key = Data(SHA256.hash(data: Data(bearer.utf8)))
        let (first, cached) = try await cache.access(key, session, bearer)
        do {
            return try await exchange(session, method, path, body: body, bearer: first.token, limit: limit)
        } catch let error as Status where error.value == 401 || error.value == 403 {
            guard cached, error.value == 401 else {
                await cache.discard(key, first.id)
                throw error
            }
        }

        // Only a cached short token can be stale. Let /renew decide whether
        // the original account or device credential is still authorized.
        let (fresh, _) = try await cache.access(key, session, bearer, rejecting: first.id)
        guard method == "GET", body == nil else { throw Status(value: 503) }
        do {
            return try await exchange(session, method, path, body: nil, bearer: fresh.token, limit: limit)
        } catch let error as Status where error.value == 401 || error.value == 403 {
            await cache.discard(key, fresh.id)
            throw error
        }
    }

    struct Access: Sendable {
        let id = UUID()
        let token: String
        let expiry: Date
    }

    private static func renew(_ session: URLSession, _ bearer: String) async throws -> Access {
        struct Reply: Decodable { let ok: Bool; let token: String; let expiresAt: Int64 }
        let response = try await exchange(session, "POST", "/api/cloud/v1/renew",
                                          body: Data("{}".utf8), bearer: bearer, limit: 65536)
        let short = try JSONDecoder().decode(Reply.self, from: response)
        let pattern = bearer.hasPrefix("nd_") ? #"\And_[A-Za-z0-9_-]{43}\z"# : #"\Anxa_[A-Za-z0-9_-]{43}\z"#
        let expiry = Date(timeIntervalSince1970: Double(short.expiresAt) / 1000)
        guard short.ok, expiry > Date(), short.token.range(of: pattern, options: .regularExpression) != nil
            else { throw Failure.invalid }
        return Access(token: short.token, expiry: min(Date().addingTimeInterval(300), expiry))
    }

    // One instance per login, shared by its workspace connections. Only the
    // exact credential can join a renewal. A stopped cache never reopens.
    actor AccessCache {
        private var entries: [Data: Access] = [:]
        private var pending: [Data: Task<Access, Error>] = [:]
        private var stopped = false

        func stop() {
            stopped = true
            for work in pending.values { work.cancel() }
            pending.removeAll()
            entries.removeAll()
        }

        func discard(_ key: Data, _ id: UUID) {
            if entries[key]?.id == id { entries.removeValue(forKey: key) }
        }

        func access(_ key: Data, _ session: URLSession, _ bearer: String,
                    rejecting id: UUID? = nil) async throws -> (Access, Bool) {
            try Task.checkCancellation()
            guard !stopped else { throw Failure.inactive }
            if let current = entries[key], current.id != id, current.expiry.timeIntervalSinceNow > 30 {
                return (current, true)
            }
            entries.removeValue(forKey: key)
            let work: Task<Access, Error>
            if let running = pending[key] {
                work = running
            } else {
                work = Task { try await NexusCloudWire.renew(session, bearer) }
                pending[key] = work
            }
            let result = await work.result
            guard !stopped else { throw Failure.inactive }
            // Only the first returning waiter publishes the result. A late
            // waiter must not overwrite a newer renewal or a rejected token.
            if pending[key] == work {
                pending.removeValue(forKey: key)
                if case .success(let value) = result {
                    if entries.count >= 24, let oldest = entries.min(by: { $0.value.expiry < $1.value.expiry }) {
                        entries.removeValue(forKey: oldest.key)
                    }
                    entries[key] = value
                }
            }
            try Task.checkCancellation()
            let access = try result.get()
            guard entries[key]?.id == access.id else { throw Failure.unavailable }
            return (access, false)
        }
    }

    private static func exchange(_ session: URLSession, _ method: String, _ path: String, body: Data?,
                                 bearer: String, limit: Int, diagnose: Bool = false) async throws -> Data {
        if diagnose {
            guard daily, method == "GET", path == "/api/v1/session", bearer.hasPrefix("nxt_") else { throw Failure.invalid }
        }
        let host = daily ? "nexus-api.cloud" : "127.0.0.1"
        let route = daily && path == "/api/v1/session" ? "/api/cloud/v1/account" : path
        let base = daily ? "https://nexus-api.cloud" : "https://127.0.0.1:8443"
        guard enabled, let url = URL(string: base + route),
              url.scheme == "https", url.host == host, url.port == (daily ? nil : 8443),
              url.user == nil, url.password == nil, url.fragment == nil,
              (body?.count ?? 0) <= (path == "/api/cloud/v1/changes" && method == "POST" ? 2_101_248 : 65_536), (method == "POST") == (body != nil) else {
            throw Failure.invalid
        }
        let journal = url.path == "/api/cloud/v1/changes" && ["GET","POST"].contains(method)
        let accountRoute = (method == "GET" && path == "/api/v1/session") ||
            (method == "POST" && path == "/auth/logout") ||
            (["GET","POST"].contains(method) && path == "/api/cloud/v1/workspaces") ||
            (["GET","POST"].contains(method) &&
             path.range(of: #"\A/api/cloud/v1/workspaces/[a-f0-9-]{36}/devices\z"#, options: .regularExpression) != nil) ||
            (method == "DELETE" &&
             path.range(of: #"\A/api/cloud/v1/workspaces/[a-f0-9-]{36}/devices/[a-f0-9-]{36}\z"#, options: .regularExpression) != nil)
        let betaLogin = beta && method == "POST" && path == "/auth/login" && bearer.isEmpty
        let connection = beta && (
            (["GET","POST"].contains(method) &&
             path.range(of: #"\A/api/cloud/v1/workspaces/[a-f0-9-]{36}/connections\z"#, options:.regularExpression) != nil) ||
            (method == "DELETE" &&
             path.range(of: #"\A/api/cloud/v1/workspaces/[a-f0-9-]{36}/connections/[a-f0-9-]{36}\z"#, options:.regularExpression) != nil))
        let lifecycle = daily && method == "POST" && ["/api/cloud/v1/enroll","/api/cloud/v1/renew","/api/cloud/v1/end"].contains(path)
        if lifecycle {
            guard bearer.range(of:#"\A(nxt|nxr|nd|nxa)_[A-Za-z0-9_-]{32,43}\z"#,options:.regularExpression) != nil
                else { throw Failure.invalid }
        } else if journal {
            guard bearer.range(of: #"\And_[A-Za-z0-9_-]{43}\z"#, options: .regularExpression) != nil
                else { throw Failure.invalid }
        } else if !betaLogin {
            guard accountRoute || connection, !bearer.hasPrefix("nd_"), !bearer.hasPrefix("ng_"),
                  bearer.range(of: #"\A[a-zA-Z0-9._~+/=:-]{1,2048}\z"#, options: .regularExpression) != nil
                else { throw Failure.invalid }
        }
        var request = URLRequest(url: url)
        if diagnose { request.timeoutInterval = 3 }
        request.httpMethod = method
        request.httpShouldHandleCookies = false
        if journal {
            request.setValue("notes-v2", forHTTPHeaderField: "X-Nexus-Journal")
            request.setValue("boards-v1", forHTTPHeaderField: "X-Nexus-Canvas")
        }
        if !betaLogin { request.setValue("Bearer " + bearer, forHTTPHeaderField: "Authorization") }
        if beta && (betaLogin || path == "/api/v1/session") {
            request.setValue(NexusBetaVault.deviceID, forHTTPHeaderField:"X-Nexus-Device-Id")
            request.setValue("Nexus Mobile", forHTTPHeaderField:"X-Nexus-Device-Label")
        }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        if let body = body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        try Task.checkCancellation()
        let (bytes, response) = try await session.bytes(for: request)
        defer { bytes.task.cancel() }
        guard let http = response as? HTTPURLResponse, http.url == url else { throw Failure.invalid }
        guard http.statusCode == (diagnose ? 403 : 200) else {
            var failure = Status(value: http.statusCode)
            // Bound and project only the documented journal hints. Never expose
            // an error body (which could contain account data) to the WebView.
            if (http.statusCode == 429 || (journal && http.statusCode == 400)) && http.mimeType == "application/json" {
                struct ErrorBody: Decodable {
                    struct Details: Decodable {
                        let code: String, reason: String?, retryAfterSeconds: Int?
                        let added: Int?, limit: Int?
                    }
                    let ok: Bool
                    let error: Details
                }
                var hint = Data()
                for try await byte in bytes {
                    guard hint.count < 1024 else { throw failure }
                    hint.append(byte)
                }
                if let reply = try? JSONDecoder().decode(ErrorBody.self,from:hint), !reply.ok {
                    if journal, http.statusCode == 429, reply.error.code == "full",
                       let reason = reply.error.reason,
                       let added = reply.error.added, let limit = reply.error.limit,
                       let cap = ["workspace_changes":10000, "workspace_bytes":268435456, "account_bytes":1073741824][reason],
                       cap == limit,
                       (1...(cap == 10000 ? 1 : 2097152)).contains(added) {
                        failure.quota = Status.Quota(reason: reason, added: added, limit: limit)
                    } else if http.statusCode == 429 && reply.error.code == "rate_limited" {
                        let seconds = reply.error.retryAfterSeconds ?? 60
                        failure.retryAfterSeconds = (1...60).contains(seconds) ? seconds : 60
                    } else if http.statusCode == 400 && reply.error.code == "invalid" &&
                                reply.error.reason == "entry_too_large" {
                        failure.entryTooLarge = true
                    } else if http.statusCode == 400 && reply.error.code == "invalid" &&
                                reply.error.reason == "update_required" {
                        failure.updateRequired = true
                    }
                }
            }
            throw failure
        }
        guard http.mimeType == "application/json", http.expectedContentLength <= Int64(limit)
            else { throw Failure.unavailable }
        var data = Data()
        for try await byte in bytes {
            guard data.count < limit else { throw Failure.invalid }
            data.append(byte)
        }
        return data
    }
}

@MainActor private final class NexusLabLogin {
    typealias Failure = NexusCloudDevice.Failure
    let account: String
    let bearer: String
    let binding: String
    private var valid = true
    private let network = NexusCloudWire.isolated()
    let cache = NexusCloudWire.AccessCache()
    private(set) var end = Date.distantPast
    private(set) var expiresAt: Int64 = 0
    var scope: NexusLabScope?
    var opened: [String: NexusCloudConnection] = [:]
    var current: Bool { valid && Date() < end && NexusCloudWire.enabled }
    private static let workspaces = "/api/cloud/v1/workspaces"

    struct Workspace: Decodable {
        let id: String
        let name: String
        var agentEligible: Bool? = nil
        var workspaceReadOnly: Bool? = nil
        var connectionStatus: String? = nil
        var planTier: String? = nil
        var kind: String? = nil
        var teamName: String? = nil
        var accountJournalBytes: Int? = nil
        var accountJournalByteLimit: Int? = nil
        var journalBytes: Int? = nil
        var journalByteLimit: Int? = nil
        var changeCount: Int? = nil
        var changeLimit: Int? = nil
        var workspaceLimit: Int? = nil
        func value() throws -> [String: Any] {
            guard UUID(uuidString: id)?.uuidString.lowercased() == id, !name.isEmpty,
                  name.utf16.count <= 80 else { throw Failure.invalid }
            var item: [String:Any] = ["id": id, "name": name]
            if kind == "team", let team = teamName, !team.isEmpty, team.utf16.count <= 80 {
                item["kind"] = "team"
                item["teamName"] = team
            } else if kind == "personal" { item["kind"] = "personal" }
            if let count = changeCount, count >= 0 { item["changeCount"] = count }
            if agentEligible == true, let tier = planTier, ["pro","lifetime","lifetime_pro","admin"].contains(tier) {
                item["agentEligible"] = true
                item["planTier"] = tier
                if workspaceReadOnly == true { item["workspaceReadOnly"] = true }
                if let status = connectionStatus, ["ready","pending","disabled"].contains(status) {
                    item["connectionStatus"] = status
                }
                for (key,value) in ["accountJournalBytes":accountJournalBytes,"accountJournalByteLimit":accountJournalByteLimit,
                                    "journalBytes":journalBytes, "journalByteLimit":journalByteLimit,
                                    "changeCount":changeCount, "changeLimit":changeLimit, "workspaceLimit":workspaceLimit] {
                    if let n = value, n >= 0 { item[key] = n }
                }
            }
            return item
        }
    }
    private struct Reply<T: Decodable>: Decodable { let ok: Bool; let item: T }
    private struct Login: Decodable {
        struct Session: Decodable {
            let userId: String
            let cloudRole: String?
            let agentPlanTier: String?
            let mobileViews: [String: Bool]?
            let cloudEligible: Bool
            let username: String
            let deviceId: String?
            let expiresAt: Int64
            let emailVerified: Bool
            let deviceVerificationRequired: Bool
            let deviceVerified: Bool
        }
        let ok: Bool
        let session: Session
    }

    init(account: String, token: String) {
        self.account = account
        bearer = token
        binding = Data(SHA256.hash(data: Data(token.utf8))).base64EncodedString()
    }

    deinit { network.invalidateAndCancel() }

    func verify() async throws {
        let data = try await NexusCloudWire.request(network, cache: cache,"GET","/api/v1/session",body:nil,bearer:bearer,limit:65536)
        let response = try JSONDecoder().decode(Login.self,from:data)
        let user = response.session
        guard user.cloudEligible, let role = user.cloudRole, ["owner","admin","developer"].contains(role)
            else { throw NexusCloudWire.Status(value:403) }
        guard valid, response.ok, account == user.userId, user.emailVerified,
              !NexusCloudWire.beta || user.deviceId == NexusBetaVault.deviceID,
              !user.username.isEmpty, !user.deviceVerificationRequired || user.deviceVerified,
              user.expiresAt <= 9007199254740991 else { throw Failure.inactive }
        username = user.username
        self.role = role
        self.plan = user.agentPlanTier
        self.mobileViews = user.mobileViews?.filter { $0.key == "canvas" || $0.key == "flux" }
        expiresAt = user.expiresAt
        end = Date(timeIntervalSince1970: Double(user.expiresAt) / 1000)
        guard current else { throw Failure.inactive }
    }

    func list() async throws -> [Workspace] {
        guard current else { throw Failure.inactive }
        let data = try await NexusCloudWire.request(network, cache: cache,"GET",Self.workspaces,body:nil,bearer:bearer,limit:65536)
        let reply = try JSONDecoder().decode(Reply<[Workspace]>.self,from:data)
        guard current, reply.ok else { throw Failure.inactive }
        return reply.item
    }

    func create(_ raw: String, requested: String? = nil) async throws -> [String: Any] {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard current, !name.isEmpty, raw.utf16.count <= 80 else { throw Failure.invalid }
        let id = requested ?? UUID().uuidString.lowercased()
        guard UUID(uuidString: id)?.uuidString.lowercased() == id else { throw Failure.invalid }
        let body = try JSONEncoder().encode(["id":id,"name":name])
        let data = try await NexusCloudWire.request(network, cache: cache,"POST",Self.workspaces,body:body,bearer:bearer,limit:65536)
        let reply = try JSONDecoder().decode(Reply<Workspace>.self,from:data)
        guard current, reply.ok, reply.item.id == id, reply.item.name == name else { throw Failure.invalid }
        return try reply.item.value()
    }

    private var plan: String?
    private var mobileViews: [String: Bool]?
    private(set) var role = ""
    private(set) var username = ""
    var known = Set<String>()

    func identity() throws -> [String: Any] {
        guard current else { throw Failure.inactive }
        var result: [String:Any] = ["account":account,"username":username,"role":role,"expiresAt":expiresAt]
        if let views = mobileViews { result["mobileViews"] = views }
        if let tier = plan, ["pro","lifetime","lifetime_pro"].contains(tier) || (tier == "admin" && role != "developer") {
            result["agentPlanTier"] = tier
        }
        return result
    }

    func persist() throws {
        guard NexusCloudWire.beta else { return }
        try NexusBetaVault.save(.init(account:account,token:bearer,workspaces:known))
    }

    static func signIn(identifier: String, password: String) async throws -> NexusLabLogin {
        struct Created: Decodable {
            struct User: Decodable { let id: String }
            let user: User
            let ok: Bool
            let token: String
            let deviceId: String
        }
        guard NexusCloudWire.beta, !identifier.isEmpty, identifier.utf16.count <= 320,
              !password.isEmpty, password.utf16.count <= 1024, try NexusBetaVault.read() == nil
            else { throw Failure.invalid }
        let body = try JSONSerialization.data(withJSONObject:[
            "identifier":identifier,"password":password,"rememberSession":false] as [String:Any])
        let net = NexusCloudWire.isolated()
        defer { net.invalidateAndCancel() }
        let bytes = try await NexusCloudWire.request(net, cache: .init(),"POST","/auth/login",body:body,bearer:"",limit:65536)
        let result = try JSONDecoder().decode(Created.self,from:bytes)
        guard result.ok, result.deviceId == NexusBetaVault.deviceID,
              result.user.id.range(of:#"\A[A-Za-z0-9._:-]{1,128}\z"#,options:.regularExpression) != nil
              else { throw Failure.inactive }
        let instance = NexusLabLogin(account:result.user.id,token:result.token)
        do {
            try await instance.verify()
            return instance
        } catch {
            try? await instance.finish()
            throw error
        }
    }

    private static func permissions(_ scopes: [String]) throws -> [String] {
        let requested = Set(scopes)
        guard !scopes.isEmpty, requested.count == scopes.count,
              requested.isSubset(of:["drafts:write","notes:read","notes:write","notes:create","planning:propose"]),
              !requested.contains("notes:write") || requested.contains("notes:read")
            else { throw Failure.invalid }
        return scopes
    }

    private struct Resource: Decodable {
        struct Review: Decodable { let id: String; let summary: String }
        let reviews: [Review]?
        let agentEligible: Bool?
        let workspaceWide: Bool?
        let id: String
        let name: String
        let expiresAt: String
        let client: String?
        let scopes: [String]?
        let status: String?
        let code: String?
        @MainActor func project(connection: Bool, creation: Bool) throws -> [String: Any] {
            var result = try Workspace(id:id,name:name).value()
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
            guard formatter.date(from:expiresAt) != nil || ISO8601DateFormatter().date(from:expiresAt) != nil
                else { throw Failure.invalid }
            result["expiresAt"] = expiresAt
            if !connection {
                guard let client = client, ["main","mobile"].contains(client) else { throw Failure.invalid }
                result["client"] = client
            } else {
                result["scopes"] = try NexusLabLogin.permissions(scopes ?? [])
                if workspaceWide == true { result["workspaceWide"] = true }
                if creation {
                    guard let code = code, code.range(of:#"\A[a-f0-9]{32}\z"#,options:.regularExpression) != nil
                        else { throw Failure.invalid }
                    result["code"] = code
                } else {
                    guard let status = status, ["pending","connected"].contains(status) else { throw Failure.invalid }
                    result["status"] = status
                    if status == "connected", agentEligible == true { result["agentEligible"] = true }
                    result["reviews"] = try (reviews ?? []).map { row -> [String:String] in
                        guard UUID(uuidString:row.id)?.uuidString.lowercased() == row.id,
                              row.summary.utf16.count <= 740 else { throw Failure.invalid }
                        return ["id":row.id,"summary":row.summary]
                    }
                }
            }
            return result
        }
    }

    func manage(_ call: CAPPluginCall, connection: Bool, method: String) async throws -> [String:Any] {
        do {
            return try await performManagement(call, connection: connection, method: method)
        } catch let error as NexusCloudWire.Status where connection && error.value == 403 {
            // A restricted plugin action is not a logout. Only retry identity verification.
            try await verify()
            throw NexusConnectionDenied()
        }
    }

    private func performManagement(_ call: CAPPluginCall, connection: Bool, method: String) async throws -> [String:Any] {
        guard NexusCloudWire.beta, current, let ws = call.getString("workspace"),
              UUID(uuidString:ws)?.uuidString.lowercased() == ws else { throw Failure.invalid }
        var route = Self.workspaces + "/" + ws + (connection ? "/connections" : "/devices")
        if connection, method == "GET", let action = call.getString("conversation") {
            guard ["poll","send","clear"].contains(action), call.getString("decision") == nil,
                  let link = call.getString("connectionId"), UUID(uuidString:link)?.uuidString.lowercased() == link
                else { throw Failure.invalid }
            struct Conversation: Encodable {
                let connectionId, conversation: String
                var messageId, text: String?
                var autoReply: Bool?
            }
            var request = Conversation(connectionId:link,conversation:action)
            if let raw = call.options["autoReply"] {
                guard action == "send", let flag = raw as? NSNumber,
                      CFGetTypeID(flag) == CFBooleanGetTypeID(), flag.boolValue else { throw Failure.invalid }
                request.autoReply = true
            }
            if action == "send" {
                guard let id = call.getString("messageId"), UUID(uuidString:id)?.uuidString.lowercased() == id,
                      let text = call.getString("text"), !text.isEmpty, text.utf16.count <= 1200 else { throw Failure.invalid }
                request.messageId = id
                request.text = text
            }
            let bytes = try await NexusCloudWire.request(network, cache: cache,"POST",route,body:try JSONEncoder().encode(request),bearer:bearer,limit:65536)
            struct Mail: Decodable {
                struct Message: Decodable {
                    let id, text: String
                    let at: Int64
                    let readAt, repliedAt: Int64?
                    let reply, autoStatus: String?
                }
                struct Activity: Decodable { let name: String; let at: Int64 }
                let messages: [Message]
                let events: [Activity]
                let autoReply: Bool?
            }
            let ack = try JSONDecoder().decode(Reply<Mail>.self,from:bytes)
            guard current, ack.ok, ack.item.messages.count <= 8, ack.item.events.count <= 12 else { throw Failure.invalid }
            let messages: [[String:Any]] = try ack.item.messages.map { m in
                guard UUID(uuidString:m.id)?.uuidString.lowercased() == m.id, m.text.utf16.count <= 1200, m.at > 0 else { throw Failure.invalid }
                var item: [String:Any] = ["id":m.id, "text":m.text, "at":m.at]
                if let time = m.readAt { item["readAt"] = time }
                if let status = m.autoStatus {
                    guard ["queued","running","failed","answered"].contains(status),
                          (status == "answered") == (m.reply != nil),
                          m.reply?.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty != true
                    else { throw Failure.invalid }
                    item["autoStatus"] = status
                }
                if let reply = m.reply {
                    guard reply.utf16.count <= 1200, let time = m.repliedAt else { throw Failure.invalid }
                    item["reply"] = reply
                    item["repliedAt"] = time
                }
                return item
            }
            let events: [[String:Any]] = try ack.item.events.map { e in
                guard e.name.utf16.count <= 48, e.at > 0 else { throw Failure.invalid }
                return ["name":e.name, "at":e.at]
            }
            var mail: [String:Any] = ["messages":messages, "events":events]
            if ack.item.autoReply == true { mail["autoReply"] = true }
            return ["items":[] as [[String:String]], "mail":mail]
        }
        if connection, method == "GET", let decision = call.getString("decision") {
            guard ["accept","dismiss"].contains(decision),
                  let request = call.getString("requestId"), let link = call.getString("connectionId"),
                  UUID(uuidString:request)?.uuidString.lowercased() == request,
                  UUID(uuidString:link)?.uuidString.lowercased() == link else { throw Failure.invalid }
            let body = try JSONEncoder().encode(["requestId":request,"connectionId":link,"decision":decision])
            let bytes = try await NexusCloudWire.request(network, cache: cache,"POST",route,body:body,bearer:bearer,limit:65536)
            struct Approval: Decodable { let decided: Bool }
            let ack = try JSONDecoder().decode(Reply<Approval>.self,from:bytes)
            guard current, ack.ok, ack.item.decided else { throw Failure.invalid }
            return ["items":[] as [[String:String]]]
        }
        var data: Data?
        var id = ""
        var readOnlyRequest = false
        if method == "POST" {
            let scopes = try Self.permissions(call.getArray("scopes",String.self) ?? [])
            guard connection, let ids = call.getArray("noteIds",String.self), ids.count <= 32,
                  Set(ids).count == ids.count,
                  ids.allSatisfy({ !$0.isEmpty && $0.utf16.count <= 128 }) else { throw Failure.invalid }
            if call.getBool("workspaceWide") == true {
                readOnlyRequest = scopes == ["notes:read"]
                guard ids.isEmpty, readOnlyRequest || Set(scopes) == Set(["notes:read","notes:write","planning:propose","notes:create"])
                    else { throw Failure.invalid }
                if readOnlyRequest {
                    let available = try await list()
                    guard current, let match = available.first(where: { $0.id == ws }),
                          match.connectionStatus != "disabled",
                          (try match.value())["workspaceReadOnly"] as? Bool == true else { throw Failure.invalid }
                }
                struct WorkspaceAccess: Encodable { let scopes, noteIds: [String]; let workspaceWide: Bool }
                data = try JSONEncoder().encode(WorkspaceAccess(scopes:scopes,noteIds:ids,workspaceWide:true))
            } else {
                guard (!ids.isEmpty) == scopes.contains("notes:read") else { throw Failure.invalid }
                data = try JSONEncoder().encode(["scopes":scopes,"noteIds":ids])
            }
        } else if method == "DELETE" {
            id = call.getString("id") ?? ""
            guard UUID(uuidString:id)?.uuidString.lowercased() == id else { throw Failure.invalid }
            route += "/" + id
        }
        let bytes = try await NexusCloudWire.request(network, cache: cache,method,route,body:data,bearer:bearer,limit:65536)
        guard current else { throw Failure.inactive }
        if method == "DELETE" {
            struct Receipt: Decodable { let id: String; let revoked: Bool }
            let ack = try JSONDecoder().decode(Reply<Receipt>.self,from:bytes)
            guard ack.ok, ack.item.id == id, ack.item.revoked else { throw Failure.invalid }
            if !connection {
                let vault = try NexusCloudDevice(account:account,workspace:ws,sessionEnd:end)
                if try vault.forgetIfBound(to:id), scope?.workspace == ws { scope = nil }
            }
            return [:]
        }
        if method == "POST" {
            let ack = try JSONDecoder().decode(Reply<Resource>.self,from:bytes)
            guard ack.ok else { throw Failure.invalid }
            if readOnlyRequest {
                guard ack.item.workspaceWide == true, ack.item.scopes == ["notes:read"] else { throw Failure.invalid }
            }
            return try ack.item.project(connection:true,creation:true)
        }
        let rows = try JSONDecoder().decode(Reply<[Resource]>.self,from:bytes)
        guard rows.ok else { throw Failure.invalid }
        return ["items":try rows.item.map { try $0.project(connection:connection,creation:false) }]
    }

    func finish(remote: Bool = true) async throws {
        valid = false
        scope = nil
        var cleared = true
        if NexusCloudWire.beta {
            do { try NexusBetaVault.clear() } catch { cleared = false }
            for workspace in known {
                do { try NexusCloudDevice(account:account,workspace:workspace,sessionEnd:end).forget() }
                catch { cleared = false }
            }
        }
        for connection in opened.values {
            do { try connection.logout() } catch { cleared = false }
        }
        opened.removeAll()
        await cache.stop()
        defer { network.invalidateAndCancel() }
        if !remote {
            guard cleared else { throw Failure.unavailable }
            return
        }
        do {
            struct Ack: Decodable { let ok: Bool }
            let data = try await NexusCloudWire.request(network, cache: cache, "POST", "/auth/logout",
                body: Data("{}".utf8), bearer: bearer, limit: 65536)
            guard try JSONDecoder().decode(Ack.self, from: data).ok else { throw Failure.unavailable }
        } catch let error as NexusCloudWire.Status where error.value == 401 {
            // The upstream session has already been invalidated.
        }
        guard cleared else { throw Failure.unavailable }
    }
}

// The login owns the native connections. No bearer crosses the Capacitor bridge.
@MainActor private final class NexusLabScope: NexusCloudConnection.Session {
    weak var owner: NexusLabLogin?
    let id = UUID().uuidString.lowercased()
    let workspace: String
    var binding: String { owner?.binding ?? "" }
    init(owner: NexusLabLogin, workspace: String) {
        self.owner = owner
        self.workspace = workspace
    }
    func active(account: String, workspace: String, end: Date) -> Bool {
        guard let login = owner else { return false }
        return login.current && login.scope === self && login.account == account &&
            login.end == end && self.workspace == workspace
    }
    func accountBearer() throws -> String {
        guard let login = owner, login.current, login.scope === self else { throw NexusCloudDevice.Failure.inactive }
        return login.bearer
    }
    func connection() throws -> NexusCloudConnection {
        guard let login = owner, login.current, login.scope === self, let conn = login.opened[workspace]
            else { throw NexusCloudDevice.Failure.inactive }
        return conn
    }
}

@objc(NexusCloudPlugin)
public final class NexusCloudPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NexusCloudPlugin"
    public let jsName = "NexusCloud"
    public let pluginMethods: [CAPPluginMethod] = [
        "profile", "login", "refresh", "current", "devices", "revokeDevice",
        "connections", "createConnection", "revokeConnection",
        "authenticate", "workspaces", "createWorkspace", "open", "pair", "pull",
        "push", "disconnect", "close", "signOut"
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private typealias Failure = NexusCloudDevice.Failure
    @MainActor private var login: NexusLabLogin?
    @MainActor private var generation = UUID()
    @MainActor private var busy = false
    @MainActor private var waiting: Task<Void,Never>?

    @MainActor private var trustedView: Bool {
        guard NexusCloudWire.enabled, let url = bridge?.webView?.url else { return false }
        if NexusCloudWire.beta && bridge?.config.loggingEnabled != false { return false }
        return url.scheme == "capacitor" && url.host == "localhost" && url.port == nil &&
            url.user == nil && url.password == nil
    }

    @MainActor private func owner(_ call: CAPPluginCall) throws -> NexusLabLogin {
        guard let login = login, login.current, call.getString("account") == login.account
            else { throw Failure.inactive }
        return login
    }

    @MainActor private func scopeFor(_ call: CAPPluginCall) throws -> NexusLabScope {
        guard let login = login, login.current, let scope = login.scope,
              scope.id == call.getString("session") else { throw Failure.inactive }
        return scope
    }

    // One operation at a time. Close/logout deliberately bypass this queue
    // and invalidate any in-flight response before it can reach JavaScript.
    private func run(_ call: CAPPluginCall, journal: Bool = false,
                     _ operation: @escaping @MainActor () async throws -> [String: Any]?) {
        Task { @MainActor in
            guard self.trustedView else { call.reject("Cloud disabled","disabled"); return }
            let epoch = self.generation
            let previous = self.waiting
            self.waiting = Task { @MainActor in
                await previous?.value
                guard self.generation == epoch, self.trustedView else {
                    call.reject("unauthorized","unauthorized")
                    return
                }
                self.busy = true
                defer { self.busy = false }
                do {
                    let value = try await operation()
                    guard self.generation == epoch, self.trustedView else { throw Failure.inactive }
                    if let value = value { call.resolve(value) } else { call.resolve() }
                } catch let error as NexusCloudWire.Status {
                    if !journal && [401,403].contains(error.value) && epoch == self.generation {
                        let prior = self.login
                        self.login = nil
                        self.generation = UUID()
                        try? await prior?.finish(remote:false)
                    }
                    if journal {
                        let status = error.code == "unavailable" ? 503 : error.value
                        call.resolve(["status": status, "body": ["ok": false, "error": error.journalError] as [String: Any]])
                    } else if let seconds = error.retryAfterSeconds {
                        call.reject(error.code, error.code, nil, ["retryAfterSeconds": seconds])
                    } else { call.reject(error.code,error.code) }
                } catch is NexusConnectionDenied {
                    call.reject("connection-denied","connection-denied")
                } catch let error as NexusVaultFailure {
                    call.reject(error.rawValue, error.rawValue)
                } catch Failure.inactive {
                    if journal {
                        call.resolve(["status": 401, "body": ["ok": false, "error": ["code": "unauthorized"]] as [String: Any]])
                    } else { call.reject("unauthorized","unauthorized") }
                } catch is URLError { call.reject("offline","offline") }
                catch { call.reject("Cloud unavailable","unavailable") }
            }
        }
    }

    @objc public func profile(_ call: CAPPluginCall) {
        Task { @MainActor in call.resolve(["beta":self.trustedView && NexusCloudWire.beta,"daily":NexusCloudWire.daily]) }
    }

    @objc(login:) public func beginBeta(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard self.trustedView, NexusCloudWire.beta, !self.busy, self.login == nil,
                  let vc = self.bridge?.viewController, vc.presentedViewController == nil else {
                call.reject("disabled","disabled")
                return
            }
            let epoch = self.generation
            let dialog = UIAlertController(title:"Mit Nexus anmelden",
                message:NexusCloudWire.daily ? "Privates Konto · nexus-api.cloud" : "Interne Beta · 127.0.0.1 · Nur Testkonten",preferredStyle:.alert)
            dialog.addTextField { field in
                field.placeholder = "E-Mail oder Benutzername"
                field.autocorrectionType = .no
                field.autocapitalizationType = .none
            }
            dialog.addTextField { field in
                field.placeholder = "Passwort"
                field.isSecureTextEntry = true
                field.textContentType = .oneTimeCode
            }
            dialog.addAction(UIAlertAction(title:"Abbrechen", style:.cancel) { _ in
                call.reject("cancelled","cancelled")
            })
            dialog.addAction(UIAlertAction(title:"Anmelden", style:.default) { [weak dialog] _ in
                let identifier = dialog?.textFields?.first?.text?.trimmingCharacters(in:.whitespacesAndNewlines) ?? ""
                let password = dialog?.textFields?.last?.text ?? ""
                dialog?.textFields?.forEach { $0.text = nil }
                self.run(call) {
                    guard epoch == self.generation, self.login == nil else { throw Failure.inactive }
                    let candidate = try await NexusLabLogin.signIn(identifier:identifier,password:password)
                    guard self.generation == epoch, self.login == nil else {
                        try? await candidate.finish()
                        throw Failure.inactive
                    }
                    do { try candidate.persist() }
                    catch { try? await candidate.finish(); throw error }
                    self.login = candidate
                    return try candidate.identity()
                }
            })
            vc.present(dialog, animated:true)
        }
    }

    @objc(current:) public func restoreBeta(_ call: CAPPluginCall) {
        run(call) {
            guard NexusCloudWire.beta else { throw Failure.invalid }
            if self.login == nil {
                guard let saved = try NexusBetaVault.read() else { return nil }
                let candidate = NexusLabLogin(account:saved.account,token:saved.token)
                candidate.known = saved.workspaces
                self.login = candidate
            }
            guard let login = self.login else { throw Failure.inactive }
            try await login.verify()
            return try login.identity()
        }
    }

    @objc public func refresh(_ call: CAPPluginCall) {
        run(call) {
            let login = try self.owner(call)
            try await login.verify()
            return try login.identity()
        }
    }

    @objc public func devices(_ call: CAPPluginCall) {
        run(call) { try await self.owner(call).manage(call,connection:false,method:"GET") }
    }
    @objc public func connections(_ call: CAPPluginCall) {
        run(call) { try await self.owner(call).manage(call,connection:true,method:"GET") }
    }
    @objc public func createConnection(_ call: CAPPluginCall) {
        run(call) { try await self.owner(call).manage(call,connection:true,method:"POST") }
    }
    @objc public func revokeDevice(_ call: CAPPluginCall) {
        run(call) { try await self.owner(call).manage(call,connection:false,method:"DELETE") }
    }
    @objc public func revokeConnection(_ call: CAPPluginCall) {
        run(call) { try await self.owner(call).manage(call,connection:true,method:"DELETE") }
    }

    @objc public func authenticate(_ call: CAPPluginCall) {
        if NexusCloudWire.beta { refresh(call); return }
        Task { @MainActor in
            guard self.trustedView else { call.reject("Cloud disabled","disabled"); return }
            guard let account = call.getString("account"),
                  account.range(of: #"\A[A-Za-z0-9._:-]{1,128}\z"#, options: .regularExpression) != nil
                else { call.reject("Invalid account","invalid"); return }
            if let login = self.login {
                guard login.current, login.account == account else {
                    call.reject("Cloud authorization required","unauthorized")
                    return
                }
                call.resolve(["account": account, "expiresAt": login.expiresAt])
                return
            }
            guard let vc = self.bridge?.viewController, vc.presentedViewController == nil, !self.busy else {
                call.reject("Authentication unavailable","unavailable")
                return
            }
            let epoch = self.generation
            let dialog = UIAlertController(title: "Nexus Cloud · Lokaler Test",
                message: "Nur den kurzlebigen synthetischen Testzugang für 127.0.0.1 eingeben.", preferredStyle: .alert)
            dialog.addTextField { field in
                field.isSecureTextEntry = true
                field.autocorrectionType = .no
                field.autocapitalizationType = .none
                field.textContentType = .oneTimeCode
            }
            dialog.addAction(UIAlertAction(title: "Abbrechen", style: .cancel) { _ in
                call.reject("Authentication cancelled","cancelled")
            })
            dialog.addAction(UIAlertAction(title: "Prüfen", style: .default) { [weak dialog] _ in
                let token = dialog?.textFields?.first?.text ?? ""
                dialog?.textFields?.first?.text = nil
                self.run(call) {
                    guard self.generation == epoch, self.login == nil else { throw Failure.inactive }
                    let candidate = NexusLabLogin(account: account, token: token)
                    try await candidate.verify()
                    guard self.generation == epoch, self.login == nil else { throw Failure.inactive }
                    self.login = candidate
                    return ["account": account, "expiresAt": candidate.expiresAt]
                }
            })
            vc.present(dialog, animated: true)
        }
    }

    @objc public func workspaces(_ call: CAPPluginCall) {
        run(call) {
            let items = try await self.owner(call).list()
            return ["items": try items.map { try $0.value() }]
        }
    }

    @objc public func createWorkspace(_ call: CAPPluginCall) {
        run(call) {
            let requested = call.getString("id")
            guard call.options["id"] == nil || requested != nil else { throw Failure.invalid }
            return try await self.owner(call).create(call.getString("name") ?? "", requested: requested)
        }
    }

    @objc public func open(_ call: CAPPluginCall) {
        run(call) {
            let login = try self.owner(call)
            guard let id = call.getString("workspace"), UUID(uuidString: id)?.uuidString.lowercased() == id
                else { throw Failure.invalid }
            let rows = try await login.list()
            guard rows.contains(where: { $0.id == id }), login.current else { throw Failure.inactive }
            let scope = NexusLabScope(owner: login, workspace: id)
            let connection = try NexusCloudConnection(account: login.account, workspace: id, end: login.end, login: scope, cache: login.cache)
            login.scope = scope
            login.opened[id] = connection
            do {
                if login.known.insert(id).inserted { try login.persist() }
                let device = try await connection.currentDevice()
                _ = try scope.connection()
                return ["session": scope.id, "device": (device as Any?) ?? NSNull()]
            } catch {
                if login.scope === scope { login.scope = nil }
                throw error
            }
        }
    }

    @objc public func pair(_ call: CAPPluginCall) {
        run(call) {
            let scope = try self.scopeFor(call)
            let device = try await scope.connection().pair(consent: call.getBool("consent") == true)
            _ = try scope.connection()
            return ["device": device]
        }
    }

    private func journal(_ call: CAPPluginCall, write: Bool) {
        run(call, journal: true) {
            let scope = try self.scopeFor(call)
            let connection = try scope.connection()
            guard let device = call.getString("device") else { throw Failure.invalid }
            let data: Data
            if write {
                guard let change = call.getObject("mutation") else { throw Failure.invalid }
                let bytes = try JSONSerialization.data(withJSONObject: change, options: [.withoutEscapingSlashes])
                let largeNote = change["kind"] as? String == "note" && change["op"] as? String == "put"
                let board = change["kind"] as? String == "canvas" && change["op"] as? String == "put"
                guard bytes.count <= (largeNote ? 2_101_248 : board ? 1_052_672 : 65_536) else { throw Failure.invalid }
                data = try await connection.push(device: device, mutation: bytes)
            } else {
                data = try await connection.pull(device: device, cursor: call.getString("cursor") ?? "", limit: call.getInt("limit") ?? 0)
            }
            _ = try scope.connection()
            guard let value = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  value["ok"] as? Bool == true, let item = value["item"] as? [String: Any]
                else { throw Failure.invalid }
            return ["status": 200, "body": ["ok": true, "item": item] as [String: Any]]
        }
    }

    @objc public func pull(_ call: CAPPluginCall) { journal(call, write: false) }
    @objc public func push(_ call: CAPPluginCall) { journal(call, write: true) }

    @objc public func disconnect(_ call: CAPPluginCall) {
        run(call) {
            guard let device = call.getString("device") else { throw Failure.invalid }
            try await self.scopeFor(call).connection().disconnect(id: device)
            return [:]
        }
    }

    @objc public func close(_ call: CAPPluginCall) {
        Task { @MainActor in
            if let scope = self.login?.scope, scope.id == call.getString("session") {
                self.generation = UUID()
                self.login?.scope = nil
            }
            call.resolve()
        }
    }

    @objc public func signOut(_ call: CAPPluginCall) {
        Task { @MainActor in
            if let login = self.login, login.account != call.getString("account") {
                call.reject("Account mismatch","invalid")
                return
            }
            self.generation = UUID()
            var prior = self.login
            self.login = nil
            do {
                if NexusCloudWire.beta, prior == nil, let saved = try NexusBetaVault.read() {
                    guard saved.account == call.getString("account") else { throw Failure.inactive }
                    prior = NexusLabLogin(account:saved.account,token:saved.token)
                    prior?.known = saved.workspaces
                }
                try await prior?.finish()
                call.resolve()
            }
            catch let error as NexusVaultFailure { call.reject(error.rawValue, error.rawValue) }
            catch { call.reject("Remote logout unconfirmed","unavailable") }
        }
    }
}
