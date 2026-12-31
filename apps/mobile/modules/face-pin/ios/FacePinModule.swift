import ExpoModulesCore
import LocalAuthentication
import Security

/// The withdrawal PIN in the phone's keychain, behind the face or fingerprint the phone knows (ADR-0022), and beside
/// it, for opening TipMe, a word that is no PIN (ADR-0025).
///
/// What is kept never leaves this phone and is in no backup, it is gone when the phone's passcode is taken off, and it can't be
/// read once a face or a finger is added or changed: whoever added theirs has to know the PIN.
public class FacePinModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FacePin")

    /// `face`, `touch` or `eyes`; nothing where the phone has none, none is set up, or TipMe isn't let use it.
    Function("kind") { FacePin.kind }

    /// Has them look, or touch. The first time, the phone asks whether TipMe may.
    AsyncFunction("ask") { (reason: String) async -> Bool in
      let context = FacePin.context(reason)
      return
        (try? await context.evaluatePolicy(
          .deviceOwnerAuthenticationWithBiometrics, localizedReason: reason)) ?? false
    }

    AsyncFunction("keep") { (place: Place, pin: String) in try FacePin.keep(pin, at: place) }

    AsyncFunction("read") { (place: Place, reason: String) async -> [String: String?] in
      switch await FacePin.read(reason, at: place) {
      case .pin(let pin): ["pin": pin]
      case .no: ["pin": nil]
      case .gone: ["pin": nil, "gone": "yes"]
      }
    }

    AsyncFunction("forget") { (place: Place) in FacePin.forget(place) }
  }
}

/// What it is kept for: each has its own, and forgetting one leaves the other.
enum Place: String, Enumerable {
  case withdrawal = "withdrawal-pin"
  case lock = "app-lock"
}

private enum FacePin {
  enum Read {
    case pin(String)
    /// They looked away, stopped it, or it wasn't them.
    case no
    /// There is nothing to read: never kept, or lost to a new face.
    case gone
  }
  struct NotKept: Error {
    let status: OSStatus
  }

  static var kind: String? {
    let context = LAContext()
    guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else {
      return nil
    }
    return switch context.biometryType {
    case .faceID: "face"
    case .touchID: "touch"
    case .opticID: "eyes"
    default: nil
    }
  }

  /// TipMe's own page is what else there is to do: no button of the phone's for a password.
  static func context(_ reason: String) -> LAContext {
    let context = LAContext()
    context.localizedReason = reason
    context.localizedFallbackTitle = ""
    return context
  }

  static func keep(_ pin: String, at place: Place) throws {
    forget(place)
    guard
      let access = SecAccessControlCreateWithFlags(
        nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil)
    else { throw NotKept(status: errSecParam) }
    var kept = item(place)
    kept[kSecAttrAccessControl] = access
    kept[kSecValueData] = Data(pin.utf8)
    let status = SecItemAdd(kept as CFDictionary, nil)
    guard status == errSecSuccess else { throw NotKept(status: status) }
  }

  /// Asks for the face here and reads with that answer, though the keychain asks for itself: a simulator's hands the
  /// PIN over without a look, and nothing else would show it if a phone's ever did (ADR-0022).
  static func read(_ reason: String, at place: Place) async -> Read {
    let quiet = LAContext()
    quiet.interactionNotAllowed = true
    // Lost to a new face: there is nothing to look for.
    if find(place, with: quiet).status == errSecItemNotFound { return .gone }
    let context = context(reason)
    guard
      let seen = try? await context.evaluatePolicy(
        .deviceOwnerAuthenticationWithBiometrics, localizedReason: reason), seen
    else { return .no }
    let found = find(place, with: context)
    switch found.status {
    case errSecSuccess:
      guard let pin = found.data.flatMap({ String(data: $0, encoding: .utf8) }) else { return .gone }
      return .pin(pin)
    case errSecItemNotFound: return .gone
    default: return .no
    }
  }

  private static func find(_ place: Place, with context: LAContext) -> (status: OSStatus, data: Data?) {
    var query = item(place)
    query[kSecReturnData] = true
    query[kSecMatchLimit] = kSecMatchLimitOne
    query[kSecUseAuthenticationContext] = context
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    return (status, found as? Data)
  }

  static func forget(_ place: Place) {
    SecItemDelete(item(place) as CFDictionary)
  }

  private static func item(_ place: Place) -> [CFString: Any] {
    [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: "xyz.usetipme.\(place.rawValue)",
      kSecAttrAccount: "pin",
    ]
  }
}
