import AppIntents
import Foundation

/// Alice's one-tap actions for the Action button, Siri, Spotlight, Shortcuts, widgets and Control Center.
/// Each opens Alice and leaves a note saying what to do; the app picks it up the moment it's on screen
/// (modules/alice-native consumePendingIntent).
private func handOff(_ action: String) {
  let d = UserDefaults.standard
  d.set(action, forKey: "alice.pendingIntent")
  d.set(Date().timeIntervalSince1970, forKey: "alice.pendingIntentAt")
}

@available(iOS 16.0, *)
struct TalkToAliceIntent: AppIntent {
  static var title: LocalizedStringResource = "Talk to Alice"
  static var description = IntentDescription("Opens Alice ready to listen.")
  static var openAppWhenRun: Bool = true
  @MainActor func perform() async throws -> some IntentResult { handOff("talk"); return .result() }
}

@available(iOS 16.0, *)
struct ScanToCalendarIntent: AppIntent {
  static var title: LocalizedStringResource = "Scan to Calendar"
  static var description = IntentDescription("Take a picture of a schedule, flyer or appointment card and turn it into calendar events.")
  static var openAppWhenRun: Bool = true
  @MainActor func perform() async throws -> some IntentResult { handOff("scan"); return .result() }
}

@available(iOS 16.0, *)
struct QuickNoteIntent: AppIntent {
  static var title: LocalizedStringResource = "Quick Note"
  static var description = IntentDescription("Say a thought and Alice saves it.")
  static var openAppWhenRun: Bool = true
  @MainActor func perform() async throws -> some IntentResult { handOff("note"); return .result() }
}

@available(iOS 16.0, *)
struct RecordMeetingIntent: AppIntent {
  static var title: LocalizedStringResource = "Take Notes"
  static var description = IntentDescription("Start (or stop) recording. Alice saves the audio on your iPhone, then writes the transcript and meeting notes.")
  static var openAppWhenRun: Bool = true
  @MainActor func perform() async throws -> some IntentResult { handOff("meeting"); return .result() }
}

@available(iOS 16.0, *)
struct AliceShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: TalkToAliceIntent(), phrases: ["Talk to \(.applicationName)", "Ask \(.applicationName)", "Hey \(.applicationName)"], shortTitle: "Talk to Alice", systemImageName: "waveform")
    AppShortcut(intent: ScanToCalendarIntent(), phrases: ["Scan to calendar with \(.applicationName)", "\(.applicationName) scan my schedule"], shortTitle: "Scan to Calendar", systemImageName: "calendar.badge.plus")
    AppShortcut(intent: QuickNoteIntent(), phrases: ["Quick note in \(.applicationName)", "\(.applicationName) take a note"], shortTitle: "Quick Note", systemImageName: "square.and.pencil")
    AppShortcut(intent: RecordMeetingIntent(), phrases: ["\(.applicationName) take notes", "Take notes with \(.applicationName)", "Record a meeting with \(.applicationName)"], shortTitle: "Take Notes", systemImageName: "record.circle")
  }
}
