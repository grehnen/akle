# Åkle

A daily geography game: find a chain of neighboring kommuner from a start kommun to a destination kommun in as few steps as possible.

## Language

**Kommun** (plural _kommuner_):
One of Sweden's municipalities, the unit the whole game is played in.
_Avoid_: Municipality, county, region

**Län**:
One of Sweden's counties; every kommun lies in exactly one.
_Avoid_: County, region, province

**Neighbor**:
A kommun connected to another for gameplay purposes, so a route may pass directly between them: by a land border of any length on **connected land**, by a fixed link, or by ferry when a kommun has no other link. River areas count as land, so a border along or across a river is a land border and an island in a river is part of the land around it. A corner touch, where two borders meet at a single point on connected land, counts as a land border. A land border wholly on an exclave doesn't count; such a pair is a neighbor only through a fixed link or a human's verdict.
_Avoid_: Adjacent, bordering

**Connected land**:
The largest landmass in the OSM coastline plus every landmass reachable from it over public roads, paths or railways, island to island included; a public bridge to an islet connects it. An island in a lake is a landmass of its own.
_Avoid_: Mainland, meaningful land

**Neighbor graph**:
The set of all neighbor pairs between kommuner, the source every route, shortest route and daily trip is computed from.
_Avoid_: Map, adjacency list, network

**Graph version**:
The neighbor graph, kommun names and kommun shapes that apply from a given trip number onward; it never changes once a daily trip has used it.
_Avoid_: Snapshot, release, map version

**Current version**:
The graph version that applies to today's trip number, or before launch day the one trip #1 uses; a free-play trip not pinned to another version is played on it.
_Avoid_: Latest version, newest version

**Fixed link**:
A public road, path or railway crossing the border between two kommuner, over water on a bridge, in a tunnel or over a causeway, or on land, whatever traffic it carries, that reaches **connected land** on both sides, in each kommun's main part rather than an exclave. Only such a qualifying link makes the kommuner neighbors; a private road or driveway, a way whose end reaches no connected land, or a road into an exclave doesn't. A link of several ways qualifies when at least one of them does. Most fixed links join kommuner that are land neighbors anyway; one matters where the land border doesn't count, as over a strait, where there is no land border.
_Avoid_: Crossing, connection

**Dead end**:
A kommun linked to others only by ferry; a route may begin or end there but never pass through it.
_Avoid_: Island, leaf

**Exclave**:
Any part of a kommun's boundary, water included, other than its largest part; an island inside the boundary is not one.
_Avoid_: Enclave, detached part

**Flagged pair**:
A pair of kommuner the graph build can't decide on alone, such as a corner touch, a land border only on an exclave, or a fixed link that doesn't qualify, so a human must give it a verdict.
_Avoid_: Warning, suspect pair

**Verdict**:
A human's committed decision on a flagged pair: keep what the build decided, or override it with a reason and evidence.
_Avoid_: Approval, exception

**Trip** (in the UI: _resa_):
A start kommun and a destination kommun for the player to find a route between.
_Avoid_: Puzzle, level, round, journey

**Daily trip**:
The single trip that every player gets on a given day.
_Avoid_: Daily puzzle, level, round, challenge

**Trip number**:
The sequential number of a daily trip, counting Åkle's launch day as #1.
_Avoid_: Puzzle number, day, index, id

**Schedule**:
The predetermined list of daily trips, one per trip number.
_Avoid_: Calendar, queue, rotation

**Cooldown**:
The number of daily trips after one with a given kommun as start or destination before that kommun can be one again.
_Avoid_: Quarantine, rest period, gap

**Län cooldown**:
The number of daily trips after one with a start or destination in a given län before any kommun in that län can be one again.
_Avoid_: County cooldown, regional cooldown

**Runway**:
How many days of trips the schedule has left: the scheduled daily trips after today's trip number in the earliest time zone.
_Avoid_: Buffer, remaining days, backlog

**Extension PR**:
The pull request the quarterly cron opens to append daily trips to the schedule when the runway runs low; it may be curated by hand before it merges.
_Avoid_: Schedule PR, refill, top-up

**Guess**:
A kommun the player names during a trip; only valid, new kommuner other than the start and destination count.
_Avoid_: Step, move, attempt

**Route**:
A chain of neighbors connecting the start kommun to the destination kommun.
_Avoid_: Path, chain, journey

**Connected**:
Said of a guess linked to the start kommun through an unbroken chain of neighbors that are all guesses; a guess can become connected later, when another guess links it up.
_Avoid_: Reached, linked, on the route

