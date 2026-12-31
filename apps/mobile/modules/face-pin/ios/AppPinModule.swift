import CryptoKit
import ExpoModulesCore
import Security
import UIKit

/// The PIN that opens TipMe, as a mark made with a key that can't leave the phone (ADR-0025): someone who copied what
/// the app wrote down couldn't try six digits against it anywhere else.
public class AppPinModule: Module {
  private var hides = false
  private var covers: [UIView] = []

  public func definition() -> ModuleDefinition {
    Name("AppPin")

    /// `make`: there may be no key yet. Without it, no key is no mark: a try must never begin a new one.
    AsyncFunction("mark") { (pin: String, make: Bool) throws -> String? in
      try AppPin.key(make: make).map { AppPin.mark(pin, with: $0) }
    }

    AsyncFunction("forget") { AppPin.forget() }

    /// In the list of open apps, no picture of what they had open.
    AsyncFunction("hide") { (on: Bool) in self.hides = on }.runOnQueue(.main)

    // The phone takes that picture as soon as this returns: a page drawn by the app would come too late for it.
    OnAppEntersBackground {
      MainActor.assumeIsolated { self.cover() }
    }

    OnAppBecomesActive {
      MainActor.assumeIsolated { self.uncover() }
    }
  }

  /// The launch screen again, over all there is.
  @MainActor
  private func cover() {
    guard hides, covers.isEmpty else { return }
    let windows = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap(\.windows)
      .filter { !$0.isHidden }
    for window in windows {
      let launch = UIStoryboard(name: "SplashScreen", bundle: nil).instantiateInitialViewController()
      guard let view = launch?.view else { continue }
      view.frame = window.bounds
      view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      window.addSubview(view)
      covers.append(view)
    }
  }

  @MainActor
  private func uncover() {
    covers.forEach { $0.removeFromSuperview() }
    covers = []
  }
}

private enum AppPin {
  struct NoKey: Error {
    let status: OSStatus
  }

  static func mark(_ pin: String, with key: SymmetricKey) -> String {
    Data(HMAC<SHA256>.authenticationCode(for: Data(pin.utf8), using: key)).base64EncodedString()
  }

  static func key(make: Bool) throws -> SymmetricKey? {
    var query = place
    query[kSecReturnData] = true
    query[kSecMatchLimit] = kSecMatchLimitOne
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecSuccess, let data = found as? Data { return SymmetricKey(data: data) }
    guard status == errSecItemNotFound else { throw NoKey(status: status) }
    guard make else { return nil }
    let key = SymmetricKey(size: .bits256)
    var item = place
    item[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    item[kSecValueData] = key.withUnsafeBytes { Data($0) }
    let kept = SecItemAdd(item as CFDictionary, nil)
    guard kept == errSecSuccess else { throw NoKey(status: kept) }
    return key
  }

  static func forget() {
    SecItemDelete(place as CFDictionary)
  }

  private static var place: [CFString: Any] {
    [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: "xyz.usetipme.app-pin",
      kSecAttrAccount: "key",
    ]
  }
}
