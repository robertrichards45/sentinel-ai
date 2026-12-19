import AppIntents
import UIKit

/// "Hey Siri, talk to Alice": works even when Alice is closed. Siri opens Alice, then Alice opens her own
/// alice://talk link, which the app already handles by listening right away (src/triggers.ts, App.tsx).
@available(iOS 16.0, *)
struct TalkToAliceIntent: AppIntent {
  static var title: LocalizedStringResource = "Talk to Alice"
  static var description = IntentDescription("Opens Alice ready to listen.")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    if let url = URL(string: "alice://talk") { await UIApplication.shared.open(url) }
    return .result()
  }
}

@available(iOS 16.0, *)
struct AliceShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: TalkToAliceIntent(),
      phrases: [
        "Talk to \(.applicationName)",
        "Ask \(.applicationName)",
        "Open \(.applicationName) and listen",
        "\(.applicationName) listen",
      ],
      shortTitle: "Talk to Alice",
      systemImageName: "waveform"
    )
  }
}
