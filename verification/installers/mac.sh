#!/bin/bash
# TEMPORARY, test/real-installers only. mac.sh <dmg> <name> <keep|strip>: installs from a disk image and
# asks Gatekeeper about it. "strip" then removes the download mark, for unsigned test builds.
name=$2; mkdir -p out
say() { echo "RESULT [$name] $1: $2"; echo "$1: $2" >> "out/$name-install.txt"; }
say system "macOS $(sw_vers -productVersion) $(uname -m)"
# What a browser adds to a download, so macOS checks the app before its first start.
mark="0083;$(printf %x "$(date +%s)");Safari;$(uuidgen)"
xattr -w com.apple.quarantine "$mark" "$1"
hdiutil attach -nobrowse -readonly -mountpoint /tmp/sg-dmg "$1" > /dev/null || { say 'disk image' 'DID NOT OPEN'; exit 1; }
say 'disk image shows' "$(ls /tmp/sg-dmg | tr '\n' ',')"
rm -rf "/Applications/Script Glow.app"; cp -R "/tmp/sg-dmg/Script Glow.app" /Applications/ || exit 1
hdiutil detach /tmp/sg-dmg > /dev/null
app="/Applications/Script Glow.app"
xattr -r -w com.apple.quarantine "$mark" "$app"
say 'size on disk, MB' "$(du -sm "$app" | cut -f1)"
say 'processor' "$(lipo -archs "$app/Contents/MacOS/Script Glow")"
say 'minimum macOS' "$(defaults read "$app/Contents/Info" LSMinimumSystemVersion)"
say signature "$(codesign --verify --deep --strict "$app" 2>&1 && echo valid) $(codesign -dv "$app" 2>&1 | grep -E 'TeamIdentifier|Signature' | tr '\n' ' ')"
say Gatekeeper "$(spctl --assess --type execute -vv "$app" 2>&1 | tr '\n' ' ')"
say 'notarization ticket' "$(xcrun stapler validate "$app" 2>&1 | tail -1)"
# What a person sees on the first double-click.
open "$app" 2>&1 | head -3; sleep 12
screencapture -x -t jpg "out/$name-first-double-click.jpg" && sips -Z 1200 -s formatOptions 45 "out/$name-first-double-click.jpg" > /dev/null || true
say 'running after the first double-click' "$(pgrep -f 'Script Glow.app/Contents/MacOS' > /dev/null && echo yes || echo 'no, or waiting for an answer')"
pkill -f 'Script Glow.app/Contents' ; sleep 2
if [ "$3" = strip ]; then xattr -dr com.apple.quarantine "$app"; fi
exit 0
