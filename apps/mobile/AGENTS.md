# The TipMe phone app

iPhone and Android, React Native with Expo. It has what a person can do on the dashboard: their own money and
page, Giving, Business, their work, and the developer pages. The admin side, the landing page and the pages
supporters see stay on the web. Why it is built this way: `docs/adr/ADR-0018-phone-app.md`.

## One brain, two faces

- `@/x` is the website's own file, `apps/web/src/x`, unless `src/swaps/x` exists: the phone version of a file
  that needs a browser. A swap offers every name the original does (`test/swaps.test.mjs`). `@web/x` is always
  the website's. `~/x` is this app's `src/x`.
- Reuse the website's rules, words, reads and steps: `lib/redesign-*`, `lib/poster-*`, `use-*.ts` hooks,
  `usePanel`, `apiFetch`, contracts. Never copy one here, and never change one for the app's sake.
- Never import a website `.tsx` that draws HTML. Draw it again with `~/ui`. If a hook imports one by accident,
  swap the smallest file that breaks the chain.
- The website's paths are the app's routes (`src/app/dashboard/...`), so its links work here. `followHref`
  (`~/native/links`) opens a screen here, or the website for what isn't here.
- Shared files may read `window` events, `localStorage`, `sessionStorage`, `location.origin`/`hash`,
  `history.replaceState`, `navigator.onLine`/`clipboard`, `crypto`: the app stands in for those
  (`src/native`). There is no `document`, canvas, `<a download>` or file input.

## Money and safety

- The server decides every fee, limit, balance and result. No amount, price, fee or minimum is typed in a
  screen; "done" is shown only when the server says so.
- While money is moving a sheet can't be closed (`busy`, `held` on `Sheet`).
- Amounts are strings of kobo. Show them with `<Money>`, or `<Sentence>` for words that may hold one, so
  "hide amounts" hides them everywhere. Never `Number()` an amount to do sums.
- Never name a payment company in words people read. No analytics.
- The app sells Pro through the phone's own store and nothing else (`src/pro`, ADR-0019). No words, button or link may
  offer another way to pay for a plan, or name the other phone's store. The price is the store's.

- Notifications on the phone are `src/alerts` (ADR-0020), and only `phone.ts` asks the phone for anything. The phone's
  own question comes only after someone pressed a button that says so. A tap opens one of our screens or nothing.

- **Face ID** (`src/withdraw/face-pin.ts`, ADR-0022) stands in for typing the PIN, never for the PIN: the server
  still gets it every time. A simulator's keychain gives the PIN without asking, so the app asks first; keep it so.
  On Android the PIN is locked with a key only a strong finger or face opens; name only the one that phone accepts.
- **Moving an older account to You collect** (`src/collecting`, behind `collect_moves`): adding the bank takes the offer
  up, and it can't be undone, so the code's last digit sends nothing: they press. The bank's steps are
  `withdraw/use-bank-steps.ts`'s, with a `move`.
- **The app's lock** (`src/lock`, ADR-0025): `lock.ts` has every rule and no page; `gate.tsx` stands before the
  dashboard, `locked.tsx` over it. Not the withdrawal PIN: six digits, kept on the phone as a mark, unknown to the
  server. A try is counted before it is looked at. Anything kept for one person goes in `src/shell/forget.ts`.
- **The widgets** (`modules/home-widgets`, ADR-0023) show what the app left for them: never the sign-in, never an amount
  while amounts are hidden, never an old figure as today's. Android's ask the server themselves, with the app's own sign-in, and keep no note
  or name.
- Whatever an iPhone keeps of someone outside our own screens goes in `forgetHere` (`src/shell/forget.ts`), which
  every way of being signed out calls.

## How it looks

The website's redesigned dashboard, drawn by the phone. The board: `.claude/skills/tipme-redesign/references`.

- Black cards (`Card`) are for reading, white panels and sheets (`Panel`, `Sheet`) for changing, the coloured
  ground is lilac and holds what people wrote. Colours only from `useTheme()`, sizes from `Txt` kinds, 10
  between cards (`GAP`). One thing said once. No exclamation marks.
