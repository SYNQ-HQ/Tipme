const { withAppDelegate, withFinalizedMod } = require('expo/config-plugins');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { deflateSync, crc32 } = require('node:zlib');

/**
 * The iPhone's launch screen is the top of Home with nothing on it: Apple asks for a picture of the first
 * screen, not a logo. expo-splash-screen can only draw a picture in the middle, so its storyboard is written
 * over once everything else is made. src/ui/purple.ios.tsx has the same height and colours, and keeps it up
 * until the app knows what to show.
 */
const TOP = 277;
const FROM = [0x82, 0x3c, 0xfb];
const TO = [0x6a, 0x1f, 0xe8];

/** One pixel wide, three for each point down: stretched across the phone. */
function gradient() {
  const height = TOP * 3;
  const rows = Buffer.alloc(height * 4);
  for (let y = 0; y < height; y++)
    FROM.forEach((from, i) => {
      rows[y * 4 + 1 + i] = Math.round(
        from + ((TO[i] - from) * y) / (height - 1),
      );
    });
  const head = Buffer.alloc(13);
  head.writeUInt32BE(1, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const chunk = (name, data) => {
    const said = Buffer.concat([Buffer.from(name), data]);
    const size = Buffer.alloc(4);
    const sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(said));
    return Buffer.concat([size, said, sum]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    // Its colours are the screen's own, or an iPhone shows them stronger than the app does.
    chunk('sRGB', Buffer.from([0])),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const STORY = `<?xml version="1.0" encoding="UTF-8"?>
<document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" toolsVersion="24093.7" targetRuntime="iOS.CocoaTouch" propertyAccessControl="none" useAutolayout="YES" launchScreen="YES" useTraitCollections="YES" useSafeAreas="YES" colorMatched="YES" initialViewController="tme-VC-001">
    <device id="retina6_12" orientation="portrait" appearance="light"/>
    <dependencies>
        <deployment identifier="iOS"/>
        <plugIn identifier="com.apple.InterfaceBuilder.IBCocoaTouchPlugin" version="24053.1"/>
        <capability name="System colors in document resources" minToolsVersion="11.0"/>
        <capability name="documents saved in the Xcode 8 format" minToolsVersion="8.0"/>
    </dependencies>
    <scenes>
        <scene sceneID="tme-SC-001">
            <objects>
                <viewController storyboardIdentifier="SplashScreenViewController" id="tme-VC-001" sceneMemberID="viewController">
                    <view key="view" userInteractionEnabled="NO" contentMode="scaleToFill" id="tme-VW-001">
                        <rect key="frame" x="0.0" y="0.0" width="393" height="852"/>
                        <autoresizingMask key="autoresizingMask" widthSizable="YES" heightSizable="YES"/>
                        <subviews>
                            <imageView userInteractionEnabled="NO" contentMode="scaleToFill" image="LaunchTop" translatesAutoresizingMaskIntoConstraints="NO" id="tme-IV-001">
                                <rect key="frame" x="0.0" y="0.0" width="393" height="${TOP}"/>
                                <constraints>
                                    <constraint firstAttribute="height" constant="${TOP}" id="tme-CH-001"/>
                                </constraints>
                            </imageView>
                        </subviews>
                        <color key="backgroundColor" systemColor="systemGroupedBackgroundColor"/>
                        <constraints>
                            <constraint firstItem="tme-IV-001" firstAttribute="top" secondItem="tme-VW-001" secondAttribute="top" id="tme-CT-001"/>
                            <constraint firstItem="tme-IV-001" firstAttribute="leading" secondItem="tme-VW-001" secondAttribute="leading" id="tme-CL-001"/>
                            <constraint firstItem="tme-IV-001" firstAttribute="trailing" secondItem="tme-VW-001" secondAttribute="trailing" id="tme-CR-001"/>
                        </constraints>
                    </view>
                </viewController>
                <placeholder placeholderIdentifier="IBFirstResponder" id="tme-FR-001" sceneMemberID="firstResponder"/>
            </objects>
            <point key="canvasLocation" x="0.0" y="0.0"/>
        </scene>
    </scenes>
    <resources>
        <image name="LaunchTop" width="1" height="${TOP}"/>
        <systemColor name="systemGroupedBackgroundColor">
            <color red="0.94901960784313721" green="0.94901960784313721" blue="0.96862745098039216" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>
        </systemColor>
    </resources>
</document>
`;

/** `app`: the folder with Info.plist in it. */
function writeLaunchScreen(app) {
  const set = path.join(app, 'Images.xcassets', 'LaunchTop.imageset');
  mkdirSync(set, { recursive: true });
  writeFileSync(path.join(set, 'top.png'), gradient());
  writeFileSync(
    path.join(set, 'Contents.json'),
    JSON.stringify(
      {
        images: [{ idiom: 'universal', filename: 'top.png', scale: '3x' }],
        info: { author: 'expo', version: 1 },
      },
      null,
      2,
    ),
  );
  writeFileSync(path.join(app, 'SplashScreen.storyboard'), STORY);
}

/** The page under everything, before the first of the app's own is there: the clock on the purple is white. */
const CLASS = 'class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {\n';
const CLOCK = `final class LaunchController: UIViewController {
  override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
}

`;
const ROOT = `  override func createRootViewController() -> UIViewController { LaunchController() }

`;
function startWithWhiteClock(swift) {
  if (swift.includes('LaunchController')) return swift;
  if (!swift.includes(CLASS))
    throw new Error(
      'plugins/launch-screen.js: AppDelegate.swift has changed; find a new place for it.',
    );
  return swift.replace(CLASS, CLOCK + CLASS + ROOT);
}

const withWhiteClock = (config) =>
  withAppDelegate(config, (delegate) => {
    delegate.modResults.contents = startWithWhiteClock(
      delegate.modResults.contents,
    );
    return delegate;
  });

module.exports = (config) =>
  withFinalizedMod(withWhiteClock(config), [
    'ios',
    (made) => {
      const { platformProjectRoot, projectName } = made.modRequest;
      writeLaunchScreen(path.join(platformProjectRoot, projectName));
      return made;
    },
  ]);
module.exports.writeLaunchScreen = writeLaunchScreen;
module.exports.startWithWhiteClock = startWithWhiteClock;
