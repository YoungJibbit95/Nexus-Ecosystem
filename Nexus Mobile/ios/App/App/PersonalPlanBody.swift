import Foundation

enum PersonalPlanBody {
    static func read(_ bytes: URLSession.AsyncBytes, limit: Int) async throws -> Data? {
        defer { bytes.task.cancel() }
        return try await collect(bytes, limit: limit)
    }

    // Count decoded bytes even if Content-Length is absent or inaccurate.
    static func collect<Bytes: AsyncSequence>(_ bytes: Bytes, limit: Int) async throws -> Data?
        where Bytes.Element == UInt8 {
        var body = Data()
        for try await byte in bytes {
            try Task.checkCancellation()
            guard body.count < limit else { return nil }
            body.append(byte)
        }
        try Task.checkCancellation()
        return body
    }
}
