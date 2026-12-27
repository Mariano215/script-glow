# Install Script Glow: instructions for an AI assistant

You are helping someone install Script Glow, a desktop app for actors. They are probably not technical. Follow these steps in order. A person can follow them too, but the [README](../README.md#install) is shorter.

## Rules

- Install the ready-made desktop app. Do not use Node.js, npm, Git, Docker, Homebrew, winget or the source code unless the person asks for that.
- Download only from `https://github.com/Mariano215/script-glow/releases`. There is no other official download.
- If you can run commands on the person's computer, say what you are about to do, then do it. If you can only talk, give one step at a time and wait for the answer.
- Never turn off a security feature: no disabling SmartScreen, Gatekeeper or antivirus, and no removing the quarantine mark on a Mac. No step here needs an administrator password, except `fuse2` in step 4.
- Do not guess. If what you see does not match these steps, say so and ask for the exact words on the screen.

## 1. Find out which computer it is

If you can run commands, use `uname -sm` on a Mac or Linux. On Windows any 64-bit computer uses the same file. On a Mac, `uname -m` can say `x86_64` on an Apple chip when the terminal runs under Rosetta; `sysctl -n hw.optional.arm64` answers `1` on an Apple chip.

If you can only talk, ask: "Is it Windows, a Mac or Linux?" For a Mac, ask them to choose **Apple menu > About This Mac**: **Chip** means Apple silicon, **Processor** means Intel.

| Computer | File name ends in |
| --- | --- |
| Windows 10 or 11 | `.exe` |
| Mac, Apple silicon (M1 or newer) | `-arm64.dmg` |
| Mac, Intel | `-x64.dmg` |
| Linux, Intel or AMD (`x86_64`) | `-x86_64.AppImage` |
| Linux, ARM (`aarch64`) | `-arm64.AppImage` |

The `.zip`, `.blockmap` and `.yml` files are for the app's own updates. Do not use them.

Ask how much memory the computer has too, or look it up. You need it in step 5.

## 2. Download the file

Talking: send them to <https://github.com/Mariano215/script-glow/releases/latest>, have them open **Assets**, and name the one file to click.

Running commands: read the newest release from the GitHub API, which needs no account, and check the download against the `digest` (SHA-256) it lists.

Mac and Linux (set `END` from the table):

```sh
END='-arm64.dmg'
cd ~/Downloads
curl -fsSL https://api.github.com/repos/Mariano215/script-glow/releases/latest -o script-glow-release.json
URL=$(grep -o "https://[^\"]*/releases/download/[^\"]*$END\"" script-glow-release.json | tr -d '"')
FILE=$(basename "$URL")
curl -fL --retry 3 -o "$FILE" "$URL"
if command -v sha256sum >/dev/null; then SUM=$(sha256sum "$FILE"); else SUM=$(shasum -a 256 "$FILE"); fi
grep -q "sha256:${SUM%% *}" script-glow-release.json && echo "OK: $FILE" || echo "STOP: $FILE does not match"
rm script-glow-release.json
```

Windows (PowerShell):

```powershell
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes this download many times slower
$release = Invoke-RestMethod https://api.github.com/repos/Mariano215/script-glow/releases/latest
$asset = $release.assets | Where-Object name -like '*.exe'
$file = "$env:USERPROFILE\Downloads\$($asset.name)"
Invoke-WebRequest $asset.browser_download_url -OutFile $file -UseBasicParsing
if ("sha256:$((Get-FileHash $file -Algorithm SHA256).Hash.ToLower())" -eq $asset.digest) { "OK: $file" } else { "STOP: $file does not match" }
```

If the check says STOP, delete that file and download it once more. If it says STOP again, do not install it. Tell the person.

## 3. Install and open it

**Windows.** Open the file. There are no questions: the app installs for this user only and starts by itself. If Windows shows **Windows protected your PC**, that is because few people have downloaded this version yet. Choose **More info**, check that the publisher is **Mariano Mattei**, then choose **Run anyway**. With any other publisher, stop.

With commands, check the signature first. The status must be `Valid` and the name must contain `Mariano Mattei`:

```powershell
Get-AuthenticodeSignature $file | Format-List Status, @{ n = 'Name'; e = { $_.SignerCertificate.Subject } }
Start-Process $file
```

**Mac.** Open the `.dmg`, drag **Script Glow** onto **Applications**, and open it from Applications. macOS asks once whether to open an app from the internet: choose **Open**. With commands:

```sh
hdiutil attach -nobrowse -mountpoint /tmp/script-glow "$FILE"
cp -R "/tmp/script-glow/Script Glow.app" /Applications/
hdiutil detach /tmp/script-glow
spctl --assess --type execute -vv "/Applications/Script Glow.app"
open "/Applications/Script Glow.app"
```

`spctl` must say `accepted` and `Notarized Developer ID`. If it does not, stop and tell the person.

**Linux.** AppImages are not signed, so the check in step 2 is the only one. Move the file to a folder where it can stay, because the app runs from that file:

```sh
mkdir -p ~/Applications
mv "$FILE" ~/Applications/
chmod +x ~/Applications/"$FILE"
~/Applications/"$FILE"
```

## 4. Check that it opened

The person should see a window that says **Welcome to Script Glow**. If they do not:

| What happens | What to do |
| --- | --- |
| Linux: `AppImages require FUSE to run`, or `libfuse.so.2` is missing | It is version 0.5.1 or older. Install FUSE 2 (Arch and Omarchy: `sudo pacman -S fuse2`; Ubuntu 24.04 or newer: `sudo apt install libfuse2t64`; older Ubuntu and Debian: `sudo apt install libfuse2`), then start it again. |
| Mac: the app is damaged or cannot be checked | Delete it, download it again and check it as in step 2. Do not remove the quarantine mark. |
| Windows: nothing after the installer closes | Open **Script Glow** from the Start menu. |
| Anything else | Ask for the exact words on the screen. If you cannot solve it, help the person write an issue at <https://github.com/Mariano215/script-glow/issues/new> with the system, the file name and those words. |

## 5. Choose a voice

The welcome screen asks who reads the other parts. The choices depend on the version, so ask what is on the screen.

- **Free voices on this computer**: no account and no key. It is in versions newer than 0.5.1. It downloads about 725 MB once and uses up to 2.5 GB of memory while it makes audio. Suggest it when the computer has 8 GB of memory or more. With 4 GB, suggest a paid service instead.
- **Use a paid voice service**: OpenAI, Google Gemini or ElevenLabs. It works on any laptop. The person needs an API key from that service, which charges for the audio. They paste the key into **Settings** themselves. Never ask them to paste a key into this chat.
- **I have my own voice server**: only for someone who already runs a Chatterbox server.
- **Skip for now**: look around with the sample script. No voice reads until one is chosen in **Settings**.

Do not install anything else to get voices. Python, Docker, Ollama, WhisperX and FFmpeg are all optional.

You are done when the person can see the sample script behind the welcome screen. To try it with voices, open **Rehearsal** and press **Play**.
