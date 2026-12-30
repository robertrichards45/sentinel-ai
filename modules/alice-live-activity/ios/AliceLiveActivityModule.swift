import ExpoModulesCore
import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

#if canImport(ActivityKit)
@available(iOS 16.2, *)
public struct AliceActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var title: String
    public var detail: String
    public var progress: Double
    public var status: String

    public init(title: String, detail: String, progress: Double, status: String) {
      self.title = title
      self.detail = detail
      self.progress = progress
      self.status = status
    }
  }

  public var activityId: String
  public var kind: String

  public init(activityId: String, kind: String) {
    self.activityId = activityId
    self.kind = kind
  }
}
#endif

public class AliceLiveActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AliceLiveActivity")

    AsyncFunction("isSupported") { () -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      #endif
      return false
    }

    AsyncFunction("start") { (id: String, kind: String, title: String, detail: String, progress: Double, status: String) -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        let clamped = max(0.0, min(1.0, progress))
        let state = AliceActivityAttributes.ContentState(title: title, detail: detail, progress: clamped, status: status)
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(3600))
        // Update in-place if an activity with this ID is already running.
        if let existing = Activity<AliceActivityAttributes>.activities.first(where: { $0.attributes.activityId == id }) {
          await existing.update(content)
          return true
        }
        let attrs = AliceActivityAttributes(activityId: id, kind: kind)
        do {
          _ = try Activity<AliceActivityAttributes>.request(attributes: attrs, content: content, pushType: nil)
          return true
        } catch {
          return false
        }
      }
      #endif
      return false
    }

    AsyncFunction("update") { (id: String, title: String, detail: String, progress: Double, status: String) -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        guard let existing = Activity<AliceActivityAttributes>.activities.first(where: { $0.attributes.activityId == id }) else { return false }
        let clamped = max(0.0, min(1.0, progress))
        let state = AliceActivityAttributes.ContentState(title: title, detail: detail, progress: clamped, status: status)
        await existing.update(ActivityContent(state: state, staleDate: Date().addingTimeInterval(3600)))
        return true
      }
      #endif
      return false
    }

    AsyncFunction("end") { (id: String, detail: String, status: String) -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        guard let existing = Activity<AliceActivityAttributes>.activities.first(where: { $0.attributes.activityId == id }) else { return false }
        let prev = existing.content.state
        let finalState = AliceActivityAttributes.ContentState(title: prev.title, detail: detail, progress: status == "done" ? 1.0 : prev.progress, status: status)
        await existing.end(ActivityContent(state: finalState, staleDate: nil), dismissalPolicy: .after(.now + 12))
        return true
      }
      #endif
      return false
    }

    AsyncFunction("endAll") { () -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        for act in Activity<AliceActivityAttributes>.activities {
          await act.end(nil, dismissalPolicy: .immediate)
        }
        return true
      }
      #endif
      return false
    }
  }
}
