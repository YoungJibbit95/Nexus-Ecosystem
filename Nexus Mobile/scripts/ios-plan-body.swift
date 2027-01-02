import Foundation

// No EOF is delivered. A successful test must observe the transport stop
// before the session is invalidated and before the request can time out.
private actor Stops {
    static let shared = Stops()
    private var paths = Set<String>()
    func record(_ path: String) { paths.insert(path) }
    func contains(_ path: String) -> Bool { paths.contains(path) }
}

private final class Fixture: URLProtocol, @unchecked Sendable {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url!
        let undersized = url.path == "/short"
        let headers = undersized ? ["Content-Length":"1"] : [:]
        let reply = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: headers)!
        client?.urlProtocol(self, didReceive: reply, cacheStoragePolicy: .notAllowed)
        // AsyncBytes can hold a short unfinished response in its own buffer.
        // Supply a finite block larger than that buffer, never a fake EOF.
        let bytes = Data(repeating: 65, count: 128 * 1024)
        let split = undersized ? 1 : 8192
        client?.urlProtocol(self, didLoad: bytes.prefix(split))
        client?.urlProtocol(self, didLoad: bytes.dropFirst(split))
    }

    override func stopLoading() {
        let path = request.url!.path
        Task { await Stops.shared.record(path) }
    }
}

private func checkTransport(_ path: String) async throws {
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [Fixture.self]
    config.timeoutIntervalForResource = 10
    let session = URLSession(configuration: config)
    defer { session.invalidateAndCancel() }
    let url = URL(string: "nexus-fixture://local" + path)!
    let (bytes, _) = try await session.bytes(for: URLRequest(url: url))
    print("Received headers for \(path)")
    let overflow = try await PersonalPlanBody.read(bytes, limit: 8192)
    precondition(overflow == nil)
    for _ in 0..<200 {
        if await Stops.shared.contains(path) { return }
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    fatalError("The reader left the transport open after overflow")
}

// Run against the same reader as the app, without a network or a signed-in account.
@main
struct PersonalPlanBodyTests {
    private enum TransportError: Error { case interrupted }

    private static func stream(_ data: [UInt8], interrupted: Bool = false) -> AsyncThrowingStream<UInt8, Error> {
        AsyncThrowingStream { continuation in
            for byte in data { continuation.yield(byte) }
            if interrupted { continuation.finish(throwing: TransportError.interrupted) }
            else { continuation.finish() }
        }
    }

    static func main() async throws {
        let empty = try await PersonalPlanBody.collect(stream([]), limit: 0)
        precondition(empty == Data())

        let sample = Array("Aü".utf8)
        let exact = try await PersonalPlanBody.collect(stream(sample), limit: 3)
        precondition(exact == Data(sample))

        // The extra byte must stop the read before the trailing transport error.
        let overflow = try await PersonalPlanBody.collect(stream(sample, interrupted: true), limit: 2)
        precondition(overflow == nil)

        do {
            _ = try await PersonalPlanBody.collect(stream(sample, interrupted: true), limit: 4)
            fatalError("A partial response must not be published")
        } catch TransportError.interrupted {}

        let cancelled = Task {
            withUnsafeCurrentTask { $0?.cancel() }
            return try await PersonalPlanBody.collect(stream(sample), limit: 4)
        }
        do {
            _ = try await cancelled.value
            fatalError("Cancellation must not publish the body")
        } catch is CancellationError {}
        try await checkTransport("/missing")
        try await checkTransport("/short")
        print("Personal plan response bounds, interruption and cancellation passed")
    }
}
