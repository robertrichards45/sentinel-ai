import WidgetKit
import SwiftUI
import AppIntents
import ActivityKit

// MARK: - Look

private let violet = Color(red: 0.55, green: 0.42, blue: 1.0)
private let ink = Color(red: 0.95, green: 0.96, blue: 1.0)
private let night = LinearGradient(colors: [Color(red: 0.06, green: 0.06, blue: 0.18), Color(red: 0.02, green: 0.02, blue: 0.06)], startPoint: .top, endPoint: .bottom)

private struct OrbView: View {
  var size: CGFloat
  var body: some View {
    Circle()
      .fill(RadialGradient(colors: [.white, Color(red: 0.86, green: 0.8, blue: 1), violet, Color(red: 0.23, green: 0.12, blue: 0.79), Color(red: 0.05, green: 0.02, blue: 0.22)],
                           center: UnitPoint(x: 0.35, y: 0.3), startRadius: 0, endRadius: size * 0.75))
      .frame(width: size, height: size)
      .shadow(color: violet.opacity(0.7), radius: size * 0.18)
  }
}

private let actions: [(String, String, String)] = [
  ("Talk", "waveform", "alice://talk"),
  ("Scan", "calendar.badge.plus", "alice://scan"),
  ("Note", "square.and.pencil", "alice://note"),
  ("Record", "record.circle", "alice://meeting"),
]

// MARK: - Home Screen widget (small: Talk; medium: all four)

struct SimpleEntry: TimelineEntry { let date: Date }
struct StaticProvider: TimelineProvider {
  func placeholder(in context: Context) -> SimpleEntry { SimpleEntry(date: .now) }
  func getSnapshot(in context: Context, completion: @escaping (SimpleEntry) -> Void) { completion(SimpleEntry(date: .now)) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<SimpleEntry>) -> Void) { completion(Timeline(entries: [SimpleEntry(date: .now)], policy: .never)) }
}

struct QuickView: View {
  @Environment(\.widgetFamily) var family
  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack { AccessoryWidgetBackground(); Image(systemName: "waveform").font(.title2) }
        .widgetURL(URL(string: "alice://talk"))
    case .accessoryRectangular:
      HStack(spacing: 8) {
        Image(systemName: "waveform").font(.title3)
        VStack(alignment: .leading) { Text("Alice").font(.headline); Text("Tap to talk").font(.caption) }
      }.widgetURL(URL(string: "alice://talk"))
    case .accessoryInline:
      Label("Talk to Alice", systemImage: "waveform").widgetURL(URL(string: "alice://talk"))
    case .systemSmall:
      VStack(spacing: 10) {
        OrbView(size: 58)
        Text("Talk to Alice").font(.system(size: 14, weight: .semibold)).foregroundColor(ink)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .widgetURL(URL(string: "alice://talk"))
    default:
      HStack(spacing: 14) {
        Link(destination: URL(string: "alice://talk")!) { OrbView(size: 64) }
        VStack(spacing: 8) {
          HStack(spacing: 8) { button(actions[1]); button(actions[2]) }
          HStack(spacing: 8) { button(actions[3]); button(actions[0]) }
        }
      }
      .padding(4)
    }
  }
  func button(_ a: (String, String, String)) -> some View {
    Link(destination: URL(string: a.2)!) {
      VStack(spacing: 4) {
        Image(systemName: a.1).font(.system(size: 17, weight: .semibold))
        Text(a.0).font(.system(size: 11, weight: .medium))
      }
      .foregroundColor(ink)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(RoundedRectangle(cornerRadius: 14).fill(Color.white.opacity(0.08)))
      .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.white.opacity(0.14), lineWidth: 1))
    }
  }
}

struct AliceQuickWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AliceQuick", provider: StaticProvider()) { _ in
      QuickView().containerBackground(for: .widget) { night }
    }
    .configurationDisplayName("Alice")
    .description("Talk to Alice, scan a schedule to your calendar, save a note or record a meeting.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

// MARK: - Control Center

struct AliceTalkControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.robert.alice.talk") {
      ControlWidgetButton(action: OpenURLIntent(URL(string: "alice://talk")!)) { Label("Talk to Alice", systemImage: "waveform") }
    }
    .displayName("Talk to Alice")
  }
}

struct AliceMeetingControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.robert.alice.meeting") {
      ControlWidgetButton(action: OpenURLIntent(URL(string: "alice://meeting")!)) { Label("Record Meeting", systemImage: "record.circle") }
    }
    .displayName("Record Meeting")
  }
}

// MARK: - Meeting Live Activity (Lock Screen + Dynamic Island)

/// Must match modules/alice-native/ios/AliceNativeModule.swift exactly.
public struct AliceMeetingAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var paused: Bool
    public var pausedSeconds: Double
    public var status: String
  }
  public var started: Date
}

private struct Elapsed: View {
  let ctx: ActivityViewContext<AliceMeetingAttributes>
  var body: some View {
    if ctx.state.paused {
      Text("Paused").monospacedDigit()
    } else {
      Text(timerInterval: ctx.attributes.started.addingTimeInterval(ctx.state.pausedSeconds)...Date.distantFuture, countsDown: false).monospacedDigit()
    }
  }
}

struct MeetingLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AliceMeetingAttributes.self) { ctx in
      HStack(spacing: 12) {
        Image(systemName: ctx.state.paused ? "pause.circle.fill" : "record.circle.fill")
          .font(.title2).foregroundColor(ctx.state.paused ? .orange : .red)
        VStack(alignment: .leading, spacing: 2) {
          Text(ctx.state.paused ? "Recording paused" : ctx.state.status).font(.headline).foregroundColor(ink)
          Elapsed(ctx: ctx).font(.subheadline).foregroundColor(ink.opacity(0.75))
        }
        Spacer()
        Link(destination: URL(string: "alice://meeting/stop")!) {
          Text("Stop").font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
            .padding(.horizontal, 16).padding(.vertical, 8)
            .background(Capsule().fill(Color.red.opacity(0.85)))
        }
      }
      .padding(16)
      .activityBackgroundTint(Color(red: 0.04, green: 0.04, blue: 0.12))
      .widgetURL(URL(string: "alice://meeting"))
    } dynamicIsland: { ctx in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) { Image(systemName: "record.circle.fill").foregroundColor(.red).font(.title2) }
        DynamicIslandExpandedRegion(.center) { Text(ctx.state.paused ? "Recording paused" : "Alice is recording").font(.headline) }
        DynamicIslandExpandedRegion(.trailing) { Elapsed(ctx: ctx).font(.headline) }
        DynamicIslandExpandedRegion(.bottom) {
          Link(destination: URL(string: "alice://meeting/stop")!) { Label("Stop recording", systemImage: "stop.fill").foregroundColor(.red) }
        }
      } compactLeading: {
        Image(systemName: "record.circle.fill").foregroundColor(ctx.state.paused ? .orange : .red)
      } compactTrailing: {
        Elapsed(ctx: ctx).frame(maxWidth: 52)
      } minimal: {
        Image(systemName: "record.circle.fill").foregroundColor(.red)
      }
      .widgetURL(URL(string: "alice://meeting"))
    }
  }
}

// MARK: - Bundle

@main
struct AliceWidgetBundle: WidgetBundle {
  var body: some Widget {
    AliceQuickWidget()
    MeetingLiveActivity()
    AliceTalkControl()
    AliceMeetingControl()
  }
}
