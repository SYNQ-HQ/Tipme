import Foundation

/// What TipMe's widgets have to go on (ADR-0023). The app reads it from the server and leaves it where both can
/// reach it; a widget asks the server nothing and never has the person's sign-in. plugins/widgets.js gives the
/// widgets their own copy of this file.
struct Kept: Codable, Equatable, Sendable {
  struct Note: Codable, Equatable, Sendable {
    let tip: String
    let words: String
    let from: String
  }

  /// The day's figure as it is said: a figure from before today never stands as today's.
  struct Today: Equatable, Sendable {
    let title: String
    let amount: String
    let line: String
  }

  let read: Date
  let tips: Int
  /// Kobo. None while the person hides amounts, so there is no figure here for anything to show.
  let netMinor: Int64?
  let note: Note?

  /// After this long the widget says when its figure was true.
  private static let fresh: TimeInterval = 3 * 3600

  func today(at now: Date) -> Today {
    let days = Lagos.days(from: read, to: now)
    let title =
      switch days {
      case ...0: "Today"
      case 1: "Yesterday"
      default: Lagos.day(read)
      }
    let old = days > 0 || now.timeIntervalSince(read) >= Self.fresh
    let count =
      switch tips {
      case 0: old ? "No tips" : "No tips yet"
      case 1: "1 tip"
      default: "\(tips) tips"
      }
    return Today(
      title: title,
      amount: netMinor.map(Naira.said) ?? Naira.hidden,
      line: old ? "\(count) by \(Lagos.time(read))" : count
    )
  }

  /// When the words above change with nothing new read.
  func changes(after now: Date) -> [Date] {
    let midnights = Lagos.midnights(after: read, count: 2)
    let old = read.addingTimeInterval(Self.fresh)
    let first = midnights.first.map { old < $0 ? [old] : [] } ?? []
    return (first + midnights).filter { $0 > now }
  }

  func withoutAmounts() -> Kept {
    Kept(
      read: read, tips: tips, netMinor: nil,
      note: note.map { Note(tip: $0.tip, words: Naira.hide(in: $0.words), from: $0.from) }
    )
  }
}

/// The server's answers to `/v1/me/tip-totals` and `/v1/me/tips?status=paid&note=with&limit=1`.
extension Kept {
  private struct Answer<Told: Decodable>: Decodable { let data: Told }
  private struct Totals: Decodable {
    struct Day: Decodable {
      let count: Int
      let keptMinor: String
    }
    let today: Day
  }
  private struct Tips: Decodable {
    struct Tip: Decodable {
      let tipId: String
      let supporterLabel: String?
      let note: String?
    }
    let items: [Tip]
  }

  /// Nothing when either answer isn't what was asked for: what was kept before stands.
  init?(totals: Data, notes: Data, read: Date, hidden: Bool) {
    let decoder = JSONDecoder()
    guard
      let day = try? decoder.decode(Answer<Totals>.self, from: totals).data.today,
      let net = Int64(day.keptMinor),
      let newest = try? decoder.decode(Answer<Tips>.self, from: notes).data.items
    else { return nil }
    let note = newest.first.flatMap { tip in
      tip.note.map { Note(tip: tip.tipId, words: $0, from: tip.supporterLabel ?? "Anonymous") }
    }
    let all = Kept(read: read, tips: day.count, netMinor: net, note: note)
    self = hidden ? all.withoutAmounts() : all
  }
}

/// Amounts as the rest of TipMe writes them (apps/web/src/lib/demo-amount.ts, src/ui/money.tsx).
enum Naira {
  static let hidden = "₦••••"

  static func said(_ minor: Int64) -> String {
    let (naira, kobo) = minor.quotientAndRemainder(dividingBy: 100)
    let whole = naira.formatted(.number.locale(Locale(identifier: "en")))
    return kobo == 0 ? "₦\(whole)" : "₦\(whole)." + (kobo < 10 ? "0\(kobo)" : "\(kobo)")
  }

  static func hide(in words: String) -> String {
    words.replacingOccurrences(
      of: #"[−-]?(?:₦|NGN\s?)\d[\d,]*(?:\.\d+)?"#, with: hidden, options: .regularExpression
    )
  }
}

/// Days begin and end in Lagos, wherever the phone is, as they do on the server.
enum Lagos {
  private static let zone = TimeZone(identifier: "Africa/Lagos") ?? .gmt
  private static var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    return calendar
  }

  static func days(from first: Date, to last: Date) -> Int {
    let calendar = calendar
    return calendar.dateComponents(
      [.day], from: calendar.startOfDay(for: first), to: calendar.startOfDay(for: last)
    ).day ?? 0
  }

  static func midnights(after date: Date, count: Int) -> [Date] {
    let calendar = calendar
    let start = calendar.startOfDay(for: date)
    return (1...count).compactMap { calendar.date(byAdding: .day, value: $0, to: start) }
  }

  static func day(_ date: Date) -> String { written("EEE d MMM", date) }
  static func time(_ date: Date) -> String { written("HH:mm", date) }

  private static func written(_ format: String, _ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_GB")
    formatter.timeZone = zone
    formatter.dateFormat = format
    return formatter.string(from: date)
  }
}

/// The place the app and its widgets share on this phone.
struct Shelf: Sendable {
  static let group = "group.xyz.usetipme.app"

  let folder: URL
  private var file: URL { folder.appendingPathComponent("kept.json") }
  private var picture: URL { folder.appendingPathComponent("code.png") }

  init(folder: URL) { self.folder = folder }

  /// None in an app built without the group.
  init?() {
    guard let shared = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.group)
    else { return nil }
    folder = shared.appendingPathComponent("Widgets", isDirectory: true)
  }

  func kept() -> Kept? {
    (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Kept.self, from: $0) }
  }

  func code() -> Data? { try? Data(contentsOf: picture) }

  func put(_ kept: Kept?) throws { try write(JSONEncoder().encode(kept), to: file) }

  func put(code: Data) throws { try write(code, to: picture) }

  /// Signed out: nothing of theirs stays.
  func clear() {
    for url in [file, picture] { try? FileManager.default.removeItem(at: url) }
  }

  private func write(_ data: Data, to url: URL) throws {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    var folder = folder
    try folder.setResourceValues(values)
    try data.write(to: url, options: .atomic)
  }
}
