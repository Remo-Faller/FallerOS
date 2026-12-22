[README.md](https://github.com/user-attachments/files/36684214/README.md)
<div align="center">

<img src="icon/ic_launcher.png" width="120" alt="Logo Faller'OS">

# Faller'OS

**Symulowany system operacyjny w przeglądarce, w stylu synthwave.**
Pulpit z oknami, terminal z Pythonem, przeglądarka WWW, menedżer plików i gra „Jazda Po Kablach”.
Działa w każdej przeglądarce i jako aplikacja na Androida.

シンプル。高速。あなたのために。

[![Zbuduj APK](https://github.com/Remo-Faller/falleros/actions/workflows/build-apk.yml/badge.svg)](https://github.com/Remo-Faller/falleros/actions/workflows/build-apk.yml)
![Android 8.0+](https://img.shields.io/badge/Android-8.0%2B-3DDC84?logo=android&logoColor=white)
![HTML/CSS/JS](https://img.shields.io/badge/HTML%20%2F%20CSS%20%2F%20JS-bez%20frameworków-ff4fd8)
![Python](https://img.shields.io/badge/Python-Pyodide-3776AB?logo=python&logoColor=white)

![Pulpit Faller'OS](docs/screenshots/pulpit.png)

</div>

## ✨ Funkcje

- 🖥 **Pulpit** z tapetą synthwave (neonowe słońce, siatka, góry), ikonami, dokiem i menu aplikacji z wyszukiwarką.
- 🪟 **Okna**, które można przeciągać, zmieniać ich rozmiar, minimalizować i maksymalizować.
- 🌗 **Motywy:** ciemny i jasny, przełączane jednym kliknięciem na górnym pasku.
- 🔊 **Górny pasek** z zegarem, głośnością i menu zasilania (blokada, restart, wyłączenie).
- 💾 **Wirtualny system plików** zapisywany w przeglądarce (`/home/root`, kosz), wspólny dla wszystkich aplikacji.

## 📦 Aplikacje

| | Aplikacja | Opis |
|---|---|---|
| ⌨ | **Terminal** | Powłoka z historią, podpowiedziami (Tab), `;`, `&&`, `\|\|` i przekierowaniami `>` / `>>` |
| 🐍 | **Python** | Prawdziwy Python 3 w przeglądarce (Pyodide): REPL, uruchamianie skryptów `.py` i `pip install` |
| 📝 | **nano** | Edytor tekstu w terminalu, ze skrótami jak w oryginale (`^O` zapis, `^X` wyjście) |
| 📁 | **Pliki** | Menedżer plików: foldery, zmiana nazw, kosz, wbudowany edytor tekstu |
| 🌐 | **Przeglądarka** | Przeglądarka z kartami, paskiem adresu i wyszukiwaniem w Wikipedii |
| 🖼 | **Obrazy** | Przeglądarka obrazów z powiększaniem i paskiem miniatur |
| 🎵 | **Odtwarzacz** | Odtwarzacz muzyki i wideo z listą odtwarzania |
| 🐍 | **Jazda Po Kablach** | Gra typu „wąż”, w której jedziesz po neonowych kablach |

### Polecenia terminala

```
ls  cd  pwd  mkdir  touch  cat  echo  rm  rmdir  mv  cp  tree  clear
neofetch  nano  python  pip  whoami  hostname  date  uname  history  help  exit
```

## 📸 Zrzuty ekranu

| Terminal i `neofetch` | Edytor `nano` |
|---|---|
| ![neofetch](docs/screenshots/terminal-neofetch.png) | ![nano](docs/screenshots/terminal-nano.png) |
| **Jazda Po Kablach** | **Odtwarzacz** |
| ![Jazda Po Kablach](docs/screenshots/jazda-po-kablach.png) | ![Odtwarzacz](docs/screenshots/odtwarzacz.png) |

## 📱 Pobierz na Androida

1. Wejdź w zakładkę **[Actions](../../actions)** i otwórz ostatnie zielone uruchomienie „Zbuduj APK”.
2. Na dole, w sekcji **Artifacts**, pobierz **FallerOS-apk** i rozpakuj ZIP, w którym jest `FallerOS.apk`.
   Gotowe wersje znajdziesz też w zakładce **[Releases](../../releases)**, jeśli zostały opublikowane.
3. Otwórz plik na telefonie i zezwól na instalację z nieznanych źródeł.

Wymagany jest Android 8.0 lub nowszy. Najlepiej wygląda na tablecie albo na telefonie obróconym poziomo.

## 💻 Uruchom w przeglądarce

Faller'OS to zwykłe pliki HTML, CSS i JavaScript, bez kompilacji i bez frameworków.

```bash
git clone https://github.com/Remo-Faller/falleros.git
cd falleros/www
python3 -m http.server 8000
```

Potem otwórz w przeglądarce adres http://localhost:8000.

## 🔧 Jak powstaje APK

Strona z folderu `www/` jest pakowana do aplikacji Android przez [Capacitor](https://capacitorjs.com).
Każdy commit na gałąź `main` uruchamia [GitHub Actions](.github/workflows/build-apk.yml), który:

1. instaluje Node.js 24, Javę 21 i Android SDK,
2. tworzy projekt Android (`npx cap add android`, `npx cap sync`),
3. ustawia ikonę z `icon/ic_launcher.png`,
4. buduje `FallerOS.apk` (`./gradlew assembleDebug`) i udostępnia go do pobrania.

Tag zaczynający się od `v` (np. `v1.0`) dodatkowo dołącza APK do wydania w zakładce Releases.
Szczegółowa instrukcja krok po kroku jest w pliku [INSTRUKCJA.md](INSTRUKCJA.md).

## 📂 Struktura projektu

```
├── www/                    # Faller'OS
│   ├── index.html          # pulpit
│   ├── css/                # style (motywy, terminal)
│   ├── js/                 # menedżer okien, system plików, aplikacje
│   │   └── terminal/       # terminal, nano, Python (Pyodide)
│   ├── apps/               # Jazda Po Kablach, Obrazy, Odtwarzacz
│   └── img/                # logo
├── icon/                   # ikona aplikacji Android
├── scripts/set-icon.sh     # wstawia ikonę podczas budowania
├── capacitor.config.json   # nazwa i identyfikator aplikacji
└── .github/workflows/      # automatyczne budowanie APK
```

## ℹ️ Dobrze wiedzieć

- Python pobiera się z internetu przy pierwszym użyciu (około 10 MB), potem działa z pamięci podręcznej.
- Wbudowana przeglądarka otwiera strony w ramce, więc część serwisów (np. Google, YouTube) może się nie wyświetlić,
  bo blokują osadzanie. Wikipedia i OpenStreetMap działają.
- Pliki zapisują się lokalnie w przeglądarce albo w aplikacji. Wyczyszczenie danych lub odinstalowanie usuwa je.
- APK jest w wersji „debug”: instaluje się i działa normalnie, ale nie jest przeznaczone do Sklepu Play.

---

<div align="center">
Stworzone przez <b>Remo Faller</b> · Faller'OS © 2026
</div>
