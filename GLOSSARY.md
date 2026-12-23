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
What a player's own finished daily trips on this device add up to: how many were played, the win, Perfect, hint-free-win and last-10 win rates, the streaks, hints used, and how the results spread over Perfekt, each extra, and each away of a loss.
_Avoid_: My stats, local stats, profile stats

**Pool**:
The results sent by opted-in players for one daily trip, one free-play trip link or one itinerary link; a trip played inside an itinerary counts only in that itinerary's pool.
_Avoid_: Bucket, group, room

**Opt-in** (in the UI: _Gå med_):
A player's one-time choice to send their finished results to their pools, which also lets them see global stats and leaderboards; withdrawing (in the UI: _Lämna global statistik_) deletes the player ID and every result sent, though the daily trips' pools keep counting them.
_Avoid_: Sign-up, registration, consent banner

**Player ID**:
The random identifier a device creates when its player opts in and sends with their results; one per device, with no account behind it, so a second device or cleared storage is a new player; withdrawing deletes it, and joining again makes a new one.
_Avoid_: User ID, account, device ID

**Backfill**:
Sending, on opt-in, every result finished on the device that hasn't yet reached its pool.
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
A pool ranked from best to worst, every opted-in player's first result included and shown under their nickname or as _Anonym_. A free-play trip link's ranks by wins, score and time, an itinerary link's by Standing, and tied results share a rank. A daily trip's ranks by outcome, then fewer hints, then whose result reached the server first; a backfilled result counts as finished when it was sent.
_Avoid_: High score list, ranking, scoreboard

**Nickname** (in the UI: _Smeknamn_):
The name a player chooses to be shown by on every leaderboard, one per player ID; changing it renames every row they already have, and clearing it makes them _Anonym_ again.
_Avoid_: Username, display name, handle, alias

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
The shortest and longest distance a free-play trip may be drawn at; a drawn trip in a draft keeps the range it was drawn from, the builder shows that range rather than the trip, and editing the trip draws it anew.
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
