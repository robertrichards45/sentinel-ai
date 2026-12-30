import WidgetKit
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit
#endif

// Today's shift, written by the Alice app into the shared App Group (key "shift", JSON).
struct ShiftData: Codable {
  var date: String = ""
  var dayLabel: String = ""
  var onDuty: [String] = []
  var onLeave: [String] = []
  var nextEvent: String = ""
  var updated: Double = 0
}

private let groupId = "group.com.robert.sentinelai"

func loadShift() -> ShiftData {
  guard let defaults = UserDefaults(suiteName: groupId),
        let raw = defaults.string(forKey: "shift"),
        let data = raw.data(using: .utf8),
        let decoded = try? JSONDecoder().decode(ShiftData.self, from: data) else { return ShiftData() }
  return decoded
}

struct ShiftEntry: TimelineEntry { let date: Date; let shift: ShiftData }

struct ShiftProvider: TimelineProvider {
  func placeholder(in context: Context) -> ShiftEntry {
    ShiftEntry(date: Date(), shift: ShiftData(date: "", dayLabel: "Today", onDuty: ["Sgt Lee", "A. Cruz", "T. Hall"], onLeave: ["J. Park"], nextEvent: "0600 Briefing", updated: 0))
  }
  func getSnapshot(in context: Context, completion: @escaping (ShiftEntry) -> Void) { completion(ShiftEntry(date: Date(), shift: loadShift())) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<ShiftEntry>) -> Void) {
    let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date().addingTimeInterval(1800)
    completion(Timeline(entries: [ShiftEntry(date: Date(), shift: loadShift())], policy: .after(next)))
  }
}

struct ShiftWidgetView: View {
  @Environment(\.widgetFamily) var family
  let entry: ShiftEntry
  var body: some View {
    let s = entry.shift
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        Text("On duty \(s.onDuty.count)").font(.headline)
        Text(s.onDuty.prefix(3).joined(separator: ", ")).font(.caption).lineLimit(1)
        if !s.nextEvent.isEmpty { Text(s.nextEvent).font(.caption2).lineLimit(1) }
      }
    case .accessoryInline:
      Text("On duty \(s.onDuty.count)\(s.onLeave.isEmpty ? "" : " · leave \(s.onLeave.count)")")
    case .systemSmall:
      VStack(alignment: .leading, spacing: 4) {
        Text((s.dayLabel.isEmpty ? "TODAY" : s.dayLabel).uppercased()).font(.caption2.weight(.semibold)).foregroundColor(Color("aliceCyan"))
        Text("\(s.onDuty.count)").font(.system(size: 34, weight: .bold, design: .rounded)).foregroundColor(.white)
        Text("on duty").font(.caption).foregroundColor(Color("aliceSub"))
        if !s.onLeave.isEmpty { Text("\(s.onLeave.count) on leave").font(.caption2).foregroundColor(Color("aliceAmber")) }
        Spacer(minLength: 0)
        if !s.nextEvent.isEmpty { Text(s.nextEvent).font(.caption2).foregroundColor(Color("aliceMint")).lineLimit(1) }
      }.frame(maxWidth: .infinity, alignment: .leading)
    default:
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text("SHIFT · \((s.dayLabel.isEmpty ? "Today" : s.dayLabel).uppercased())").font(.caption.weight(.semibold)).foregroundColor(Color("aliceCyan"))
          Spacer()
          Text("\(s.onDuty.count) on duty").font(.caption.weight(.semibold)).foregroundColor(Color("aliceMint"))
        }
        if s.onDuty.isEmpty && s.onLeave.isEmpty {
          Text("No roster saved. Open Alice and say “show my shift roster”.").font(.caption).foregroundColor(Color("aliceSub"))
        }
        ForEach(Array(s.onDuty.prefix(family == .systemLarge ? 10 : 4).enumerated()), id: \.offset) { _, name in
          Text(name).font(.subheadline).foregroundColor(.white).lineLimit(1)
        }
        if !s.onLeave.isEmpty { Text("Leave: " + s.onLeave.joined(separator: ", ")).font(.caption).foregroundColor(Color("aliceAmber")).lineLimit(1) }
        Spacer(minLength: 0)
        if !s.nextEvent.isEmpty { Text("Next: " + s.nextEvent).font(.caption).foregroundColor(Color("aliceSub")).lineLimit(1) }
      }
    }
  }
}

