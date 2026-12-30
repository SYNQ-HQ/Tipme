import BackgroundTasks
import ExpoModulesCore
import WidgetKit

/// Reads the day for the widgets and leaves it where they find it (ADR-0023).
public final class HomeWidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HomeWidgets")

    AsyncFunction("refresh") { (api: URL, hidden: Bool) async in
      await Keeper.shared.refresh(Keeper.Way(api: api, hidden: hidden))
    }

    /// The person's own code: the address of a picture, or a picture written as an address.
    AsyncFunction("code") { (picture: String) async throws in
      try await Keeper.shared.keep(code: picture)
    }

    AsyncFunction("forget") { () async in await Keeper.shared.forget() }
  }
}

/// The phone must be told at every start what it may wake TipMe for.
public final class HomeWidgetsStart: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    Keeper.shared.start()
    return true
  }
}

@MainActor
final class Keeper {
  /// Where to ask, and whether the person hides amounts. Kept while they are signed in, for a read with TipMe closed.
  struct Way: Codable {
    let api: URL
    let hidden: Bool
  }
  struct NoPicture: Error {}

  static let shared = Keeper()
  /// In the app's list of what it may be woken for (plugins/widgets.js).
  private nonisolated static let task = "xyz.usetipme.app.widgets"
  private static let note = "tipme.widgets"
  private let shelf = Shelf()
  /// A read that another one, or signing out, has overtaken is thrown away.
  private var turn = 0

  private var way: Way? {
    get {
      UserDefaults.standard.data(forKey: Self.note)
        .flatMap { try? JSONDecoder().decode(Way.self, from: $0) }
    }
    set {
      UserDefaults.standard.set(
        newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: Self.note)
    }
  }

  func refresh(_ way: Way) async {
    self.way = way
    // Hidden now, not once the server has answered.
    if way.hidden, let kept = shelf?.kept(), kept.netMinor != nil { put(kept.withoutAmounts()) }
    await read()
  }

  /// Whether the widgets now have what the server says.
  @discardableResult
  private func read() async -> Bool {
    guard let way, shelf != nil else { return false }
    turn += 1
    let mine = turn
    let now = Date.now
    async let totals = Self.ask(way.api, "/v1/me/tip-totals")
    async let notes = Self.ask(way.api, "/v1/me/tips?status=paid&note=with&limit=1")
    let (day, newest) = await (totals, notes)
    guard mine == turn else { return false }
    if day.status == 401 {
      forget()
      return false
    }
    guard let kept = Kept(totals: day.body, notes: newest.body, read: now, hidden: way.hidden)
    else { return false }
    return put(kept)
  }

  func keep(code picture: String) throws {
    guard way != nil else { return }
    let url = picture.hasPrefix("/") ? URL(fileURLWithPath: picture) : URL(string: picture)
    guard let url, let data = try? Data(contentsOf: url), UIImage(data: data) != nil
    else { throw NoPicture() }
    try shelf?.put(code: data)
    WidgetCenter.shared.reloadTimelines(ofKind: "code")
  }

  func forget() {
    turn += 1
    way = nil
    shelf?.clear()
    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.task)
    WidgetCenter.shared.reloadAllTimelines()
  }

  @discardableResult
  private func put(_ kept: Kept) -> Bool {
    guard let shelf, (try? shelf.put(kept)) != nil else { return false }
    WidgetCenter.shared.reloadAllTimelines()
    return true
  }

  /// The app's own calls: the sign-in is the phone's cookie for this address, as it is for every other call.
  private nonisolated static func ask(
    _ api: URL, _ path: String
  ) async -> (status: Int, body: Data) {
    guard let url = URL(string: path, relativeTo: api) else { return (0, Data()) }
    let request = URLRequest(
      url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
    guard let (body, answer) = try? await URLSession.shared.data(for: request)
    else { return (0, Data()) }
    return ((answer as? HTTPURLResponse)?.statusCode ?? 0, body)
  }

  // MARK: With TipMe closed

  func start() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.task, using: .main) { task in
      MainActor.assumeIsolated {
        self.plan()
        let work = Task { task.setTaskCompleted(success: await self.read()) }
        task.expirationHandler = { work.cancel() }
      }
    }
    NotificationCenter.default.addObserver(
      forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
    ) { _ in MainActor.assumeIsolated { self.plan() } }
  }

  /// Asks to be woken in a while. The phone decides when, by how much the person uses TipMe; nobody with no widget is.
  private func plan() {
    guard way != nil else { return }
    WidgetCenter.shared.getCurrentConfigurations { placed in
      guard let placed = try? placed.get(), !placed.isEmpty else { return }
      let next = BGAppRefreshTaskRequest(identifier: Self.task)
      next.earliestBeginDate = Date.now.addingTimeInterval(20 * 60)
      try? BGTaskScheduler.shared.submit(next)
    }
  }
}
