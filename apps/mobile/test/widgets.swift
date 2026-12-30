import Foundation

// What the widgets say, tried on the Mac by test/widgets.test.mjs. Each line that is wrong is printed.
@main
enum Tries {
  static func same<T: Equatable>(_ what: String, _ got: T, _ want: T) {
    if got != want { print("\(what): \(got), not \(want)") }
  }

  static func at(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso) ?? .distantPast }

  static func answers(_ tips: Int, _ net: String, note: String? = nil, from: String? = nil) -> (Data, Data) {
    let label = from.map { "\"\($0)\"" } ?? "null"
    let items = note.map { "{\"tipId\":\"t1\",\"supporterLabel\":\(label),\"note\":\"\($0)\",\"netMinor\":\"900\"}" } ?? ""
    return (
      Data("{\"data\":{\"currency\":\"NGN\",\"today\":{\"count\":\(tips),\"keptMinor\":\"\(net)\"}}}".utf8),
      Data("{\"data\":{\"items\":[\(items)],\"nextCursor\":null}}".utf8)
    )
  }

  static func kept(_ tips: Int, _ net: String, read: String, hidden: Bool = false, note: String? = nil, from: String? = nil) -> Kept? {
    let (totals, notes) = answers(tips, net, note: note, from: from)
    return Kept(totals: totals, notes: notes, read: at(read), hidden: hidden)
  }

  static func main() {
    // 14:05 in Lagos.
    let read = "2026-12-30T13:05:00Z"
    let day = kept(4, "1890000", read: read)
    same("today", day?.today(at: at(read)), .init(title: "Today", amount: "₦18,900", line: "4 tips"))
    same("one tip", kept(1, "95050", read: read)?.today(at: at(read)), .init(title: "Today", amount: "₦950.50", line: "1 tip"))
    same("none", kept(0, "0", read: read)?.today(at: at(read)), .init(title: "Today", amount: "₦0", line: "No tips yet"))
    same("large", kept(120, "123456789", read: read)?.today(at: at(read)).amount, "₦1,234,567.89")

    // Not asked again for a while: it says when it was true.
    same("still new", day?.today(at: at("2026-12-30T16:04:00Z")).line, "4 tips")
    same("older", day?.today(at: at("2026-12-30T16:05:00Z")).line, "4 tips by 14:05")
    same("none, older", kept(0, "0", read: read)?.today(at: at("2026-12-30T16:05:00Z")).line, "No tips by 14:05")

    // Midnight is Lagos's, and yesterday's figure is never called today's.
    same("before midnight", day?.today(at: at("2026-12-30T22:59:59Z")).title, "Today")
    same("after midnight", day?.today(at: at("2026-12-30T23:00:00Z")), .init(title: "Yesterday", amount: "₦18,900", line: "4 tips by 14:05"))
    same("days after", day?.today(at: at("2027-01-01T09:00:00Z")).title, "Wed 30 Dec")

    // When the words change by themselves.
    same("changes", day?.changes(after: at(read)), [at("2026-12-30T16:05:00Z"), at("2026-12-30T23:00:00Z"), at("2026-12-31T23:00:00Z")])
    same("late changes", kept(4, "1", read: "2026-12-30T21:30:00Z")?.changes(after: at("2026-12-30T21:30:00Z")), [at("2026-12-30T23:00:00Z"), at("2026-12-31T23:00:00Z")])
    same("changes left", day?.changes(after: at("2026-12-31T01:00:00Z")), [at("2026-12-31T23:00:00Z")])

    // Notes, and who they are from.
    let noted = kept(4, "1890000", read: read, note: "₦5,000 for the braids", from: "Halima")
    same("note", noted?.note, .init(tip: "t1", words: "₦5,000 for the braids", from: "Halima"))
    same("no name", kept(1, "1", read: read, note: "Well done")?.note?.from, "Anonymous")
    same("no note", day?.note, nil)

    // Hidden: no amount is kept at all, not in the figure and not in the words.
    let hidden = kept(4, "1890000", read: read, hidden: true, note: "₦5,000 for the braids, or NGN 1,200.50", from: "Halima")
    same("hidden figure", hidden?.netMinor, nil)
    same("hidden", hidden?.today(at: at(read)), .init(title: "Today", amount: "₦••••", line: "4 tips"))
    same("hidden note", hidden?.note?.words, "₦•••• for the braids, or ₦••••")
    same("hidden afterwards", noted?.withoutAmounts(), kept(4, "1", read: read, hidden: true, note: "₦5,000 for the braids", from: "Halima"))

    // An answer that isn't what was asked for is no answer.
    same("refused", Kept(totals: Data("{\"error\":{}}".utf8), notes: Data("{}".utf8), read: at(read), hidden: false), nil)

    // On the shelf and back, and then gone.
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let shelf = Shelf(folder: folder)
    same("nothing there", shelf.kept(), nil)
    do {
      try shelf.put(noted)
      same("there", shelf.kept(), noted)
      try shelf.put(code: Data([1, 2]))
      same("code", shelf.code(), Data([1, 2]))
      let values = try folder.resourceValues(forKeys: [.isExcludedFromBackupKey])
      same("not for backups", values.isExcludedFromBackup, true)
      shelf.clear()
      same("gone", shelf.kept(), nil)
      same("code gone", shelf.code(), nil)
    } catch { print("shelf: \(error)") }
    print("tried")
  }
}