**Shortest route**:
A route with the fewest intermediate kommuner; a trip may have several. In the UI: _Kortaste rutt_, showing the one with the most guesses on it.
_Avoid_: Optimal path, solution

**Distance**:
The number of intermediate kommuner on a shortest route of a trip.
_Avoid_: N, par, length, steps

**Cheapest route**:
A route through the fewest kommuner the player hasn't guessed, with guessed kommuner free; it can be longer than a shortest route. In the UI: _Min rutt_.
_Avoid_: Shortest route (for this), best route, kortaste vägen

**Away** (in the UI: _ifrån_):
How many kommuner the player hasn't guessed lie on a cheapest route; a trip starts with away equal to its distance and is won when it reaches zero.
_Avoid_: Remaining, left, missing

**Guess limit**:
The number of guesses allowed in a trip, set by its distance; unlimited mode has none.
_Avoid_: Max guesses, lives

**Extra**:
How many more guesses a win took than the trip's distance, shown as `+extra`.
_Avoid_: Penalty, over par

**Perfect**:
A win whose every guess lay on a shortest route connected to the start, with no hints used; timeouts don't rule it out.
_Avoid_: Flawless, optimal

**Hint**:
One of three optional reveals a player can take during a trip (in the UI: _ledtråd_); it never costs a guess but rules out Perfect, and adds to a free-play score.
_Avoid_: Clue, help, tip

**Score**:
The number a finished free-play trip earns, lower being better: a win's extra, or for a loss its guesses beyond the distance (none when fewer) plus a multiple of its away, larger for a give-up than for reaching the guess limit, then a cost for each hint and each timeout and a bonus for Perfect; an itinerary's score is the sum of its trips' scores. Time never enters it.
_Avoid_: Points, result, total

**Give up** (in the UI: _ge upp_):
To end an unwon free-play trip before its guess limit, which counts as a loss; it is allowed at any point in the trip, from before the first guess, and never in a daily trip.
_Avoid_: Surrender, quit, forfeit, abandon

**Streak**:
The number of daily trips won on consecutive trip numbers; a loss or a daily trip not finished ends it.
_Avoid_: Run, chain, combo

**Share text**:
The short, spoiler-free summary of a finished daily trip, free-play trip or itinerary that a player copies to post elsewhere; only a daily one carries a trip number.
_Avoid_: Score card, result string

**Personal stats**:
What a player's own finished daily trips add up to: how many were played, the win, Perfect, hint-free-win and last-10 win rates, the streaks, hints used, and how the results spread over Perfekt, each extra, and each away of a loss. They cover the trips finished on this device and, with an **account**, those **synced** from its other devices.
_Avoid_: My stats, local stats, profile stats

**Pool**:
The results sent by opted-in players for one daily trip, one free-play trip link or one itinerary link; a trip played inside an itinerary counts only in that itinerary's pool.
_Avoid_: Bucket, group, room

**Opt-in** (in the UI: _Gå med_):
A player's one-time choice to send their finished results to their pools, which also lets them see global stats and leaderboards. Creating an **account** includes it. Withdrawing (in the UI: _Lämna global statistik_) deletes the player ID and every result sent, though the daily trips' pools keep counting them; an account can't withdraw, only be deleted, with the same effect on its results.
_Avoid_: Registration, consent banner, sign-up (that creates an account)

**Player ID**:
The random identifier a device without an **account** creates when its player opts in and sends with their results; one per device, so a second device or cleared storage is a new player; withdrawing deletes it, and joining again makes a new one. Signing in to an account **merges** it, and the device then acts as the account instead.
_Avoid_: User ID, device ID, account (a different thing)

**Backfill**:
Sending, on opt-in, every result finished on the device that hasn't yet reached its pool. It goes one way, to the pools; **sync** is what goes between an account's devices.
_Avoid_: Import, sync, migration

**Global stats** (in the UI: _Global statistik_):
A pool as its players see it, in its own tab once the trip or itinerary is finished: its distribution and its leaderboard, with a switch between them. A daily trip's opens on the distribution and can step back to any past daily trip; a free-play trip's and an itinerary's open on the leaderboard.
_Avoid_: World stats, community stats, everyone's stats

**Distribution** (in the UI: _Fördelning_):
A pool as a histogram, with how many played: a trip's results over Perfekt, each extra, and each away of a loss, with what share won; an itinerary's over how many trips were won.
_Avoid_: Histogram (for the term), spread, breakdown

