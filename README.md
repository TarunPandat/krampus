<img src="app/icon.png" width="120" alt="Krampus icon: a horned boss in a suit, whose tongue is his tie">

# Krampus

A desktop app where AI agents work like people in an office, and you are the boss.

Tell the office what you need, by voice or by typing. Your chief of staff splits the work between departments. Each agent walks to their desk and does their part, asks colleagues for advice, takes lunch breaks, and raises a hand only for something critical. Give the company a goal and it keeps going by itself, hiring new people when the work needs them. You can always see who is where, what they are doing and why.

![The whole office](docs/office.png)

## Install

Download the file for your computer from the [Releases page](https://github.com/TarunPandat/krampus/releases/latest):

| Computer | File ending in |
|---|---|
| Windows | `win-x64.exe` |
| Mac with an Apple chip | `mac-arm64.dmg` |
| Mac with an Intel chip | `mac-x64.dmg` |
| Ubuntu, Debian and relatives | `linux-amd64.deb` |
| Other Linux systems | `linux-x86_64.AppImage`. Make it executable first |

The files are not signed with a paid certificate, so the first start shows a warning. On Windows, choose More info, then Run anyway. On macOS, open System Settings, Privacy & Security, and choose Open Anyway. After an update macOS may ask once more to let Krampus use its saved keys.

If the AppImage says that it requires FUSE, install the package `libfuse2` (on newer Ubuntu versions `libfuse2t64`), or start the file with `APPIMAGE_EXTRACT_AND_RUN=1` in front of its name.

### From the source

You need [Node.js](https://nodejs.org) 22 or newer and Git, on macOS, Windows or Linux.

```bash
git clone https://github.com/TarunPandat/krampus.git
cd krampus
npm install
npm start
```

`npm install` downloads about 1 GB of packages, mostly Electron and the speech engine. `npm run check` opens the app once with a throwaway office and tells you if something does not work on your computer.

The app opens in demo mode with a full office, so you can look around before connecting an AI. In demo mode the answers are scripted and nothing is sent anywhere.

## What you can do

- **Talk to everyone.** Type or speak in the bar at the bottom: "Plan our product launch and write the emails". Work is divided up and lands on the board.
- **Talk to one person.** Click anyone. Drag the edge to make the chat wider, or open it in the full window. Ask what they are working on, why, and who gave it to them. Tell them to bring you a coffee, go to HR, ask a colleague something or take a new task from their manager. They get up and do it.
- **Be the boss in person.** Press Walk around, or click yourself, and walk through the office like in a 3D game: W A S D to walk, the mouse to look, Shift to run, E to use what is in front of you. Get a coffee or a burger and have it, sit down anywhere, water the plants, print a page, play table tennis against a colleague or the game on the arcade machine, dance, go out into the garden. Press E in front of somebody to talk to them. V looks through your own eyes and Esc takes you back.
- **Let them run it.** Write down what the company should reach, under Company, How it runs. When the board is empty the team looks at the goals and gives itself the next work. HR and managers hire on their own. Krampus also counts who has too much to do and who has had nothing for a day, and HR then moves work, hires, or lets people go, two at most at a time. You can bring everyone back, tick *Always keep them* for the ones you need, type `/staff` to have it checked now, or switch it off under Company. Everyday questions are settled inside the team. You set how many people and how many tasks a day are allowed, and you can switch it all off.
- **Decide what is critical.** Paying, deleting for good, sending or publishing in your name, and changing the system come to you first. Say yes, say no, or ask why.
- **Give them tools.** They have their own browser and folder, and can write code and run commands. Ask to see something they made and it opens on your screen. If you allow it they also see your screen and use other apps. Every tool has a rule: ask when it is critical, ask every time, never ask, or not allowed. On Linux, using other apps needs `xdotool` and an X11 session.
- **Connect services.** Mail, chat, calendars, files, issues and anything else that speaks [MCP](https://modelcontextprotocol.io), with rules for each service and each tool, for everyone, one department or one person.
- **Teach them skills.** Add skills in the open [SKILL.md format](https://agentskills.io) from GitHub or a folder, or write your own.
- **Build your company.** Hire project managers, HR, accountants, developers, designers, marketers, office boys, peons or any job you can describe. The Company screen lists everyone: search, move, change their AI, or let people go, one by one or many at once. Open, rename and close departments and choose who leads them. When there are no desks left, the building grows.
- **Design the office.** Under Layout, drag and resize departments, cabins, meeting rooms, toilets, the cafeteria and your own office. Choose floors, walls and furniture, or start from a ready-made plan. The editor tells you if someone would lose their desk.
- **Teach them.** Put policies, documents, spreadsheets, pictures, audio and video in the Library. Agents follow the policies in everything they do and look up the rest. A document can be for everyone, one department or one person.
- **Watch the cost.** See tokens and estimated dollars by model and by person, and set a monthly limit. Change the model, and how hard everyone thinks, at the top of the window at any time.
- **Make it yours.** People or robots, five colour themes, your own accent colour, text size, and daylight, evening or night in the office.

![Walking through the office yourself](docs/walk.jpg)

![Talking to one person, who needs a yes before paying](docs/chat.png)

![The departments of a company](docs/company.png)

![The layout editor](docs/layout.png)

The pictures were made with scripted answers instead of a real AI.

## Connect an AI

Open Settings, then AI. Claude is the main AI by default. Pick a second service as a backup, or give single colleagues their own. When the main AI has run out of credit, the next one you connect takes its place. Effort works the same way: set it for everyone, or per person under Company.

| Service | Sign in through the browser | API key |
|---|---|---|
| Claude | Yes, with a Claude Console account | Yes |
| Claude plan, through your own Claude Code | In Claude Code | |
| ChatGPT plan, through your own Codex | In Codex | |
| Google account, through your own Antigravity CLI | In Antigravity CLI | |
| Gemini CLI, Qwen Code, Grok Build, Cursor | In the program itself | |
| ChatGPT Plus or Pro | Yes, uses your plan | |
| OpenAI | | Yes |
| OpenRouter (Claude, OpenAI, Qwen, Gemini and more) | Yes | Yes |
| Qwen | Through OpenRouter | Yes |
| Gemini | Through OpenRouter | Yes |
| Ollama, on your own computer | Not needed | Not needed |
| Anything that speaks the OpenAI chat format | | Yes |

**To use your Claude plan**, install [Claude Code](https://claude.com/claude-code), sign in there, and press Connect under Claude Code in the settings. Krampus then runs the Claude Code on your computer for every answer. A chat with one person is a real Claude Code session that stays open, with its tools, connectors, skills and commands, so it answers as fast and as well as in a terminal. Krampus does not change Claude Code, never sees your sign-in, and leaves your own hooks out of the office. Your team and your own Claude Code share the limits of your plan, and a busy office can use them up; Settings, Usage shows what is left. If the plan belongs to your company, ask its admin first. Krampus is an independent project, not made or endorsed by Anthropic.

**To use Codex**, install it, sign in there, and press Connect under Codex in the settings. Chats, projects and code changes then work the same way. This part is new and has so far been tested with a stand-in for Codex only, so please report what does not work.

**To use Antigravity CLI, Gemini CLI, Qwen Code, Grok Build or Cursor**, install the program, sign in there once, and press Connect under its name in the settings. Krampus talks to all of them through the open [Agent Client Protocol](https://agentclientprotocol.com). Chats stay open, and they can use your projects, their own commands and the office's tools. What they want to do comes to you under the same rules as everything else. Two things to know:

- Since June 2026 Gemini CLI works only with a company licence or a paid key. With a normal Google account, take Antigravity CLI.
- Cursor has become Grok Build. Take Cursor here only if you still have its older program, `cursor-agent`.

This part is new and has so far been tested with a stand-in only, not with the real programs, so please report what does not work.

**To use the Claude Console**, press Sign in with Claude Console, which bills for use. Max, Ultra and Team plans include monthly Console credits, which you can claim on claude.ai under Settings, Billing. The button opens your browser at the Claude Console. The first time, it also fetches Anthropic's small open-source sign-in program and checks that it is the published one. You can also set things up in a terminal before starting the app:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

With the Console, Claude Opus 5.6 is the default model. It needs an account with 30-day data retention. If it declines a request for safety reasons, Anthropic's own fallback model answers instead.

ChatGPT sign-in needs a personal Plus or Pro plan. With other plans OpenAI may answer `invalid_grant`.

Every service except Ollama bills you for what your agents use, or counts it towards your plan. Agents talk to each other, so one request from you can become several, and a company with goals works while you do something else. Set a monthly limit under Settings, Usage.

## Connect services

**If you use Claude Code, there is nothing to set up.** Connect it under Settings, AI. Your team can then use what you have connected there: the [connectors](https://claude.ai/customize/connectors) of your Claude account, such as Outlook, Teams, Gmail, Google Calendar or Slack, and your MCP servers. Just ask: "What did I miss in Teams today?" Claude Code does this under your own sign-in, one service at a time, and it counts towards your Claude plan. Your team looks things up freely and asks you before it sends, changes or deletes something critical. Under Settings, Connections, you choose a rule for each service, or switch them all off.

Without Claude Code, or for other services, open Settings, then Connections. You sign in on the service's own page, and Krampus keeps the sign-in encrypted.

| Service | What it needs |
|---|---|
| Notion, Linear, Jira and Confluence | Only your sign-in |
| Gmail, Google Calendar, Chat and Drive | A free OAuth client of your own in Google Cloud. The form shows what to enter |
| Slack | A Slack app of your own |
| Outlook, Teams and Microsoft 365 | Your sign-in, through the open-source [ms-365-mcp-server](https://github.com/softeria/ms-365-mcp-server). A company may have to approve it |
| GitHub | An access token |
| Anything else | The address of an MCP server, or the command that starts one |

Only connect servers you trust. A program you add runs on your computer with your rights.

## The chat box

Every chat has the same box: the office, and each of your people.

- **Plus** attaches files and pictures. You can also drop them on a chat or paste them. They are kept in the folder `Attachments` of the office, so whoever gets the work can open them: PDF, Word, Excel, PowerPoint, text, pictures, and recordings, which are written down on your computer first.
- **The waves** start a live voice chat. You talk, they answer aloud while they write, and then it is your turn again. Say "goodbye" or press End to hang up.
- **The microphone** writes down what you say, so you can read it over before you send it.
- **The square** stops an answer. What you send while somebody is answering comes next.
- **A slash** lists the commands, much like in Claude Code: `/skills`, `/model`, `/effort`, `/permissions`, `/mcp`, `/memory`, `/status`, `/staff` and more, and every skill by its name. `/help` shows them all.

**Running**, next to Team and Work, shows what is in use right now: which AI and how much of your plan is left, who works on what, every program your team started with its open ports, the skills in use and the connected services. You can open a port or stop a program there.

**Skills.** If Claude Code is on your computer, your team can use the skills and commands you installed there. To add one, paste its link from GitHub or skills.sh and say "install this skill". People also write skills for themselves when they have learned something worth keeping.

**They live here.** Ask for a burger and you get a burger, not a coffee. Ask for something the kitchen has never heard of and the AI works out what it looks like. Ask someone to dance, teach them a movement, or tell them to remember something: what they learned is under Company, and you can change it.

## Projects and code

Open a chat in the full window with the button at its top, or type `/full`. On the left are your chats with that person, and your projects.

- **Your past chats.** The chats you had in Claude Code, Codex, Antigravity CLI or Qwen Code are listed by project. Gemini CLI does not give out its old chats. Open one and go on where you stopped. A chat that was used in the last ten minutes is continued as a copy, so that two windows do not write into the same one.
- **Projects.** *Open a folder* adds one. Krampus asks before it opens a project for the first time, unless you already trust that folder in Claude Code. From then on your team can read and change the files in it, until you choose *Close project*.
- **Changes** shows what is different since the last commit, file by file. Open a file to see its lines, or the whole file. Tick what belongs together, write what changed or let the person write it, and commit, or commit and push. You can also change the branch, start a new one, and get the latest from the server.
- **Commands.** With Claude Code, its own commands are in the list after a slash as well: `/context`, `/compact`, `/code-review` and the rest. `/clear` starts a new chat, `/chats` lists the old ones, `/fork` goes on in a copy, `/diff` opens the changes.

People also use Git themselves when you ask them to. A plain `git push` gets a second look first, like other commands. Anything that overwrites or deletes something on the server, such as a forced push, always comes to you.

## Voice

Press the microphone or the waves and speak. Speech is turned into text on your computer by Whisper. The model, about 80 MB, is downloaded from Hugging Face the first time and then kept. Replies can be read aloud with the voices built into your system.

## Your data

- The office, chats, library and usage are saved in the app's own data folder on your computer.
- Keys and sign-ins are encrypted with your system's key store.
- What your agents need for a request, including parts of library documents, goes to the AI service you chose and nowhere else. There is no Krampus server and no tracking.
- If Claude Code, Codex or another AI program is connected, Krampus lists the chats you had there, and reads one when you open it. They stay where they are.
- With Claude Code connected, your team can read what your connectors there give access to, such as mail and messages. What they read goes to Claude, and to the AI you chose. Settings, Connections switches this off, for one service or for all.
- When an agent looks for a new skill, the few words it searches for go to skills.sh, the public collection. Set looking at websites to "Not allowed" under Settings, Tools and it stays at the skills you have.
- Speech is turned into text on your computer, and files you attach stay in the office folder. What is in them goes to the AI you chose when somebody reads them.
- With their file tools, agents reach only the `Krampus` folder in your home folder and the folders you share under Settings, Tools. Files that usually hold passwords or keys stay closed. Earlier versions of your files are kept when an agent changes them.
- Commands are programs on your computer and are not locked into those folders. Plain ones, such as tests and builds, run without asking. The rest is looked at first, and comes to you when it is critical or unclear. That second look is done by an AI and can be wrong, so choose "Ask me every time" or "Not allowed" on a computer that holds something precious.
- They have a browser of their own. They never fill in passwords or card numbers. You sign in there yourself if they should use a website.

## Installers

`npm run dist` builds an installer for the system you are on, in `dist`. Pushing a tag such as `v0.1.0` builds them for every system on GitHub, installs and opens each app once, and puts the files on the Releases page if nothing is broken.

## For developers

No build step: the window loads plain ES modules.

| Where | What |
|---|---|
| `src/main.js` | Window, saved data, the calls the page may make |
| `src/ai.js`, `src/brain.js` | Talking to AI services, and what each agent knows and can do |
| `src/claudecode.js`, `src/codex.js`, `src/acp.js`, `src/rpc.js` | Running the AI programs on your computer: Claude Code, Codex, and those that speak the Agent Client Protocol |
| `src/threads.js`, `src/chats.js` | Keeping a chat with them open, and finding past ones |
| `src/git.js` | What changed in a project, commits and branches |
| `src/library.js`, `src/usage.js`, `src/signin.js` | Documents, cost and limits, browser sign-ins |
| `src/rules.js` | What is critical, and who has to say yes |
| `src/hands.js`, `src/workspace.js`, `src/shell.js`, `src/browser.js`, `src/screen.js` | Files, commands, the agents' browser, your screen |
| `src/mcp.js`, `src/skills.js` | Connected services and skills |
| `app/plan.js`, `app/planner.js` | Floor plans, and the editor for them |
| `app/sim.js` | What everyone does all day: walking, breaks, errands |
| `app/boss.js`, `app/walk.js`, `app/arcade.js` | You in the office: what you can do there, the keys and the mouse, the arcade game |
| `app/world.js`, `app/furniture.js`, `app/human.js`, `app/robot.js` | The 3D office |
| `app/app.js` | Panels, chat, tasks, and how the team runs itself |
| `app/chats.js`, `app/threads.js`, `app/changes.js`, `app/diff.js` | The list of chats and projects, and the code changes |
| `app/company.js`, `app/settings.js`, `app/tools.js` | The Company and Settings screens |

```bash
npm test
npm run check
```

Both run on macOS, Windows and Linux for every change on GitHub.

## The name

Krampus is the horned companion of Saint Nicholas in Alpine winter tales. This project has nothing to do with the Roblox tools that use the same name. Get it only from this repository.

## Licence

MIT. The Barlow typeface is under the SIL Open Font License, included in `app/fonts`.
