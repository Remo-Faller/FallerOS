#!/usr/bin/env bash
# Kopiuje ikonę Faller'OS (icon/ic_launcher.png) do wszystkich rozmiarów ikon Androida.
set -e
SRC="icon/ic_launcher.png"
RES="android/app/src/main/res"
[ -f "$SRC" ] || { echo "Brak $SRC, zostaje domyślna ikona"; exit 0; }
for d in "$RES"/mipmap-*dpi; do
  cp "$SRC" "$d/ic_launcher.png"
  cp "$SRC" "$d/ic_launcher_round.png"
  cp "$SRC" "$d/ic_launcher_foreground.png"
done
# Usuń ikonę adaptacyjną, żeby Android użył naszego PNG
rm -rf "$RES/mipmap-anydpi-v26"
echo "Ikona ustawiona."
