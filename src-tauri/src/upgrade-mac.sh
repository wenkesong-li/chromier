set -eu
while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
old=$2
stage=$3
[ -d "$stage/Chromier.app" ] && [ -d "$old" ] || exit 1
mv "$old" "$stage/previous.app"
if mv "$stage/Chromier.app" "$old" && /usr/bin/open "$old"; then
  rm -rf "$stage/previous.app"
  rmdir "$stage" || true
else
  if [ -d "$old" ]; then mv "$old" "$stage/failed.app"; fi
  mv "$stage/previous.app" "$old"
  /usr/bin/open "$old"
fi
