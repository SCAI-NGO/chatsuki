# Closed groups on one instance: design

- **Date:** 2026-12-23
- **Version:** to be set; nothing of it is in 0.1.0
- **Status:** Accepted in its main point: accounts live in Hestia (Chris, 2026-12-23). The calls in §11 can still be corrected
- **Asked for by:** Chris: Chatsuki must work for several people, "because there will be closed groups of users that share an instance". Chatsundere's administration and invitations are to be the model, if they fit.
- **Read for it:** Chatsundere at `0fab153` (`apps/auth-service`, `apps/admin-client`), Hestia at `498ef8a` (design, ADRs, `apps/core`, `packages/vault`), the storage and vault key designs of 22 and 23 December

## 1. What it is for

A few people who know each other (a family, friends, a club) use one server that one of them runs. They share the server and nothing else.

**Goals**

- Nobody gets an account without an invitation.
- Whoever runs the server can let people in and out, and **can't read anybody's data**, not even by resetting a password.
- Each person's personas, chats, vaults and models are theirs alone.
- Chatsuki still works without a server, and for one person nothing gets harder.

**Not goals:** sharing vaults, personas or models between people; open sign-up; several organisations on one server; roles beyond admin and member; e-mail.

## 2. Where we stand

Chatsuki 0.1.0 is a set of files. Everything a person makes is in their own browser, under a key of their own. A group can use one address today, and nobody sees anything of anybody. What it can't do is **keep a person's data on several devices**, and that is where accounts begin: an account says whose sealed data the server stores and to whom it hands it out. It opens nothing.

So accounts belong to the server that stores the data. The app itself needs no door: its files are public, and hold nothing.

## 3. Where accounts live

| | A. In Hestia | B. In a server of Chatsuki's own | C. Nowhere |
|---|---|---|---|
| How | Chatsundere's invitations and administration are ported into Hestia, whose design plans them as "Pro Mode". Chatsuki connects to it | A new service beside Chatsuki with accounts and storage, taken from Chatsundere | Each person brings their own storage; a reverse proxy or a private network keeps strangers out |
| For | Built once. Hestia has the OPAQUE sign-in, the tables for people and roles, sessions, sealed storage and "sign out all others" already. Every other app on Hestia gets groups too | Independent of Hestia's schedule | Nothing to build |
| Against | Groups come when Chatsuki talks to Hestia, not before | Sync, storage, relay and sign-in a second time, with a second audit. [ADR 0001](../../adr/0001-the-first-version-has-no-backend.md) avoided exactly that | Every member sets up a backend. For a family that is the end of it |

**Decided by Chris, 2026-12-23: A**, as recommended. Chatsuki stays without a server of its own, and "several backends" stays true: a group needs Hestia, a person alone can use any of them. The Cloudflare package and a synced folder know one secret for one person, so they can't serve a group.

## 4. What comes from Chatsundere

**The way it works fits. The way it treats keys doesn't.**

| Chatsundere | Here |
|---|---|
| Accounts by invitation only; one use, expires after 1, 7 or 30 days, can be withdrawn | **Taken over** |
| Link and QR code; the secret stands after the `#`, so it never reaches a server's log; the server keeps only a hash of it | **Taken over** |
| Optional suggested username | **Taken over** |
| Admin suspends, reinstates, deletes, changes roles; access ends at once; nobody suspends themselves | **Taken over** |
| Confirming with the password before an invitation is made | **Taken over**, and for every other change to people as well |
| Log of administrative acts | **Taken over**, for acts on people only. It keeps no sign-ins |
| **The master key lies on the server, wrapped with a key from the OPAQUE sign-in** | **Not taken over.** Whoever breaks or guesses the password would have the data. The vault key is random and never touches the sign-in; the server decides who may fetch, not who can read |
| The recovery key resets the password and opens the data | **Split in two**, see §6. It follows from the line above |
| The admin sees each person's last sign-in, their sign-in methods and those methods' names | **Left out.** The admin sees name, role, state, day of joining and space used |
| Note and issuer's name on an invitation | **Left out.** The server would keep in plain text who is who |
| A code of ten characters to type | **Left out.** A link with 256 random bits needs no counting of attempts |
| One primary admin, with a ceremony to hand over the role | **Simpler:** admins are equal, and the last one can't be removed, suspended or demoted. If all are locked out, whoever has the server makes a new link on its command line |
| An administration app of its own; PostgreSQL and Redis | **Not needed.** One page, "People", among Hestia's own pages; Hestia's database |

Chatsundere's code is a template rather than something to copy: it sits on another database and on OPAQUE 0.9, Hestia on 1.1. Its test cases for used, withdrawn, expired and simultaneous invitations come along.

## 5. Joining

