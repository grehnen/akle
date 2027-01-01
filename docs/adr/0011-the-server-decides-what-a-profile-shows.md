# The server decides what a profile shows

Players want to see how their friends are doing, and some want to show anyone. So every account has a profile at `/profil?namn=<username>`, with its statistics and recent daily trips, each shown to nobody, friends or anyone ([#271](https://github.com/grehnen/akle/issues/271)). The server works out what the viewer may see and sends only that, because whatever reaches a browser can be read there, however the page draws it.

- **Accounts from before profiles are asked first.** The privacy notice promised to ask before data is used for something new, and said that friends can't see the streak or statistics. Until the holder answers, others see only the username. Yes puts every item at friends, no puts every item at nobody. Whoever signs up from now on is told in the sign-up text, and starts at friends.
- **Not asked is a missing row** in `profile_visibility`, never a default value. So whatever forgets to ask, such as a sign-up form still open from before, shows nothing.
- **The first answer stays, and items change one at a time.** A device that hasn't heard of the answer can't replace it, and a stale tab can't reopen an item that another device closed.
- **"Anyone" needs no login.** An address that anyone can be given is public in practice, and saying so is more honest than a login that anyone can get. Search engines are asked to leave profiles out: being open to whoever has the address isn't the same as being listed.
- **A hidden item is absent, and nothing says so.** "Not asked", "nobody" and "friends only" give a stranger the same reply. To the holder's friends, a visible "hidden" would be a question to answer. A profile with no item for the viewer says that it is private, never why, and words it about the profile, so that it doesn't read as aimed at the viewer.
- **A friend's reply has the ID their own friends list knows the holder by,** so that _Ta bort vän_ ends the right friendship also when another friend has taken the name since. Nobody else gets one.
- **The current streak is one of the statistics,** as in the game, so one setting covers it and the other figures.
- **Friend requests can be turned off, and the profile says so,** to strangers and to anyone signed out. Unlike a hidden item it explains why something can't be done, and a request that fails without a reason would be tried again. One setting covers requests by username and from the profile, as they are the same request. It is on unless the holder turns it off, for existing accounts too, as that is how it was. The invite link still makes friends at once: whoever has it got it from the holder, or from someone the holder gave it to.
- **A decline stays hidden with requests off.** Whoever has already asked sees the request waiting, declined or not, and isn't told that requests are off. Once taken back, neither can be sent again. The check is in the statement that stores the request, so one can't slip in while the setting is being turned off.
- **Today is Sweden's.** A streak depends on which trip is today's, and the server doesn't know the holder's time zone. It uses the Swedish date, or the holder's latest trip if that is later. For a holder west of Sweden the streak can therefore read 0 from Swedish midnight until they have played the trip that is still today's for them. The viewer's date isn't used, as trying different ones would reveal which trips were won. Recent trips leave out today's.
- **The address is the username,** which players already know each other by. A rename breaks old links, and whoever takes the name next takes them over. The privacy notice says so.
- **Leaderboards link usernames to profiles, in _Vänner_ too.** There they had no underline, as everyone has an account ([ADR 0010](./0010-optional-accounts-own-a-player.md)). Now they have one everywhere, because a link must look like one.

## Considered Options

- **An ID in the address:** survives a rename, but is a second public identifier, and would let anyone follow an account through its changes of name.
- **Deriving the figures in the viewer's browser:** no new server code for them, but it means sending the whole history to someone who may see only a few figures.
- **Storing the holder's time zone:** a streak that is always right, for a new piece of personal data.
- **Columns on `accounts`:** no extra table, but "not asked" would be a value in each of two columns, and an account could be half asked. Whether an account takes friend requests is never unasked, so that is a column there.
- **Pretending that a refused friend request was sent:** tells nobody that requests are off, but leaves them waiting for an answer that can't come.
- **"Anyone" as only those who joined global stats:** sounds narrower, but joining takes one press, so it would promise a protection that isn't there.
- **Showing existing accounts' profiles to friends at once:** more profiles from the start, but it breaks the promise in the privacy notice.

## Consequences

- A profile covers only synced trips, so it can trail a device that hasn't been online.
- The items overlap, and we accept what one gives away about another:
  - Whoever sees the recent trips can count the latest wins in a row, and so often work out the current streak, even when the statistics are hidden. The visibility settings and the privacy notice say so.
  - The statistics include today's trip once it has synced, so whoever watches them can work out today's result, and any other day's, even with recent trips hidden. The privacy notice says so. Daily results are on the public leaderboards anyway.
  - Today is the Swedish date, so for a holder in another time zone the recent trips can include one that is still today's for them.
- Becoming someone's friend now shows them more than a leaderboard does, so the invite link's page says so.