struct AliceShiftWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AliceShiftWidget", provider: ShiftProvider()) { entry in
      if #available(iOS 17.0, *) {
        ShiftWidgetView(entry: entry).containerBackground(Color("$widgetBackground"), for: .widget).widgetURL(URL(string: "alice://roster"))
      } else {
        ShiftWidgetView(entry: entry).padding().background(Color("$widgetBackground")).widgetURL(URL(string: "alice://roster"))
      }
    }
    .configurationDisplayName("Today's shift")
    .description("Who's on duty, who's on leave, and what's next.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
  }
}

// MARK: - Live Activities & Dynamic Island (PC Background Tasks, Meeting Recording, Leave-By ETA)
#if canImport(ActivityKit)
@available(iOS 16.2, *)
struct AliceActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var title: String
    var detail: String
    var progress: Double
    var status: String
  }
  var activityId: String
  var kind: String
}

@available(iOS 16.2, *)
struct AliceLiveActivityWidget: Widget {
  private func badgeText(_ kind: String) -> String {
    switch kind {
    case "meeting": return "REC"
    case "leave_by": return "ETA"
    default: return "PC"
    }
  }

  private func statusColor(_ status: String) -> Color {
    switch status {
    case "done": return Color("aliceMint")
    case "failed", "stopped": return Color.red
    case "paused": return Color("aliceAmber")
    default: return Color("aliceCyan")
    }
  }

  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AliceActivityAttributes.self) { context in
      // Lock Screen / Notification Center Live Banner
      VStack(alignment: .leading, spacing: 8) {
        HStack {
          HStack(spacing: 6) {
            Circle().fill(statusColor(context.state.status)).frame(width: 8, height: 8)
            Text("ALICE · \(badgeText(context.attributes.kind))")
              .font(.caption2.weight(.bold))
              .foregroundColor(Color("aliceCyan"))
          }
          Spacer()
          Text(context.state.status.uppercased())
            .font(.caption2.weight(.semibold))
            .foregroundColor(statusColor(context.state.status))
        }
        Text(context.state.title)
          .font(.subheadline.weight(.semibold))
          .foregroundColor(.white)
          .lineLimit(1)
        ProgressView(value: max(0.0, min(1.0, context.state.progress)))
          .tint(Color("$accent"))
        HStack {
          Text(context.state.detail)
            .font(.caption)
            .foregroundColor(Color("aliceSub"))
            .lineLimit(1)
          Spacer()
          if context.attributes.kind == "pc_task" && context.state.status == "running" {
            Link(destination: URL(string: "alice://stop-pc")!) {
              Text("Stop")
                .font(.caption2.weight(.bold))
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(Color.red.opacity(0.24))
                .foregroundColor(.red)
                .clipShape(Capsule())
            }
          }
        }
      }
      .padding(14)
      .activityBackgroundTint(Color("$widgetBackground"))
      .activitySystemActionForegroundColor(.white)
      .widgetURL(URL(string: "alice://assist"))
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 6) {
            Circle().fill(statusColor(context.state.status)).frame(width: 8, height: 8)
            Text("ALICE").font(.caption.weight(.bold)).foregroundColor(Color("aliceCyan"))
          }
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text("\(Int(round(max(0, min(1, context.state.progress)) * 100)))%")
            .font(.caption.weight(.semibold).monospacedDigit())
            .foregroundColor(Color("aliceMint"))
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            Text(context.state.title).font(.subheadline.weight(.semibold)).foregroundColor(.white).lineLimit(1)
            ProgressView(value: max(0.0, min(1.0, context.state.progress))).tint(Color("$accent"))
            Text(context.state.detail).font(.caption2).foregroundColor(Color("aliceSub")).lineLimit(1)
          }
        }
      } compactLeading: {
        Circle().fill(statusColor(context.state.status)).frame(width: 8, height: 8)
      } compactTrailing: {
        Text(badgeText(context.attributes.kind))
          .font(.caption2.weight(.bold))
          .foregroundColor(Color("aliceCyan"))
      } minimal: {
        Circle().fill(statusColor(context.state.status)).frame(width: 8, height: 8)
      }
      .widgetURL(URL(string: "alice://assist"))
      .keylineTint(Color("$accent"))
    }
  }
}
#endif

@main
struct AliceWidgetBundle: WidgetBundle {
  var body: some Widget {
    AliceShiftWidget()
    #if canImport(ActivityKit)
    if #available(iOS 16.2, *) {
      AliceLiveActivityWidget()
    }
    #endif
  }
}
