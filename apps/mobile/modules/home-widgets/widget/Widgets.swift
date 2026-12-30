import SwiftUI
import WidgetKit

/// TipMe on the Home Screen (the board, batch 20; ADR-0023). Each shows what the app last left on the shelf and asks
/// nobody anything. The words and the day they belong to are Kept's, which the app has too.
@main
struct TipMeWidgets: WidgetBundle {
  var body: some Widget {
    TodayWidget()
    CodeWidget()
    NoteWidget()
  }
}

struct Moment: TimelineEntry {
  let date: Date
  let kept: Kept?
  let code: UIImage?

  static func now(_ date: Date = .now) -> Moment {
    let shelf = Shelf()
    return Moment(
      date: date, kept: shelf?.kept(), code: shelf?.code().flatMap(UIImage.init(data:)))
  }

  /// In the gallery, before the app has read anything.
  static let sample = Moment(
    date: .now,
    kept: Kept(
      read: .now, tips: 3, netMinor: 1_455_000,
      note: .init(tip: "", words: "You made my whole week. Thank you!", from: "Halima")),
    code: nil)
}

struct Moments: TimelineProvider {
  func placeholder(in context: Context) -> Moment { .sample }

  func getSnapshot(in context: Context, completion: @escaping (Moment) -> Void) {
    let now = Moment.now()
    completion(context.isPreview && now.kept == nil ? .sample : now)
  }

  /// The app says when there is something new; until then only the hour and midnight change the words.
  func getTimeline(in context: Context, completion: @escaping (Timeline<Moment>) -> Void) {
    let now = Moment.now()
    let later = (now.kept?.changes(after: now.date) ?? []).map {
      Moment(date: $0, kept: now.kept, code: now.code)
    }
    completion(Timeline(entries: [now] + later, policy: .never))
  }
}

private enum Paint {
  static let purple = LinearGradient(
    colors: [
      Color(red: 0.510, green: 0.235, blue: 0.984), Color(red: 0.416, green: 0.122, blue: 0.910),
    ],
    startPoint: .top, endPoint: .bottom)
  static let ink = Color(red: 0.043, green: 0.043, blue: 0.043)
  static let quiet = Color(red: 0.290, green: 0.267, blue: 0.337)
  static func lilac(_ look: ColorScheme) -> Color {
    look == .dark
      ? Color(red: 0.851, green: 0.784, blue: 1) : Color(red: 0.906, green: 0.859, blue: 1)
  }
}

private enum Way {
  static let home = URL(string: "tipme://dashboard")
  static let code = URL(string: "tipme://dashboard/qr")
  static func tip(_ id: String) -> URL? { URL(string: "tipme://dashboard/tips/\(id)") }
}

/// Nothing to show: signed out, or not opened since the widget came.
private struct Closed: View {
  var body: some View {
    Text("Open TipMe to start")
      .font(.headline)
      .minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

// MARK: - Today

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "today", provider: Moments()) { moment in
      TodayView(today: moment.kept?.today(at: moment.date))
        .foregroundStyle(.white)
        .widgetURL(Way.home)
        .containerBackground(Paint.purple, for: .widget)
    }
    .configurationDisplayName("Today")
    .description("What today’s tips have brought you.")
    .supportedFamilies([.systemSmall])
    .away()
  }
}

struct TodayView: View {
  let today: Kept.Today?

  var body: some View {
    if let today {
      VStack(alignment: .leading, spacing: 0) {
        Text(today.title).font(.subheadline.weight(.semibold))
        Text(today.amount)
          .font(.title.weight(.bold))
          .monospacedDigit()
          .minimumScaleFactor(0.5)
          .privacySensitive()
        Text(today.line).font(.subheadline).minimumScaleFactor(0.8)
        Spacer(minLength: 0)
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)
      .overlay(alignment: .bottomTrailing) {
        Image("Heart").whole().scaledToFit().frame(width: 62).offset(x: 8, y: 10)
          .accessibilityHidden(true)
      }
      .accessibilityElement(children: .combine)
    } else {
      Closed()
    }
  }
}

// MARK: - The code

struct CodeWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "code", provider: Moments()) { moment in
      CodeView(code: moment.code)
        .foregroundStyle(Paint.ink)
        .widgetURL(Way.code)
        .containerBackground(.white, for: .widget)
    }
    .configurationDisplayName("My QR")
    .description("Your code, ready to scan.")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
    // Without white behind it a camera can't read it.
    .containerBackgroundRemovable(false)
    .away()
  }
}

struct CodeView: View {
  let code: UIImage?

  var body: some View {
    if let code {
      Image(uiImage: code).whole().scaledToFit().padding(10)
        .accessibilityLabel("Your QR code")
    } else {
      Image(systemName: "qrcode").resizable().scaledToFit().padding(24)
        .accessibilityLabel("Open TipMe to see your QR code")
    }
  }
}

// MARK: - The newest note

struct NoteWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "note", provider: Moments()) { moment in
      NoteView(kept: moment.kept)
        .foregroundStyle(Paint.ink)
        .widgetURL(moment.kept?.note.flatMap { Way.tip($0.tip) } ?? Way.home)
    }
    .configurationDisplayName("Newest note")
    .description("The last thing someone wrote to you.")
    .supportedFamilies([.systemMedium])
    .away()
  }
}

struct NoteView: View {
  let kept: Kept?
  @Environment(\.colorScheme) private var look

  var body: some View {
    Group {
      if let note = kept?.note {
        VStack(alignment: .leading, spacing: 8) {
          Text(note.words)
            .font(.custom("Manrope-SemiBold", size: 20, relativeTo: .title3))
            .tracking(-0.4)
            .minimumScaleFactor(0.8)
            .privacySensitive()
          Spacer(minLength: 0)
          Text(note.from).font(.footnote).foregroundStyle(Paint.quiet).lineLimit(1)
            .privacySensitive()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
      } else if kept != nil {
        Text("Notes from your supporters show here")
          .font(.headline)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      } else {
        Closed()
      }
    }
    .containerBackground(Paint.lilac(look), for: .widget)
  }
}

// MARK: -

extension WidgetConfiguration {
  /// For the Home Screen: not on a screen anyone passing can read.
  fileprivate func away() -> some WidgetConfiguration {
    disfavoredLocations([.lockScreen, .standBy], for: [.systemSmall, .systemMedium])
  }
}

extension Image {
  /// In its own colours when the Home Screen is tinted: the code must scan, and the heart is the heart.
  @ViewBuilder
  fileprivate func whole() -> some View {
    if #available(iOS 18, *) {
      resizable().widgetAccentedRenderingMode(.fullColor)
    } else {
      resizable()
    }
  }
}
