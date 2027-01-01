// CI only, on a fresh simulator without accounts. Never log the recognized text.
import Foundation
import Vision

guard CommandLine.arguments.count == 2 else { exit(2) }
let image = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["de-DE", "en-US"]
try VNImageRequestHandler(url: image, options: [:]).perform([request])
let screen = (request.results ?? []).compactMap {
    $0.topCandidates(1).first?.string.lowercased()
}.joined(separator: " ")

// A launch image, the WebView background and a loading indicator are not ready.
let signIn = screen.contains("anmelden") && screen.contains("passwort")
let local = screen.contains("lokal fortfahren")
exit(signIn && local ? 0 : 1)
