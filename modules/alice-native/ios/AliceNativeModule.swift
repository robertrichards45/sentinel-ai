import ExpoModulesCore
import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Must match targets/widget/MeetingActivity.swift exactly (ActivityKit pairs them by type name).
#if canImport(ActivityKit)
@available(iOS 16.1, *)
public struct AliceMeetingAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var paused: Bool
    public var pausedSeconds: Double
    public var status: String
  }
  public var started: Date
}
#endif

public class AliceNativeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AliceNative")

    /// The action chosen from the Action button, Siri, Spotlight, a widget or Control Center ("talk",
    /// "scan", "note", "meeting"), written by the app's App Intents. Read once, then cleared.
    Function("consumePendingIntent") { () -> String? in
      let d = UserDefaults.standard
      guard let v = d.string(forKey: "alice.pendingIntent") else { return nil }
      let at = d.double(forKey: "alice.pendingIntentAt")
      d.removeObject(forKey: "alice.pendingIntent")
      d.removeObject(forKey: "alice.pendingIntentAt")
      // Ignore a stale request (e.g. from before a crash) older than 2 minutes.
      return Date().timeIntervalSince1970 - at < 120 ? v : nil
    }

    /// Lock Screen / Dynamic Island timer while a meeting records. Only "Recording" and the elapsed time
    /// are shown there; titles and transcripts stay inside Alice.
    AsyncFunction("startMeetingActivity") { (startedMs: Double) -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        for a in Activity<AliceMeetingAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
        let attrs = AliceMeetingAttributes(started: Date(timeIntervalSince1970: startedMs / 1000))
        let state = AliceMeetingAttributes.ContentState(paused: false, pausedSeconds: 0, status: "Recording")
        do { _ = try Activity.request(attributes: attrs, content: .init(state: state, staleDate: nil)); return true } catch { return false }
      }
      #endif
      return false
    }

    AsyncFunction("updateMeetingActivity") { (paused: Bool, pausedSeconds: Double, status: String) -> Void in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        let s = AliceMeetingAttributes.ContentState(paused: paused, pausedSeconds: pausedSeconds, status: status)
        for a in Activity<AliceMeetingAttributes>.activities { await a.update(.init(state: s, staleDate: nil)) }
      }
      #endif
    }

    AsyncFunction("endMeetingActivity") { () -> Void in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        for a in Activity<AliceMeetingAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
      }
      #endif
    }
  }
}