**The admin** opens Hestia › People › "Invite", picks how long the link holds, and gets a link and a QR code, shown once.

**The new person**

1. opens the link. Hestia's page says whose server it is, and asks for a username and a password.
2. presses "Open Chatsuki". The operator has set the app's address once; the server's address comes along, so nobody types one.
3. lets Chatsuki in, with one tap on the page Hestia has for that.
4. sets Chatsuki's passphrase, and saves the recovery key.

Somebody who used Chatsuki before keeps what they have: it is uploaded, sealed, after they agree. For further devices the sync code of the storage design applies.

**There are two secrets:** the password for the server and the passphrase for the app. That is the price of the operator not being able to read. The app says in one line what each is for, and **never proposes to use the same one**, because the password is typed on a page the server sends.

**A server without a group** stays as it is: one account, no "People" page until somebody switches groups on.

## 6. When something is lost, or somebody goes

| What happens | Way back | What the admin gets by it |
|---|---|---|
| Password for the server forgotten | The admin makes a new sign-in link for that account. It ends all sessions and access | Nothing readable. An admin who uses the link themselves can delete or withhold, which whoever runs the server can do anyway |
| App passphrase forgotten | Another device, or the recovery key | Nothing |
| All devices and the recovery key lost | None. The app has said so | Nothing |
| A device lost | "Sign out all others", which also changes the key | Nothing |
| A person is suspended | They can't fetch or write. Their devices keep working with what they have | |
| A person is removed | As above; what the server stores of them can still be fetched for 30 days, then it is deleted | |

Removing somebody from the group never takes their data away: every device has a complete copy, and they can go on alone or with another backend.

**Hestia's organisation recovery** (an admin's key that opens members' data) stays off for groups and isn't offered. Chatsuki refuses to connect where it is on, until there is a design for saying so clearly.

## 7. What a group changes for the promise

With one person, the operator is the user. In a group, somebody else is, and two points that were harmless matter:

1. **The operator hands out the app.** They could hand out a changed one that sends the keys away. Encryption can't prevent that; it is the missing "client integrity" of C2Zero ([security architecture](../../security-architecture.md), §5). What helps now: the app never assumes that it comes from the server it syncs with, so **a member can use a copy of Chatsuki of their own**, or one from somebody they trust more, with the group's server. No C2Zero label for a group's instance before this is solved.
2. **The relay for providers that refuse browsers reads along**: questions, answers and the provider's key. On one's own server that is oneself. In a group it is the operator. So for groups the relay is **off until an admin switches it on**, and the app shows at each model which way its requests take: directly, encrypted to one's own computer, or through the group's server, which can read them.

What the operator sees besides: usernames, who joined when, how much each stores, and, if they watch, when somebody writes.

## 8. What it means for Chatsuki's code

Little, and none of it before Hestia is connected:

- **A vault belongs to one account.** On connecting, the account's id goes into the sealed settings. If somebody else signs in later, the app stops and says that this browser holds another person's data, instead of mixing two people's.
- **One browser profile, one person**, as today. People who share a computer use their browser's profiles, which also keep saved passwords apart. A choice of people within the app can be added: the database's name is a parameter already.
- **The server's address can be set for an instance**, in a small file beside the app, so that nobody types it. Without it, everything is as now.
- **Changing the lock must stop changing the vault key** once there is sync ([lock design](2026-12-23-app-lock-and-backup-design.md) §4).

Shell and navigation stay as they are. "People" is a page of the server.

**To settle when Hestia is connected, not here:** Hestia's library encrypts everything itself, in the format of `hestia-vault`, and Chatsuki has a sealed format of its own. One of the two has to go, or everything is encrypted twice. `hestia-vault` works with any backend and has numbered keys, which solves the last point above. Changing is cheap as long as nobody relies on 0.1.0.

## 9. Order

1. Hestia: invitations, people, roles, suspending, removing, the new sign-in link, the page "People", its command line. It doesn't depend on Chatsuki.
2. Hestia's audit, extended by these parts, before anybody's real data.
3. Chatsuki: connecting to Hestia (its own design), with §5 and §8.
4. The relay's rule from §7, together with inference.

## 10. Tests

- An invitation: used twice, by two people at once, expired, withdrawn, made up.
- Every path of the server with another member's identifiers.
- A new sign-in link opens no content: the test holds every byte the server has and fails to open a record.
- The last admin can't be suspended, removed or demoted, not even by two admins at once.
- Suspending ends running access at once, the live signal included.
- Another account in the same browser changes and uploads nothing.
- Without a server, all of today's tests stay as they are.

## 11. My calls, to be corrected

Equal admins instead of one primary; no typed code; no note on invitations; 30 days until a removed person's data is deleted; one person per browser profile; the relay off by default in groups.
