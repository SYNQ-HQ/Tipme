# Links that open the phone app

Decision and rules: ADR-0021. Off until both settings below are set. Then a link to the dashboard opens the app on a phone that has it, and the website everywhere else.

## Settings

Both go in the server's env file and are read by the website. Neither is secret: the website shows them to anyone.

| Variable                  | From                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_LINKS_APPLE_TEAM_ID` | Apple developer account, Membership details: ten letters and numbers                                                                                                            |
| `APP_LINKS_ANDROID_CERTS` | Play Console, your app, App signing: the SHA-256 fingerprint of the **app signing key**. Add the upload key's after a comma to try a build that didn't come from the Play Store |

A value that isn't in the right shape counts as unset, so a typing mistake turns the links off rather than half on.

In the Apple developer account, the app's identifier needs "Associated Domains" ticked before a build is signed.

## Checking

After a deploy:

```
curl -i https://www.usetipme.xyz/.well-known/apple-app-site-association
curl -i https://www.usetipme.xyz/.well-known/assetlinks.json
```

Each must answer 200 with `application/json` and no redirect.

- Apple keeps its own copy: `https://app-site-association.cdn-apple.com/a/v1/www.usetipme.xyz`. A change can take a day to reach phones, and a phone asks when the app is installed or updated.
- On Android: `adb shell pm get-app-links xyz.usetipme.app` must say `verified`.

## Trying it on a real phone

Send yourself the links and tap them; typing an address in the browser never opens an app.

- a tip email, a weekly report and a withdrawal email: the right screen opens, with a way back to Home
- the same, signed out: sign in, then the same screen
- a tip page: the website
- buy Pro on the website in the phone's browser: it comes back to the browser
- the same links on a phone without the app: the website

Staging: build with `TIPME_WEB` set to staging's address, and set both variables there. Its password page doesn't cover these two files.

## Turning it off

Blank both variables and restart the website. Phones that already asked go on opening the app until they ask again.