- On an iPhone only controls are glass (`Glass`: tab bar, round buttons, the phone's own header), never a card with words or
  money. The phone picks Liquid Glass, blur or a plain tile by itself.
- A pushed page is `<Screen title=... reads={[...]}>` in a route file of a few lines. Anything that asks a question
  or changes something small is a `Sheet`. Pull to refresh reads again whatever is in `reads`.
- Each screen has its loading (`Bones`), empty (`Empty`), failed (`LoadFailed`) and offline states.
- Touch targets 44 or more, 48 on Android. Words may be twice the size: nothing has a fixed height that holds words. Every
  control has a role and a name; what changes by itself is announced.
- Long lists are `FlatList`s. Nothing sets state on every frame.
- Motion: only what `~/ui` does, unless the board has more. Always less with reduced motion.

## One set of screens, two looks

- Both phones use the same pages (`src/app`) and the same screens (ADR-0024). Each phone's look is in the parts they are
  made of: `x.ios.tsx` is the iPhone's, `x.tsx` beside it Android's. Both offer the same names. What is worked
  out, asked or sent is in neither: that stays shared.
- A new screen is one file. Give it a twin only where the two phones really differ, and first ask whether the
  difference belongs in a part of `~/ui`.
- Android's half of every pair goes in `exclude` of `tsconfig.ios.json`; a part only Android has goes in `ALONE` too
  (`test/two-phones.test.mjs`, which fails when either is forgotten).

## The iPhone's own look (the review board, batches 20 to 26)

- Steps with no address each (signing up, getting back in) are a `Flow` (`~/shell/flow`): a list of pages the
  phone opens and closes itself. Withdraw is one too, in a sheet: `held` while money moves, `done` for a step
  with nothing behind it. A field is given the keyboard again when its step is come back to (`useComeBack`).
- Colours, letters and corners come from `theme.ios.ts` and `type.ios.tsx`; light or dark is the phone's.
- The launch screen is written by `plugins/launch-screen.js` and kept up by `Waiting`: change both together.
- The clock's colour, for a page inside the tabs, is an option of the screen that holds the tabs: the phone looks
  no deeper (`useWhiteClock`). While a sheet is open, and after, it looks only at the screens above that, so all of them say it. What stands behind a page shows through its bar's glass, so a coloured backdrop
  goes once the page has scrolled over it (`HeroScreen`).
- `style` on a `Button` styles the button, not the room it stands in: two of one width are a `Pair`.
- A page's name is given from its first draw (`<Bar title>` outside `WhenSeen`): given late, the phone never draws
  it large. What stands on an empty search goes at the top, clear of the keyboard.
- A menu in the bar is `menu` on `Screen`; the one a held row opens is `Hold`; a question is `Alert.alert`. All are
  the phone's own. Tests stand in for the held menu and the swipe (`test/setup.ts`), so try both on a phone too.
- The buttons at the right of a bar are `act` (with `main`, the purple tick that saves) and `menu`, either or both.
  A page that changes something and is kept by the tick is an `EditPage` (`~/page/edit`): it asks before going back.
- A row that opens a menu is a `PullRow`; one that can be dragged or swiped says so with `acts` too. A row of
  pictures or colours is `TileRow` or `Dots` (`~/ui/tiles`): it opens on the one chosen.
- No box around a page's scroll: with one more than the phone expects, large names stop shrinking.
- `Press` has a box of its own outside its `style`: to share a row's width, give each a `View` with `flex: 1`.
- The purple in what the phone draws itself (questions, date pickers) comes from `plugins/accent.js`: seen only
  after a native build.
- Design's preview is the real page, drawn smaller and without its pinned bar (`LOW`, `studio/preview-bridge.ts`).
- Account is one sheet: `~/shell/more` is its list, `places.ts` who it is for, `~/settings/lines.ts` what each row
  says. A page of it whose steps have no address is a `SheetFlow`; its route's name then goes in `OWN_BARS`
  (`app/dashboard/(account)/_layout.tsx`), and a part of Settings also in `PARTS` (`settings/[part].tsx`).
- A sheet never stands on another: `go` and the links from outside put a withdrawal or a design in the account
  sheet's place (`inPlaceOfAccount`), and close the sheet for a page of a tab.
- `Section` and `Group` draw a line between children: a row that may draw nothing leaves a stray one, and rows in a
  Fragment count as one. Decide in the parent, or hand them rows with keys.
- Another place you run has tabs of its own over the person's (`app/dashboard/business/(tabs)`), and is left by
  the account behind its Home's mark. Its pages are `inBusiness(...)` (`~/business/place`), which reads the
  business once for them all; `ownTab` (`~/native/go`) turns the website's address for one into its tab.
- `~/withdraw`'s amount and PIN pages take an `AmountModel`: a person's balance, a business's share and an app's fees are the
  same steps, each with its own rules behind it.
- A place's page opened by a link has the first page of its tab under it (`withAnchor`), or there is no way back:
  `go` and `openedHere` (`~/native/go`) see to it, so never push one with the router alone.
- Developers is pages in the QR tab, and one sheet for whatever is made or changed there: its address is in
  `devSheet` (`~/developers/places`), its steps a `DevFlow`, which holds a new key or secret until it is copied.
- Words on a button of the bar in place of an icon are `words`; the phone draws one or the other, never both.
- `npm run typecheck` reads the app twice, once as each phone (`tsconfig.ios.json`). Tests run as both; one for
  a single phone is `x.ios.test.tsx` or `x.android.test.tsx`.
- A `View` around a field whose style comes and goes (`busy ? styles.dim : null`) needs `collapsable={false}`: without it the phone takes the field out and puts it back, and the keyboard closes.

## Android's own look (the review board, batches 31 to 41)

- Material's shapes and movement in TipMe's colours. Our own parts, not Google's ready-made ones: on a slow phone
  those took far longer to draw.
- Every measure between rows, groups and buttons is in `~/ui`; a screen never adds its own.
- A plain `View` whose colour comes later loses its round corners: give it `collapsable={false}`. Whatever hangs over the
  edge of a `Press` is cut off.
- A phone unfolds and a window is pulled wider, so `isPad` is always true here: ask `usePad` or `useRoom` about room, and
  `ownDevice` for what to call the thing in their hands.
- What is saved goes to Downloads with the phone's own notice (`modules/phone-files`), as any other app's does.
- Before a withdrawal our own page says how much and where to, and offers the fingerprint and the PIN. Some phones' own box
  leaves the PIN out, so it can't be the only way to it.
- The phone's own notices, widgets, icon menu and fingerprint box are seen only after a native build.

## On an iPad and an Android tablet

The same pages with more room (the review board, batches 27 to 29 and 39 to 41): only where things stand changes, never
the words or the rules. Everything for it is in `~/pad`.

- The window's width decides, not the device: `useRoom` is `wide`, `upright` or `phone`, and changes while a page is
  open. In a narrow window it is the phone's app. On an iPhone or iPad `isPad` is only for what is true of every iPad.
- `Frame` draws the sidebar and the bar at the top; `places.ts` says what is in them. A new place goes there, and
  needs a tab it belongs to.
- A list that stays beside what is open in it is a `Lasting`, given to `Pages` or `SheetPages`. A tab with two such
  lists picks one with `useListOf`. Its first row is open by itself (`FirstOf`), a page from the list has no way back
  (`useNoBack`), and what a page changes in a row is told with `changed`.
- Two columns are `Columns`, cards two by two `Pairs`, what changes a page beside it an `Inspector`. Nothing people
  read is wider than `MOST`.
- The menu bar and its ⌘ shortcuts are what the frame hands to `useMenuBar`. The phone's side is `modules/menu-bar`
  and `plugins/menu-bar.js`: nothing in it can be chosen while anything stands in front of the pages, and the app
  needn't say so. Seen only after a native build.
- `Press` lights up under a pointer by itself.
- Escape does what the cross or the back button in front does. A view that only listens for it needs
  `collapsable={false}`, or the phone merges it away.
- Tests: `onPad()`, `turn(width)` and `offPad` (`test/pad`). Words are at their normal size there, twice that in
  the iPhone's.

## Made-up people

For the tests only (`test/made-up`); a test fails if any reach the app. They answer as TipMe's server would, under
the app's own fetch and on its live stream, so no test reaches a network. Every new read needs an answer in that
area's `test/made-up/parts/<area>.ts`; a change no part acts out is refused, and listed in `notActedOut`.

## Working on it

```bash
cd apps/mobile
pnpm install            # its own install, apart from the rest of the project
pnpm typecheck && pnpm lint && pnpm test
TIPME_API=http://127.0.0.1:4180 TIPME_WEB=http://127.0.0.1:3180 pnpm ios
```

Without `TIPME_API` no app is built: it would have nobody to talk to. `ios/` and `android/` are generated; never edit them.
