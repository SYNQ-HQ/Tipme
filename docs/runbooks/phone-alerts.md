# Notifications on the phone

Decision and rules: ADR-0020. The switch is `phone_alerts`, off everywhere. A phone gets notifications only when the switch is on, the worker has that company's key, and the person turned them on.

## Before anything else (the owner)

1. An Apple Developer Program account and a Firebase project (free), both for SYNQ REPUBLIC LIMITED.
2. In Firebase, add an Android app named `xyz.usetipme.app` and download `google-services.json`. Keep it out of the repository, which is public.
3. Add what this sends to Apple and Google to the Privacy page (below).

## Keys

All four go in the server's env file, for the worker only. Paste each file as base64, on one line.

| Variable                      | From                                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| `APPLE_PUSH_TEAM_ID`          | Apple developer account, Membership details                                                               |
| `APPLE_PUSH_KEY_ID`           | Certificates, Identifiers & Profiles, Keys: a key with Apple Push Notifications service, for both servers |
| `APPLE_PUSH_PRIVATE_KEY`      | That key's `.p8` file, which can be downloaded once                                                       |
| `GOOGLE_PUSH_SERVICE_ACCOUNT` | Firebase, Project settings, Service accounts, Generate new private key                                    |

Apple's three go together: with one missing, or a file that can't be read, the worker refuses to start and names it. This key is not the one that sells Pro (`store-pro.md`).

## Building the app

| Variable               | For                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `GOOGLE_SERVICES_FILE` | Path to `google-services.json`. Without it, an Android build can't turn them on      |
| `TIPME_STORE_BUILD=1`  | Builds for TestFlight and the App Store. Without it, an iPhone uses Apple's test one |

The server tries Apple's real service first and its test one second, so both kinds of build work.

## Trying it on staging

Put the keys on staging, turn on `phone_alerts` there, and use a real phone of each kind. Write down what happened:

- a tip, with the app closed, then open (open, there is no banner)
- a withdrawal that lands and one that fails
- "Show names and amounts" off, then on, with the phone locked
- a tap on each, with the app closed and then in the background: the right screen opens
- each kind turned off in Settings: nothing comes
- sign out; nothing comes
- notifications blocked in the phone's own settings: TipMe's Settings says so and opens them

## Turning it on in production

Needs the owner's yes. The Privacy page comes first. Then the keys, then the switch.

## When something is wrong

- **Someone gets none.** In order: the app's Settings, Notifications, "On this phone"; the phone's own settings for TipMe; whether they signed out since; Focus or Do Not Disturb.
- **Nobody gets any.** In the worker's logs, look for `phone_alerts.pass_failed` (the database) or `phone_alerts.send_failed` (Apple or Google). A refused Apple key is tried again for about two and a half hours, so putting it right in that time loses nothing.
- **Stop them all.** Turn off `phone_alerts`. What waits is not sent, and anything a day old never will be.
