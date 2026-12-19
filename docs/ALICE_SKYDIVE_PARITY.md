# Alice for Windows vs. SkyDive — parity list and test cases

Source for SkyDive's features: OpenAI's "Meet Skydive" page (fetched 2026-12-18). SkyDive is Mac-only today
(Windows "soon"), inside the ChatGPT desktop app. Statuses below are honest: **Has** = built and checked on the
real PC, **Built** = built, not yet watched working on the real PC, **Partial**, **Missing**, **Won't** (a safety rule).

| # | SkyDive capability | Alice status | Test case (real PC) |
|---|---|---|---|
| 1 | Start by voice or text, switch between them mid-session | **Has** (voice, typing in panel) | Say "Hey Alice", talk, then type a follow-up in the panel; she answers both. |
| 2 | Hands-free start (no click) | **Built** (wake word "Hey Alice", phone swipe-up wakes her even when "off") | From asleep: swipe up on iPhone → orb appears, she greets. From idle: "Hey Alice". |
| 3 | Streaming voice, interrupt any time | **Built** (OpenAI realtime, barge-in) | Ask a long question, talk over her answer; she stops within ~0.5 s and listens. |
| 4 | Starts working while you're still describing the job | **Missing** | Say "open Chrome and…" (pause); Chrome should already be opening. |
| 5 | Sees the screen, clicks, types, navigates any desktop app | **Partial** (screenshot per step + named controls via UI Automation; ~1–3 s per step) | "Open Notepad and type hello world" → done without help. |
| 6 | Continuous live video of the desktop instead of screenshots | **Partial** (1.15: faster loop — screen and controls read at the same time, smaller screenshot, up to 3 steps per look, shorter waits; still screenshots, not live video) | Measure seconds per step on a 5-step task; target < 1 s. |
| 7 | Watch, give feedback, change direction mid-task | **Partial** (bar shows what she's doing; you can talk; new instructions only between steps) | Mid-task say "actually use Edge" → she switches. |
| 8 | You take over by moving the mouse | **Built** (1.13: any mouse move she didn't make stops the task) | Start a task, move the mouse → task pauses immediately, says so. |
| 9 | Stop: on-screen button, Esc twice, start shortcut | **Has** (orb stop/X, Esc Esc during tasks, "stop everything") | Each of the three stops a running task within 1 s. |
| 10 | Pauses for review before sending messages or permanent deletes | **Has** (spoken yes required; never sends email without "send it") | "Email Dana that I'm late" → Gmail draft opens, nothing sent until "send it". |
| 11 | On-screen overlay: circle where to click, drawings, annotations (teaching mode) | **Built** (1.14: she looks at the screen and circles it with a label; click-through overlay) | "Show me where the crop tool is in Photos" → a circle appears on it. |
| 12 | Reply with on-screen text instead of voice; custom overlay colors | **Built** (1.14: on-screen captions, custom text/background colors) | "Answer in text" → text appears, no voice. |
| 13 | Adjustable mouse speed, visible movement | **Built** (1.15: smooth glide; "move slower" / "as fast as you can" sets instant, fast, normal or slow; remembered) | "Move slower so I can follow" → visible glide. |
| 14 | Real-time safeguards block risky actions | **Partial** (rules + spoken yes for buy/send/delete/install; strict window closing since 1.12) | Ask to delete a file → asks out loud first; ask to close "chrome" with 2 Chrome windows → asks which. |
| 15 | Screen/audio not stored | **Has** (Alice keeps no screenshots or audio; they go to the AI provider per request; log keeps events only) | Check %APPDATA%\Alice\alice.log has no speech or screen text. |
| 16 | Open apps / sites / files / folders | **Has** (brings them to the front since 1.8) | "Open Spotify", "open youtube.com", "open my Downloads" → each comes to the front. |
| 17 | Install programs | **Built** (winget catalog, spoken yes; Windows' admin prompt still needs your click) | "Install VLC" → asks, installs, confirms. |
| 18 | PC health / clean-up | **Has** health (tested), **Built** cleanup | "How's my PC doing?" → drive space, memory, heavy apps. |
| 19 | Email drafting on the web | **Built** (Gmail draft in browser) | "Draft an email to … about …" → draft open in Gmail. |
| 20 | Sign in to websites | **Won't type passwords** (safety rule). Sites already signed in in your browser work; for a new sign-in she opens the page and you type the password. | "Check my Amazon orders" → works if Amazon is signed in; otherwise she asks you to sign in. |
| 21 | Your calendar, roster, memories on the PC | **Built**: the phone shares today's + tomorrow's calendar and who's working (on swipe-up, and when the app opens, max every 15 min); memories already come with a swipe-up. Server memory only, 12 h, only after a PC has paired. | "What's on my calendar today?" on the PC → should match the phone. |
| 22 | Speed tiers / usage limits | Not applicable (Alice uses your own server and keys) | — |

## Beyond SkyDive

| # | Capability | Alice status | Test case |
|---|---|---|---|
| 23 | Web jobs in the background while you keep using the PC (her own invisible browser, own profile; virtual clicks/typing; announces when done) | **Built** (1.16; tested end to end in Electron: read controls, click, type, submit, page text, password refusal, non-web refusal) | "Find the cheapest flight to Denver next Friday in the background" while you keep browsing; she tells you when done. |
| 24 | Sign in once in her browser | **Built** (she opens the page visibly; you type the password; remembered) | A job that needs Amazon → she asks you to sign in, then finishes. |

## Next batch (in this order)
1. ~~Mouse takeover pauses tasks (#8)~~ — built in 1.13.
2. ~~Overlay that points/circles and shows captions (#11, #12)~~ — built in 1.14.
3. Faster seeing — partly done in 1.15 (batched steps, overlapped looking). Still to do: act while you're still talking (#4); true live video needs an AI model that accepts a video stream (#6).
4. ~~Phone data on the PC (#21)~~ — built.
5. ~~Visible, adjustable cursor movement (#13)~~ — built in 1.15.
