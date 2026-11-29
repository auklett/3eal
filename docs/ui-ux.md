# 3EAL — UI/UX Specifications

## 1. Global Design System

### 1.1 Visual language
* **Main Background Color:** `#000000` (Pure Black)
* **Main Text Color:** `#FFFFFF` (Pure White)
* **Cards are the only colourful things.** Everything else is monochrome: 1px `white/10` lines, `rounded-2xl` panels on a `white/[0.03]` fill, generous spacing, and calm sentence-case headings (no all-caps shouting). Fun comes from motion and detail, not decoration.
* **Card Aspect Ratio:** `5:7`, drawn at four sizes:
  * `md` — 80px × 112px (the Table and Hand hero size on desktop, `border-radius: 12px`).
  * `sm` — 64px × 90px (overlays, the opponent-table modal, and the Table/Hand on narrow screens).
  * `xs` — 32px × 45px (the players rail's mini 3×3 Table).
  * `rules` — 56px × 78px (static example cards inside the Rules overlay).
* **Table Layout:** 3×3 grid, max 9 cards (Normal + TEAL only); the three starting cards are face-up. No Table card count is displayed.
* **Hand Layout:** On desktop it is the column beside the Table; on mobile it is a bottom dock with a horizontal, scrollable card row. No fixed maximum or displayed Hand count. Every player starts with one CONCEAL, one STEAL, one REVEAL, and one APPEAL. Holds drawn cards and cards moved off the Table; every NORMAL/TEAL card left in Hand is shuffled back into the deck at turn end, while unused Action cards persist across turns.
* **Card Rearrangement:** Drag-and-drop, or tap-to-select then tap another slot to move/swap. Applies to the **Table** at any time. Reordering is local-only and is not sent to the server or synchronized to opponents.

### 1.2 Design tokens (`src/index.css`, Tailwind v4 `@theme`)
| Token | Value | Used for |
|---|---|---|
| `--font-sans` | `"Outfit", ui-sans-serif, system-ui, …` | All UI text |
| `--font-mono` | `"JetBrains Mono", ui-monospace, …` | Room codes, timers, `Deck`, turn numbers (always with `tabular-nums`) |
| `--radius-panel` | `1rem` | Panels (`rounded-2xl`) |
| `--radius-control` | `0.75rem` | Buttons, inputs, slots |
| `--color-line` | `rgb(255 255 255 / 0.1)` | All 1px borders |
| `--color-panel` | `rgb(255 255 255 / 0.03)` | Panel fill |
| `--color-accent` | `#ffffff` | Focus/active states — **never a card colour** |
| `--color-muted` | `rgb(255 255 255 / 0.55)` | Secondary text |
| `--animate-float / fade-in / fade-out / card-in / pop-in / pulse-soft / shuffle-out / trait-pulse` | keyframes | The motion vocabulary (see 6, all disabled under `prefers-reduced-motion`) |

* **Fonts:** Outfit (UI) and JetBrains Mono (codes/timers). They are referenced first in the token stacks with system fallbacks, so the app renders correctly even where the webfonts are not installed.
* **Color-blind mode** and reduced motion are honoured across every new component.

### 1.3 Shared primitives (`src/components/ui/`)
* **`Panel`** — the single surface: `rounded-2xl`, `border` `white/10`, `bg white/[0.03]`, with `padding` variants (`none` / `compact` / `normal` / `roomy`).
* **`Button`** — `primary` = white fill + black text; `secondary` = outline; `ghost` = text; `danger` = rose accent. `endTurn` is the one deliberate card-colour exception: rose `#C06060` fill with black text, used only for End turn; its disabled state remains grey. Every size keeps a **≥ 44px** touch target and a visible focus ring.
* **`Chip`** — small monospace pill for room codes, timers, and `Deck n`; no Table or Hand count chips.
* **`Badge`** — tiny status label (`Host`, `You`, `Away`, `Turn`).
* **`IconButton`** — 44px square bordered icon button with a required accessible `label`.
* **`ConnectionDot`** — green when connected, amber (gently pinging) when reconnecting.
* **`SpinnerDots`** — the three-dot “waiting…” indicator.


---

## 2. Card Visual Layouts

### 2.1 Normal & TEAL Cards
* **Normal Card Background:** One of five card colors (`#C0C0FF`, `#008080`, `#C06060`, `#884488`, `#404088`).
* **Color-blind mode:** A persisted setting adds a distinct background pattern, glyph, and accessible color name.
* **Center Shape:** Drawn in `#000000` (Black) in the center of the card.
* **Shape Number:** Rendered inside the shape using the **same color as the card background**.
* **TEAL (Wild) Card:** Teal background `#008080` with the black word **TEAL** centered vertically and horizontally. No star symbols, shape, or number; its number and shape are resolved only at set-validation time.
* **Revealed / Concealed State:** The reveal state belongs to the **Table slot**, not to the card. A slot is either revealed (visible face-up to all players) or concealed (face down, generic card back, identity known only to its owner).
* **No set-progress hints:** the Table never outlines or groups completed sets, and no set count is displayed anywhere during play. Players are intentionally left to work out their own sets; the client only renders the three `winningSets` returned by the server on the Game Over screen.

### 2.2 Action Cards
* **Layout:** Centered bold title at top center; descriptive text centered below.
* **Text Color:** `#000000` (Black).
* **Background Color:** `#FFFFFF` (White) for all four types — CONCEAL, STEAL, REVEAL, APPEAL. (TEAL is no longer an Action card — see 2.1.)
* **Border:** Subtle border to distinguish from Normal/TEAL cards.

### 2.3 Card States
* **Selected:** A single highlight when a card is tapped for rearrangement or targeting.
  * Glow effect: exactly one 4px ring, applied via inline `box-shadow` so arbitrary card colors render correctly. The ring is **white** for TEAL, Rose, Grape Soda, French Blue, and face-down cards, and **teal** (`#008080`) for white Action cards and the light Periwinkle (`#C0C0FF`) card, where a white ring would be invisible. Exactly one card is highlighted at a time — the ring is a single layer, so a selected card never shows two rings, the slot button beneath a card adds no second ring, and a revealed card no longer draws a separate yellow outline.
* **Dragging:** The same per-background 4px ring is applied while dragging. A card preview follows the pointer and the original card is dimmed. Table rearrangement supports pointer drag (desktop) and tap-to-select (touch).
* **Revealed Indicator:** A small **eye icon badge** — a dark translucent circle containing a white eye — centered at the top of the card. It renders wherever a revealed card appears, including on the *owner's own* Table view, because a card always looks fully "normal" to its own owner and the eye is the only cue telling them which of their own cards opponents can see. The badge is suppressed on the Game Over screen, where every card is already revealed.
* **Targetable:** White outline + yellow glow when a card can be targeted by an action.
* **Disabled:** Dimmed/opacity reduced when not playable in the current phase or not a legal target (e.g. an already-Revealed card during a REVEAL targeting flow).

### 2.4 Card Back
* A face-down card is a near-black panel (`#131316`) with a 1px `#3a3a40` border, a subtle 45° hairline pattern, an inset hairline frame, and a faint `3EAL` monogram. It reads instantly as face-down at every size (`xs` in the players rail and `rules` in the Rules overlay through `md` on the Table) and carries `aria-label="Concealed card"`.

---

## 3. Screen Views & Page Routes

### 3.1 Home View (`/`)
* Game Title **3EAL** displayed prominently in center.
* Input box for `Room Code` + **Join Room** button.
* **Create Room** button to generate a new room code.
* **Rules** button directly below Create Room, opening the same Rules overlay used in-game (shared component — see 3.4).
* Clean, minimal landing page.
* Room codes are normalized to uppercase letters/digits and must be 4–6 characters (the digit `0` and letter `O` are distinct). A malformed code is rejected in place with a clear message and no navigation.
* If the entered code does not exist, the page offers exactly two choices in place — **Create room with this code** and **Change the code** (which clears the input) — and never navigates into a "Reconnecting…" state for a room that was never there. Creating with the code is a single atomic request; if the code is taken in the meantime it shows the conflict message (e.g. "That room code is already in use. Choose another.") and keeps both options available.

### 3.2 Lobby View (`/lobby/:code`)
A single centered column (max ~520px) using the same glass-panel feel as Home, built entirely from the shared primitives.
* **Header:** a text-labeled **Rules** ghost button sits at the top-right beside the **Lobby** label and opens the shared Rules overlay. It uses a transparent background, 1px white/25% border, ~10px radius, 13px text, and at least a 44px touch target. At narrow widths it becomes icon-only while retaining `aria-label="Rules"` and the same touch target.
* **Room code hero:** the code is large JetBrains Mono, letter-spaced, and click-to-copy; a brief inline **Copied** confirmation appears under it (no toast). A small **connection dot** (green connected / amber reconnecting) replaces the old "connected" text; a real drop also shows a **Reconnecting…** label.
* **Players list:** one row per member — a neutral monochrome avatar circle (first letter), the name, a **Host** badge, and a **You** badge for the viewer, plus an **Away** badge when applicable. New members animate in and leavers fade out. Spectators live in a collapsed-by-default **Spectators (n)** group.
* **Your name:** edited inline (Edit → input → Save/Cancel) rather than in a separate section. A rejected rename shows the server's message inline under the field and keeps the current name. The unique numbered `Player N` default behaviour is unchanged.
* **Role switch:** a two-option segmented control (**Player** / **Spectator**) built as an ARIA radiogroup. Both options are always enabled, at least 44px tall, with arrow-key navigation; selecting the current role is a no-op. It sends `setRole`.
* **Host controls (host only, one panel):** a **Turn timer** slider (15–180 s, step 5) paired with a fixed-width mono numeric input (`seconds`, 15–180, default 60). The slider sends on release and the input sends on Enter/blur; both clamp to 15–180, and an invalid/empty value falls back to the authoritative value with an inline error if the server rejects it. **Start game** is the primary white full-width button, disabled with a one-line reason when there are fewer than two players, more than ten players (`Up to 10 players can start a game. Move extras to Spectator.`), or the connection is down. Every non-host row, including spectators, has a 44px actions button with **Make host** and **Kick**, each requiring an in-menu two-step confirm. Non-hosts instead see **Waiting for host to start** with an animated dots indicator.
* **Leave room:** a ghost button at the bottom. It sends `leaveRoom`, waits for the server's `left` confirmation, then returns home; it never navigates before confirmation.
* **Room not found** and **Reconnecting…** keep their exact distinct behaviour (a missing room never shows reconnecting). A missing room renders a centered card offering **Create lobby using the entered code** and **Return home**.
* A subtle floating trio of decorative cards sits above the panel, echoing Home.
* Player list updates in real time as members join/leave; names stay unique (whitespace/case-insensitive) and default to `Player 1`, `Player 2`, …
* Player and spectator roles are selectable in the lobby. There is no configured capacity limit while people join; a game can start only with 2–10 players. Spectators may join an active game and see only public Tables.
* **Rename room** is intentionally omitted: the protocol has no rename-room message and the redesign is presentation-only. Every other host control is present.

### 3.3 Game Board View (`/game/:code`)
* **Top bar (sticky):** a small `3EAL` wordmark, a mono room-code **chip**, the **connection dot**, and **Players** (host only), **Rules** (everyone), and **Leave** (everyone) controls. On narrow screens the controls collapse to icons with accessible labels. The bar stays above the notice stack and modals.
* **Notice stack:** one fixed, non-modal column directly under the top bar (max width ~640px) for host rejoin requests, the appeal prompt, and the waiting-on-a-decision notice. The wrapper ignores pointer events so the board stays usable; each notice re-enables them. It sits below the top bar (`z-30` vs `z-40`) and never covers the top-bar controls.
* **Turn banner (below the top bar):**
  * Left: an explicit **"Your turn"** or **"{Name}'s turn"** with a phase chip (**Main** / **Interrupt** / **Paused**). The active player's identity never rests on the name alone; if legacy data contains duplicate names, the banner says it is *another player with that name*.
  * Right: the turn timer as a thin progress bar plus a mono `Ns` (the bar grows to a gentle pulse under 10s), the mono `Deck n` chip, and — for the host — **Pause** (or **Resume** while paused). The timer is not rendered after the game ends.
  * While an interrupt is open the turn timer is marked **Turn paused** and the 30-second appeal timer is shown separately.
  * While paused the banner reads **Game paused by host** and every countdown shows its frozen value.
  * A transient interrupt result (for example "STEAL was appealed.") appears here for five seconds, keyed by the server's result timestamp so a reconnect or reload does not show it again.
  * The viewer's own area and the banner get a soft white ring/glow when it is their turn.
* **Players rail:** a horizontally scrollable, snap-to-panel rail under the banner (a grid at `md` and wider) so every player's Table is reachable by swiping without scrolling the page. The rail lists every player in the room's fixed `players` seat order — the rail never reorders or rotates per turn, and the viewer's panel sits at their real seat. The active player is shown with a **Turn** badge plus the existing ring emphasis (never colour alone); away players keep their seat, dimmed with an **Away** badge (their turns are skipped by the turn rotation).

Compact panels are about 82vw wide (capped at 300px) and leave the next panel peeking in; the rail adds horizontal padding and scroll padding so the first and last panels are never clipped, uses `scroll-snap-type: x proximity`, `scroll-snap-align: start`, `overscroll-behavior-x: contain`, and `touch-action: pan-x pan-y`. Mini Table cards also allow `pan-x pan-y`, so a swipe that starts on a card still pans the rail.

Each panel shows the player's name, the connection dot, and a mini `xs` Table — revealed slots face-up with the eye badge, concealed slots as the generic card back, empty slots as faint dashed outlines — in authoritative server slot order. Tapping an opponent's name opens a larger view of their Table for reading cards (the host's **Kick** lives inside the host-only overflow menu in that modal). The viewer's panel additionally carries a **You** badge; it is not a button or a focus stop, tapping it does nothing (no modal, no Make host/Kick menu), and it is never a target for STEAL or REVEAL — the viewer is excluded from that target list, and CONCEAL still selects from the viewer's own revealed cards in "Your Table", never from the rail. The viewer's mini Table shows only the public view: concealed cards appear face-down even though "Your Table" below shows them face-up, so no concealed identity leaks into the rail.

On mobile the rail scrolls the active panel into view on first load and whenever the active player changes (the container only — never `scrollIntoView`, which can move the page — smoothing is dropped under `prefers-reduced-motion`, and there is no horizontal page scroll at 360px). Spectators see every player panel as before, with no "You" panel. No card counts, set progress, or Hand information appear anywhere in the rail.

  * *No card counts or set progress:* card counts and set membership are intentionally not displayed; the rail shows only public Table cards.
* **Your area:**
  * **Table:** the visual hero — a centered 3×3 grid (`md` cards on desktop, `sm` on narrow screens). Header **"Your Table"** with no card count. Empty slots are dashed rounded outlines with a subtle `+` on hover/tap. A small info control reveals "Tap two slots to swap · drag to rearrange (local only)" in a popover, plus a one-time dismissible first-use hint. Set-progress hints are intentionally absent (see 2.1). Steering hint: the board never relies on a tiny line of text.
  * **Hand:** a dock. Portrait mobile fixes it to the bottom as a horizontally scrollable row with a 44px Show/Hide handle; desktop places it beside the Table. The fixed mobile dock is measured with a `ResizeObserver` and the board reserves exactly that height plus a small gap as bottom padding, so the whole Table and the contextual Move buttons can scroll clear above it. Header **"Your Hand"** with no card count. The empty state is a single subtle line. Action cards are grouped to the right behind a small **Action** divider; Normal/TEAL cards sit left of it with the hint "returns to deck at turn end".
  * **Controls:** an "End turn" primary button sits with the Hand header, and the contextual **Move Selected to Table / Move Selected to Hand** buttons appear (just under the Table) only when a card is selected and the action is legal — otherwise hidden. Pending ("Submitting move…"), confirmation, and inline recoverable errors are shown exactly as before (4.4).
  * Selected/dragging ring and eye-badge placement are unchanged (2.3).
* **Center area:** no draw or discard pile graphics. The remaining deck count stays in the turn banner; all discarded cards shuffle straight into the deck.
* **Player Areas:** rendered in the players rail and in the per-opponent Table modal; player Hand counts and contents are hidden.
* **Game over:** the Game Over panel moves to the top of the board, directly under the top bar, and the page scrolls to it, focuses its heading, and announces the winner. The title reads **Game over** with **"{Name} wins"**, the three winning sets render as three labelled groups of three cards (all face-up, eye badges suppressed), with a subtle card-pop animation (off under reduced motion). The host sees a primary **Return to Lobby** button; everyone sees **Leave Lobby**. Rematch and Main Page are gone. The Tables and Hand remain visible below, with server-bound actions disabled but local Table rearrangement still working.
* **Players overlay:** accessible from the top bar to the current host only; it closes automatically if host ownership transfers. Rows include every player and spectator, with names and role/presence badges only; no Table or Hand counts are displayed. Every non-host row has a 44px actions button. Its anchored 150px menu offers **Make host** and **Kick** with icons; choosing either replaces the menu with a two-button confirmation. Arrow keys navigate menu items; Escape and outside click close the menu and restore focus to its trigger. The per-opponent Table modal uses the same host-only menu for Make host and Kick. Rules open from the top bar, not the Players overlay.

### 3.4 Rules and Players Overlays
* **Rules Page:** One shared visual component (`RulesOverlay`) opened from Home's **Rules** button and the in-game top-bar **Rules** control; it looks identical in both places. The header uses a bordered, transparent icon **close** button at least 44px square, and Escape also closes it. Content is visual-first and text-last — roughly 100 words of copy excluding card faces, with every caption six words or fewer and no paragraphs. Sections, in order: **Goal** (a mini 3×3 Table whose rows are visually grouped as three sets of three, caption “Build 3 sets of 3 on your Table.”); **Valid sets**, the centrepiece — one panel per valid pattern (**Same colour**, **Same number**, **Same shape**, and the **TEAL wild** example), each drawn with real card components at the `rules` size, a text chip naming the shared trait, and a one-time pulse mark, all behind `prefers-reduced-motion`; **Card types** (each named above its card — Normal / Teal Wild / Action — with mono count chips `175` / `3` / `40`; the Normal caption is generated from the deck constants as “5 colors, 7 numbers, 5 shapes.”); **Action cards** (all four real action cards, each with a caption of six words or fewer and an accurate APPEAL-eligibility badge — any opponent can appeal CONCEAL, the target can appeal STEAL/REVEAL, and a countered player can appeal an APPEAL — with the action name shown once on the card face and never repeated in the caption); **Your turn** (four icon steps Draw → Play → Act → End with three-word captions, plus the mono line `60s per turn`); **Hidden vs revealed** (a revealed card with its eye badge beside a face-down card back); and **Quick facts** chips, including the corrected rule that *all* unused Action cards stay in Hand until played. Two columns on wide screens and one on mobile; example cards are static and non-interactive, carry no eye badge or selection outline (the eye badge appears only in the Hidden-vs-revealed example), and never list colours or hex codes. The shared-trait mark is never colour-only, and each example carries an `aria-label` describing it in words. The former red-✕ **Nothing matches** counter-example has been removed, leaving only the four valid patterns.
* **Players Page:** Summary list showing names and role/presence badges, with a close icon to return. No Table or Hand counts are displayed. The overlay is host-only and closes if host ownership transfers. Non-host rows, including spectators, can be made host or kicked through the shared two-step actions menu.

---

## 4. Interaction Patterns

### 4.1 Card Selection & Rearrangement (Table only)
1. **Tap-to-Move:** Tap a Table card to select it (glow highlight appears).
2. Tap another Table slot (empty or occupied) to move/swap the card there.
3. Tap the same selected slot again to cancel the move.
4. **Drag-and-Drop:** Drag a Table card and drop onto another Table slot to swap/move. The dragged-card preview follows the pointer.
5. Both methods work at any time (equivalent availability), allowing arrangement outside of a specific phase.
6. The changed Table order updates locally without a server request. Other players continue to see the authoritative card identities and do not see local rearrangement.

The local layout is keyed by **card ID**, never by array index, so an incoming authoritative snapshot cannot wipe the player's arrangement. Merging a snapshot keeps a card that still exists in its current slot; a card that no longer exists drops out of the layout; and a new card takes the first empty slot, or the specific slot chosen for a Hand-to-Table placement. The layout is never reset to the server order. A Table-to-Table move is purely local — nothing is sent to the server.

Hand-to-Table placement is a game action and is validated by the server. With fewer than 9 Table cards, move a selected Normal/TEAL card to a chosen slot; dropping on an occupied slot inserts the card there in the local Table layout. With 9 cards, select a Table card and move the selected Hand card, or drop on its slot; the cards swap zones. Normal/TEAL cards left in Hand are shuffled back into the deck at turn end; unused Action cards remain in Hand.

Cards can be dragged directly between Hand and Table as well as moved with the selection buttons. Dragging a Hand card onto a particular Table slot chooses its placement. Dragging a Table card within the Table changes only local display order.

After the winner and winning sets are shown, **Return to Lobby** opens the same room's live lobby view. It is host-only; everyone else waits for the host or uses **Leave Lobby**.

### 4.2 Action Card Targeting
1. Play an action card (CONCEAL/STEAL/REVEAL) from Hand.
2. **CONCEAL:** Opens overlay showing only the player's own Revealed Table cards (Normal or TEAL). Click to select target.
3. **STEAL:** Opens overlay → Step 1: Select target player from list (never the viewer). Step 2: View opponent's Table grid. Revealed cards show their true face — click directly to target. Concealed cards show a face-down back — click a slot to target it blind (you won't know what it is until the steal resolves).
4. **REVEAL:** Opens overlay → Step 1: Select target player. Step 2: View opponent's Table grid — only Concealed slots are clickable; Revealed cards are dimmed/disabled (revealing an already-Revealed card has no effect). Because every Table starts revealed, when no opponent has a concealed card the step indicator instead shows a clear disabled-state message ("No concealed cards to reveal yet…") with **Cancel**; the server likewise rejects the play without consuming the action card.
5. Visual feedback: Targetable cards/slots highlighted with white outline and yellow glow indicator.
6. Confirmation: Selection immediately submits the action to the server, which opens the Interrupt Phase if the action is eligible for appeal. Cancel button available to back out before confirming.
7. A stolen card keeps its Revealed/Concealed state after moving to the new owner's Table.
8. **Targeted-card cue:** the target's own Table highlights the target by card ID with the single per-background selection ring and a centered white **Targeted** chip; both clear when the interrupt resolves. For CONCEAL, the actor's public revealed card is highlighted on the actor's and other players' boards. No concealed identity is exposed to the actor, an uninvolved player, or a spectator.
9. **Presentation:** targeting stays on the live board rather than behind a blocking modal. Selecting a CONCEAL/STEAL/REVEAL card shows a slim, non-blocking step indicator above the Table — **"1 Choose player → 2 Choose card"** — with a visible **Cancel**; targetable cards get the white-outline + yellow-glow treatment from 2.3 and illegal ones are dimmed. The viewer is excluded from the "Choose player" step: their own seat is never offered or highlighted for STEAL or REVEAL, and CONCEAL still selects from the viewer's own revealed cards in "Your Table", never from the rail. The board is deliberately *not* covered, because local Table rearrangement must keep working during an action flow (it never contacts the server). A separate per-opponent Table modal (opened from the players rail) is used for reading an opponent's Table.

### 4.3 Interrupt / Appeal Chain Flow
1. When CONCEAL, STEAL, or REVEAL is played, the server opens the first interrupt link for **30 seconds**.
2. Players who are both eligible *and* currently hold an APPEAL card see a **Play APPEAL?** notice in the top notice stack with **APPEAL** / **Pass** options:
   * STEAL / REVEAL → the single targeted opponent, if they hold one.
   * CONCEAL → each opponent who holds one, independently, each with their own notice.
3. Everyone else — non-eligible players, the acting player, and any eligible opponent who simply doesn't hold an APPEAL card — sees the same small, non-blocking "waiting on a decision…" notice in the same stack. Nobody is shown a notice they can't act on, and the app never indicates *who specifically* was asked, since that would reveal who holds an APPEAL card.
4. An **APPEAL** does not resolve the action immediately: it opens a counter-link for the player whose action or appeal was just countered. The actor answers the first APPEAL, the first appealer answers the counter-APPEAL, and those two alternate indefinitely with no depth cap. Later prompts are titled **Appeal their APPEAL?** and name what was countered ("Alice appealed your STEAL." or "Bob appealed your APPEAL."). Only the eligible responder is shown the APPEAL face just played against them; everyone else sees only the public chain depth, never who still holds an APPEAL.
5. The prompted player may **Pass** or, if they hold no APPEAL, the server auto-passes. Passing ends the chain.
6. Each link gets a fresh 30-second window; the prior link's countdown is replaced and the turn timer stays paused for the whole chain.
7. When the chain ends, parity decides the original action: an odd number of APPEALs cancels it, an even number (including zero) resolves it. The original action card and every APPEAL in the chain are shuffled back into the draw deck together. Expiry on the first link is shown as expired and still resolves the action; later-link expiry follows parity.
8. **Presentation:** the prompt is a single-row, non-modal panel in the shared top notice stack under the top bar (`z-30` below the bar's `z-40`). Its wrapper ignores pointer events and the opaque `#141414` panel re-enables them, so the board remains usable. The centered panel is at most 600px wide, with a 2px white border, 16px radius, and 14px × 16px padding. It contains, left-to-right, the targeted `sm` card (64×90px) with a 3px white ring on the first link, or the just-played APPEAL face on a later link; the prompt title and its explanation; a public **Appeal chain: n** depth label on later links; one 56px ring countdown with a 4px stroke and JetBrains Mono seconds; and vertically stacked 96px **APPEAL** / **Pass** buttons, each at least 44px tall. The prompt does not overlap the turn banner's text. While paused, the buttons are disabled and relabelled **APPEAL (Paused)** / **Pass (Paused)**, and the ring freezes. Everyone else sees the same opaque panel with "Waiting on a decision…", the public chain depth when above zero, and mono seconds, but no buttons or information about the target or APPEAL holders.
9. Short interrupt results appear for five seconds in the turn banner, keyed by `resolvedAt` and suppressed after a reload/reconnect. Wording distinguishes the parity: "STEAL was appealed." for an odd chain, "STEAL went through after an appeal was countered." for a two-link chain, and "STEAL went through after appeals were countered." for longer even chains (with a separate sentence when the stolen card went to the actor's Hand).

### 4.4 Your Turn Popup
* At the start of each turn, including turn 1, the active player sees a non-modal **Your turn** panel for exactly five seconds. It appears and disappears instantly with no animation; it is centered under the top bar in its own `z-30` fixed region. The panel is 300px wide (max viewport width minus 24px), `#141414`, white 2px border, 16px radius and padding, with centered 34px medium text.
* Above the text is an `aria-hidden` row of three 24×34px cards in Rose, Teal and Periwinkle with 6px gaps and 8px below. There is no subtitle or bottom rule.
* A transparent 44px square **X** button in the top-right (accessible label **Dismiss**) and Escape dismiss it. The wrapper ignores pointer events; the panel re-enables them. It is not modal and adds no screen-reader announcement; the existing turn announcement remains the single source.
* The popup is keyed by turn number and room/player in `sessionStorage`, so reloads/reconnects never re-show it during that turn. It does not start while paused; a pause freezes the remaining duration. An open appeal hides it for the rest of that turn, so the two notices never stack.

### 4.5 Turn Transitions
* Smooth visual transition between phases.
* Clear indicator of whether it is **your** turn or another player's turn; never rely on names alone to identify the active player. If legacy room data contains duplicate names, explicitly indicate that the active player is another account with that name.
* Automatic draw at the start of each active turn.
* There is no client heartbeat. The Worker starts a 60-second away deadline when a WebSocket close/error marks a player disconnected; the Durable Object alarm marks them away and skips their current/future turns. A throttled tab whose socket remains open is not detected as disconnected. A seat is never forfeited — it is held until the game ends. Seat recovery uses a host-approved request by a unique name, with spectator fallback on decline/timeout.
* Deck-shuffle feedback when cards return to the draw deck.
* Every server-bound action immediately shows a pending state (for example, “Submitting move…”), prevents duplicate submission of that action, and then shows confirmation when accepted or a clear error if rejected. When an action is waiting on another player or a server timer, explain that wait separately from request submission.

### 4.6 Pause & Resume
1. The host sees a **Pause** control in the turn-status area during play. Activating it sends a `pause` intent; the server is authoritative about whether it is allowed.
2. While paused, every player and spectator sees a **Game paused by host** banner. The host's control changes to **Resume**; non-hosts never see Pause or Resume.
3. Countdowns stop ticking and display their frozen values (e.g. "Paused · 30s frozen", or "timer frozen" when the frozen value is unknown). The phase label reads "Paused".
4. Game controls are disabled — the acting player cannot play cards, move cards, or end the turn, and the server rejects such attempts with "Game is paused".
5. An open appeal notice stays visible in the top notice stack, but its buttons are disabled and relabelled **APPEAL (Paused)** / **Pass (Paused)**. The current link's frozen remaining time is shown, and the chain resumes from that link.
6. Local Table rearrangement keeps working while paused, because it never contacts the server.
7. Resume sends a `resume` intent; the server recomputes every deadline and play continues from the frozen remaining times. The game never auto-resumes.

---

## 5. Responsive Design

The board is driven by the breakpoint `md` (768px): below it the layout is the portrait/compact arrangement, at and above it the desktop arrangement.

* **Desktop / landscape:** Table on the left, Hand dock on the right; the players rail runs across the top as a grid. Everything (Table, Hand, controls, and every player Table) fits without page scrolling in a 2–4 player game.
* **Mobile / portrait (down to 360px):** compact top bar, the players rail scrolls and snaps horizontally with the next panel peeking, the Table uses `sm` cards and scales to the viewport width, and the Hand is a fixed bottom dock with the controls in its header and a 44px Show/Hide handle. There is no horizontal page scroll. The dock's measured height is added as scrollable bottom padding, so the full 3×3 Table and any contextual Move buttons always scroll above it instead of being covered.
* **Touch targets:** ≥ 44px everywhere (buttons, slots, appeal buttons, icon buttons).
* **Tablet:** falls between the two — same `md` rule, side-by-side in landscape and stacked in portrait.

---

## 6. Accessibility

* **Color Contrast:** All text meets WCAG AA on dark background.
* **Focus States:** Visible white focus rings for keyboard navigation (`:focus-visible` is the single white accent; never a card colour).
* **Keyboard:** full tab order; **Escape** closes every overlay; focus is trapped inside a modal (`useDialog`) and restored to the previously focused element on close.
* **Screen Readers:** Semantic HTML and ARIA labels for card states and actions. Table-slot labels include revealed/concealed state and the card identity; the eye icon carries `aria-label="Revealed to all players"`; the selection ring is decorative only. Turn changes, interrupt open/close, pause/resume, and errors are announced through an `aria-live="polite"` region built into the board.
* **Never colour-only:** the active turn uses a ring plus the explicit "Your turn" text, and away/connection state uses a dot plus a badge/label.
* **Reduced Motion:** every new animation is `motion-safe:`-gated and additionally disabled by the global `prefers-reduced-motion` rule.
* **Color-blind mode:** the glyph/pattern/label treatment from 2.1 is preserved across all card sizes.

---

## 7. Implementation Status

| Component | Status |
|-----------|--------|
| Card Components (Normal, Action, TEAL) | ✅ Implemented (TEAL word centered; no stars) |
| Table Grid Layout (3×3) | ✅ Implemented |
| Starting Table cards revealed | ✅ Implemented (the engine deals `revealed: true`; owner, opponents, and spectators all see the three cards, with the eye badge on the owner's Table) |
| Starting Action cards | ✅ Implemented (one each of CONCEAL, STEAL, REVEAL, and APPEAL dealt into every Hand before the Table cards; 2–10 player start cap) |
| Hand Layout and turn-end cleanup | ✅ Implemented (Normal/TEAL cards recycled; Action cards retained) |
| Card Rearrangement (Drag-and-Drop + Tap-to-Move) | ✅ Implemented locally; not server-synchronized |
| Unique Lobby Player Names and Numbered Defaults | ✅ Implemented |
| Pending / Confirmed / Failed Server Action Feedback | ✅ Implemented (pending shown while awaiting the server, duplicate submits blocked, then confirmed or a clear error) |
| Hand/Table Move Pending Feedback | ✅ Implemented (Hand↔Table moves show pending, block duplicates, then confirm or surface the server error) |
| Configurable Turn Timer (15–180 s) | ✅ Implemented (host sets it in the lobby; default 60 s) |
| Hidden Opponent Hand Contents | ✅ Implemented (only the viewer's own cards are visible; no Table or Hand counts are rendered) |
| In-game Table and Hand counts | ✅ Removed from the board, players rail, and Players overlay; `Deck n` remains |
| Game Over Winning Partition | ✅ Implemented (the engine's three validated sets render as the Game Over grouping) |
| Game Over placement and exit | ✅ Implemented (top of board, scroll/focus/announcement, timer hidden, host **Return to Lobby**, everyone **Leave Lobby**, no Rematch) |
| Card Glow Effect / Revealed Eye Icon | ✅ Implemented (single per-background selection ring — teal on white/Periwinkle cards, white elsewhere; dark eye badge, hidden on Game Over) |
| Home Wrong-Code Flow (exists probe + atomic create-with-code) | ✅ Implemented |
| Lobby "Room not found" vs "Reconnecting…" | ✅ Implemented |
| Host Pause / Resume (frozen timers, disabled controls) | ✅ Implemented |
| Host transfer and Players actions | ✅ Implemented (host-only transfer to connected players or spectators; row menus offer Make host / Kick with two-step confirmation; prior host keeps their seat and loses host controls) |
| Players overlay and host management menus | ✅ Implemented (host-only overlay lists players and spectators without counts; per-row and per-opponent menus provide Make host / Kick) |
| Shared top notice stack | ✅ Implemented (host rejoin requests, appeal prompt, and waiting notice; fixed under the top bar, never covering its controls) |
| Role segmented control | ✅ Implemented (ARIA radiogroup, arrow-key navigation, ≥44px, current role is a no-op) |
| Turn timer slider + numeric input | ✅ Implemented (15–180 s, default 60, commit on release/Enter/blur, inline rejection error) |
| Game Board Layout (responsive Table/Hand split) | ✅ Implemented |
| Shared Design System (tokens + `Panel`/`Button`/`Chip`/`Badge`/`IconButton`/`ConnectionDot`/`SpinnerDots`) | ✅ Implemented; reused on Home, Lobby, Game, and Rules |
| Fonts (Outfit + JetBrains Mono, tabular figures) | ✅ Implemented via `@theme` tokens with system fallbacks |
| Lobby Redesign (code hero, players/spectators, inline name edit, role switch, host controls, waiting state) | ✅ Implemented |
| Players rail + per-opponent Table modal | ✅ Implemented (fixed seat order including the viewer's panel; mobile snap rail with peeking panels, padded first/last panels, pan-friendly minis; desktop grid; the viewer's panel shows the public view of their own Table, is not a button or focus stop, and is never a STEAL/REVEAL target; mini `xs` Tables show no opponent set progress) |
| Viewer's panel in the players rail | ✅ Implemented (`You` badge via `Badge`, fixed seat order at the viewer's real seat, not interactive, never a STEAL/REVEAL target, public view of own Table with concealed cards face-down, active panel auto-scrolls into view on mobile) |
| Targeted-card private view and highlight | ✅ Implemented (`you.interruptCard` is filtered by role; first-link targets see a card-ID highlight and non-colour-only Targeted chip; later links show the played APPEAL face only to the countered responder) |
| Appeal prompt in the notice stack | ✅ Implemented (opaque single-row panel, target card or played APPEAL face, fresh 30s ring per link, APPEAL/Pass, public chain-depth label; paused labels per 4.6) |
| Alternating APPEAL chains | ✅ Implemented (actor/first-appealer alternate indefinitely; parity decides the action; auto-pass; chain cards held out of play and shuffled back together) |
| Mobile Hand dock clearance | ✅ Implemented (dock height measured with `ResizeObserver`; board bottom padding keeps the full Table and contextual Move buttons scrollable above the dock; 44px Show/Hide) |
| Your turn popup | ✅ Implemented (active player only, instant five-second display, dismissible, pause-aware and suppressed for the same turn after reload) |
| End turn button variant | ✅ Implemented (rose fill with black text while enabled; grey disabled state; used only for End turn) |
| Motion vocabulary (draw, shuffle, steal, banner crossfade, active pulse) | ✅ Implemented behind `motion-safe` + `prefers-reduced-motion` |
| Accessibility pass (aria-live announcements, focus trap + restore, Escape) | ✅ Implemented; full assistive-technology audit remains |
| Deck/discard presentation | ✅ Pile graphics removed; discards recycled directly into the deck |
| Phase Indicator | ✅ Implemented |
| Action Targeting UI (revealed-direct / concealed-blind) | ✅ Implemented |
| Interrupt/Appeal Pop-up (multi-responder, 30s per link) | ✅ Implemented (later links alternate responder and show chain depth) |
| Home View Rules Button | ✅ Implemented (close button styled as a bordered icon control) |
| Lobby Rules Button | ✅ Implemented (ghost button beside Lobby; shared Rules overlay, Escape close and focus restore; icon-only label on narrow screens) |
| Visual Rules overlay with set examples | ✅ Implemented (one shared `RulesOverlay` for Home and in-game; static `rules`-size set/action examples, ≤6-word captions, Normal caption derived from deck constants, accurate APPEAL badges, no colour-only cues) |
| Lobby/Home Views | ✅ Implemented |
| Mobile Responsive | ✅ Responsive layout and tap targets implemented (snap players rail at 390px; measured Hand dock with no Table overlap at 390×844); manual device matrix remains |
| Accessibility | ⚠️ Semantic labels, focus-visible styling, and reduced-motion behavior implemented; full assistive-technology audit remains |

---

## 8. Asset Requirements

* **Card Back Design:** Generic pattern for face-down cards — ✅ implemented (2.4): near-black panel, hairline diagonal pattern, inset frame, faint `3EAL` monogram.
* **Shape Icons:** SVG paths for Circle, Triangle, Square, Pentagon, Hexagon.
* **TEAL Label:** the word TEAL is rendered in black at the card center.
* **Eye Icon:** for the Revealed indicator.
* **Action Card Icons:** Optional small icons for each action type.
* **Sound Effects:** (Future) Draw, play, discard, win, appeal sounds.