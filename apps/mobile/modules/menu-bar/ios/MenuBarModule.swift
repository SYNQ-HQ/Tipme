import ExpoModulesCore
import UIKit

/// One thing the menu bar offers. The app says what there is (src/pad/menu-bar.ios.ts); this only shows it.
struct MenuEntry: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  /// `settings`, `file`, `edit`, `places` or `view`.
  @Field var part: String = ""
  /// Pressed together with the command key.
  @Field var key: String?
  @Field var off: Bool = false
}

public class MenuBarModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MenuBar")
    Events("onChoose")

    OnCreate {
      MenuBar.chosen = { [weak self] id in
        self?.sendEvent("onChoose", ["id": id])
      }
    }
    OnDestroy {
      MenuBar.chosen = nil
    }

    AsyncFunction("show") { (entries: [MenuEntry]) in
      MenuBar.entries = entries
      UIMenuSystem.main.setNeedsRebuild()
    }.runOnQueue(.main)
  }
}

/// iPadOS draws the bar, and the card of shortcuts while the command key is held, from the same menus.
public enum MenuBar {
  static var entries: [MenuEntry] = []
  static var chosen: ((String) -> Void)?

  /// Called by the app's delegate (plugins/menu-bar.js), whenever the phone draws its menus again.
  public static func build(_ builder: UIMenuBuilder) {
    // An iPhone has no such bar, and a held word has a menu of its own.
    guard builder.system == .main, !entries.isEmpty else { return }
    // What TipMe has no use for: more windows, documents, letters of another kind.
    for unused: UIMenu.Identifier in [
      .newScene, .openRecent, .document, .print, .find, .format, .toolbar, .sidebar, .textSize,
    ] {
      builder.remove(menu: unused)
    }
    if let own = group("settings") {
      if builder.menu(for: .preferences) != nil {
        builder.replace(menu: .preferences, with: own)
      } else {
        builder.insertChild(own, atEndOfMenu: .application)
      }
    }
    if let own = group("file") { builder.insertChild(own, atStartOfMenu: .file) }
    if let own = group("edit") { builder.insertChild(own, atEndOfMenu: .edit) }
    // The last one put at the start is the first.
    if let own = group("view") { builder.insertChild(own, atStartOfMenu: .view) }
    if let own = group("places") { builder.insertChild(own, atStartOfMenu: .view) }
  }

  /// The app's delegate hears it (plugins/menu-bar.js).
  public static func choose(_ command: UICommand) {
    guard let id = command.propertyList as? String else { return }
    chosen?(id)
  }

  /// Something is in front of the pages: a sheet, a question, the phone's own share sheet.
  public static var isCovered: Bool {
    UIApplication.shared.connectedScenes
      .compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController?.presentedViewController }
      .contains { !$0.isBeingDismissed }
  }

  private static func group(_ part: String) -> UIMenu? {
    let own = entries.filter { $0.part == part }.map(command)
    guard !own.isEmpty else { return nil }
    return UIMenu(
      title: "",
      identifier: UIMenu.Identifier("xyz.usetipme.menu.\(part)"),
      options: .displayInline,
      children: own
    )
  }

  private static func command(_ entry: MenuEntry) -> UIMenuElement {
    let action = Selector(("tipMeMenuChosen:"))
    let attributes: UIMenuElement.Attributes = entry.off ? .disabled : []
    guard let key = entry.key else {
      return UICommand(
        title: entry.title, action: action, propertyList: entry.id, attributes: attributes)
    }
    return UIKeyCommand(
      title: entry.title, action: action, input: key, modifierFlags: .command,
      propertyList: entry.id, attributes: attributes)
  }
}