**Percentile** (in the UI: _topp X %_):
The share of a daily trip's pool whose result is as good as a player's or better, a loss having none.
_Avoid_: Rank, placement, Standing

**Leaderboard** (in the UI: _Topplista_):
A pool ranked from best to worst, with one result for every opted-in player: their first, which for an **account** is the first to reach it from any of its devices. Each is shown under the player's username or nickname, or as _Anonym_, a username underlined, as a link to its **profile**. A free-play trip link's ranks by wins, score and time, an itinerary link's by Standing, and tied results share a rank. A daily trip's ranks by outcome, then fewer hints, then whose result reached the server first; a backfilled result counts as finished when it was sent.
_Avoid_: High score list, ranking, scoreboard

**Nickname** (in the UI: _Smeknamn_):
The optional name a player without an **account** chooses to be shown by on every leaderboard, one per player ID and not unique: others may have the same, and it may be someone's **username**; changing it renames every row they already have, and clearing it makes them _Anonym_ again.
_Avoid_: Display name, handle, alias, username (an account's)

**Account** (in the UI: _konto_):
An optional identity a player can sign in to on several devices, proved by an email address or a **passkey**. It is one player on every leaderboard, always opted in, with a **username**, a synced history and **friends**; its first result counts in each pool. Playing never needs one.
_Avoid_: User, membership

**Username** (in the UI: _användarnamn_):
The name an **account** is shown by on every leaderboard and found by when others want to be friends, unless it takes no **friend requests**: required, changeable, and unique whatever its letter case, accents (but for å, ä and ö), spaces, hyphens and underscores. Another player's **nickname** may be the same, so leaderboards mark which names are usernames.
_Avoid_: Nickname (for an account's), handle, display name

**Profile** (in the UI: _profil_):
The page about one **account**, found by its **username**, that anyone can open. It always shows the username, and of its **profile items** those the viewer may see. With none to see it says that it is private, but not why.
_Avoid_: Account page (where the holder manages the account), user page

**Profile item**:
One of the two things a **profile** can show besides the username: the **personal stats**, with the current **streak** among them; and how the 10 latest finished daily trips before today's went, never with their guesses. Both cover only **synced** trips.
_Avoid_: Section, field

**Visibility** (in the UI: _Ingen_ / _Vänner_ / _Alla_):
Whom an **account** shows a **profile item** to: nobody, its **friends**, or anyone who opens the profile, with or without an account. Every item starts at friends, but an account from before profiles shows none until its holder has answered whether to.
_Avoid_: Privacy level, sharing, board scope (whom a leaderboard ranks)

**Login code** (in the UI: _kod_):
The digits emailed to an address to prove that whoever asked can read its mail, usable once, for a short time and only in the browser that asked. The right one signs in to the address's **account**, lets the player create it, or makes the address the one of the account they are signed in to.
_Avoid_: Password, PIN, OTP, magic link

**Passkey**:
A key kept by a player's device or password manager that signs in to an **account** without a login code; added once signed in, and never the only way in.
_Avoid_: Password, security key, biometrics

**Session**:
One browser being signed in to an **account**, from logging in until it signs out, is signed out from another device, goes unused for a year, logs in anew or the account is deleted.
_Avoid_: Login (that starts one), connection

**Sync** (in the UI: _synka_):
Bringing the finished daily trips of an **account**'s devices together, so that each shows the same personal stats, and today's trip as finished with its guesses; for a trip finished on more than one, the first game to reach the account stays. A finished game takes the place of an unfinished one of the same trip. Unfinished games, saved games and drafts stay on their device.
_Avoid_: Backfill (that goes to the pools), backup, import

**Merge** (in the UI: _slå ihop_):
Making a device's player part of the **account** it signs in to: where both have a result in a pool the account's own counts, and the two count once from then on. Results the device hasn't sent yet go to the account too, and so does an unfinished daily trip once it is finished. It can't be undone.
_Avoid_: Link, connect, import

**Claimed player**:
A player whose **player ID** has been merged into an **account**; the ID stands for nobody any more, and no other account can merge it.
_Avoid_: Linked player, old player

**Keep apart** (in the UI: _hålla isär_):
To sign in to another **account** than the device last had without merging: the device's own history, unfinished daily trip and player ID are set aside, and come back when it leaves the account. Saved free-play trips and itineraries stay in the device's lists.
_Avoid_: Park, archive, switch profile

**Friend** (in the UI: _vän_):
An **account** another account has agreed with that each may see the other in its **board scope** _Vänner_, and what its **profile** shows friends. It always goes both ways, and either can end it.
_Avoid_: Contact, follower

**Friend request** (in the UI: _vänförfrågan_):
One **account** asking another, by its username or from its **profile**, to be friends. It waits until it is accepted, declined or taken back; the sender isn't told of a decline and still sees it waiting. An account can turn requests to it off: whoever would ask is told so, but those already waiting stay, its **invite link** still works, and it can still ask others.
_Avoid_: Invitation (that is a link), follow

**Invite link** (in the UI: _vänlänk_):
A link an **account** makes that lets anyone signed in who has it become its friend at once, until it runs out, is replaced or is closed. Ending a friendship or declining a request closes one's own.
_Avoid_: Friend request, share link

**Board scope** (in the UI: _Alla_ / _Vänner_):
Whom a signed-in player's leaderboards rank: everyone in the pool, or only themselves and their friends, ranked as if nobody else had played. The distribution always covers everyone.
_Avoid_: Filter, friends list, private leaderboard

**Free play** (in the UI: _Fri resa_):
Playing outside the schedule; it never touches the streak, personal stats or history.
_Avoid_: Practice, training, sandbox

**Mode**:
One of a fixed set of named rule sets a free-play trip is played under: standard, unlimited, timed or tie-breaker.
_Avoid_: Variant, ruleset, settings

**Standard mode** (in the UI: _Standard_):
The default mode, played by the daily-trip rules with no time kept.
_Avoid_: Classic, normal, daily mode

**Unlimited mode** (in the UI: _Obegränsad_):
The mode with no guess limit, otherwise played like standard mode.
_Avoid_: Endless, infinite, free mode

**Timed mode** (in the UI: _Tidspress_):
The mode in which every guess must be made within the thinking time.
_Avoid_: Speed mode, blitz, countdown

**Tie-breaker mode** (in the UI: _Tidtagning_):
The mode in which time is kept, so a win's time can separate equal scores.
_Avoid_: Race, time trial, stopwatch mode

**Free-play trip**:
A trip played in free play rather than taken from the schedule, whether picked or drawn at random.
_Avoid_: Practice puzzle, custom puzzle, random puzzle

**Distance range** (in the UI: _avstånd_):
The shortest and longest distance a free-play trip may be drawn at; a drawn trip in a draft keeps the range it was drawn from, the builder shows that range rather than the trip until asked to show its start and destination, and saving an edit of it on _Slumpa_ draws it anew.
_Avoid_: Difficulty, span, interval

**Itinerary** (in the UI: _resplan_):
An ordered list of free-play trips, each with its own mode, shared as a link.
_Avoid_: Playlist, challenge, set, quiz, pack

**Standing**:
How well a finished itinerary went, compared first by more trips won, then by lower score, then by lower total time on its tie-breaker trips, a lost one counting as five minutes.
_Avoid_: Result, ranking, total, placement

**Draft**:
The itinerary being built in the builder, its title and trips kept on this device until its trips are all removed; removing them all keeps the title, and one made on an older version is dropped.
_Avoid_: Unsaved itinerary, work in progress

**Setup choice** (in the UI: _inställningar_):
The mode, thinking time and distance range last chosen in free play's setup, kept on this device so setup opens on them; a view preference, never a record, that a trip's link doesn't change.
_Avoid_: Settings, preferences, defaults

**Saved game**:
A free-play trip's or an itinerary's game kept on this device under its link, finished or not, so opening the link resumes it or reopens its result; the 100 most recently played trips and 50 itineraries are kept.
_Avoid_: Slot, history, record

**Reveal**:
The moment `Starta` shows a trip's board, its endpoints together with its already drawn map; the trip starts then, and so do its time and thinking time.
_Avoid_: Start screen, unveil

**Time**:
The elapsed real time from a tie-breaker-mode trip's reveal to winning it, including any time the player is away; only a won tie-breaker trip has a time.
_Avoid_: Clock, timer, stopwatch

**Thinking time** (in the UI: _betänketid_):
The whole seconds a player has for each guess in a timed-mode trip, set per trip; it first starts at the trip's reveal, each counted guess starts it again, and it keeps running while the player is away.
_Avoid_: Clock, timer, time limit, shot clock

**Timeout** (in the UI: _tiden ute_):
The thinking time running out before a guess; it adds to the score but uses no guess and doesn't rule out Perfect, and the thinking time starts again.
_Avoid_: Penalty, strike, miss
