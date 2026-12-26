# Sterling

Your own voice assistant for Windows, with a film-style display. It answers in a human voice, briefs you every morning, runs your computer when you ask, and lets you throw windows between screens with your hand.

![Sterling speaking, with the day's events and email around it](docs/sterling.jpg)

## Get Sterling

You need Windows 10 or 11, 64-bit. You don't need to install anything else.

1. **[Download Sterling for Windows](https://github.com/abdulkabeerkhan-dev/sterling/releases/latest/download/Sterling-windows.zip)**. If that link doesn't work yet, the download is still on its way. You can [run it from the code](#run-it-from-the-code) until then.
2. Right-click the zip, choose **Extract All**, and wait for it to finish. Don't run it from inside the zip.
3. Open the new folder and double-click **Sterling.exe**.
4. Windows may say it "protected your PC", because Sterling is free and isn't signed. Press **More info**, then **Run anyway**.

## Add your Groq key

Groq is what lets Sterling think and hear you. You can get a key on its free plan.

1. Go to [console.groq.com/keys](https://console.groq.com/keys) and sign up or sign in.
2. Press **Create API Key**, give it any name, and copy the key. It starts with `gsk_`.
3. In Sterling, open **Settings** and paste it under **Thinking and hearing: Groq**.
4. Press **Connect**. That's it. Tap the core and say hello.

Your key is yours alone, so don't share it or show it in a video. Sterling keeps it locked on your computer. The free plan has limits, so if Sterling says it's busy, give it a minute.

## Try it

Press **Try a practice run** first. It uses made-up people and prepared answers, so you don't need any keys.

Then ask things like:

- "Brief me."
- "What did Daniel say?"
- "Write Daniel a reply."
- "Remind me in ten minutes to call Priya."
- "Open Spotify."
- "Move Chrome to the other screen."
- "Set the volume to 40."

Tap the core or press space to talk. Turn on **Hands-free** and you can say its name instead. Press Esc to stop it.

Want to start it with a clap? Turn on **Clap** and clap once, from where you usually sit or stand, so it learns how loud you are. After that, one clap gets it listening, even if it's minimised. Moved somewhere else, or changed your microphone? Turn the switch off and on again to teach it afresh.

## Move windows with your hand

Press **Hand control**, or just ask for it. Then face your webcam:

- **Open hand:** move the marker over any screen.
- **Close your fist** on a window to grab it, and carry it wherever you like.
- **Open your hand** to drop it there.
- **Swipe** an open hand to throw the front window to your other screen. Swipe towards it: sideways, up or down. With one screen, a sideways swipe fills that half.
- **Close your other fist too** and move your hands apart or together to stretch or shrink the window you're holding.
- **Point one finger and draw circles** to turn the volume. Clockwise is louder.

Hold one of these still for a moment, until the ring round the marker fills up:

| Sign | What happens |
|---|---|
| Peace sign | Sterling listens |
| Three fingers | Play or pause your music or video |
| Horns (first and little finger) | Show the desktop, and again to bring your windows back |
| Thumb up, or thumb down | Yes or no, when Sterling asks you something |

Good light helps, and so does keeping your whole hand in view. Windows won't let Sterling move programs that run as administrator. The camera picture stays on your computer, and the camera is only on while hand control is.

## Ask it to run your computer

| Ask for | Example |
|---|---|
| Windows | "Put Word on the left half." "Close the calculator." |
| Sound and screen | "Turn it down." "Next song." "Dark mode." "Brightness 60." |
| Files | "Find the March report and sum it up." |
| Looking | "What does this error on my screen mean?" "What am I holding?" |
| Copied text | "Translate what I copied into Spanish." |
| Typing | "Type a polite no into this chat." |
| Videos | "Play some jazz." |
| Tidying | "Sort my downloads." Then "Undo that." |
| Power | "Lock the computer." "Shut down." |

It asks first before it closes a window, types, sorts files, sleeps, restarts or shuts down. It never deletes files, and it can't run commands. Files only come from folders you pick in **Settings**.

## Set it up

Open **Settings** and connect what you want:

| What | Where you get it | What it does |
|---|---|---|
| Groq | [console.groq.com/keys](https://console.groq.com/keys) | Thinking, hearing and seeing |
| ElevenLabs | [API keys](https://elevenlabs.io/app/settings/api-keys) | The human voice. Without it, you get Groq's voice or your computer's. |
| Gmail | [An app password](https://myaccount.google.com/apppasswords) | Reads your inbox. You need 2-Step Verification on. |
| Calendar | Your calendar's secret iCal address | Reads your events |

You can use Claude or Grok to think instead of Groq. Weather comes from [Open-Meteo](https://open-meteo.com), which is free for non-commercial use.

## Talk to it from your phone

Sterling can answer you on Telegram and send you files from your laptop.

1. In Telegram, send `/newbot` to [@BotFather](https://t.me/BotFather) and copy the token it gives you.
2. In Sterling, open **Settings**, find **Your phone: Telegram** and paste the token.
3. Press **Link my phone** and send the code to your bot. From then on it answers only you.
4. Under **Files**, pick the folders it can use.

Then message your bot, or send it a voice note: "Send me the latest invoice." Files can be up to 50 MB. Sterling skips hidden files, keys and anything named like a password list. Your laptop has to be on and online.

## What it can't do

- It can't send email or WhatsApp messages. It opens your email or WhatsApp message ready to go, and you press send.
- It can't read WhatsApp.
- It has to be running to brief you on time. Turn on **Start with Windows** for that.

## Your privacy

Keys, your email password and calendar links are locked with Windows' own encryption. Sterling opens your inbox read-only. Your words, and the emails and events it reads for you, go to the AI service you pick. What it says goes to the voice service. When you ask it to look at your screen or camera, that one picture goes to Groq. When you ask about a file or something you copied, those words go to your AI service. In hands-free mode, speech it picks up goes to Groq so it can listen for its name. With **Clap** on, the microphone stays open, but the sound stays on your computer until you clap.

Emails and files can hold tricks aimed at an AI. Once Sterling has read one, it asks you before it opens any website.

## Run it from the code

You need [Node.js](https://nodejs.org) 22 or newer.

```
git clone https://github.com/abdulkabeerkhan-dev/sterling.git
cd sterling
npm install
npm start
```

To make your own `Sterling.exe`, run `npm run package`. You'll find it in `dist/Sterling-win32-x64`.

## Licences

Sterling is under the MIT licence. It's an original project, and isn't linked to Marvel or any film. The font is Saira (SIL Open Font License). Hand tracking is Google's MediaPipe (Apache 2.0). The download also holds [ntgcalls](https://github.com/pytgcalls/ntgcalls) (LGPL 3.0), with its licence beside it.
